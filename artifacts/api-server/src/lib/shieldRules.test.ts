import test from "node:test";
import assert from "node:assert/strict";
import { dayKey, deriveShieldHistory, currentProtectedStreak } from "./shieldRules";

const days = (count: number, start = 1) => Array.from({ length: count }, (_, n) => `2026-11-${String(n + start).padStart(2, "0")}`);
test("seven distinct actual days earn one shield; duplicates and extra held days cannot bank shields", () => {
  assert.equal(deriveShieldHistory(days(6)).available, false);
  const seven = deriveShieldHistory([...days(7), ...days(7)]);
  assert.equal(seven.actualDays, 7);
  assert.equal(seven.available, true);
  assert.equal(seven.progress, 0);
  const twenty = deriveShieldHistory(days(20));
  assert.equal(twenty.available, true);
  assert.equal(twenty.progress, 0);
  assert.equal(twenty.protectedStreak, 20);
});
test("one missed UTC day preserves continuity without counting as actual progress", () => {
  const state = deriveShieldHistory([...days(7), "2026-11-09"]);
  assert.equal(state.actualDays, 8);
  assert.equal(state.protectedStreak, 8);
  assert.equal(state.progress, 1);
  assert.equal(state.available, false);
  assert.deepEqual(state.shieldedDays, ["2026-11-08"]);
  const nextGap = deriveShieldHistory([...days(7), "2026-11-09", "2026-11-11"]);
  assert.equal(nextGap.protectedStreak, 1);
  assert.equal(nextGap.shieldedDays.length, 1);
});
test("two missed days break continuity, retaining the unused shield", () => {
  const state = deriveShieldHistory([...days(7), "2026-11-10"]);
  assert.equal(state.protectedStreak, 1);
  assert.equal(state.available, true);
  assert.deepEqual(state.shieldedDays, []);
});
test("late receipt replaces a bridge deterministically; replay and order do not alter history", () => {
  const input = [...days(7), "2026-11-09"];
  assert.equal(deriveShieldHistory(input).available, false);
  const repaired = deriveShieldHistory([...input, "2026-11-08"]);
  assert.equal(repaired.available, true);
  assert.equal(repaired.actualDays, 9);
  assert.deepEqual(repaired.shieldedDays, []);
  assert.deepEqual(repaired, deriveShieldHistory([...input, "2026-11-08", ...input].reverse()));
});
test("UTC midnight and inactive display expiry do not award days or consume a shield", () => {
  assert.equal(dayKey(new Date("2026-11-08T02:59:59+03:00")), "2026-11-07");
  assert.equal(dayKey(new Date("2026-11-08T03:00:00+03:00")), "2026-11-08");
  const state = deriveShieldHistory(days(7));
  assert.equal(currentProtectedStreak(state, "2026-11-09"), 7);
  assert.equal(currentProtectedStreak(state, "2026-11-10"), 0);
  assert.equal(state.available, true);
  assert.deepEqual(state.shieldedDays, []);
  assert.equal(currentProtectedStreak(deriveShieldHistory(days(6)), "2026-11-08"), 0);
});
test("a consumed shield requires seven new actual check in days to earn another", () => {
  const state = deriveShieldHistory([...days(7), ...days(6, 9)]);
  assert.equal(state.available, false);
  assert.equal(state.progress, 6);
  const earned = deriveShieldHistory([...days(7), ...days(7, 9)]);
  assert.equal(earned.available, true);
  assert.equal(earned.progress, 0);
});
