import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import test from "node:test";
import { parseTargetUrls, verifyDeployment } from "./verify-live-discovery.mjs";

const expectations = { origin: "https://mofeet.app", signal: "search=yes, ai-input=yes, ai-train=no" };
const markdown = "# MoFeet\n\n[Homepage](https://mofeet.app/)\n";
const staticMap = '<?xml version="1.0" encoding="UTF-8"?><urlset><url><loc>https://mofeet.app/</loc></url></urlset>';
const sitemapIndex = '<?xml version="1.0" encoding="UTF-8"?><sitemapindex><sitemap><loc>https://mofeet.app/sitemaps/profiles-1.xml</loc></sitemap><sitemap><loc>https://mofeet.app/sitemaps/posts-1.xml</loc></sitemap></sitemapindex>';

function createFixture({
  missingStagedSitemap = false,
  missingShareSignalPath,
  missingFeedSignalTarget,
  wrongCanonicalPath,
  duplicateCanonicalPath,
  profilePaths = ["/profile/creator_7"],
  postPaths = ["/post/42"],
} = {}) {
  const seenMethods = [];
  const seenRequests = [];
  const server = createServer((request, response) => {
    seenMethods.push(request.method);
    const path = new URL(request.url, "http://localhost").pathname;
    seenRequests.push({
      method: request.method,
      target: request.url,
      path,
      cookie: request.headers.cookie,
      authorization: request.headers.authorization,
    });
    const publicHeaders = path === missingShareSignalPath || request.url === missingFeedSignalTarget
      ? {} : { "Content-Signal": expectations.signal };
    const send = (status, type, body, extra = {}) => {
      response.writeHead(status, { "Content-Type": type, ...extra });
      response.end(request.method === "HEAD" ? undefined : body);
    };
    if (path === "/") {
      const isMarkdown = request.headers.accept === "text/markdown" ||
        request.headers.accept === "text/html;q=0.8,text/markdown;q=0.9";
      const body = isMarkdown ? markdown :
        '<!doctype html><html><head><link rel="canonical" href="https://mofeet.app/"></head><body>Home</body></html>';
      send(200, isMarkdown ? "text/markdown; charset=utf-8" : "text/html; charset=utf-8", body, {
        ...publicHeaders,
        Vary: "Accept",
        ...(isMarkdown ? {
          "Cache-Control": "public, max-age=300",
          "X-Content-Type-Options": "nosniff",
          "Content-Length": String(Buffer.byteLength(markdown)),
        } : {}),
      });
      return;
    }
    if (path === "/robots.txt") {
      send(200, "text/plain; charset=utf-8",
        `User-agent: *\nAllow: /\nUser-agent: GPTBot\nUser-agent: ClaudeBot\nUser-agent: Applebot-Extended\nDisallow: /\nSitemap: ${expectations.origin}/sitemap.xml\nSitemap: ${expectations.origin}/sitemaps/public.xml\n`,
        publicHeaders);
      return;
    }
    if (path === "/sitemap.xml") {
      send(200, "application/xml; charset=utf-8", staticMap, publicHeaders);
      return;
    }
    if (path === "/sitemaps/public.xml" && !missingStagedSitemap) {
      send(200, "application/xml; charset=utf-8", sitemapIndex, publicHeaders);
      return;
    }
    if (path === "/sitemaps/profiles-1.xml") {
      send(200, "application/xml; charset=utf-8",
        `<?xml version="1.0"?><urlset>${profilePaths.map(route =>
          `<url><loc>https://mofeet.app${route}</loc></url>`).join("")}</urlset>`, publicHeaders);
      return;
    }
    if (path === "/sitemaps/posts-1.xml") {
      send(200, "application/xml; charset=utf-8",
        `<?xml version="1.0"?><urlset>${postPaths.map(route =>
          `<url><loc>https://mofeet.app${route}</loc></url>`).join("")}</urlset>`, publicHeaders);
      return;
    }
    if (["/feed", ...profilePaths, ...postPaths].includes(path)) {
      const canonical = path === wrongCanonicalPath ? "https://mofeet.app/" : `https://mofeet.app${path}`;
      const secondCanonical = path === duplicateCanonicalPath ?
        '<link rel="canonical" href="https://mofeet.app/duplicate">' : "";
      send(200, "text/html; charset=utf-8",
        `<html><head><link rel="canonical" href="${canonical}">${secondCanonical}</head><body>Public preview</body></html>`,
        publicHeaders);
      return;
    }
    if (path === "/llms.txt" || path === "/llms-full.txt") {
      send(200, "text/plain; charset=utf-8", "MoFeet public guide", publicHeaders);
      return;
    }
    if (["/settings", "/messages", "/mint", "/app", "/wallet", "/private-feed", "/notifications"].includes(path)) {
      send(200, "text/html; charset=utf-8", '<html><head><meta name="robots" content="noindex, follow"></head></html>');
      return;
    }
    send(404, "text/plain", "");
  });
  return { server, seenMethods, seenRequests };
}

async function withFixture(options, run) {
  const fixture = createFixture(options);
  fixture.server.listen(0, "127.0.0.1");
  await once(fixture.server, "listening");
  try {
    const address = fixture.server.address();
    await run(new URL(`http://127.0.0.1:${address.port}/`), fixture);
  } finally {
    fixture.server.close();
    await once(fixture.server, "close");
  }
}

test("requires explicit verified HTTPS URLs and bounds local fixture targets", () => {
  assert.throws(() => parseTargetUrls([]), /explicitly verified/);
  assert.throws(() => parseTargetUrls(["https://example.test/"]), /Unknown argument/);
  assert.throws(() => parseTargetUrls(["--url", "http://example.test/"]), /only for localhost/);
  assert.throws(() => parseTargetUrls(["--url", "https://user:pass@example.test/"]), /credentials/);
  assert.throws(() => parseTargetUrls([
    "--url", "https://a.example/", "--url", "https://b.example/", "--url", "https://c.example/", "--url", "https://d.example/",
  ]), /no more than/);
  assert.equal(parseTargetUrls(["--url", "http://127.0.0.1:8080/"]).urls.length, 1);
});

test("checks staged public discovery, homepage variants, and private boundaries", async () => {
  await withFixture({}, async (url, fixture) => {
    const report = await verifyDeployment(url, expectations);
    assert.equal(report.canonical, expectations.origin, JSON.stringify(report.results, null, 2));
    assert.ok(report.results.length >= 15);
    assert.ok(report.results.every(result => result.ok), JSON.stringify(report.results, null, 2));
    assert.ok(fixture.seenMethods.length > 0);
    assert.ok(fixture.seenMethods.every(method => method === "GET" || method === "HEAD"));
    for (const target of ["/feed", "/feed?view=exclusive"]) {
      const routeRequests = fixture.seenRequests.filter(request => request.target === target);
      assert.deepEqual(routeRequests.map(request => request.method).sort(), ["GET", "HEAD"]);
      assert.ok(routeRequests.every(request => !request.cookie && !request.authorization),
        `${target} was not checked anonymously`);
    }
    assert.equal(fixture.seenRequests.some(request => request.target === "/feed?view=subscribed"), false,
      "member-only subscribed feed was requested");
    for (const path of ["/profile/creator_7", "/post/42"]) {
      const routeRequests = fixture.seenRequests.filter(request => request.path === path);
      assert.deepEqual(routeRequests.map(request => request.method).sort(),
        ["GET", "GET", "HEAD"]);
      assert.ok(routeRequests.every(request => !request.cookie && !request.authorization),
        `${path} was not checked anonymously`);
    }
    for (const path of ["/profile/creator_7", "/post/42"]) {
      assert.ok(report.results.find(result => result.label === `public share Content-Signal ${path}`)?.ok);
      assert.ok(report.results.find(result => result.label === `public share canonical URL ${path}`)?.ok);
    }
  });
});

test("reports missing Content-Signal separately for each public feed view", async () => {
  await withFixture({ missingFeedSignalTarget: "/feed?view=exclusive" }, async (url) => {
    const report = await verifyDeployment(url, expectations);
    assert.equal(report.results.find(result =>
      result.label === "guest feed latest public Content-Signal")?.ok, true);
    const exclusiveResult = report.results.find(result =>
      result.label === "guest feed exclusive public Content-Signal");
    assert.equal(exclusiveResult?.ok, false);
    assert.match(exclusiveResult.message, /Content-Signal does not match/);
  });
});

test("reports a missing public share signal on that route only", async () => {
  await withFixture({ missingShareSignalPath: "/post/42" }, async (url) => {
    const report = await verifyDeployment(url, expectations);
    assert.equal(report.results.find(result =>
      result.label === "public share Content-Signal /profile/creator_7")?.ok, true);
    const postResult = report.results.find(result =>
      result.label === "public share Content-Signal /post/42");
    assert.equal(postResult?.ok, false);
    assert.match(postResult.message, /Content-Signal does not match/);
    assert.equal(report.results.find(result =>
      result.label === "guest feed latest public Content-Signal")?.ok, true);
    assert.equal(report.results.find(result =>
      result.label === "guest feed exclusive public Content-Signal")?.ok, true);
  });
});

test("reports a public page canonical mismatch only for that page", async () => {
  await withFixture({ wrongCanonicalPath: "/post/42" }, async (url) => {
    const report = await verifyDeployment(url, expectations);
    const profileResult = report.results.find(result =>
      result.label === "public share canonical URL /profile/creator_7");
    const postResult = report.results.find(result =>
      result.label === "public share canonical URL /post/42");
    assert.equal(profileResult?.ok, true);
    assert.equal(postResult?.ok, false);
    assert.match(postResult.message, /must match this page's public path/);
  });
});

test("requires exactly one canonical on each sampled public page", async () => {
  await withFixture({ duplicateCanonicalPath: "/profile/creator_7" }, async (url) => {
    const report = await verifyDeployment(url, expectations);
    const profileResult = report.results.find(result =>
      result.label === "public share canonical URL /profile/creator_7");
    const postResult = report.results.find(result =>
      result.label === "public share canonical URL /post/42");
    assert.equal(profileResult?.ok, false);
    assert.match(profileResult.message, /must contain exactly one canonical link/);
    assert.equal(postResult?.ok, true);
  });
});

test("caps live public share checks at two profiles and two posts", async () => {
  const profilePaths = ["/profile/creator_7", "/profile/creator_8", "/profile/creator_9"];
  const postPaths = ["/post/42", "/post/43", "/post/44"];
  await withFixture({ profilePaths, postPaths }, async (url, fixture) => {
    const report = await verifyDeployment(url, expectations);
    const checkedSharePaths = report.results
      .filter(result => result.label.startsWith("public share canonical URL "))
      .map(result => result.label.replace("public share canonical URL ", ""));
    assert.equal(checkedSharePaths.length, 4);
    assert.equal(checkedSharePaths.filter(path => path.startsWith("/profile/")).length, 2);
    assert.equal(checkedSharePaths.filter(path => path.startsWith("/post/")).length, 2);
    assert.ok(fixture.seenRequests.filter(request =>
      request.path.startsWith("/profile/") || request.path.startsWith("/post/"))
      .every(request => request.method === "GET" || request.method === "HEAD"));
  });
});

test("reports a missing staged sitemap independently of a working static sitemap", async () => {
  await withFixture({ missingStagedSitemap: true }, async (url) => {
    const report = await verifyDeployment(url, expectations);
    const staticResult = report.results.find(result => result.label === "static sitemap availability and canonical URLs");
    const stagedResult = report.results.find(result => result.label === "staged public sitemap index availability");
    assert.equal(staticResult?.ok, true, JSON.stringify(report.results, null, 2));
    assert.equal(stagedResult?.ok, false);
    assert.match(stagedResult.message, /received 404/);
    assert.ok(report.results.find(result => result.label === "llms.txt public discovery guide")?.ok);
    assert.ok(report.results.find(result => result.label === "private-page indexing boundary \/settings")?.ok);
  });
});
