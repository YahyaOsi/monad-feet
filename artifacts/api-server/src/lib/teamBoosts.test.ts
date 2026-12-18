import assert from "node:assert/strict";
import {
  TEAM_BOOST_DEFAULTS,
  TEAM_BOOST_EXPIRES_AT,
  isTeamBoostActive,
  calculateAccountWideBoost,
  calculateProgressiveCheckinBonus,
  calculateCheckinBoost,
  calculateInvitationReward,
  nextCheckinConsecutiveDay,
  type TeamBoostConfig,
} from "./teamBoostRules";

const activeBoost: TeamBoostConfig = {
  active: true,
  ...TEAM_BOOST_DEFAULTS,
  expiresAt: TEAM_BOOST_EXPIRES_AT,
};

const beforeExpiry = new Date("2026-12-29T23:59:59.000Z");
const afterExpiry = new Date("2026-12-30T00:00:00.000Z");

// 1. Expiration boundary
assert.equal(isTeamBoostActive(activeBoost, beforeExpiry), true);
assert.equal(isTeamBoostActive(activeBoost, afterExpiry), false);
assert.equal(isTeamBoostActive({ ...activeBoost, active: false }, beforeExpiry), false);
assert.equal(isTeamBoostActive(null, beforeExpiry), false);

// 2. Account-wide +150% points bonus (250% total)
const task100 = calculateAccountWideBoost(100, activeBoost, beforeExpiry);
assert.deepEqual(task100, { basePoints: 100, bonusPoints: 150, totalPoints: 250, boosted: true });

const task10 = calculateAccountWideBoost(10, activeBoost, beforeExpiry);
assert.deepEqual(task10, { basePoints: 10, bonusPoints: 15, totalPoints: 25, boosted: true });

const task5 = calculateAccountWideBoost(5, activeBoost, beforeExpiry);
assert.deepEqual(task5, { basePoints: 5, bonusPoints: 8, totalPoints: 13, boosted: true });

// Regular user & expired user get normal base points
assert.deepEqual(calculateAccountWideBoost(100, null, beforeExpiry), { basePoints: 100, bonusPoints: 0, totalPoints: 100, boosted: false });
assert.deepEqual(calculateAccountWideBoost(100, activeBoost, afterExpiry), { basePoints: 100, bonusPoints: 0, totalPoints: 100, boosted: false });

// 3. Progressive daily check-in bonus (Day 1..6+)
assert.equal(calculateProgressiveCheckinBonus(1, activeBoost, beforeExpiry), 100);
assert.equal(calculateProgressiveCheckinBonus(2, activeBoost, beforeExpiry), 200);
assert.equal(calculateProgressiveCheckinBonus(3, activeBoost, beforeExpiry), 400);
assert.equal(calculateProgressiveCheckinBonus(4, activeBoost, beforeExpiry), 800);
assert.equal(calculateProgressiveCheckinBonus(5, activeBoost, beforeExpiry), 1000);
assert.equal(calculateProgressiveCheckinBonus(6, activeBoost, beforeExpiry), 1000);
assert.equal(calculateProgressiveCheckinBonus(30, activeBoost, beforeExpiry), 1000);
assert.equal(calculateProgressiveCheckinBonus(1, activeBoost, afterExpiry), 0);
assert.equal(calculateProgressiveCheckinBonus(1, null, beforeExpiry), 0);

// Daily check-in breakdown: base + progressive bonus (no +150% double-stacking)
assert.deepEqual(calculateCheckinBoost(10, 1, activeBoost, beforeExpiry), { basePoints: 10, bonusPoints: 100, totalPoints: 110, boosted: true });
assert.deepEqual(calculateCheckinBoost(10, 5, activeBoost, beforeExpiry), { basePoints: 10, bonusPoints: 1000, totalPoints: 1010, boosted: true });
assert.deepEqual(calculateCheckinBoost(0, 1, activeBoost, beforeExpiry), { basePoints: 0, bonusPoints: 0, totalPoints: 0, boosted: false });
assert.deepEqual(calculateCheckinBoost(10, 1, null, beforeExpiry), { basePoints: 10, bonusPoints: 0, totalPoints: 10, boosted: false });

// 4. Invitation registration reward (5,000 flat replacement, no stacking)
assert.deepEqual(calculateInvitationReward(10, activeBoost, beforeExpiry), { basePoints: 10, bonusPoints: 4990, totalPoints: 5000, boosted: true });
assert.deepEqual(calculateInvitationReward(50, activeBoost, beforeExpiry), { basePoints: 50, bonusPoints: 4950, totalPoints: 5000, boosted: true });
assert.deepEqual(calculateInvitationReward(20, null, beforeExpiry), { basePoints: 20, bonusPoints: 0, totalPoints: 20, boosted: false });
assert.deepEqual(calculateInvitationReward(20, activeBoost, afterExpiry), { basePoints: 20, bonusPoints: 0, totalPoints: 20, boosted: false });

// 5. UTC consecutive check-in day & streak reset rules
const dec10 = new Date("2026-12-10T12:00:00.000Z");
assert.deepEqual(nextCheckinConsecutiveDay(0, null, dec10), { checkedInToday: false, nextDay: 1 });
assert.deepEqual(nextCheckinConsecutiveDay(3, new Date("2026-12-09T23:59:00.000Z"), dec10), { checkedInToday: false, nextDay: 4 });
assert.deepEqual(nextCheckinConsecutiveDay(3, new Date("2026-12-10T00:05:00.000Z"), dec10), { checkedInToday: true, nextDay: 4 });
assert.deepEqual(nextCheckinConsecutiveDay(5, new Date("2026-12-08T12:00:00.000Z"), dec10), { checkedInToday: false, nextDay: 1 });

console.log("teamBoosts.test.ts passed");
