import test from "node:test";
import assert from "node:assert/strict";
import { postShareAssets, creatorPostPath } from "./postShare";

test("exclusive sharing copies only the public teaser, CTA and direct creator URL", () => {
  const assets = postShareAssets({ id: 42, authorId: 7, authorUsername: "creator_7", isPaid: true,
    publicationConfirmed: true, content: "PRIVATE ORIGINAL NEVER SHARE", teaserText: "A little preview" });
  assert.match(assets.copy, /A little preview/);
  assert.match(assets.copy, /Subscribe to unlock/);
  assert.match(assets.copy, /https:\/\/mofeet.app\/creator_7\/42/);
  assert.doesNotMatch(JSON.stringify(assets), /PRIVATE ORIGINAL/);
  const intent = new URL(assets.intentUrl);
  assert.equal(intent.origin, "https://x.com");
  assert.equal(intent.pathname, "/intent/tweet");
  assert.equal(intent.searchParams.get("url"), assets.url);
  assert.equal(intent.searchParams.get("text"), assets.text);
});

test("missing exclusive teaser never falls back to the paid caption", () => {
  const assets = postShareAssets({ id: 5, authorId: 7, isPaid: true, publicationConfirmed: true,
    content: "PRIVATE SECRET" });
  assert.doesNotMatch(assets.copy, /PRIVATE SECRET/);
  assert.match(assets.copy, /exclusive drop/);
});

test("public sharing is not misrepresented as locked", () => {
  const assets = postShareAssets({ id: 5, authorId: 7, authorUsername: "Creator_7", isPaid: false,
    publicationConfirmed: true, content: "Public news\nhttps://unwanted.example" });
  assert.match(assets.copy, /Public news/);
  assert.match(assets.copy, /Read it on MoFeet/);
  assert.doesNotMatch(assets.copy, /Subscribe|unwanted/);
  assert.equal(creatorPostPath(5, "api"), "/post/5");
  assert.equal(creatorPostPath(5, "../evil"), "/post/5");
});
