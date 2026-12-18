/** One refresh across list, Discover and personal-rank requests in this process. */
export function createContractPointCache<T>(options: {
  refresh: (wallets: string[], save: (wallet: string, value: T) => void) => Promise<void>;
  now?: () => number;
  ttlMs?: number;
  failureBackoffMs?: number;
  waitTimeoutMs?: number;
  timeoutError?: () => Error;
}) {
  const now = options.now ?? Date.now;
  const cache = new Map<string, { value: T; expiresAt: number }>();
  let inFlight: Promise<void> | undefined;
  let failure: { error: unknown; retryAfter: number } | undefined;
  async function wait(work: Promise<void>, deadline: number) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([work, new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(options.timeoutError?.() ?? new Error("Contract point refresh timed out")),
          Math.max(0, deadline - Date.now()));
      })]);
    } finally {
      clearTimeout(timer);
    }
  }
  return async (wallets: string[]): Promise<Map<string, T>> => {
    const unique = [...new Set(wallets)];
    const deadline = Date.now() + (options.waitTimeoutMs ?? 10_000);
    for (;;) {
      const missing = unique.filter(wallet => (cache.get(wallet)?.expiresAt ?? 0) <= now());
      if (!missing.length) return new Map(unique.map(wallet => [wallet, cache.get(wallet)!.value]));
      if (inFlight) { await wait(inFlight, deadline); continue; }
      if (failure && now() < failure.retryAfter) throw failure.error;
      const work = options.refresh(missing, (wallet, value) => {
        cache.set(wallet, { value, expiresAt: now() + (options.ttlMs ?? 30_000) });
      }).then(() => {
        failure = undefined;
        if (missing.some(wallet => (cache.get(wallet)?.expiresAt ?? 0) <= now())) {
          throw new Error("Incomplete contract point refresh");
        }
      }).catch(error => {
        failure = { error, retryAfter: now() + (options.failureBackoffMs ?? 3_000) };
        throw error;
      }).finally(() => {
        if (inFlight === work) inFlight = undefined;
      });
      inFlight = work;
      // A timed-out HTTP caller does not release the shared lock while the
      // transport is still running. Later callers join, not duplicate, it.
      await wait(work, deadline);
    }
  };
}
