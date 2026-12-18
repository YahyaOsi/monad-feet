import { createAnalyticsClient, type AnalyticsConsent, type ProductEvent } from "./analyticsCore";
import posthog, { type CaptureOptions, type EventName, type PostHogConfig, type Properties } from "posthog-js";
import type { AnalyticsProperties, AnalyticsSdk } from "./analyticsCore";

export const ANALYTICS_PREFERENCE_EVENT = "mf:analytics-preference";
const sdk: AnalyticsSdk = {
  init: (projectKey, options) => { posthog.init(projectKey, options as unknown as PostHogConfig); },
  capture: (event, properties, options) => {
    posthog.capture(event as EventName, properties as Properties, options as CaptureOptions);
  },
  identify: (userId, properties) => posthog.identify(userId, properties as Properties),
  reset: () => posthog.reset(),
  optIn: () => posthog.opt_in_capturing({ captureEventName: false }),
  optOut: () => posthog.opt_out_capturing(),
  getSessionId: () => posthog.get_session_id(),
};

export const analytics = createAnalyticsClient({
  projectKey: import.meta.env.VITE_POSTHOG_PROJECT_KEY ?? "",
  host: "https://eu.posthog.com",
  basePath: import.meta.env.BASE_URL,
  environment: import.meta.env.PROD ? "production" : "development",
}, {
  storage: () => window.localStorage,
  sdk,
  privacySignal: () => navigator.doNotTrack === "1"
    || (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true,
});

export function setAnalyticsConsent(value: Exclude<AnalyticsConsent, null>): boolean {
  const saved = analytics.setConsent(value);
  window.dispatchEvent(new Event(ANALYTICS_PREFERENCE_EVENT));
  return saved;
}

export function identifyAnalyticsUser(userId: string | number, traits: { email?: string | null; name?: string | null } = {}): boolean {
  return analytics.identify(userId, traits);
}

export function resetAnalyticsUser(): void {
  analytics.reset();
}

export function trackProductEvent(event: ProductEvent, properties: AnalyticsProperties = {}): void {
  void analytics.capture(event, undefined, properties);
}

export function trackPageView(path: string): void {
  void analytics.capture("$pageview", path);
}