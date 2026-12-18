export const WALLET_CONNECTION_FAILURE = "mofeet:wallet-connection-failure";

export function connectionFailureMessage(error: unknown, wallet: string): string {
  const seen = new Set<unknown>();
  let current = error;
  while (current && typeof current === "object" && !seen.has(current)) {
    seen.add(current);
    const failure = current as { code?: number; name?: string; cause?: unknown };
    if (failure.code === 4001 || failure.name === "UserRejectedRequestError") {
      return `Connection cancelled in ${wallet}. Try again or choose another wallet.`;
    }
    if (failure.code === -32002) {
      return `A request is already pending in ${wallet}. Open your wallet and approve or reject it before trying again.`;
    }
    current = failure.cause;
  }
  return `Could not connect to ${wallet}. Unlock your wallet, check your connection and try again.`;
}

export function reportConnectionFailure(error: unknown, wallet: string) {
  if (typeof window === "undefined") return;
  const message = connectionFailureMessage(error, wallet);
  // Let Wagmi finish its error handler and leave "connecting" before the UI
  // resets the modal. No connection, signature or transaction is retried here.
  setTimeout(() => window.dispatchEvent(new CustomEvent(WALLET_CONNECTION_FAILURE, {
    detail: { message },
  })), 0);
}
