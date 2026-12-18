/**
 * Local backstop only: autoscaled instances do not share this state.
 * Keys must use trusted identity evidence, never raw forwarding headers.
 */
export function createAttemptLimiter() {
  const attempts = new Map<string, { count: number; reset: number }>();
  return function allowAttempt(key: string, limit = 12, now = Date.now()): boolean {
    if (attempts.size > 10000) {
      for (const [k, v] of attempts) if (v.reset <= now) attempts.delete(k);
    }
    const previous = attempts.get(key);
    if (!previous && attempts.size > 10000) return false;
    if (!previous || previous.reset <= now) {
      attempts.set(key, { count: 1, reset: now + 60_000 });
      return true;
    }
    previous.count++;
    return previous.count <= limit;
  };
}

export const allowAttempt = createAttemptLimiter();
