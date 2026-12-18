import { isPublicShare } from "./seo.ts";

export type ShareIntent = "compose" | "comment" | "reply" | "subscribe";

function validIntent(path: string, intent: string | null, replyId: string | null) {
  const post = path.startsWith("/post/") || (isPublicShare(path) && /^\/[^/]+\/[1-9]\d*$/.test(path) &&
    !path.startsWith("/profile/"));
  if (intent === "compose" && path === "/feed") return { intent };
  if (intent === "subscribe" && (post || path.startsWith("/profile/"))) return { intent };
  if (intent === "comment" && post) return { intent };
  if (intent === "reply" && post && replyId && /^[1-9]\d{0,9}$/.test(replyId) &&
      Number(replyId) <= 2_147_483_647) return { intent, replyId };
  return null;
}

export function safeShareReturnPath(value: string | null | undefined): string | null {
  if (!value || value.length > 400 || /[\\\u0000-\u001f]/.test(value)) return null;
  const [rawPath, search] = value.split("#", 1)[0].split("?", 2);
  const path = rawPath.replace(/\/+$/, "");
  if (path === "/mint") return "/mint";
  if (!isPublicShare(path)) return null;
  const incoming = new URLSearchParams(search);
  const allowed = new URLSearchParams();
  const view = incoming.get("view");
  if (path === "/feed" && (view === "latest" || view === "subscribed")) allowed.set("view", view);
  const pending = validIntent(path, incoming.get("intent"), incoming.get("replyId"));
  if (pending) {
    allowed.set("intent", pending.intent);
    if (pending.replyId) allowed.set("replyId", pending.replyId);
  }
  return `${path}${allowed.size ? `?${allowed}` : ""}`;
}

export function shareReturnWithIntent(path: string, search: string, intent?: ShareIntent, replyId?: number) {
  const params = new URLSearchParams(search);
  if (intent) params.set("intent", intent);
  if (replyId) params.set("replyId", String(replyId));
  return safeShareReturnPath(`${path}?${params}`);
}

export function readShareIntent(path: string, search: string) {
  const params = new URLSearchParams(search);
  return validIntent(path.replace(/\/+$/, ""), params.get("intent"), params.get("replyId"));
}

export function withoutShareIntent(path: string, search: string) {
  const params = new URLSearchParams(search);
  params.delete("intent"); params.delete("replyId");
  return safeShareReturnPath(`${path}?${params}`) ?? path;
}

export function onboardingPath(returnTo: string | null | undefined): string {
  const safePath = safeShareReturnPath(returnTo);
  return safePath
    ? `/onboarding?returnTo=${encodeURIComponent(safePath)}`
    : "/onboarding";
}

export function appLoginPath(returnTo: string | null | undefined): string {
  const safePath = safeShareReturnPath(returnTo);
  return safePath ? `/app?returnTo=${encodeURIComponent(safePath)}` : "/app";
}

export function postLoginPath(search: string): string | null {
  const params = new URLSearchParams(search);
  return safeShareReturnPath(params.get("returnTo"));
}