import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { test } from "node:test";
import { MAX_IMAGE_BYTES, parseImageUpload } from "./imageUploadPolicy.ts";
import { InvalidImageContentError, ObjectStorageService, UnsupportedStoredImageError, UploadTooLargeError } from "./objectStorage.ts";

test("image upload metadata accepts allowed types and byte limits only", () => {
  const valid = { name: "image.png", size: MAX_IMAGE_BYTES, contentType: "image/png" };
  assert.deepEqual(parseImageUpload({ ...valid, ownerId: 99 }), valid);
  for (const fields of [
    { size: 0 }, { size: MAX_IMAGE_BYTES + 1 }, { size: 1.5 }, { size: "1" },
    { contentType: "image/svg+xml" }, { contentType: "text/html" },
    { name: " " }, { name: "a\nb" }, { name: "a".repeat(256) },
  ]) {
    assert.equal(parseImageUpload({ ...valid, ...fields }), null);
  }
});

test("oversized and mislabeled bodies are rejected before contacting storage", async () => {
  const storage = new ObjectStorageService();
  await assert.rejects(storage.uploadManagedImage(Readable.from([Buffer.alloc(MAX_IMAGE_BYTES + 1)]), "image/png"), UploadTooLargeError);
  await assert.rejects(storage.uploadManagedImage(Readable.from([Buffer.from("<html>")]), "image/png"), InvalidImageContentError);
});

test("managed downloads only stream the checked generation of an allowed image", async () => {
  const storage = new ObjectStorageService();
  const options = { managedImageOnly: true };
  const valid = { size: "3", contentType: "image/gif", generation: "789" };
  for (const fields of [
    { size: String(MAX_IMAGE_BYTES + 1) }, { contentType: "text/html" },
    { contentType: "image/svg+xml" }, { generation: undefined }, { contentEncoding: "gzip" },
  ]) {
    const file = { getMetadata: async () => [{ ...valid, ...fields }] };
    await assert.rejects(storage.downloadObject(file, options), UnsupportedStoredImageError);
  }
  const file = {
    name: "fixture.gif",
    getMetadata: async () => [valid],
    bucket: {
      file(name, version) {
        assert.equal(name, "fixture.gif");
        assert.deepEqual(version, { generation: 789 });
        return {
          createReadStream(settings) {
            assert.deepEqual(settings, { decompress: false });
            return Readable.from([Buffer.from("GIF")]);
          },
        };
      },
    },
  };
  const response = await storage.downloadObject(file, options);
  assert.equal(response.headers.get("content-type"), "image/gif");
  assert.equal(response.headers.get("content-length"), "3");
  assert.equal(await response.text(), "GIF");
});
