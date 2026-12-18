import assert from "node:assert/strict";
import { test } from "node:test";
import { communityFixture } from "./community-fixture.mjs";

function fixture() {
  const { state, handle } = communityFixture({ id: 90001, name: "Synthetic Member", username: "synthetic_member" });
  return { state, request: (path, method = "GET", body) =>
    handle(new URL(path, "http://localhost"), method, body === undefined ? undefined : JSON.stringify(body)) };
}

test("community fixture keeps the nested conversation intact on delete failure and promotes replies on success", () => {
  const { state, request } = fixture();
  const comments = "/api/posts/90010/comments";
  state.commentFailure = "DELETE";
  assert.equal(request("/api/comments/1", "DELETE").status, 503);
  assert.deepEqual(request(comments).body.map(c => c.parentCommentId), [null, 1, 1, 2]);
  state.commentFailure = null;
  assert.equal(request("/api/comments/1", "DELETE").status, 204);
  assert.deepEqual(request(comments).body.map(c => [c.id, c.parentCommentId]), [[2, null], [3, null], [4, 2]]);
  assert.equal(request("/api/comments/2", "DELETE").status, 403);
  assert.equal(request("/api/unlisted", "POST"), null);
});

test("community fixture models one claim per UTC day and two different badge outcomes", () => {
  const { state, request } = fixture();
  const bonus = "/api/rewards/daily";
  const before = request(bonus).body;
  assert.equal(before.claimed, false);
  assert.equal(request(bonus, "POST").body.claimed, true);
  request(bonus, "POST");
  assert.deepEqual(state.claims, ["2026-10-09"]);
  state.now = Date.parse(before.nextResetAt);
  const after = request(bonus).body;
  assert.equal(after.claimed, false);
  assert.notEqual(after.task.id, before.task.id);
  assert.equal(request(bonus, "POST").body.claimed, true);
  assert.deepEqual(state.claims, ["2026-10-09", "2026-10-10"]);
  assert.equal(request("/api/badges?userId=90001").body[0].badgeType, "early_beta");
  assert.deepEqual(request("/api/badges?userId=90002").body, []);
});
