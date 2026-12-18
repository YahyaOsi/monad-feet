import { test } from "node:test";
import assert from "node:assert/strict";
import { canonicalUrl, isPublicPage, isPublicShare, normalizeSeoPath, PUBLIC_PAGE_PATHS, PUBLIC_SEO } from "./seo";
import { applySeoHead, escapeHtml, renderSeoHead } from "./seoHtml";
import { buildFullProjectGuide, buildProjectIndex } from "./projectKnowledge";
import { DOC_SECTIONS } from "../content/publicContent";
import { loadSharePage, matchShareRoute, renderShareHtml } from "./sharePages";
import { renderShareCard } from "./shareCard";
import { createServer } from "node:http";

test("only intended marketing and valid public-share paths are index candidates", () => {
  assert.deepEqual(PUBLIC_PAGE_PATHS.sort(), ["/", "/chog", "/creators", "/docs", "/roadmap"]);
  assert.equal(PUBLIC_PAGE_PATHS.some(path => String(path) === "/mint"), false);
  for (const path of ["/app", "/onboarding", "/private", "/settings", "/messages", "/wallet", "/no-such-page"]) {
    assert.equal(isPublicPage(path), false);
    assert.match(renderSeoHead(path), /noindex, follow/);
  }
  assert.equal(isPublicShare("/profile/42"), true);
  assert.equal(isPublicShare("/profile/creator_7"), true);
  assert.equal(isPublicShare("/feed"), true);
  assert.equal(isPublicShare("/post/7"), true);
  for (const path of ["/post/0", "/post/2147483648", "/post/001", "/post/-1", "/profile/me", "/profile/4.2", "//evil.example"]) {
    assert.equal(isPublicShare(path), false);
  }
});

test("crawler HTML and PNG are anonymous and include only permitted preview content", async () => {
  const shell = '<head><!-- seo:start -->old<!-- seo:end --></head><div id="root"></div>';
  const observed: string[] = [];
  const profile = { id: 7, name: '<script>$& Creator</script>', username: "creator_7", canonicalHandle: "creator_7",
    avatarUrl: "/api/storage/objects/uploads/public-avatar", activeSubscriberCount: 3,
    subscriptionPrice: 12.5, subscriptionDescription: "Public benefits" };
  const post = { id: 42, authorId: 7, publicationConfirmed: true, isPaid: true, authorName: profile.name,
    authorAvatarUrl: profile.avatarUrl, authorUsername: "creator_7", teaserText: "Approved teaser",
    teaserImageUrl: "/api/storage/objects/uploads/public-teaser",
    content: "SECRET_TEXT", imageUrl: "/api/storage/objects/uploads/private-original" };
  const image = await renderShareCard({ title: "Fixture", description: "Fixture", label: "MoFeet",
    name: "Public", handle: "", avatar: null, illustration: null }, "http://127.0.0.1:1");
  const server = createServer((request, response) => {
    assert.equal(request.headers.cookie, undefined);
    assert.equal(request.headers["x-wallet-address"], undefined);
    const url = request.url ?? "";
    observed.push(url);
    if (url === profile.avatarUrl || url === post.teaserImageUrl) {
      response.writeHead(200, { "Content-Type": "image/png", "Content-Length": image.length });
      response.end(image);
    } else if (url.startsWith("/api/public/profiles/")) response.end(JSON.stringify(profile));
    else if (url === "/api/posts/42") response.end(JSON.stringify(post));
    else if (url.startsWith("/api/posts?")) response.end(JSON.stringify({ posts: [post] }));
    else { response.statusCode = 404; response.end(); }
  });
  server.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  try {
    const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    const defaultFeed = await loadSharePage(matchShareRoute("/feed")!, origin);
    assert.equal(defaultFeed.status, 200);
    if (defaultFeed.status !== 200) assert.fail("Default feed preview unavailable");
    assert.equal(defaultFeed.preview.label, "Latest posts");
    assert.ok(observed.includes("/api/posts?limit=6"), "default feed preview uses latest posts");
    const exclusiveFeed = await loadSharePage(matchShareRoute("/feed")!, origin, "?view=exclusive");
    assert.equal(exclusiveFeed.status, 200);
    if (exclusiveFeed.status !== 200) assert.fail("Exclusive feed preview unavailable");
    assert.equal(exclusiveFeed.preview.label, "Exclusive Drops");
    const subscribedFeed = await loadSharePage(matchShareRoute("/feed")!, origin, "?view=subscribed");
    assert.equal(subscribedFeed.status, 200);
    if (subscribedFeed.status !== 200) assert.fail("Subscribed feed preview unavailable");
    assert.equal(subscribedFeed.preview.label, "Subscribed");
    const legacy = await loadSharePage(matchShareRoute("/profile/7")!, origin, "?intent=subscribe&next=https://evil.example");
    assert.deepEqual(legacy, { status: 302, path: "/profile/creator_7?intent=subscribe" });
    for (const path of ["/profile/creator_7", "/post/42", "/creator_7/42"]) {
      const route = matchShareRoute(path)!;
      const result = await loadSharePage(route, origin);
      assert.equal(result.status, 200);
      if (result.status !== 200) assert.fail("Preview unavailable");
      const html = renderShareHtml(shell, route, result);
      assert.match(html, /summary_large_image/);
      assert.match(html, /Approved teaser/);
      assert.match(html, /&lt;script&gt;\$&amp; Creator/);
      assert.doesNotMatch(html, /SECRET_TEXT|private-original|<script>\$& Creator/);
      assert.ok(html.includes(`<link rel="canonical" href="${canonicalUrl(path)}" />`),
        `${path} must use its own public path as the canonical URL`);
      if (path === "/creator_7/42") {
        assert.equal(result.preview.price, "12.5 MON / month");
        assert.match(html, /https:\/\/mofeet.app\/share-card\/post\/42.png/);
        assert.match(html, /https:\/\/mofeet.app\/creator_7\/42/);
      }
      if (path.startsWith("/profile/")) assert.match(html, /3 active subscribers/);
      const png = await renderShareCard(result.preview, origin);
      assert.equal(png.subarray(1, 4).toString(), "PNG");
      assert.equal(png.readUInt32BE(16), 1200);
      assert.equal(png.readUInt32BE(20), 630);
    }
    assert.ok(observed.includes(profile.avatarUrl));
    assert.ok(observed.includes(post.teaserImageUrl));
    assert.ok(!observed.some(path => /private-original|\/comments$/.test(path)));
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
});

test("public heads have unique titles, canonical URLs, valid schemas and real image metadata", () => {
  const titles = new Set<string>();
  for (const path of PUBLIC_PAGE_PATHS) {
    const head = renderSeoHead(path);
    titles.add(PUBLIC_SEO[path].title);
    assert.equal((head.match(/<title>/g) || []).length, 1);
    assert.match(head, /index, follow, max-image-preview:large/);
    assert.ok(head.includes(`rel="canonical" href="${canonicalUrl(path)}"`));
    assert.match(head, /social-card\.png/);
    const json = head.match(/application\/ld\+json">([\s\S]*?)<\/script>/)![1];
    const schema = JSON.parse(json);
    assert.ok(schema["@graph"].some((entry: { "@type": string }) => entry["@type"] === "WebSite"));
    assert.ok(schema["@graph"].some((entry: { "@type": string }) => entry["@type"] === "WebPage"));
  }
  assert.equal(titles.size, PUBLIC_PAGE_PATHS.length);
});

test("canonicals strip tracking data and never accept an external navigation origin", () => {
  assert.equal(normalizeSeoPath("/creators/?utm_source=test#start"), "/creators");
  assert.equal(canonicalUrl("/docs?x=1#token"), "https://mofeet.app/docs");
  assert.equal(canonicalUrl("//evil.example"), "https://mofeet.app/");
  assert.equal(canonicalUrl("https://evil.example"), "https://mofeet.app/");
});

test("managed SEO updates fail explicitly when markers are missing and escape HTML", () => {
  assert.throws(() => applySeoHead("<html></html>", "/"), /markers/);
  const shell = "<head><!-- seo:start -->old<!-- seo:end --></head>";
  const html = applySeoHead(shell, "/app");
  assert.match(html, /noindex, follow/);
  assert.equal(escapeHtml('<script>"&'), "&lt;script&gt;&quot;&amp;");
  assert.doesNotMatch(renderSeoHead("/shared", { indexable: true, canonical: false }), /rel="canonical"/);
});

test("AI-readable project sources state current mainnet, creator and admission facts explicitly", () => {
  for (const body of [buildProjectIndex(), buildFullProjectGuide()]) {
    assert.match(body, /live on Monad Mainnet, chain ID 143/);
    assert.match(body, /No testnet faucet is required/);
    assert.match(body, /creator from day one/);
    assert.match(body, /CHOG Genesis NFT holders can join without an invite/);
    assert.match(body, /https:\/\/x\.com\/mofeetapp/);
    assert.match(body, /MoFeet NFT minting is coming soon/);
    assert.match(body, /Points are not MON/);
    assert.doesNotMatch(body, /<div id="root"/);
  }
});

test("complete machine-readable guide includes every visible public documentation section", () => {
  const body = buildFullProjectGuide();
  for (const section of DOC_SECTIONS) {
    assert.ok(body.includes(`## ${section.title}`));
    for (const paragraph of section.paras) assert.ok(body.includes(paragraph));
    for (const item of section.items ?? []) assert.ok(body.includes(item.d));
  }
});

test("mainnet app schema and documentation FAQ reflect visible content", () => {
  assert.match(renderSeoHead("/"), /WebApplication/);
  const head = renderSeoHead("/docs");
  const schema = JSON.parse(head.match(/application\/ld\+json">([\s\S]*?)<\/script>/)![1]);
  const faq = schema["@graph"].find((item: { "@type": string }) => item["@type"] === "FAQPage");
  assert.equal(faq.mainEntity.length, DOC_SECTIONS.find(section => section.id === "faq")!.items!.length);
  assert.match(faq.mainEntity[0].acceptedAnswer.text, /Monad Mainnet/);
});
