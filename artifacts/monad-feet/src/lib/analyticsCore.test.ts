import test from "node:test";
import assert from "node:assert/strict";
import {
  ANALYTICS_CONSENT_KEY,
  ANALYTICS_ID_KEY,
  ANALYTICS_SESSION_START_KEY,
  ANALYTICS_USER_KEY,
  analyticsPage,
  createAnalyticsClient,
  sanitizePostHogEvent,
  type AnalyticsCapture,
  type AnalyticsInitOptions,
  type AnalyticsSdk,
} from "./analyticsCore.ts";

function fixture(overrides: { host?: string; projectKey?: string; privacySignal?: boolean; storageError?: boolean; sdkError?: boolean } = {}) {
  const values = new Map<string, string>();
  const calls: { event: string; properties: Record<string, unknown>; uuid?: string }[] = [];
  let initOptions: AnalyticsInitOptions | null = null;
  let sessionId = "session-one";
  let optIns = 0;
  let optOuts = 0;
  let resets = 0;
  const storage = {
    getItem: (key: string) => {
      if (overrides.storageError) throw new Error("Storage unavailable");
      return values.get(key) ?? null;
    },
    setItem: (key: string, value: string) => {
      if (overrides.storageError) throw new Error("Storage unavailable");
      values.set(key, value);
    },
    removeItem: (key: string) => {
      if (overrides.storageError) throw new Error("Storage unavailable");
      values.delete(key);
    },
  };
  const record = (event: AnalyticsCapture, uuid?: string) => {
    const filtered = initOptions?.before_send(event);
    if (filtered?.event) calls.push({ event: filtered.event, properties: filtered.properties ?? {}, uuid });
  };
  const sdk: AnalyticsSdk = {
    init: (_key, options) => { initOptions = options; },
    capture: (event, properties, options) => {
      if (overrides.sdkError) throw new Error("SDK unavailable");
      record({ event, properties }, options?.uuid);
    },
    identify: (userId, properties) => {
      if (overrides.sdkError) throw new Error("SDK unavailable");
      record({ event: "$identify", properties: { $anon_distinct_id: "anonymous-id", $set: properties, distinct_id: userId } });
    },
    reset: () => { resets += 1; },
    optIn: () => { optIns += 1; },
    optOut: () => { optOuts += 1; },
    getSessionId: () => sessionId,
  };
  const client = createAnalyticsClient({
    projectKey: overrides.projectKey ?? "phc_public_project",
    host: overrides.host ?? "https://eu.posthog.com",
    basePath: "/monad-feet/",
    environment: "development",
  }, {
    storage: () => storage,
    sdk,
    privacySignal: () => overrides.privacySignal ?? false,
  });
  return {
    client, values, calls, sdk, storage,
    setSessionId: (value: string) => { sessionId = value; },
    get initOptions() { return initOptions; },
    get optIns() { return optIns; },
    get optOuts() { return optOuts; },
    get resets() { return resets; },
  };
}

test("analytics is inert until versioned consent and remains off with DNT or GPC", () => {
  const f = fixture();
  assert.equal(f.client.consent(), null);
  assert.equal(f.client.capture("$pageview", "/feed"), false);
  assert.equal(f.calls.length, 0);
  assert.equal(f.client.setConsent("declined"), true);
  assert.equal(f.client.capture("signup_completed"), false);

  const dnt = fixture({ privacySignal: true });
  assert.equal(dnt.client.setConsent("accepted"), true);
  assert.equal(dnt.client.capture("signup_completed"), false);
  assert.equal(dnt.initOptions, null);
  assert.equal(dnt.calls.length, 0);
});

test("old anonymous consent is not carried into identified tracking", () => {
  const f = fixture();
  f.values.set("mf_analytics_consent", "accepted");
  f.values.set(ANALYTICS_ID_KEY, "old-anonymous-id");
  assert.equal(f.client.consent(), null);
  assert.equal(f.client.capture("signup_completed"), false);
  assert.equal(f.calls.length, 0);
  assert.equal(f.client.setConsent("accepted"), true);
  assert.equal(f.values.has("mf_analytics_consent"), false);
  assert.equal(f.values.has(ANALYTICS_ID_KEY), false);
});

test("init disables automatic capture, replay, IP collection, and flag requests", () => {
  const f = fixture();
  f.client.setConsent("accepted");
  assert.ok(f.initOptions);
  assert.equal(f.initOptions.autocapture, false);
  assert.equal(f.initOptions.capture_pageview, false);
  assert.equal(f.initOptions.capture_pageleave, false);
  assert.equal(f.initOptions.disable_session_recording, true);
  assert.equal(f.initOptions.person_profiles, "identified_only");
  assert.equal(f.initOptions.opt_out_capturing_by_default, true);
  assert.equal(f.initOptions.opt_out_persistence_by_default, true);
  assert.equal(f.initOptions.respect_dnt, true);
  assert.equal(f.initOptions.ip, false);
  assert.equal(f.initOptions.advanced_disable_flags, true);
  assert.equal(f.optIns, 1);
});

test("identification sends only account ID, email, and name, then resets on sign-out", () => {
  const f = fixture();
  f.client.setConsent("accepted");
  assert.equal(f.client.identify(42, { email: "member@example.com", name: "Mo Member" }), true);
  const identify = f.calls.find(call => call.event === "$identify");
  assert.deepEqual(identify?.properties.$set, { email: "member@example.com", name: "Mo Member" });
  assert.equal(f.client.identifiedUser(), "42");
  assert.equal(f.calls.filter(call => call.event === "session_started").length, 1);
  f.client.reset();
  assert.equal(f.client.identifiedUser(), null);
  assert.equal(f.values.has(ANALYTICS_USER_KEY), false);
  assert.equal(f.values.has(ANALYTICS_SESSION_START_KEY), false);
  assert.equal(f.resets, 1);
  assert.equal(f.optIns, 2); // reset clears PostHog consent; the accepted app choice is reapplied.
  f.client.identify(43, { email: "next@example.com" });
  assert.equal(f.calls.filter(call => call.event === "$identify").length, 2);
  assert.equal(f.client.identifiedUser(), "43");
});

test("session_started is emitted once per signed-in PostHog session", () => {
  const f = fixture();
  f.client.setConsent("accepted");
  f.client.identify("member-1");
  f.client.trackSessionStarted("member-1");
  f.client.capture("core_action", undefined, { action_type: "publish_post" });
  assert.equal(f.calls.filter(call => call.event === "session_started").length, 1);
  f.setSessionId("session-two");
  f.client.capture("$pageview", "/feed");
  assert.equal(f.calls.filter(call => call.event === "session_started").length, 2);
  assert.equal(f.calls.find(call => call.event === "session_started")?.properties.$session_id, "session-one");
  assert.equal(f.calls.find(call => call.event === "session_started" && call.properties.$session_id === "session-two")?.uuid
    ?.match(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)?.length, 1);
});

test("taxonomy and pageview filtering remove unapproved fields and dynamic URLs", () => {
  const f = fixture();
  f.client.setConsent("accepted");
  f.client.capture("signup_completed", undefined, {
    source: "invite_code",
    plan: "monthly",
    walletAddress: "0xabc",
    transactionHash: "0xdead",
    content: "private text",
  });
  f.client.capture("$pageview", "/monad-feet/profile/private-handle?token=secret");
  assert.deepEqual(f.calls[0].properties, {
    source: "invite_code",
    plan: "monthly",
    environment: "development",
    $session_id: "session-one",
  });
  assert.deepEqual(f.calls[1].properties, {
    environment: "development",
    $session_id: "session-one",
    page: "/profile/:id",
    $current_url: "/profile/:id",
    $pathname: "/profile/:id",
  });
  assert.doesNotMatch(JSON.stringify(f.calls), /walletAddress|transactionHash|private text|secret|private-handle/);
});

test("before_send drops unknown events and allows only declared event properties", () => {
  assert.equal(sanitizePostHogEvent({ event: "$autocapture", properties: { text: "secret" } }), null);
  const filtered = sanitizePostHogEvent({
    event: "subscription_started",
    properties: { plan: "creator_subscription_monthly", mrr: 4.5, currency: "MON", creatorId: 123, txHash: "0xabc" },
  });
  assert.deepEqual(filtered?.properties, {
    plan: "creator_subscription_monthly",
    mrr: 4.5,
  });
  const identify = sanitizePostHogEvent({
    event: "$identify",
    properties: {
      $set: { email: "member@example.com", name: "Mo Member", walletAddress: "0xabc" },
      distinct_id: "must-not-be-a-property",
    },
  });
  assert.deepEqual(identify?.properties, { $set: { email: "member@example.com", name: "Mo Member" } });
});

test("opt-out resets identity and blocks later events until explicit re-consent", () => {
  const f = fixture();
  f.client.setConsent("accepted");
  f.client.identify("member-1", { email: "member@example.com" });
  f.client.setConsent("declined");
  assert.equal(f.values.get(ANALYTICS_CONSENT_KEY), "declined");
  assert.equal(f.values.has(ANALYTICS_USER_KEY), false);
  assert.equal(f.values.has(ANALYTICS_SESSION_START_KEY), false);
  assert.equal(f.optOuts, 1);
  assert.equal(f.client.capture("feature_engaged", undefined, { feature_name: "share_post" }), false);
  assert.equal(f.client.setConsent("accepted"), true);
  assert.equal(f.client.capture("feature_engaged", undefined, { feature_name: "share_post" }), true);
});

test("configuration, route redaction, and storage/SDK failure handling are safe", () => {
  assert.equal(fixture({ projectKey: "" }).client.configured, false);
  assert.equal(fixture({ projectKey: "phx_personal_key" }).client.configured, false);
  assert.equal(fixture({ host: "https://example.com" }).client.configured, false);
  assert.equal(fixture({ host: "https://eu.posthog.com" }).client.configured, true);
  assert.equal(analyticsPage("/post/123?invite=secret#token"), "/post/:id");
  assert.equal(analyticsPage("/search?q=secret"), "/search");
  assert.equal(analyticsPage("/monad-feet/feed", "/monad-feet/"), "/feed");
  assert.equal(analyticsPage("/unknown/private-data"), "/not-found");

  const unavailableStorage = fixture({ storageError: true });
  assert.equal(unavailableStorage.client.setConsent("accepted"), false);
  assert.equal(unavailableStorage.client.consent(), "declined");
  assert.equal(unavailableStorage.client.capture("signup_completed"), false);
  const unavailableSdk = fixture({ sdkError: true });
  unavailableSdk.client.setConsent("accepted");
  assert.equal(unavailableSdk.client.capture("signup_completed"), false);
});
