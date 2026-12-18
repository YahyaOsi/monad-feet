import { Storage, File } from "@google-cloud/storage";
import { Readable } from "stream";
import { randomUUID } from "crypto";
import { imageHeaderMatches, isManagedImage, MAX_IMAGE_BYTES } from "./imageUploadPolicy";
import {
  ObjectAclPolicy,
  ObjectPermission,
  canAccessObject,
  setObjectAclPolicy,
} from "./objectAcl";

const REPLIT_SIDECAR_ENDPOINT = "http://127.0.0.1:1106";

export const objectStorageClient = new Storage({
  credentials: {
    audience: "replit",
    subject_token_type: "access_token",
    token_url: `${REPLIT_SIDECAR_ENDPOINT}/token`,
    type: "external_account",
    credential_source: {
      url: `${REPLIT_SIDECAR_ENDPOINT}/credential`,
      format: {
        type: "json",
        subject_token_field_name: "access_token",
      },
    },
    universe_domain: "googleapis.com",
  },
  projectId: "",
});

export class ObjectNotFoundError extends Error {
  constructor() {
    super("Object not found");
    this.name = "ObjectNotFoundError";
    Object.setPrototypeOf(this, ObjectNotFoundError.prototype);
  }
}

export class UnsupportedStoredImageError extends Error {}
export class UploadTooLargeError extends Error {}
export class UploadSizeMismatchError extends Error {}
export class InvalidImageContentError extends Error {}

export class ObjectStorageService {
  constructor() {}

  getPublicObjectSearchPaths(): Array<string> {
    const pathsStr = process.env.PUBLIC_OBJECT_SEARCH_PATHS || "";
    const paths = Array.from(
      new Set(
        pathsStr
          .split(",")
          .map((path) => path.trim())
          .filter((path) => path.length > 0)
      )
    );
    if (paths.length === 0) {
      throw new Error(
        "PUBLIC_OBJECT_SEARCH_PATHS not set. Create a bucket in 'Object Storage' " +
          "tool and set PUBLIC_OBJECT_SEARCH_PATHS env var (comma-separated paths)."
      );
    }
    return paths;
  }

  getPrivateObjectDir(): string {
    const dir = process.env.PRIVATE_OBJECT_DIR || "";
    if (!dir) {
      throw new Error(
        "PRIVATE_OBJECT_DIR not set. Create a bucket in 'Object Storage' " +
          "tool and set PRIVATE_OBJECT_DIR env var."
      );
    }
    return dir;
  }

  async searchPublicObject(filePath: string): Promise<File | null> {
    for (const searchPath of this.getPublicObjectSearchPaths()) {
      const fullPath = `${searchPath}/${filePath}`;

      const { bucketName, objectName } = parseObjectPath(fullPath);
      const bucket = objectStorageClient.bucket(bucketName);
      const file = bucket.file(objectName);

      const [exists] = await file.exists();
      if (exists) {
        return file;
      }
    }

    return null;
  }

  async downloadObject(file: File, options?: { managedImageOnly: boolean }): Promise<Response> {
    const [metadata] = await file.getMetadata();
    const contentType = metadata.contentType || "application/octet-stream";
    const generation = Number(metadata.generation);
    if (options?.managedImageOnly &&
        (!isManagedImage(contentType, Number(metadata.size)) || !Number.isSafeInteger(generation) || generation <= 0 ||
          (metadata.contentEncoding && metadata.contentEncoding !== "identity"))) {
      throw new UnsupportedStoredImageError("Unsupported stored image");
    }

    // Read the inspected object version, not bytes overwritten after validation.
    const nodeStream = options?.managedImageOnly
      ? file.bucket.file(file.name, { generation }).createReadStream({ decompress: false })
      : file.createReadStream();
    const webStream = Readable.toWeb(nodeStream) as ReadableStream;

    const headers: Record<string, string> = {
      "Content-Type": contentType,
      "Cache-Control": "private, no-store",
      "Vary": "Cookie",
    };
    if (metadata.size) {
      headers["Content-Length"] = String(metadata.size);
    }

    return new Response(webStream, { headers });
  }

  async uploadManagedImage(source: Readable, contentType: string, expectedSize?: number)
    : Promise<{ objectPath: string; size: number }> {
    if (!isManagedImage(contentType, 1)) throw new InvalidImageContentError("Unsupported image type");
    if (expectedSize !== undefined && (!Number.isSafeInteger(expectedSize) || expectedSize < 1)) {
      throw new UploadSizeMismatchError("Invalid declared upload size");
    }
    if (expectedSize !== undefined && expectedSize > MAX_IMAGE_BYTES) {
      throw new UploadTooLargeError("Image exceeds the permitted upload size");
    }
    const chunks: Buffer[] = [];
    let total = 0;
    const timeout = setTimeout(() => source.destroy(new Error("Image upload timed out")), 30_000);
    try {
      for await (const chunk of source.iterator({ destroyOnReturn: false })) {
        const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        total += bytes.length;
        if (total > MAX_IMAGE_BYTES || (expectedSize !== undefined && total > expectedSize)) {
          throw new UploadTooLargeError("Image exceeds the permitted upload size");
        }
        chunks.push(bytes);
      }
    } finally {
      clearTimeout(timeout);
    }
    if (!total || (expectedSize !== undefined && total !== expectedSize)) {
      throw new UploadSizeMismatchError("Upload length does not match Content-Length");
    }
    const body = Buffer.concat(chunks, total);
    chunks.length = 0;
    if (!imageHeaderMatches(contentType, body)) {
      throw new InvalidImageContentError("Image bytes do not match the declared type");
    }
    // Storage never receives bytes until the complete upload passes validation.
    const objectPath = `/objects/uploads/${randomUUID()}`;
    const file = this.objectEntityFile(objectPath);
    await file.save(body, { resumable: false, metadata: { contentType }, preconditionOpts: { ifGenerationMatch: 0 } });
    return { objectPath, size: total };
  }

  private objectEntityFile(objectPath: string): File {
    if (!objectPath.startsWith("/objects/")) {
      throw new ObjectNotFoundError();
    }

    const parts = objectPath.slice(1).split("/");
    if (parts.length < 2) {
      throw new ObjectNotFoundError();
    }

    const entityId = parts.slice(1).join("/");
    let entityDir = this.getPrivateObjectDir();
    if (!entityDir.endsWith("/")) {
      entityDir = `${entityDir}/`;
    }
    const objectEntityPath = `${entityDir}${entityId}`;
    const { bucketName, objectName } = parseObjectPath(objectEntityPath);
    return objectStorageClient.bucket(bucketName).file(objectName);
  }

  async getObjectEntityFile(objectPath: string): Promise<File> {
    const objectFile = this.objectEntityFile(objectPath);
    const [exists] = await objectFile.exists();
    if (!exists) {
      throw new ObjectNotFoundError();
    }
    return objectFile;
  }

  async deleteObjectEntity(objectPath: string): Promise<void> {
    await this.objectEntityFile(objectPath).delete({ ignoreNotFound: true });
  }

  normalizeObjectEntityPath(rawPath: string): string {
    if (!rawPath.startsWith("https://storage.googleapis.com/")) {
      return rawPath;
    }

    const url = new URL(rawPath);
    const rawObjectPath = url.pathname;

    let objectEntityDir = this.getPrivateObjectDir();
    if (!objectEntityDir.endsWith("/")) {
      objectEntityDir = `${objectEntityDir}/`;
    }

    if (!rawObjectPath.startsWith(objectEntityDir)) {
      return rawObjectPath;
    }

    const entityId = rawObjectPath.slice(objectEntityDir.length);
    return `/objects/${entityId}`;
  }

  async trySetObjectEntityAclPolicy(
    rawPath: string,
    aclPolicy: ObjectAclPolicy
  ): Promise<string> {
    const normalizedPath = this.normalizeObjectEntityPath(rawPath);
    if (!normalizedPath.startsWith("/")) {
      return normalizedPath;
    }

    const objectFile = await this.getObjectEntityFile(normalizedPath);
    await setObjectAclPolicy(objectFile, aclPolicy);
    return normalizedPath;
  }

  async canAccessObjectEntity({
    userId,
    objectFile,
    requestedPermission,
  }: {
    userId?: string;
    objectFile: File;
    requestedPermission?: ObjectPermission;
  }): Promise<boolean> {
    return canAccessObject({
      userId,
      objectFile,
      requestedPermission: requestedPermission ?? ObjectPermission.READ,
    });
  }
}

function parseObjectPath(path: string): {
  bucketName: string;
  objectName: string;
} {
  if (!path.startsWith("/")) {
    path = `/${path}`;
  }
  const pathParts = path.split("/");
  if (pathParts.length < 3) {
    throw new Error("Invalid path: must contain at least a bucket name");
  }

  const bucketName = pathParts[1];
  const objectName = pathParts.slice(2).join("/");

  return {
    bucketName,
    objectName,
  };
}

