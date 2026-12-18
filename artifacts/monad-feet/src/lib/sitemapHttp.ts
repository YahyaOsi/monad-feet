import type { IncomingMessage, ServerResponse } from "node:http";
import { publicProfileHandle, publicProfileId } from "../../../../lib/db/src/publicProfilePath.ts";
import { SITE_ORIGIN } from "./seo.ts";
import { sitemapRoute, SITEMAP_MAX_PAGES, SITEMAP_PAGE_SIZE, PUBLIC_CONTENT_SIGNAL } from "./discovery.ts";

const TTL = 60_000;
const CACHE_LIMIT = 32;
const MAX_PENDING = 4;
const XML = '<?xml version="1.0" encoding="UTF-8"?>\n';
type Route = NonNullable<ReturnType<typeof sitemapRoute>>;

// A dedicated allowlist rejects aliases, metadata and arbitrary URLs even if
// an upstream response accidentally grows owner-only fields.
export function renderSitemapPage(route: Route, data: unknown): string {
  if (!data || typeof data !== "object") throw new Error("Invalid sitemap response");
  const payload = data as { pages?: Record<string, number>; entries?: { path: string; lastmod?: string }[] };
  if (route.kind === "index") {
    const links = ["profiles", "posts"].flatMap(kind => {
      const count = payload.pages?.[kind];
      if (!Number.isInteger(count) || count! < 0 || count! > SITEMAP_MAX_PAGES) throw new Error("Invalid sitemap count");
      return Array.from({ length: count! }, (_, i) =>
        `<sitemap><loc>${SITE_ORIGIN}/sitemaps/${kind}-${i + 1}.xml</loc></sitemap>`);
    });
    return `${XML}<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${links.join("\n")}\n</sitemapindex>\n`;
  }
  if (!Array.isArray(payload.entries) || payload.entries.length > SITEMAP_PAGE_SIZE) throw new Error("Invalid sitemap entries");
  const seen = new Set<string>();
  const entries = payload.entries.map(entry => {
    if (!entry || typeof entry.path !== "string") throw new Error("Invalid sitemap entry");
    const slug = entry.path.slice(route.kind === "profiles" ? 9 : 6);
    const valid = route.kind === "profiles" ? entry.path.startsWith("/profile/") &&
      (publicProfileHandle(slug) === slug || (publicProfileId(slug) !== null && String(Number(slug)) === slug)) :
      entry.path.startsWith("/post/") && publicProfileId(slug) !== null && String(Number(slug)) === slug;
    if (!valid || seen.has(entry.path)) throw new Error("Noncanonical sitemap URL");
    seen.add(entry.path);
    let lastmod = "";
    if (entry.lastmod !== undefined) {
      if (typeof entry.lastmod !== "string" || !/^\d{4}-\d\d-\d\dT/.test(entry.lastmod) ||
          !Number.isFinite(Date.parse(entry.lastmod))) throw new Error("Invalid sitemap timestamp");
      lastmod = `<lastmod>${new Date(entry.lastmod).toISOString()}</lastmod>`;
    }
    return `<url><loc>${SITE_ORIGIN}${entry.path}</loc>${lastmod}</url>`;
  });
  return `${XML}<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join("\n")}\n</urlset>\n`;
}

// Per-process, finite cache; coalesce identical requests and refuse excess
// concurrent misses. Never serve expired URLs on failure.
export function createSitemapHandler() {
  const cache = new Map<string, { xml: string; expires: number }>();
  const pending = new Map<string, Promise<string>>();
  return async (req: IncomingMessage, res: ServerResponse, options: { base: string; apiOrigin: string }) => {
    if (!["GET", "HEAD"].includes(req.method ?? "") || !req.url?.startsWith("/")) return false;
    const url = new URL(req.url, "http://localhost");
    const base = options.base.replace(/\/$/, "");
    if (base && !url.pathname.startsWith(`${base}/`)) return false;
    const path = url.pathname.slice(base.length);
    if (!path.startsWith("/sitemaps/")) return false;
    const route = sitemapRoute(path);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Signal", PUBLIC_CONTENT_SIGNAL);
    res.setHeader("Cache-Control", "no-store");
    if (!route || url.search) { res.statusCode = 404; res.end(); return true; }
    // Origin is server configuration, not the request Host header.
    const key = `${options.apiOrigin}:${path}`;
    try {
      let hit = cache.get(key);
      if (hit && hit.expires <= Date.now()) { cache.delete(key); hit = undefined; }
      let xml = hit?.xml;
      if (!xml) {
        let task = pending.get(key);
        if (!task) {
          if (pending.size >= MAX_PENDING) throw new Error("Sitemap busy");
          task = (async () => {
            const response = await fetch(new URL(`/api/public/sitemap?kind=${route.kind}&page=${route.page}`, options.apiOrigin), {
              credentials: "omit", redirect: "error", cache: "no-store",
              headers: { accept: "application/json" }, signal: AbortSignal.timeout(4_000),
            });
            if (!response.ok) throw new Error("Sitemap unavailable");
            // Bound the response body as well as the number of URLs.
            const reader = response.body?.getReader();
            if (!reader) throw new Error("Missing sitemap body");
            let text = "", bytes = 0;
            const decoder = new TextDecoder();
            try {
              for (;;) {
                const { done, value } = await reader.read();
                if (done) break;
                bytes += value.byteLength;
                if (bytes > 128_000) throw new Error("Sitemap too large");
                text += decoder.decode(value, { stream: true });
              }
              text += decoder.decode();
            } finally { await reader.cancel(); }
            const result = renderSitemapPage(route, JSON.parse(text));
            if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!);
            cache.set(key, { xml: result, expires: Date.now() + TTL });
            return result;
          })().finally(() => pending.delete(key));
          pending.set(key, task);
        }
        xml = await task;
      }
      res.setHeader("Content-Type", "application/xml; charset=utf-8");
      // No shared/CDN caching beyond our bounded, session-free process cache.
      res.end(req.method === "HEAD" ? undefined : xml);
    } catch {
      res.statusCode = 503;
      res.setHeader("Retry-After", "60");
      res.end();
    }
    return true;
  };
}
