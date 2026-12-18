import test from "node:test";
import assert from "node:assert/strict";
import { domainRedirect } from "./domainRedirect";
import { expectedOrigin, challengeUsable } from "../../../api-server/src/lib/walletAuthRules";

test("the approved cutover is on by default and can be disabled for rollback", () => {
  assert.equal(domainRedirect("monadfeet.social", "GET", "/mint"), "https://mofeet.app/mint#");
  assert.equal(domainRedirect("monadfeet.social", "GET", "/mint", false), null);
});
test("only exact old host redirects, with no loop or forwarded-host trust", () => {
  for (const host of ["mofeet.app", "monadfeet.social.evil.test", "localhost", undefined])
    assert.equal(domainRedirect(host, "GET", "/feed", true), null);
  for (const path of ["/", "/mint", "/feed", "/profile/1", "/profile/creator_7", "/post/1"])
    assert.equal(domainRedirect("monadfeet.social", "GET", path, true), `https://mofeet.app${path}#`);
  assert.equal(domainRedirect("MONADFEET.SOCIAL:443", "HEAD", "/docs", true), "https://mofeet.app/docs#");
});
test("safe action queries survive; tokens and inherited hash fragments never do", () => {
  assert.equal(domainRedirect("monadfeet.social", "GET", "/feed?view=latest&token=secret#token", true),
    "https://mofeet.app/feed?view=latest#");
  assert.equal(domainRedirect("monadfeet.social", "GET", "/post/42?intent=reply&replyId=7&code=secret&signature=secret", true),
    "https://mofeet.app/post/42?intent=reply&replyId=7#");
  assert.equal(domainRedirect("monadfeet.social", "GET", "/app?returnTo=%2Fmint&project-protection-bypass=secret", true),
    "https://mofeet.app/app?returnTo=%2Fmint#");
  assert.equal(domainRedirect("monadfeet.social", "GET", "/app?returnTo=https://evil.test&access_token=secret", true),
    "https://mofeet.app/app#");
});
test("no redirect replays credentials, bodies or malformed destinations", () => {
  for (const path of ["/api/auth/session", "/assets/main.js", "/oauth/callback?code=secret", "//evil.test", "/\\evil.test", "/%0d%0aevil"])
    assert.equal(domainRedirect("monadfeet.social", "GET", path, true), null);
  for (const method of ["POST", "PUT", "DELETE"])
    assert.equal(domainRedirect("monadfeet.social", method, "/feed", true), null);
});
test("new-host wallet challenges remain origin bound", () => {
  assert.equal(expectedOrigin({ headers: { host: "mofeet.app", origin: "https://mofeet.app" } }), "https://mofeet.app");
  assert.equal(expectedOrigin({ headers: { host: "mofeet.app", origin: "https://monadfeet.social" } }), null);
  assert.equal(challengeUsable({ walletAddress: "fixture", origin: "https://monadfeet.social", message: "fixture",
    consumedAt: null, expiresAt: new Date(Date.now() + 60000) }, "fixture", "https://mofeet.app", "fixture"), false);
});
