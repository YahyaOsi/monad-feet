/*
 * TEST ONLY. Inject before navigation with page.addInitScript({ path: ... }).
 * Fixture identity has NO private key. All signatures are deliberately invalid
 * fixtures and must only be used with browser-mocked auth endpoints.
 * Never use this script with a real API or real funds.
 */
(() => {
  const ADDRESS = "0x1111111111111111111111111111111111111111";
  const REGISTRY = "0x616929d84ed483a26a568fc97a364e5c5ecbe39d";
  const socialSelectors = new Set(["0xa9ca3a4c", "0x725009d3", "0x1d2e4afd"]);
  const gameFees = { "1": 1430000000000000000n, "2": 14300000000000000000n, "3": 143000000000000000000n };
  const SIGNATURE = `0x${"00".repeat(64)}1b`;
  const permissionKey = "mf-isolated-wallet-permission";
  const readPermission = () => {
    try { return sessionStorage.getItem(permissionKey) === "1"; } catch { return false; }
  };
  const setPermission = value => {
    try { value ? sessionStorage.setItem(permissionKey, "1") : sessionStorage.removeItem(permissionKey); } catch {}
  };
  const rpcError = (method) => Object.assign(new Error(`Isolated test wallet: ${method} is not allowed`), { code: 4001 });
  const listeners = new Map();
  let connected = readPermission();
  let chainId = "0x8f";
  const attempts = [];
  const receipts = new Map();
  let transactionMode = "reject";
  let syntheticGameMode = false;
  let runtimeCode = "0x";
  let sequence;
  try { sequence = Number(sessionStorage.getItem(`${permissionKey}:sequence`)) || 0; } catch { sequence = 0; }
  const isSocialCall = tx => tx?.to?.toLowerCase() === REGISTRY && socialSelectors.has(tx.data?.slice(0, 10));
  const isSyntheticGameCall = tx => {
    if (!syntheticGameMode || tx?.to?.toLowerCase() !== REGISTRY || tx?.from?.toLowerCase() !== ADDRESS) return false;
    const selector = tx.data?.slice(0, 10).toLowerCase();
    if (selector === "0xd8edeb1b") return BigInt(tx.value ?? "0x0") === 0n;
    if (selector !== "0x69c3b6e2") return false;
    const action = BigInt(`0x${tx.data.slice(10, 74)}`).toString();
    return gameFees[action] !== undefined && BigInt(tx.value ?? "0x0") === gameFees[action];
  };
  const emit = (event, value) => {
    for (const fn of listeners.get(event) || []) fn(value);
  };
  const provider = {
    isMetaMask: true,
    isConnected: () => connected,
    selectedAddress: connected ? ADDRESS : null,
    get chainId() { return chainId; },
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(fn);
      return this;
    },
    addListener(event, fn) { return this.on(event, fn); },
    removeListener(event, fn) { listeners.get(event)?.delete(fn); return this; },
    off(event, fn) { return this.removeListener(event, fn); },
    once(event, fn) {
      const wrap = (...args) => { this.removeListener(event, wrap); fn(...args); };
      return this.on(event, wrap);
    },
    async request({ method, params = [] }) {
      switch (method) {
        case "eth_chainId": return chainId;
        case "net_version": return "143";
        case "eth_accounts": return connected ? [ADDRESS] : [];
        case "eth_requestAccounts":
        case "wallet_requestPermissions":
          if (!connected) {
            connected = true;
            setPermission(true);
            this.selectedAddress = ADDRESS;
            emit("connect", { chainId });
            emit("accountsChanged", [ADDRESS]);
          }
          return method === "wallet_requestPermissions"
            ? [{ parentCapability: "eth_accounts", caveats: [] }] : [ADDRESS];
        case "wallet_getPermissions":
          return connected ? [{ parentCapability: "eth_accounts", caveats: [] }] : [];
        case "wallet_revokePermissions":
          connected = false;
          setPermission(false);
          this.selectedAddress = null;
          emit("accountsChanged", []);
          emit("disconnect", { code: 4900, message: "Test wallet disconnected" });
          return null;
        case "wallet_switchEthereumChain":
          if (params[0]?.chainId !== "0x8f") throw rpcError(method);
          chainId = "0x8f";
          emit("chainChanged", chainId);
          return null;
        case "wallet_addEthereumChain":
          if (params[0]?.chainId !== "0x8f") throw rpcError(method);
          return null;
        case "personal_sign":
        case "eth_sign":
          if (!connected || !params.some(p => String(p).toLowerCase() === ADDRESS.toLowerCase()))
            throw rpcError(method);
          return SIGNATURE;
        case "eth_signTypedData_v4":
          if (!connected || String(params[0]).toLowerCase() !== ADDRESS.toLowerCase())
            throw rpcError(method);
          return SIGNATURE;
        case "eth_sendTransaction":
          // This provider has no native wallet or upstream transport. Accept
          // mode only creates an in-memory receipt for the fixture wallet.
          attempts.push(params[0]);
          const socialAllowed = isSocialCall(params[0]) && params[0]?.from?.toLowerCase() === ADDRESS &&
            BigInt(params[0]?.value ?? "0x0") === 0n;
          const gameAllowed = isSyntheticGameCall(params[0]);
          if (!connected || transactionMode !== "accept" || !(socialAllowed || gameAllowed)) throw rpcError(method);
          {
            const hash = `0x${(++sequence).toString(16).padStart(64, "0")}`;
            receipts.set(hash, params[0]);
            try {
              sessionStorage.setItem(`${permissionKey}:sequence`, String(sequence));
              sessionStorage.setItem(`${permissionKey}:${hash}`, JSON.stringify(params[0]));
            } catch {}
            return hash;
          }
        case "eth_sendRawTransaction":
        case "wallet_sendCalls":
          throw rpcError(method); // Never sign/broadcast any transaction.
        default:
          throw rpcError(method);
      }
    },
    send(method, params) {
      if (typeof method === "string") return this.request({ method, params });
      return this.request(method);
    },
    sendAsync(payload, callback) {
      this.request(payload).then(
        result => callback(null, { jsonrpc: "2.0", id: payload.id, result }),
        error => callback(error)
      );
    },
    enable() { return this.request({ method: "eth_requestAccounts" }); },
  };
  Object.defineProperty(window, "ethereum", { configurable: true, value: provider });
  // RainbowKit/wagmi discovers injected wallets through EIP-6963, not just window.ethereum.
  const info = Object.freeze({
    uuid: "b8a6a108-aec4-4b0e-83c7-74822b314106",
    name: "MetaMask", icon: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'/>",
    rdns: "io.metamask",
  });
  const announce = () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", {
    detail: Object.freeze({ info, provider }),
  }));
  window.addEventListener("eip6963:requestProvider", announce);
  queueMicrotask(announce);

  // viem's HTTP transport points directly to rpc.monad.xyz. Reject it in-page
  // even if a tester forgets to register Playwright network blocking.
  const realFetch = window.fetch.bind(window);
  window.fetch = async (...args) => {
    const input = args[0];
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (new URL(url, location.href).hostname === "rpc.monad.xyz") {
      const payload = JSON.parse(args[1]?.body || (input instanceof Request ? await input.clone().text() : "{}"));
      const blockHash = `0x${"b1".repeat(32)}`;
      const getTransaction = hash => {
        if (receipts.has(hash)) return receipts.get(hash);
        try { return JSON.parse(sessionStorage.getItem(`${permissionKey}:${hash}`) ?? "null"); } catch { return null; }
      };
      const reply = item => ({
        jsonrpc: "2.0", id: item.id,
        ...(item.method === "eth_chainId" ? { result: "0x8f" }
          : item.method === "eth_blockNumber" ? { result: "0x1" }
          : item.method === "eth_getCode" ? { result: item.params?.[0]?.toLowerCase() === REGISTRY ? runtimeCode : "0x" }
          : item.method === "eth_call" ? { result: isSocialCall(item.params?.[0]) ? "0x" : `0x${"0".repeat(64)}` }
          : item.method === "eth_getTransactionReceipt" ? { result: (() => {
            const hash = item.params?.[0];
            const tx = getTransaction(hash);
            return tx ? { transactionHash: hash, blockHash, blockNumber: "0x1", transactionIndex: "0x0",
              from: ADDRESS, to: tx.to, status: "0x1", type: "0x2", effectiveGasPrice: "0x1",
              gasUsed: "0x5208", cumulativeGasUsed: "0x5208", logs: [], logsBloom: `0x${"0".repeat(512)}`,
              contractAddress: null } : null;
          })() }
          : { error: { code: -32000, message: `Isolated test RPC refuses ${item.method}; no real chain reads or writes` } }),
      });
      return new Response(JSON.stringify(Array.isArray(payload) ? payload.map(reply) : reply(payload)), {
        status: 200, headers: { "content-type": "application/json" },
      });
    }
    return realFetch(...args);
  };
  // Presence reconnects forever if closed. Keep a harmless open /api/ws stub.
  const NativeWebSocket = window.WebSocket;
  window.WebSocket = class TestWebSocket extends EventTarget {
    static CONNECTING = 0; static OPEN = 1; static CLOSING = 2; static CLOSED = 3;
    constructor(url) {
      super();
      const target = new URL(url, location.href);
      if (target.pathname !== "/api/ws") throw new Error(`Isolated test blocks WebSocket ${target.href}`);
      this.url = target.href;
      this.readyState = 0;
      queueMicrotask(() => {
        this.readyState = 1;
        this.dispatchEvent(new Event("open"));
      });
    }
    send() {}
    close() {
      this.readyState = 3;
      this.dispatchEvent(new CloseEvent("close", { code: 1000 }));
    }
  };
  // Deliberately expose only non-sensitive fixture metadata to test assertions.
  Object.defineProperty(window, "__MF_TEST_WALLET__", { value: Object.freeze({
    address: ADDRESS, provider,
    get attempts() { return attempts.slice(); },
    get hashes() { return [...receipts.keys()]; },
    setRuntimeCode(code) { runtimeCode = /^0x(?:[0-9a-f]{2})+$/i.test(code) ? code : "0x"; },
    setTransactionMode(mode) { transactionMode = mode === "accept" ? "accept" : "reject"; },
    setSyntheticGameMode(mode) { syntheticGameMode = mode === true; },
  }) });
})();