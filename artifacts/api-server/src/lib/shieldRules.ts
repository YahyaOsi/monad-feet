const DAY = 86_400_000;
export const dayKey = (at: Date) => at.toISOString().slice(0, 10);
const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / DAY;

/**
 * Replay verified actual UTC days only. Late receipts replace a bridge without
 * minting a synthetic receipt or changing any reward. No progress is banked
 * while holding a shield. The actual day that consumes one starts the next seven.
 */
export function deriveShieldHistory(input: string[]) {
  const days = [...new Set(input)].sort();
  let available = false, progress = 0, protectedStreak = 0, longestProtectedStreak = 0;
  let lastActualDay: string | null = null;
  const shieldedDays: string[] = [];
  for (const day of days) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(dayNumber(day))) throw new Error("Invalid UTC day");
    const gap = lastActualDay ? dayNumber(day) - dayNumber(lastActualDay) : 0;
    if (gap === 2 && available) {
      shieldedDays.push(dayKey(new Date((dayNumber(day) - 1) * DAY)));
      available = false;
    } else if (gap > 1) protectedStreak = 0;
    protectedStreak++;
    longestProtectedStreak = Math.max(longestProtectedStreak, protectedStreak);
    if (!available && ++progress === 7) { available = true; progress = 0; }
    lastActualDay = day;
  }
  return { actualDays: days.length, protectedStreak, longestProtectedStreak,
    available, progress, shieldedDays, lastActualDay };
}

export function currentProtectedStreak(state: ReturnType<typeof deriveShieldHistory>, today: string) {
  if (!state.lastActualDay) return 0;
  const gap = dayNumber(today) - dayNumber(state.lastActualDay);
  return gap <= 1 || (gap === 2 && state.available) ? state.protectedStreak : 0;
}
