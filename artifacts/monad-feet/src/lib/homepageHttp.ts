import type { IncomingMessage, ServerResponse } from "node:http";
import { buildHomepageMarkdown, prefersHomepageMarkdown } from "./homepageMarkdown.ts";
import { PUBLIC_CONTENT_SIGNAL } from "./discovery.ts";

export function isHomepageRequest(request: IncomingMessage, base: string): boolean {
  if (!["GET", "HEAD"].includes(request.method ?? "")) return false;
  const prefix = base.replace(/\/$/, "");
  const pathname = (request.url ?? "/").split(/[?#]/, 1)[0];
  return pathname === `${prefix}/` || Boolean(prefix && pathname === prefix);
}

/** Returns false for the HTML handler, true after sending Markdown. */
export function serveHomepageRequest(
  request: IncomingMessage, response: ServerResponse, base: string,
): boolean {
  if (!isHomepageRequest(request, base)) return false;

  // Both representations must vary, including the HTML fallthrough. Keep
  // existing Vary tokens (and Vary: *) rather than overwriting upstream policy.
  const existing = response.getHeader("Vary");
  const vary = (Array.isArray(existing) ? existing.join(",") : String(existing ?? ""))
    .split(",").map(value => value.trim()).filter(Boolean);
  if (!vary.some(value => value === "*" || value.toLowerCase() === "accept")) {
    response.setHeader("Vary", [...vary, "Accept"].join(", "));
  }
  response.setHeader("Content-Signal", PUBLIC_CONTENT_SIGNAL);
  if (!prefersHomepageMarkdown(request.headers.accept)) return false;

  const body = buildHomepageMarkdown();
  response.statusCode = 200;
  response.setHeader("Content-Type", "text/markdown; charset=utf-8");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Cache-Control", "public, max-age=300");
  response.setHeader("Content-Length", Buffer.byteLength(body));
  response.end(request.method === "HEAD" ? undefined : body);
  return true;
}
