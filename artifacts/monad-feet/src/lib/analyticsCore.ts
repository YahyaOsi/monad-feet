export type AnalyticsConsent = "accepted" | "declined" | null;
export type ProductEvent =
  | "signup_completed"
  | "activation"
  | "core_action"
  | "feature_engaged"
  | "session_started"
  | "subscription_started"
  | "public_post_created"
  | "exclusive_post_created"
  | "wallet_connected"
  | "subscription_verified"
  | "checkin_completed"
  | "mint_checklist_completed";
export type AnalyticsValue = string | number | boolean;
export type AnalyticsProperties = Record<string, AnalyticsValue>;
export const ANALYTICS_CONSENT_KEY = "mf_analytics_consent_v2";
export const ANALYTICS_ID_KEY = "mf_analytics_browser_id";
export const ANALYTICS_USER_KEY = "mf_analytics_identified_user";
export const ANALYTICS_SESSION_START_KEY = "mf_analytics_session_started";

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;
type Config = { projectKey: string; host: string; basePath: string; environment: string };
export type AnalyticsCapture = {
  event?: string;
  properties?: Record<string, unknown>;
  [key: string]: unknown;
};
export type AnalyticsInitOptions = {
  api_host: string;
  autocapture: false;
  capture_pageview: false;
  capture_pageleave: false;
  disable_session_recording: true;
  person_profiles: "identified_only";
  opt_out_capturing_by_default: true;
  opt_out_persistence_by_default: true;
  respect_dnt: true;
  advanced_disable_flags: true;
  ip: false;
  before_send: (event: AnalyticsCapture) => AnalyticsCapture | null;
};
export type AnalyticsSdk = {
  init: (projectKey: string, options: AnalyticsInitOptions) => void;
  capture: (event: string, properties: Record<string, unknown>, options?: { uuid?: string }) => void;
  identify: (userId: string, properties: Record<string, unknown>) => void;
  reset: () => void;
  optIn: () => void;
  optOut: () => void;
  getSessionId: () => string;
};
type Dependencies = {
  storage: () => StorageLike;
  sdk: AnalyticsSdk;
  privacySignal: () => boolean;
};

const pages = new Set([
  "/", "/onboarding", "/feed", "/discover", "/trending", "/private", "/wallet",
  "/daily", "/leaderboard", "/settings", "/notifications", "/chain", "/search", "/messages", "/mint",
]);
const allowedHosts = new Set(["https://eu.posthog.com", "https://eu.i.posthog.com", "https://us.i.posthog.com"]);
const eventProperties: Record<string, string[]> = {
  signup_completed: ["source", "plan"],
  activation: ["jtbd_name"],
  core_action: ["action_type"],
  feature_engaged: ["feature_name"],
  session_started: [],
  subscription_started: ["plan", "mrr"],
  public_post_created: [],
  exclusive_post_created: [],
  wallet_connected: [],
  subscription_verified: [],
  checkin_completed: [],
  mint_checklist_completed: [],
};
const LEGACY_ANALYTICS_CONSENT_KEY = "mf_analytics_consent";

/** Never send handles, IDs, query strings, search terms, or unknown route values. */
export function analyticsPage(rawPath: string, basePath = ""): string {
  let path = rawPath.split(/[?#]/, 1)[0];
  const base = basePath.replace(/\/$/, "");
  if (base && (path === base || path.startsWith(`${base}/`))) path = path.slice(base.length);
  path = path.replace(/\/+$/, "") || "/";
  if (pages.has(path)) return path;
  if (/^\/post\/[^/]+$/.test(path)) return "/post/:id";
  if (/^\/profile\/[^/]+$/.test(path)) return "/profile/:id";
  return "/not-found";
}

function cleanTraits(value: unknown): Record<string, string> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  const traits = value as Record<string, unknown>;
  const clean: Record<string, string> = {};
  for (const key of ["email", "name"]) {
    const candidate = traits[key];
    if (typeof candidate === "string" && candidate.trim()) clean[key] = candidate.trim().slice(0, 320);
  }
  return clean;
}

function cleanScalar(value: unknown): AnalyticsValue | undefined {
  if (typeof value === "string") return value.length <= 320 ? value : undefined;
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value === "boolean") return value;
  return undefined;
}

/** Reduce SDK-enriched events to the approved taxonomy and safe page categories. */
export function sanitizePostHogEvent(event: AnalyticsCapture): AnalyticsCapture | null {
  const name = event.event;
  const original = event.properties ?? {};
  if (name === "$identify") {
    const properties: Record<string, unknown> = {};
    if (typeof original.$anon_distinct_id === "string") properties.$anon_distinct_id = original.$anon_distinct_id;
    for (const key of ["$set", "$set_once"]) {
      const traits = cleanTraits(original[key]);
      if (Object.keys(traits).length) properties[key] = traits;
    }
    if (typeof original.$session_id === "string") properties.$session_id = original.$session_id;
    return { ...event, properties };
  }
  if (name !== "$pageview" && (!name || !Object.hasOwn(eventProperties, name))) return null;

  const properties: Record<string, unknown> = {};
  for (const key of eventProperties[name] ?? []) {
    const value = cleanScalar(original[key]);
    if (value !== undefined) properties[key] = value;
  }
  if (typeof original.environment === "string") properties.environment = original.environment;
  if (typeof original.$session_id === "string") properties.$session_id = original.$session_id;
  if (typeof original.$insert_id === "string") properties.$insert_id = original.$insert_id;
  if (name === "$pageview") {
    const page = analyticsPage(String(original.page ?? original.$pathname ?? original.$current_url ?? "/"));
    properties.page = page;
    properties.$current_url = page;
    properties.$pathname = page;
  }
  return { ...event, properties };
}

function stableUuid(value: string): string {
  let a = 2166136261;
  let b = 2246822519;
  let c = 3266489917;
  let d = 668265263;
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    a = Math.imul(a ^ code, 16777619);
    b = Math.imul(b ^ code, 3266489917);
    c = Math.imul(c ^ code, 668265263);
    d = Math.imul(d ^ code, 2246822519);
  }
  const hex = [a, b, c, d].map(part => (part >>> 0).toString(16).padStart(8, "0")).join("").split("");
  hex[12] = "5";
  hex[16] = ((Number.parseInt(hex[16], 16) & 3) | 8).toString(16);
  const raw = hex.join("");
  return `${raw.slice(0, 8)}-${raw.slice(8, 12)}-${raw.slice(12, 16)}-${raw.slice(16, 20)}-${raw.slice(20)}`;
}

/** Explicit-consent PostHog client: no autocapture, session replay, geo/IP, or unapproved properties. */
export function createAnalyticsClient(config: Config, deps: Dependencies) {
  const key = config.projectKey.trim();
  const host = config.host.trim().replace(/\/$/, "");
  const configured = Boolean(key && !key.startsWith("phx_") && allowedHosts.has(host));
  let forcedOff = false;
  let initialized = false;
  let optedIn = false;
  let identifiedUserId: string | null = null;

  function consent(): AnalyticsConsent {
    if (forcedOff) return "declined";
    try {
      const value = deps.storage().getItem(ANALYTICS_CONSENT_KEY);
      return value === "accepted" || value === "declined" ? value : null;
    } catch { return null; }
  }

  function initialize(): boolean {
    if (!configured || deps.privacySignal()) return false;
    if (!initialized) {
      deps.sdk.init(key, {
        api_host: host,
        autocapture: false,
        capture_pageview: false,
        capture_pageleave: false,
        disable_session_recording: true,
        person_profiles: "identified_only",
        opt_out_capturing_by_default: true,
        opt_out_persistence_by_default: true,
        respect_dnt: true,
        advanced_disable_flags: true,
        ip: false,
        before_send: sanitizePostHogEvent,
      });
      initialized = true;
    }
    if (consent() === "accepted" && !optedIn) {
      deps.sdk.optIn();
      optedIn = true;
    }
    return true;
  }

  function canCollect(): boolean {
    return consent() === "accepted" && !deps.privacySignal() && initialize();
  }

  function trackSessionStarted(userId: string): boolean {
    if (!userId || !canCollect()) return false;
    try {
      const storage = deps.storage();
      const sessionId = deps.sdk.getSessionId();
      if (!sessionId) return false;
      const marker = `${userId}:${sessionId}`;
      if (storage.getItem(ANALYTICS_SESSION_START_KEY) === marker) return false;
      deps.sdk.capture("session_started", {
        environment: config.environment,
        $session_id: sessionId,
      // The session ID is already present in the event; deriving this UUID from
      // it lets PostHog deduplicate cross-tab races without encoding post/user IDs.
      }, { uuid: stableUuid(`session_started:${sessionId}`) });
      storage.setItem(ANALYTICS_SESSION_START_KEY, marker);
      return true;
    } catch { return false; }
  }

  function identify(userId: string | number, traits: { email?: string | null; name?: string | null } = {}): boolean {
    if (!canCollect()) return false;
    const id = String(userId).trim();
    if (!id) return false;
    try {
      const storage = deps.storage();
      const previousId = storage.getItem(ANALYTICS_USER_KEY);
      if (previousId && previousId !== id) reset();
      if (!initialize()) return false;
      deps.sdk.identify(id, cleanTraits(traits));
      storage.setItem(ANALYTICS_USER_KEY, id);
      identifiedUserId = id;
      trackSessionStarted(id);
      return true;
    } catch { return false; }
  }

  function reset(): void {
    const storage = (() => { try { return deps.storage(); } catch { return null; } })();
    try {
      storage?.removeItem(ANALYTICS_USER_KEY);
      storage?.removeItem(ANALYTICS_SESSION_START_KEY);
      storage?.removeItem(ANALYTICS_ID_KEY);
    } catch { /* Still reset the SDK if storage is unavailable. */ }
    identifiedUserId = null;
    if (initialized) {
      deps.sdk.reset();
      optedIn = false;
      // PostHog reset clears its own consent state. Reapply the app's still-valid
      // preference after a sign-out or account switch, but never after opt-out.
      if (consent() === "accepted" && !deps.privacySignal()) initialize();
    }
  }

  function setConsent(value: Exclude<AnalyticsConsent, null>): boolean {
    forcedOff = true;
    try {
      const storage = deps.storage();
      storage.setItem(ANALYTICS_CONSENT_KEY, value);
      storage.removeItem(LEGACY_ANALYTICS_CONSENT_KEY);
      storage.removeItem(ANALYTICS_ID_KEY);
      forcedOff = false;
      if (value === "declined") {
        identifiedUserId = null;
        storage.removeItem(ANALYTICS_USER_KEY);
        storage.removeItem(ANALYTICS_SESSION_START_KEY);
        if (initialized) {
          deps.sdk.optOut();
          optedIn = false;
          deps.sdk.reset();
        }
      } else {
        initialize();
      }
      return true;
    } catch {
      // Failed preference persistence must fail closed and clear existing linkage.
      forcedOff = true;
      identifiedUserId = null;
      if (initialized) {
        deps.sdk.optOut();
        optedIn = false;
        deps.sdk.reset();
      }
      return false;
    }
  }

  function capture(
    event: ProductEvent | "$pageview",
    rawPath?: string,
    properties: AnalyticsProperties = {},
  ): boolean {
    if (!canCollect()) return false;
    try {
      if (event !== "session_started" && identifiedUserId) {
        trackSessionStarted(identifiedUserId);
      }
      const sessionId = deps.sdk.getSessionId();
      const cleanProperties: Record<string, unknown> = {
        ...properties,
        environment: config.environment,
        ...(sessionId ? { $session_id: sessionId } : {}),
      };
      if (event === "$pageview") {
        const page = analyticsPage(rawPath ?? "/", config.basePath);
        cleanProperties.page = page;
        cleanProperties.$current_url = page;
        cleanProperties.$pathname = page;
      }
      deps.sdk.capture(event, cleanProperties);
      return true;
    } catch {
      // Optional telemetry must never interrupt registration, posts, or payments.
      return false;
    }
  }

  return {
    configured,
    consent,
    setConsent,
    capture,
    identify,
    reset,
    trackSessionStarted,
    identifiedUser: () => identifiedUserId ?? (() => {
      try { return deps.storage().getItem(ANALYTICS_USER_KEY); } catch { return null; }
    })(),
    privacySignal: deps.privacySignal,
  };
}
