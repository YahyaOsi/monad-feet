import test from "node:test";
import assert from "node:assert/strict";
import { buildRobots, buildSitemap, PUBLIC_CONTENT_SIGNAL, publicDiscoveryPath, SITEMAP_PATHS } from "./discovery";
import { buildProjectIndex } from "./projectKnowledge";
import { renderSeoHead } from "./seoHtml";

test("sitemap includes the public feed but excludes member-only and invented routes", () => {
  const xml = buildSitemap();
  assert.equal(new Set(SITEMAP_PATHS).size, SITEMAP_PATHS.length);
  assert.match(xml, /<loc>https:\/\/mofeet.app\/feed<\/loc>/);
  assert.doesNotMatch(xml, /\/mint|\/messages|\/settings|\/app<|\/creator\/\[|lastmod/);
  for (const path of SITEMAP_PATHS) assert.ok(publicDiscoveryPath(path));
});

test("crawler policy permits search retrieval separately from dedicated training bots", () => {
  const robots = buildRobots();
  assert.match(robots, /User-agent: \*\nContent-Signal: search=yes, ai-input=yes, ai-train=no\nAllow: \//);
  assert.match(robots, /User-agent: GPTBot\nUser-agent: ClaudeBot\nUser-agent: Applebot-Extended\nDisallow: \//);
  assert.match(robots, /Sitemap: https:\/\/mofeet.app\/sitemap.xml/);
  assert.doesNotMatch(robots, /Crawl-delay|User-agent: Google-Extended|Disallow: \/api/);
  assert.equal(PUBLIC_CONTENT_SIGNAL, "search=yes, ai-input=yes, ai-train=no");
});

test("public content signals never classify private member routes as public", () => {
  for (const path of ["/", "/docs", "/feed", "/profile/creator_7", "/creator_7/42", "/llms.txt"]) {
    assert.equal(publicDiscoveryPath(path), true, path);
  }
  for (const path of ["/app", "/mint", "/settings", "/messages", "/api/users/me", "/profile/me", "/wallet"]) {
    assert.equal(publicDiscoveryPath(path), false, path);
    assert.match(renderSeoHead(path), /noindex, follow/);
  }
});

test("AI documentation distinguishes guest browsing from paid and member actions", () => {
  const guide = buildProjectIndex();
  assert.match(guide, /without connecting a wallet/);
  assert.match(guide, /never subscriber-only originals/);
  assert.match(guide, /MetaMask, Rabby Wallet, OKX Wallet and WalletConnect/);
  assert.match(guide, /\[Public feed\]\(https:\/\/mofeet.app\/feed\)/);
  const schema = JSON.parse(renderSeoHead("/").match(/application\/ld\+json">([\s\S]*?)<\/script>/)![1]);
  const app = schema["@graph"].find((entry: { "@type": string }) => entry["@type"] === "WebApplication");
  assert.equal(app.applicationCategory, "SocialNetworkingApplication");
  assert.match(app.browserRequirements, /Public browsing does not require a wallet/);
  assert.equal(app.offers, undefined, "do not misrepresent paid services as a zero-price offer");
});
