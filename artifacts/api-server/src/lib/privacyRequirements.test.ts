import test from "node:test";
import assert from "node:assert/strict";
import { privacyRequirements } from "./privacyRequirements";

test("plain counts, errors, and acknowledgements require no privacy database reads", () => {
  for (const body of [{ error: "Busy" }, { success: true }, { unreadCount: 12 }, { points: 40 }, [], null]) {
    assert.equal(privacyRequirements(body).needed, false);
  }
});
test("nested posts, notification references, private history and all URL fields remain protected", () => {
  const result = privacyRequirements({ rows: [
    { id: 4, authorId: 9 }, { id: 4, authorId: 9 },
    { resourceType: "post", resourceId: 8 },
    { nested: { avatarUrl: "/objects/uploads/private" } },
  ] });
  assert.deepEqual(result.postIds, [4, 8]);
  assert.equal(result.media, true);
  assert.deepEqual(result.mediaUrls, ["/objects/uploads/private"]);
  assert.equal(privacyRequirements({ source: "private", creatorId: 9 }).needed, true);
  assert.deepEqual(privacyRequirements({ postId: 4, id: 7, authorId: 9 }).postIds, []);
});

test("media and post evidence requests fail closed instead of growing without bound", () => {
  const media = privacyRequirements({ rows: Array.from({ length: 201 }, (_, i) => ({ imageUrl: `/objects/${i}/photo` })) });
  assert.equal(media.overflow, true);
  const posts = privacyRequirements({ rows: Array.from({ length: 501 }, (_, id) => ({ id, authorId: 1 })) });
  assert.equal(posts.overflow, true);
  const longUrl = privacyRequirements({ imageUrl: `https://example.invalid/${"x".repeat(4_097)}` });
  assert.equal(longUrl.overflow, true);
  assert.equal(longUrl.needed, true);
});
