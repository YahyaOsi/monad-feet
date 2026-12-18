import test from "node:test";
import assert from "node:assert/strict";
import { createConfig, createStorage, http } from "wagmi";
import { monad } from "wagmi/chains";
import type { EIP1193Provider } from "viem";
import type { Wallet } from "@rainbow-me/rainbowkit";
import { findNativeWallet } from "./nativeWallets";
import { responsiveProvider } from "./walletRequests";
import { preferNativeWallet } from "./walletStartup";
import { rememberWallet, sessionRequest } from "./authRequest";
import { connectionFailureMessage } from "./walletConnectionFeedback";

const account = "0x1111111111111111111111111111111111111111";
const provider = (flags: Record<string, unknown> = {}) => ({
  request: async () => [], on() {}, removeListener() {}, ...flags,
}) as unknown as EIP1193Provider & Record<string, unknown>;

test("selects the exact installed wallet when another extension owns window.ethereum", () => {
  const metamask = provider({ isMetaMask: true });
  const rabby = provider({ isMetaMask: true, isRabby: true });
  const okx = provider({ isMetaMask: true, isOkxWallet: true });
  const scope = { ethereum: Object.assign(rabby, { providers: [okx, rabby, metamask] }) };
  const empty = new Map();
  assert.equal(findNativeWallet("io.metamask", scope, empty), metamask);
  assert.equal(findNativeWallet("io.rabby", scope, empty), rabby);
  assert.equal(findNativeWallet("com.okex.wallet", scope, empty), okx);
  assert.equal(findNativeWallet("io.metamask", { ethereum: okx }, empty), undefined);
  assert.equal(findNativeWallet("io.metamask", { ethereum: provider({ isMetaMask: true, isPhantom: true }) }, empty), undefined);
});

test("EIP-6963-only providers and the dedicated OKX namespace are supported", () => {
  const metamask = provider();
  const okx = provider();
  assert.equal(findNativeWallet("io.metamask", {}, new Map([["io.metamask", metamask]])), metamask);
  assert.equal(findNativeWallet("com.okex.wallet", { okxwallet: okx }, new Map()), okx);
  assert.equal(findNativeWallet("com.okex.wallet", { okxwallet: {} as typeof okx }, new Map()), undefined);
});

test("frozen provider methods preserve their receiver and read timeouts do not retry", async () => {
  let calls = 0;
  const raw = Object.freeze(provider({ value: "0x8f", request(this: { value: string }) {
    assert.equal(this, raw); calls++; return Promise.resolve(this.value);
  } }));
  const wrapped = responsiveProvider(raw, 8);
  assert.equal(await wrapped.request({ method: "eth_chainId" }), "0x8f");
  assert.equal(calls, 1);
  const hanging = responsiveProvider(provider({ request: () => { calls++; return new Promise(() => {}); } }), 5);
  await assert.rejects(hanging.request({ method: "eth_accounts" }), /did not respond/);
  assert.equal(calls, 2);
});

test("an expired approval stays single-flight until the wallet settles it", async () => {
  let calls = 0;
  let settle!: (value: unknown) => void;
  const wrapped = responsiveProvider(provider({ request: () => {
    calls++; return new Promise(resolve => { settle = resolve; });
  } }), 5, 8);
  await assert.rejects(wrapped.request({ method: "eth_requestAccounts" }), /still pending/);
  await assert.rejects(wrapped.request({ method: "eth_requestAccounts" }), /already open/);
  assert.equal(calls, 1);
  settle([account]);
  await new Promise(resolve => setTimeout(resolve, 0));
  const next = wrapped.request({ method: "eth_requestAccounts" });
  await new Promise(resolve => setTimeout(resolve, 0));
  settle([account]);
  assert.deepEqual(await next, [account]);
  assert.equal(calls, 2);
});

test("signature and transaction requests are not retried, rewritten or timed out", async () => {
  const calls: unknown[] = [];
  const raw = provider({ request: (args: unknown) => {
    calls.push(args); return new Promise(resolve => setTimeout(() => resolve("original result"), 15));
  } });
  const wrapped = responsiveProvider(raw, 2, 2);
  for (const args of [
    { method: "personal_sign", params: ["0x1234", account] },
    { method: "eth_sendTransaction", params: [{ from: account, value: "0x1" }] },
  ]) assert.equal(await (wrapped.request as (args: unknown) => Promise<unknown>)(args), "original result");
  assert.equal(calls.length, 2);
});

test("native connections use one account prompt, retain identities and respect explicit disconnects", async () => {
  const previous = globalThis.window;
  for (const [walletId, id, namespace, flags] of [
    ["metaMask", "io.metamask", "ethereum", { isMetaMask: true }],
    ["rabby", "io.rabby", "ethereum", { isRabby: true }],
    ["okx", "com.okex.wallet", "okxwallet", { isOkxWallet: true }],
  ] as const) {
    const calls: string[] = [];
    const raw = provider({ ...flags, request: async ({ method }: { method: string }) => {
      calls.push(method);
      if (method === "eth_chainId") return "0x8f";
      if (method === "eth_accounts" || method === "eth_requestAccounts") return [account];
      if (method === "wallet_revokePermissions") return null;
      throw new Error(`Unexpected method ${method}`);
    } });
    try {
      globalThis.window = { [namespace]: raw, addEventListener() {}, removeEventListener() {} } as unknown as Window & typeof globalThis;
      const memory = new Map();
      const storage = createStorage({ storage: {
        getItem: key => memory.get(key) ?? null,
        setItem: (key, value) => { memory.set(key, value); },
        removeItem: key => { memory.delete(key); },
      } });
      const wallet = preferNativeWallet({ id: walletId, name: walletId, iconUrl: "", iconBackground: "",
        createConnector() { throw new Error("Remote connector must not run"); },
      } as Wallet);
      assert.equal(wallet.id, id);
      assert.equal(wallet.installed, true);
      assert.equal(wallet.mobile, undefined);
      const config = createConfig({ chains: [monad], ssr: true, storage, multiInjectedProviderDiscovery: false,
        connectors: [wallet.createConnector({ rkDetails: { id, name: walletId } })],
        transports: { [monad.id]: http("http://127.0.0.1:1") } });
      const connector = config.connectors[0];
      assert.deepEqual(await connector.connect({ chainId: 143 }), { accounts: [account], chainId: 143 });
      assert.equal(connector.id, id);
      assert.equal(calls.filter(method => method === "eth_requestAccounts").length, 1);
      assert.ok(!calls.includes("wallet_requestPermissions"));
      await connector.disconnect();
      assert.equal(await connector.isAuthorized(), false);
      await connector.connect({ chainId: 143 });
      assert.equal(await connector.isAuthorized(), true);
    } finally {
      if (previous) globalThis.window = previous;
      else Reflect.deleteProperty(globalThis, "window");
    }
  }
});

test("session network timeouts, caller cancellation and HTTP errors remain distinguishable", async () => {
  const previous = globalThis.fetch;
  try {
    globalThis.fetch = async (_url, init) => new Promise((_resolve, reject) => {
      if (init?.signal?.aborted) reject(new DOMException("Aborted", "AbortError"));
      else init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
    });
    await assert.rejects(sessionRequest("/api/auth/session", undefined, 5), /server took too long/);
    const controller = new AbortController();
    const pending = sessionRequest("/api/auth/session", { signal: controller.signal }, 200);
    controller.abort();
    await assert.rejects(pending, { name: "AbortError" });
    globalThis.fetch = async () => new Response('{"error":"Please sign in"}', { status: 401 });
    await assert.rejects(sessionRequest("/api/auth/session"), { status: 401, message: "Please sign in" });
    globalThis.fetch = async () => new Response(null, { status: 204 });
    assert.equal(await sessionRequest("/api/auth/logout"), undefined);
  } finally { globalThis.fetch = previous; }
});

test("blocked local storage never prevents a session check from starting", () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  try {
    Object.defineProperty(globalThis, "localStorage", { configurable: true, get() { throw new Error("SecurityError"); } });
    assert.doesNotThrow(() => rememberWallet(account));
    assert.doesNotThrow(() => rememberWallet());
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "localStorage", descriptor);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});

test("declined and already-pending wallet requests have actionable, safe feedback", () => {
  assert.match(connectionFailureMessage({ cause: { code: 4001 } }, "MetaMask"), /Connection cancelled.*Try again/);
  assert.match(connectionFailureMessage({ code: -32002 }, "OKX Wallet"), /already pending.*approve or reject/);
  assert.match(connectionFailureMessage(new Error("private diagnostic"), "MetaMask"), /Could not connect/);
  assert.doesNotMatch(connectionFailureMessage(new Error("private diagnostic"), "MetaMask"), /private diagnostic/);
});
