import { SITE_ORIGIN } from "./seo.ts";
import { safeShareReturnPath } from "./shareNavigation.ts";

// Owner approved after checking the new host. Set false and republish to roll back.
export const DOMAIN_CUTOVER_APPROVED = true;

export function domainRedirect(
  host: string | undefined, method: string, rawUrl: string, enabled = DOMAIN_CUTOVER_APPROVED,
): string | null {
  if (!enabled || !host || !/^monadfeet\.social(?::443)?$/i.test(host) ||
      !["GET", "HEAD"].includes(method)) return null;
  if (!rawUrl.startsWith("/") || rawUrl.startsWith("//") || rawUrl.length > 4096 ||
      /[\\\u0000-\u001f\u007f]|%(?:0[0-9a-f]|1[0-9a-f]|5c|7f)/i.test(rawUrl)) return null;
  const url = new URL(rawUrl, SITE_ORIGIN);
  if (url.origin !== SITE_ORIGIN) return null;
  // API traffic, signed callbacks and existing asset loads stay on their host.
  // Never forward request bodies or session/authentication credentials.
  if (/^\/(?:api|assets|auth|oauth|callback)(?:\/|$)/i.test(url.pathname)) return null;
  const safe = safeShareReturnPath(`${url.pathname}${url.search}`);
  const query = new URLSearchParams(safe?.split("?")[1]);
  if (url.pathname === "/app" || url.pathname === "/onboarding") {
    const returnTo = safeShareReturnPath(url.searchParams.get("returnTo"));
    if (returnTo) query.set("returnTo", returnTo);
  }
  url.search = query.toString();
  // An explicit empty fragment prevents browsers inheriting a source hash token.
  url.hash = "";
  return `${url.href}#`;
}
