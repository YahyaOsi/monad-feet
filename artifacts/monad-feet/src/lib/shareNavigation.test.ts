import { test } from "node:test";
import assert from "node:assert/strict";
import { appLoginPath, onboardingPath, postLoginPath, safeShareReturnPath, shareReturnWithIntent, withoutShareIntent } from "./shareNavigation";

test("only same-site public discovery, post and profile paths are accepted as return destinations", () => {
  assert.equal(appLoginPath("/post/123"), "/app?returnTo=%2Fpost%2F123");
  assert.equal(appLoginPath("//evil.example"), "/app");
  assert.equal(appLoginPath("/settings"), "/app");
  assert.equal(safeShareReturnPath("/post/123"), "/post/123");
  assert.equal(safeShareReturnPath("/creator_7/123?intent=subscribe"), "/creator_7/123?intent=subscribe");
  assert.equal(safeShareReturnPath("/creator_7/123?intent=reply&replyId=5"), "/creator_7/123?intent=reply&replyId=5");
  assert.equal(safeShareReturnPath("/profile/42?preview=true"), "/profile/42");
  assert.equal(safeShareReturnPath("//evil.example/post/1"), null);
  assert.equal(safeShareReturnPath("https://evil.example/post/1"), null);
  assert.equal(safeShareReturnPath("/settings"), null);
  assert.equal(safeShareReturnPath("/post/1/../settings"), null);
  assert.equal(safeShareReturnPath("/profile/creator_7"), "/profile/creator_7");
  assert.equal(safeShareReturnPath("/profile/settings"), null);
  assert.equal(appLoginPath("/mint"), "/app?returnTo=%2Fmint");
  assert.equal(safeShareReturnPath("/mint/"), "/mint");
  assert.equal(safeShareReturnPath("/mint?wallet=0xabc&returnTo=https://evil.example#x"), "/mint");
  assert.equal(safeShareReturnPath("/mint?intent=compose"), "/mint");
  assert.equal(safeShareReturnPath("/mint/extra"), null);
  assert.equal(safeShareReturnPath("//evil.example/mint"), null);
  assert.equal(safeShareReturnPath("https://evil.example/mint"), null);
});

test("preserve only the exact safe action and view; never forward data or arbitrary destinations", () => {
  assert.equal(shareReturnWithIntent("/feed", "?view=latest&campaign=secret", "compose"), "/feed?view=latest&intent=compose");
  assert.equal(shareReturnWithIntent("/post/45", "?wallet=private", "reply", 123), "/post/45?intent=reply&replyId=123");
  assert.equal(safeShareReturnPath("/post/45?intent=reply&replyId=0&returnTo=https://evil.example"), "/post/45");
  assert.equal(safeShareReturnPath("/profile/creator_7?intent=subscribe&send=true"), "/profile/creator_7?intent=subscribe");
  assert.equal(safeShareReturnPath("/feed?intent=subscribe&tx=abc"), "/feed");
  assert.equal(safeShareReturnPath("/profile/%2f%2fevil"), null);
  assert.equal(safeShareReturnPath("/profile/creator\\x"), null);
  assert.equal(withoutShareIntent("/feed", "?view=subscribed&intent=compose"), "/feed?view=subscribed");
});

test("onboarding preserves only a safe shared page and rejects external return URLs", () => {
  assert.equal(onboardingPath("/post/123"), "/onboarding?returnTo=%2Fpost%2F123");
  assert.equal(onboardingPath("https://evil.example"), "/onboarding");
  assert.equal(postLoginPath("?returnTo=%2Fprofile%2F7"), "/profile/7");
  assert.equal(postLoginPath("?returnTo=%2Fsettings"), null);
});