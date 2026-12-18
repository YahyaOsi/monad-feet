import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { test } from "node:test";
import { MAX_IMAGE_BYTES } from "./imageUploadPolicy.ts";
import { InvalidImageContentError, ObjectStorageService, UploadTooLargeError, objectStorageClient } from "./objectStorage.ts";

test("only a validated image reaches App Storage", {
  skip: process.env.RUN_OBJECT_STORAGE_TESTS !== "1",
}, async () => {
  assert.equal(process.env.NODE_ENV, "development", "only run the storage check from development");
  class FixtureStorage extends ObjectStorageService {
    fixture = `upload-tests/${randomUUID()}`;
    getPrivateObjectDir() { return `${super.getPrivateObjectDir().replace(/\/+$/, "")}/${this.fixture}`; }
  }
  const storage = new FixtureStorage();
  const [bucket, ...parts] = storage.getPrivateObjectDir().replace(/^\//, "").split("/");
  const list = () => objectStorageClient.bucket(bucket).getFiles({ prefix: `${parts.join("/")}/` });
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aNRsAAAAASUVORK5CYII=", "base64");
  try {
    await assert.rejects(
      storage.uploadManagedImage(Readable.from([png, Buffer.alloc(MAX_IMAGE_BYTES)]), "image/png"),
      UploadTooLargeError,
    );
    await assert.rejects(
      storage.uploadManagedImage(Readable.from([Buffer.from("<html>not an image</html>")]), "image/png"),
      InvalidImageContentError,
    );
    assert.equal((await list())[0].length, 0, "rejected bodies must leave no objects");

    const uploaded = await storage.uploadManagedImage(Readable.from([png]), "image/png", png.length);
    const file = await storage.getObjectEntityFile(uploaded.objectPath);
    const [[metadata], [bytes]] = await Promise.all([file.getMetadata(), file.download()]);
    assert.equal(Number(metadata.size), png.length);
    assert.equal(metadata.contentType, "image/png");
    assert.deepEqual(bytes, png);
  } finally {
    const [files] = await list();
    for (const file of files) await file.delete({ ignoreNotFound: true });
  }
});
