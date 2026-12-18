export function publicProfileId(value: string): number | null {
  if (!/^\d{1,10}$/.test(value)) return null;
  const id = Number(value);
  return id > 0 && id <= 2_147_483_647 ? id : null;
}

const reserved = new Set([
  "admin", "api", "app", "auth", "badges", "chog", "creators", "daily", "discover", "docs",
  "feed", "help", "leaderboard", "login", "logout", "me", "messages", "new", "notifications",
  "onboarding", "post", "private", "profile", "roadmap", "search", "settings", "signup",
  "storage", "subscriptions", "support", "trending", "users", "wallet",
]);

export function publicProfileHandle(value: string): string | null {
  const handle = value.toLowerCase();
  return /^[a-z0-9_]{3,32}$/.test(handle) && !/^\d+$/.test(handle) && !reserved.has(handle)
    ? handle : null;
}

export function publicProfilePath(id: number, username?: string | null): string {
  return `/profile/${publicProfileHandle(username ?? "") ?? id}`;
}
