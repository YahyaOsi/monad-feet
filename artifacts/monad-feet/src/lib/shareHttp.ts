import type { IncomingMessage, ServerResponse } from "node:http";
import { loadSharePage, matchShareRoute, renderShareHtml } from "./sharePages.ts";
import { renderShareCard } from "./shareCard.ts";

export async function serveShareRequest(
  req: IncomingMessage, res: ServerResponse,
  options: { base: string; apiOrigin: string; shell: (path: string) => Promise<string> },
): Promise<boolean> {
  if (!["GET", "HEAD"].includes(req.method ?? "") || !req.url?.startsWith("/")) return false;
  const url = new URL(req.url, "http://localhost");
  const base = options.base.replace(/\/$/, "");
  if (base && !url.pathname.startsWith(`${base}/`)) return false;
  const route = matchShareRoute(url.pathname.slice(base.length));
  if (!route) return false;
  if (!route.card && req.headers.accept && !/text\/html|application\/xhtml\+xml|\*\/\*/i.test(req.headers.accept)) return false;
  // Only anonymous projections enter even transient HTML/card generation.
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  const result = await loadSharePage(route, options.apiOrigin, url.search);
  res.statusCode = result.status;
  if (result.status === 302) {
    res.setHeader("Location", `${base}${result.path}`);
    res.end();
    return true;
  }
  if (result.status === 503) res.setHeader("Retry-After", "30");
  if (route.card) {
    if (result.status !== 200) { res.end(); return true; }
    res.setHeader("Content-Type", "image/png");
    res.end(req.method === "HEAD" ? undefined : await renderShareCard(result.preview, options.apiOrigin));
  } else {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.end(req.method === "HEAD" ? undefined : renderShareHtml(await options.shell(route.path), route, result));
  }
  return true;
}
