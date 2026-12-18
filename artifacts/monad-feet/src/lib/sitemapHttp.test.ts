import test from "node:test";
import assert from "node:assert/strict";
import { createSitemapHandler, renderSitemapPage } from "./sitemapHttp";
import { buildRobots, sitemapRoute } from "./discovery";

test("dynamic discovery uses bounded canonical pages, separate from the marketing sitemap", () => {
  assert.match(buildRobots(), /Sitemap: https:\/\/mofeet.app\/sitemaps\/public.xml/);
  for (const path of ["/sitemaps/posts-0.xml", "/sitemaps/posts-101.xml", "/sitemaps/posts-01.xml"]) {
    assert.equal(sitemapRoute(path), null);
  }
  const xml = renderSitemapPage({ kind: "index", page: 1 }, { pages: { profiles: 2, posts: 1 } });
  assert.equal((xml.match(/<sitemap>/g) ?? []).length, 3);
  assert.match(xml, /profiles-2.xml/);
  assert.doesNotMatch(xml, /lastmod/);
  assert.throws(() => renderSitemapPage({ kind: "index", page: 1 }, { pages: { profiles: 101, posts: 0 } }));
});

test("XML emits only canonical paths and real dates, never arbitrary projection fields", () => {
  const route = { kind: "posts" as const, page: 1 };
  const xml = renderSitemapPage(route, { entries: [
    { path: "/post/7", lastmod: "2026-10-01T01:02:03Z", walletAddress: "SECRET", imageUrl: "PRIVATE" },
    { path: "/post/8" },
  ] });
  assert.match(xml, /<lastmod>2026-10-01T01:02:03.000Z<\/lastmod>/);
  assert.equal((xml.match(/lastmod>/g) ?? []).length, 2);
  assert.doesNotMatch(xml, /SECRET|PRIVATE|wallet|image/);
  for (const path of ["/creator/7", "/post/007", "/post/7?secret=1", "/post/7&amp;x", "https://evil.invalid/post/7",
    "/post/2147483648", "/profile/tester", "/share-card/post/7.png"]) {
    assert.throws(() => renderSitemapPage(route, { entries: [{ path }] }), path);
  }
  assert.throws(() => renderSitemapPage(route, { entries: Array(501).fill({ path: "/post/7" }) }));
  assert.throws(() => renderSitemapPage(route, { entries: [{ path: "/post/7", lastmod: "today" }] }));
  assert.throws(() => renderSitemapPage(route, { entries: [{ path: "/post/7" }, { path: "/post/7" }] }));
  for (const path of ["/profile/me", "/profile/ABC", "/profile/0x" + "a".repeat(40)]) {
    assert.throws(() => renderSitemapPage({ kind: "profiles", page: 1 }, { entries: [{ path }] }));
  }
});

function request(handler: ReturnType<typeof createSitemapHandler>, path: string, method = "GET") {
  const headers = new Map<string, string>();
  const res = { statusCode: 200, body: undefined as string | undefined,
    setHeader: (key: string, value: string) => headers.set(key, value),
    end(body?: string) { this.body = body; },
  };
  const req = { url: path, method, headers: { cookie: "OWNER_SECRET", authorization: "SECRET", host: "evil.invalid" } };
  return handler(req as Parameters<typeof handler>[0], res as unknown as Parameters<typeof handler>[1],
    { base: "/", apiOrigin: "http://configured.invalid" }).then(handled => ({ ...res, headers, handled }));
}

test("anonymous bounded cache coalesces requests, expires, evicts, and fails closed", async t => {
  let calls = 0, now = 1_000, fail = false, oversized = false;
  const opts: RequestInit[] = [];
  t.mock.method(Date, "now", () => now);
  t.mock.method(globalThis, "fetch", async (url: URL, options: RequestInit) => {
    calls++; opts.push(options);
    assert.equal(url.origin, "http://configured.invalid");
    if (fail) return new Response("", { status: 500 });
    return new Response(oversized ? "x".repeat(128_001) : JSON.stringify({ entries: [{ path: "/post/7" }] }));
  });
  const handler = createSitemapHandler();
  const results = await Promise.all([request(handler, "/sitemaps/posts-1.xml"), request(handler, "/sitemaps/posts-1.xml")]);
  assert.equal(calls, 1);
  assert.equal(results[0].body, results[1].body);
  assert.equal(results[0].headers.get("Cache-Control"), "no-store");
  assert.equal(opts[0].credentials, "omit");
  assert.equal(opts[0].redirect, "error");
  assert.deepEqual(opts[0].headers, { accept: "application/json" });
  assert.equal((await request(handler, "/sitemaps/posts-1.xml", "HEAD")).body, undefined);
  assert.equal(calls, 1);
  assert.equal((await request(handler, "/sitemaps/posts-1.xml?wallet=secret")).statusCode, 404);
  assert.equal((await request(handler, "/sitemaps/posts-101.xml")).statusCode, 404);
  for (let i = 2; i <= 33; i++) await request(handler, `/sitemaps/posts-${i}.xml`);
  await request(handler, "/sitemaps/posts-1.xml");
  assert.equal(calls, 34, "oldest of 32 cached pages was evicted");
  now += 60_001; fail = true;
  const failed = await request(handler, "/sitemaps/posts-1.xml");
  assert.equal(failed.statusCode, 503);
  assert.equal(failed.body, undefined, "expired XML must not be returned");
  fail = false; oversized = true;
  assert.equal((await request(handler, "/sitemaps/posts-1.xml")).statusCode, 503);
  oversized = false;
  assert.equal((await request(handler, "/sitemaps/posts-1.xml")).statusCode, 200);
});

test("at most four distinct upstream misses can run concurrently", async t => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls++; await gate;
    return new Response(JSON.stringify({ entries: [] }));
  });
  const handler = createSitemapHandler();
  const pending = [1, 2, 3, 4].map(i => request(handler, `/sitemaps/posts-${i}.xml`));
  assert.equal((await request(handler, "/sitemaps/posts-5.xml")).statusCode, 503);
  assert.equal(calls, 4);
  release();
  assert.ok((await Promise.all(pending)).every(r => r.statusCode === 200));
});
