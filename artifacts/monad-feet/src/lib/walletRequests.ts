import type { EIP1193Provider } from "viem";

export function deadline<T>(operation: Promise<T>, ms: number, message: string, code = -32603): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Object.assign(new Error(message), { code })), ms);
    operation.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

/** Preserve provider identity/events and single-flight permission prompts.
 * Timing out the page's wait does not cancel a request inside the wallet. */
export function responsiveProvider(provider: EIP1193Provider, readMs = 10_000, approvalMs = 120_000): EIP1193Provider {
  const interactive = new Map<string, Promise<unknown>>();
  const reads = new Set(["eth_chainId", "eth_accounts", "net_version", "wallet_getPermissions"]);
  const approvals = new Set(["eth_requestAccounts", "wallet_requestPermissions", "wallet_switchEthereumChain", "wallet_addEthereumChain"]);
  // Use a facade target: some extensions freeze their request property, so a
  // Proxy directly over that object cannot legally replace the method.
  return new Proxy({} as EIP1193Provider, {
    has(_target, key) { return key in provider; },
    get(facade, key) {
      // Wagmi may add an off/removeListener compatibility shim locally.
      if (Object.hasOwn(facade, key)) return Reflect.get(facade, key);
      if (key === "request") return (args: { method: string; params?: unknown }) => {
        if (interactive.has(args.method)) {
          return Promise.reject(Object.assign(new Error("A request is already open in your wallet. Approve or reject it there before retrying."), { code: -32002 }));
        }
        const request = provider.request as (args: { method: string; params?: unknown }) => Promise<unknown>;
        const operation = Promise.resolve().then(() => request.call(provider, args));
        if (reads.has(args.method)) return deadline(operation, readMs, "Your wallet did not respond. Unlock it and try again.");
        if (!approvals.has(args.method)) return operation; // Never retry or time out a payment/signature here.
        interactive.set(args.method, operation);
        const clear = () => { if (interactive.get(args.method) === operation) interactive.delete(args.method); };
        operation.then(clear, clear);
        return deadline(operation, approvalMs,
          "The wallet approval is still pending. Open your wallet and approve or reject the request before retrying.", -32002);
      };
      const value = Reflect.get(provider, key, provider);
      return typeof value === "function" ? value.bind(provider) : value;
    },
  });
}
