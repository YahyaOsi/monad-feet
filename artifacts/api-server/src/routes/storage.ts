import { Router, type IRouter, type Request, type Response } from "express";
import { Readable } from "stream";
import { pipeline } from "node:stream/promises";
import {
  ObjectStorageService, ObjectNotFoundError, UnsupportedStoredImageError,
  UploadTooLargeError, UploadSizeMismatchError, InvalidImageContentError,
} from "../lib/objectStorage";
import { MAX_IMAGE_BYTES, parseImageUpload } from "../lib/imageUploadPolicy";
import { db, mediaObjectsTable } from "@workspace/db";
import { canonicalObjectPath, mediaEvidence, mayReadMedia, viewerId, verifiedCreatorIds } from "../lib/contentPrivacy";
import { completeCapacityWork, requestCapacity } from "../lib/requestCapacity";

const router: IRouter = Router();
const objectStorageService = new ObjectStorageService();

// Limit buffered uploads independently of other API work.
router.put("/storage/uploads", requestCapacity(4), async (req: Request, res: Response) => {
  const rawContentType = req.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
  let name: string;
  try { name = decodeURIComponent(req.get("x-upload-name") ?? "upload"); }
  catch { res.status(400).json({ error: "Invalid image name" }); return; }
  const rawLength = req.get("content-length");
  const declaredSize = rawLength === undefined ? undefined : Number(rawLength);
  if (rawLength !== undefined && (!/^\d+$/.test(rawLength) || !Number.isSafeInteger(declaredSize))) {
    res.status(400).json({ error: "Invalid Content-Length" }); return;
  }
  if (declaredSize !== undefined && declaredSize > MAX_IMAGE_BYTES) {
    res.status(413).json({ error: "Image exceeds the 10 MiB upload limit" }); return;
  }
  if (req.get("content-encoding") && req.get("content-encoding") !== "identity") {
    res.status(415).json({ error: "Compressed uploads are not supported" }); return;
  }
  const parsed = parseImageUpload({ name, size: declaredSize ?? 1, contentType: rawContentType });
  if (!parsed) {
    res.status(400).json({ error: "Choose a PNG, JPEG, GIF, WebP, or AVIF image up to 10 MiB." });
    return;
  }
  try {
    const ownerId = await viewerId(req);
    if (!ownerId) { res.status(403).json({ error: "Invalid upload owner" }); return; }
    const uploaded = await objectStorageService.uploadManagedImage(req, parsed.contentType, declaredSize);
    try {
      await db.insert(mediaObjectsTable).values({
        objectPath: uploaded.objectPath, ownerId, visibility: "unbound",
      });
    } catch (error) {
      await objectStorageService.deleteObjectEntity(uploaded.objectPath);
      throw error;
    }
    res.status(201).json({
      objectPath: uploaded.objectPath,
      metadata: { name: parsed.name, size: uploaded.size, contentType: parsed.contentType },
    });
  } catch (error) {
    if (error instanceof UploadTooLargeError) {
      res.status(413).json({ error: "Image exceeds the 10 MiB upload limit" }); return;
    }
    if (error instanceof UploadSizeMismatchError) {
      res.status(400).json({ error: "Upload size did not match Content-Length" }); return;
    }
    if (error instanceof InvalidImageContentError) {
      res.status(415).json({ error: "Image bytes do not match the selected image type" }); return;
    }
    req.log.error({ err: error }, "Error storing image");
    if (res.destroyed || res.headersSent) return;
    res.status(500).json({ error: "Failed to store image" });
  } finally {
    completeCapacityWork(res);
  }
});

/**
 * GET /storage/public-objects/*
 *
 * Serve public assets from PUBLIC_OBJECT_SEARCH_PATHS.
 * App assets only. Physical private-directory overlap and private references
 * must never bypass content authorization through this route.
 */
router.get("/storage/public-objects/*filePath", async (req: Request, res: Response) => {
  try {
    const raw = req.params.filePath;
    const filePath = Array.isArray(raw) ? raw.join("/") : raw;
    if (!filePath || /[%\\?#]/.test(req.originalUrl.split("?")[0]) ||
        !/^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*$/.test(filePath) ||
        filePath.split("/").some(p => p === "." || p === "..")) {
      res.status(400).json({ error: "Noncanonical asset path" }); return;
    }
    const file = await objectStorageService.searchPublicObject(filePath);
    if (!file) {
      res.status(404).json({ error: "File not found" });
      return;
    }
    // Configuration overlap must never expose private storage via this alias.
    const physicalPath = `/${file.bucket.name}/${file.name}`;
    const privateDir = objectStorageService.getPrivateObjectDir().replace(/\/+$/, "");
    if (physicalPath === privateDir || physicalPath.startsWith(`${privateDir}/`)) {
      res.status(403).json({ error: "Private objects require their protected route" }); return;
    }
    const keys = [`/api/storage/public-objects/${filePath}`, `/storage/public-objects/${filePath}`,
      `https://storage.googleapis.com${physicalPath}`];
    const evidence = await mediaEvidence(keys);
    const viewer = await viewerId(req);
    const subscriptions = viewer === null ? new Set<number>() : await verifiedCreatorIds(viewer);
    for (const key of keys) {
      const e = evidence.get(key);
      if (e?.private && !mayReadMedia(e, viewer, subscriptions)) {
        res.status(403).json({ error: "Private asset access denied" }); return;
      }
    }
    const response = await objectStorageService.downloadObject(file);

    res.status(response.status);
    response.headers.forEach((value, key) => res.setHeader(key, value));
    res.setHeader("Cache-Control", "private, no-store");
    res.vary("Cookie");

    if (response.body) {
      const nodeStream = Readable.fromWeb(response.body as ReadableStream<Uint8Array>);
      await pipeline(nodeStream, res);
    } else {
      res.end();
    }
  } catch (error) {
    req.log.error({ err: error }, "Error serving public object");
    if (res.destroyed || res.headersSent) return;
    res.status(500).json({ error: "Failed to serve public object" });
  } finally {
    completeCapacityWork(res);
  }
});

/**
 * GET /storage/objects/*
 *
 * Serve object entities from PRIVATE_OBJECT_DIR.
 * Provenance and verified subscription authorization run before file lookup
 * and before creating a download stream.
 */
router.get("/storage/objects/*path", async (req: Request, res: Response) => {
  try {
    const raw = req.params.path;
    const wildcardPath = Array.isArray(raw) ? raw.join("/") : raw;
    const objectPath = `/objects/${wildcardPath}`;
    if (!canonicalObjectPath(objectPath) || /[%\\]/.test(req.originalUrl.split("?")[0])) {
      res.status(400).json({ error: "Noncanonical object path" }); return;
    }
    const viewer = await viewerId(req);
    const subscribed = viewer === null ? new Set<number>() : await verifiedCreatorIds(viewer);
    if (!mayReadMedia((await mediaEvidence([objectPath])).get(objectPath), viewer, subscribed)) {
      res.status(403).json({ error: "Object access denied" }); return;
    }
    const objectFile = await objectStorageService.getObjectEntityFile(objectPath);

    const response = await objectStorageService.downloadObject(objectFile, { managedImageOnly: true });

    res.status(response.status);
    response.headers.forEach((value, key) => res.setHeader(key, value));
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Content-Security-Policy", "sandbox; default-src 'none'");
    res.vary("Cookie");

    if (response.body) {
      await pipeline(Readable.fromWeb(response.body as ReadableStream<Uint8Array>), res);
    } else {
      res.end();
    }
  } catch (error) {
    if (error instanceof UnsupportedStoredImageError) {
      res.status(415).json({ error: "Unsupported stored image" });
      return;
    }
    if (error instanceof ObjectNotFoundError) {
      req.log.warn({ err: error }, "Object not found");
      res.status(404).json({ error: "Object not found" });
      return;
    }
    req.log.error({ err: error }, "Error serving object");
    if (res.destroyed || res.headersSent) return;
    res.status(500).json({ error: "Failed to serve object" });
  } finally {
    completeCapacityWork(res);
  }
});

export default router;
