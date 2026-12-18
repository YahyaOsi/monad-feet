import test from "node:test";
import assert from "node:assert/strict";
import { createConfig, createConnector, createStorage, http } from "wagmi";
import { monad } from "wagmi/chains";
import { createPublicClient } from "viem";
import { deferUnusedRemoteWallet, preferNativeMetaMask, preserveInjectedIdentity } from "./walletStartup";

const account = "0x1111111111111111111111111111111111111111" as const;
function fixture(type = "walletConnect", rejectAuthorization = false) {
  const calls = { setup: 0, provider: 0, connect: 0, disconnect: 0, authorized: 0 };
  const provider = { marker: "original provider" };
  const memory = new Map<string, string>();
  const storage = createStorage({ storage: {
    getItem: key => memory.get(key) ?? null,
    setItem: (key, value) => { memory.set(key, value); },
    removeItem: key => { memory.delete(key); },
  } });
  const factory = createConnector(() => ({
    id: type, name: "Wallet fixture", type, rkDetails: { id: "wallet-fixture" },
    async setup() { calls.setup++; await this.getProvider(); },
    async getProvider() { calls.provider++; return provider; },
    async connect() { calls.connect++; return { accounts: [account], chainId: 143 }; },
    async disconnect() { calls.disconnect++; },
    async getAccounts() { return [account]; },
    async getChainId() { return 143; },
    async isAuthorized() { calls.authorized++; if (rejectAuthorization) throw new Error("Session transport failed"); return true; },
    onAccountsChanged() {}, onChainChanged() {}, onDisconnect() {},
  }));
  const config = createConfig({ chains: [monad], ssr: true, storage,
    connectors: [deferUnusedRemoteWallet(factory)], transports: { [monad.id]: http("http://127.0.0.1:1") } });
  return { calls, provider, storage, connector: config.connectors[0] };
}

test("unused remote wallet stays cold even when Wagmi probes getProvider before authorization", async () => {
  const f = fixture();
  await f.connector.setup?.();
  assert.equal(await f.connector.getProvider(), undefined);
  assert.equal(await f.connector.isAuthorized(), false);
  assert.deepEqual(f.calls, { setup: 0, provider: 0, connect: 0, disconnect: 0, authorized: 0 });
});
test("explicit WalletConnect choice initializes once and preserves provider, connection and disconnect", async () => {
  const f = fixture();
  assert.deepEqual(await f.connector.connect({ chainId: 143 }), { accounts: [account], chainId: 143 });
  assert.equal(await f.connector.getProvider(), f.provider);
  assert.equal(await f.connector.isAuthorized(), true);
  await f.connector.disconnect();
  assert.equal(f.calls.setup, 1);
  assert.equal(f.calls.connect, 1);
  assert.equal(f.calls.disconnect, 1);
});
test("recent remote wallet still restores automatically with a single shared setup", async () => {
  const f = fixture();
  await f.storage.setItem("recentConnectorId", "walletConnect");
  const results = await Promise.all([f.connector.getProvider(), f.connector.getProvider()]);
  assert.deepEqual(results, [f.provider, f.provider]);
  assert.equal(await f.connector.isAuthorized(), true);
  assert.equal(f.calls.setup, 1);
});
test("remote sessions selected through RainbowKit restore using their persisted picker alias", async () => {
  const f = fixture();
  await f.storage.setItem("recentConnectorId", "wallet-fixture");
  assert.equal(await f.connector.getProvider(), f.provider);
  assert.equal(await f.connector.isAuthorized(), true);
  assert.equal(f.calls.setup, 1);
});
test("secondary remote picker aliases are eligible without changing connector identity", async () => {
  const f = fixture();
  await f.storage.setItem("recentConnectorId", "io.rabby");
  await f.storage.setItem("store", { state: { connections: new Map([["remote", { connector: { id: "wallet-fixture" } }]]) } });
  assert.equal(await f.connector.getProvider(), f.provider);
  assert.equal(f.connector.id, "walletConnect");
});
test("a failed remote authorization probe does not escape and lock Wagmi reconnection", async () => {
  const f = fixture("walletConnect", true);
  await f.storage.setItem("recentConnectorId", "walletConnect");
  assert.equal(await f.connector.isAuthorized(), false);
  assert.equal(f.calls.authorized, 1);
});
test("explicit wallet-selection chain preflight activates a cold remote SDK", async () => {
  const f = fixture();
  assert.equal(await f.connector.getChainId(), 143);
  assert.equal(f.calls.setup, 1);
  assert.equal(await f.connector.getProvider(), f.provider);
});
test("QR provider lookup can race the explicit chain preflight without returning undefined", async () => {
  const f = fixture();
  const [provider, chainId] = await Promise.all([f.connector.getProvider(), f.connector.getChainId()]);
  assert.equal(provider, f.provider);
  assert.equal(chainId, 143);
  assert.equal(f.calls.setup, 1);
});
test("persisted secondary remote connections are retained, not just the last connector", async () => {
  const f = fixture();
  await f.storage.setItem("recentConnectorId", "io.metamask");
  await f.storage.setItem("store", { state: { connections: new Map([["old", { connector: { id: "walletConnect" } }]]) } });
  assert.equal(await f.connector.getProvider(), f.provider);
  assert.equal(f.calls.setup, 1);
});
test("non-WalletConnect connectors keep their original authorization and provider behavior", async () => {
  const f = fixture("injected");
  assert.equal(await f.connector.getProvider(), f.provider);
  assert.equal(await f.connector.isAuthorized(), true);
});
test("native MetaMask retains connector identity and provider, while other wallets keep their factories", async () => {
  const provider = { request: async () => [], on() {}, removeListener() {} };
  const original = { id: "metaMask", name: "MetaMask", installed: true, iconUrl: "", iconBackground: "#fff",
    createConnector: () => { throw new Error("Remote MetaMask SDK must not initialize"); } };
  const wallet = preferNativeMetaMask(original, provider);
  const previous = globalThis.window;
  try {
    globalThis.window = { addEventListener() {}, removeEventListener() {}, dispatchEvent() { return true; } } as unknown as Window & typeof globalThis;
    const config = createConfig({ chains: [monad], ssr: true, storage: null, connectors: [
      wallet.createConnector({ rkDetails: { id: "metaMask", name: "MetaMask" } }),
    ], transports: { [monad.id]: http("http://127.0.0.1:1") } });
    assert.equal(config.connectors[0].id, "io.metamask");
    assert.equal(await config.connectors[0].getProvider(), provider);
  } finally {
    if (previous) globalThis.window = previous;
    else Reflect.deleteProperty(globalThis, "window");
  }
  assert.equal(preferNativeMetaMask({ ...original, installed: false }, provider).createConnector, original.createConnector);
  assert.equal(preferNativeMetaMask({ ...original, id: "rabby" }, provider).createConnector, original.createConnector);
});
test("unused MetaMask SDK and Base SDK also stay cold inside another injected wallet browser", async () => {
  for (const type of ["metaMask", "baseAccount", "coinbaseWallet"]) {
    const f = fixture(type);
    await f.connector.setup?.();
    assert.equal(await f.connector.getProvider(), undefined);
    assert.equal(f.calls.provider, 0);
    await f.connector.connect({ chainId: 143 });
    assert.equal(f.calls.setup, 1);
    assert.equal(f.calls.connect, 1);
  }
});
test("curated injected wallets retain saved discovery identities without renaming remote sessions", () => {
  for (const [walletId, expectedId] of [["rabby", "io.rabby"], ["okx", "com.okex.wallet"]]) {
    for (const type of ["injected", "walletConnect"]) {
      const wallet = preserveInjectedIdentity({
        id: walletId, name: walletId, iconUrl: "", iconBackground: "#000", installed: type === "injected",
        createConnector: () => createConnector(() => ({
          id: type, name: walletId, type,
          async connect() { return { accounts: [account], chainId: 143 }; },
          async disconnect() {}, async getAccounts() { return [account]; },
          async getChainId() { return 143; }, async getProvider() { return undefined; },
          async isAuthorized() { return false; },
          onAccountsChanged() {}, onChainChanged() {}, onDisconnect() {},
        })),
      });
      assert.equal(wallet.id, type === "injected" ? expectedId : walletId);
      const config = createConfig({ chains: [monad], ssr: true, storage: null,
        connectors: [wallet.createConnector({ rkDetails: { id: wallet.id, name: walletId } })],
        transports: { [monad.id]: http("http://127.0.0.1:1") } });
      assert.equal(config.connectors[0].id, type === "injected" ? expectedId : "walletConnect");
    }
  }
});
test("concurrent public reads batch into one HTTP request without changing their results", async () => {
  const requests: unknown[] = [];
  const client = createPublicClient({ transport: http("http://127.0.0.1:1", {
    batch: { wait: 16, batchSize: 20 },
    fetchFn: async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      requests.push(body);
      return new Response(JSON.stringify(body.map((call: { id: number; method: string }) => ({
        jsonrpc: "2.0", id: call.id, result: call.method === "eth_chainId" ? "0x8f" : "0x64",
      }))), { headers: { "Content-Type": "application/json" } });
    },
  }) });
  assert.deepEqual(await Promise.all([client.getChainId(), client.getBlockNumber()]), [143, 100n]);
  assert.equal(requests.length, 1);
  assert.equal((requests[0] as unknown[]).length, 2);
});
