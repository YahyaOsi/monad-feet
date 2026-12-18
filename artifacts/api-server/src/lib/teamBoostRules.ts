import { utcDay, previousUtcDay } from "../reward-rules";

export const TEAM_BOOST_CAMPAIGN_KEY = "team_member_boost_2026_12";

export const TEAM_BOOST_TARGET_USERNAMES = [
  "6aruch",
  "seintaroxyz",
  "alasrambus",
  "Cryptotesteer",
  "feet",
] as const;

export const TEAM_BOOST_EXPIRES_AT_ISO = "2026-12-29T23:59:59.000Z";
export const TEAM_BOOST_EXPIRES_AT = new Date(TEAM_BOOST_EXPIRES_AT_ISO);

export const TEAM_BOOST_DEFAULTS = {
  invitationRewardPoints: 5000,
  accountWideBonusPercent: 150,
  checkinBonusStart: 100,
  checkinBonusCap: 1000,
  extraInviteCodes: 5,
} as const;

export const TEAM_BOOST_NOTIFICATION_TITLE = "Your MoFeet Team Boost Is Activated! 🎉";

export const TEAM_BOOST_NOTIFICATION_BODY = [
  "Your special MoFeet Team Member Boost is now active!",
  "",
  "You now have:",
  "",
  "- 5,000 points for every eligible invitation registration.",
  "- +150% additional points on eligible in-app tasks and activities.",
  "- Progressive daily check-in bonuses starting at +100 points and doubling each day, up to +1,000 bonus points per check-in.",
  "- 5 additional invitation codes.",
  "",
  "Your team boosts are active until December 29, 2026.",
  "",
  "Thank you for being part of the MoFeet team. Let's grow together! ❤️",
].join("\n");

export interface TeamBoostConfig {
  active: boolean;
  invitationRewardPoints: number;
  accountWideBonusPercent: number;
  checkinBonusStart: number;
  checkinBonusCap: number;
  extraInviteCodes: number;
  expiresAt: Date;
}

export interface PointBoostBreakdown {
  basePoints: number;
  bonusPoints: number;
  totalPoints: number;
  boosted: boolean;
}

/** Server-side expiration check: active only while flag is true and now <= expiresAt. */
export function isTeamBoostActive(
  boost: Pick<TeamBoostConfig, "active" | "expiresAt"> | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!boost || !boost.active) return false;
  return now.getTime() <= boost.expiresAt.getTime();
}

/**
 * Account-wide points bonus (+150% => 250% total).
 * Never stacks twice; returns exact base points when inactive or expired.
 */
export function calculateAccountWideBoost(
  basePoints: number,
  boost: TeamBoostConfig | null | undefined,
  now: Date = new Date(),
): PointBoostBreakdown {
  const safeBase = Number.isFinite(basePoints) && basePoints > 0 ? Math.trunc(basePoints) : 0;
  if (safeBase <= 0 || !boost || !isTeamBoostActive(boost, now) || boost.accountWideBonusPercent <= 0) {
    return { basePoints: safeBase, bonusPoints: 0, totalPoints: safeBase, boosted: false };
  }
  const bonusPoints = Math.round((safeBase * boost.accountWideBonusPercent) / 100);
  return {
    basePoints: safeBase,
    bonusPoints,
    totalPoints: safeBase + bonusPoints,
    boosted: bonusPoints > 0,
  };
}

/**
 * Progressive daily check-in additional bonus:
 * Day 1: +100, Day 2: +200, Day 3: +400, Day 4: +800, Day 5+: +1,000 (capped).
 */
export function calculateProgressiveCheckinBonus(
  consecutiveDay: number,
  boost: TeamBoostConfig | null | undefined,
  now: Date = new Date(),
): number {
  if (
    !boost ||
    !isTeamBoostActive(boost, now) ||
    !Number.isSafeInteger(consecutiveDay) ||
    consecutiveDay < 1 ||
    boost.checkinBonusStart <= 0 ||
    boost.checkinBonusCap <= 0
  ) {
    return 0;
  }
  const exponent = Math.min(consecutiveDay - 1, 20);
  const raw = boost.checkinBonusStart * 2 ** exponent;
  return Math.min(boost.checkinBonusCap, raw);
}

/**
 * Daily check-in breakdown: normal check-in base reward + progressive team bonus.
 * Account-wide +150% is NOT stacked on top of daily check-in.
 */
export function calculateCheckinBoost(
  basePoints: number,
  consecutiveDay: number,
  boost: TeamBoostConfig | null | undefined,
  now: Date = new Date(),
): PointBoostBreakdown {
  const safeBase = Number.isFinite(basePoints) && basePoints > 0 ? Math.trunc(basePoints) : 0;
  if (safeBase <= 0) {
    return { basePoints: 0, bonusPoints: 0, totalPoints: 0, boosted: false };
  }
  const bonusPoints = calculateProgressiveCheckinBonus(consecutiveDay, boost, now);
  return {
    basePoints: safeBase,
    bonusPoints,
    totalPoints: safeBase + bonusPoints,
    boosted: bonusPoints > 0,
  };
}

/**
 * Invitation registration reward: 5,000 points replacing the standard referral reward
 * (does not stack the normal invitation reward on top).
 */
export function calculateInvitationReward(
  normalReferralPoints: number,
  boost: TeamBoostConfig | null | undefined,
  now: Date = new Date(),
): PointBoostBreakdown {
  const safeNormal = Number.isFinite(normalReferralPoints) && normalReferralPoints > 0 ? Math.trunc(normalReferralPoints) : 0;
  if (!boost || !isTeamBoostActive(boost, now) || boost.invitationRewardPoints <= 0) {
    return { basePoints: safeNormal, bonusPoints: 0, totalPoints: safeNormal, boosted: false };
  }
  const totalPoints = boost.invitationRewardPoints;
  const bonusPoints = Math.max(0, totalPoints - safeNormal);
  return {
    basePoints: safeNormal,
    bonusPoints,
    totalPoints,
    boosted: true,
  };
}

/**
 * Compute the consecutive streak day for the user's next eligible check-in,
 * following UTC day boundaries and streak reset after missed days.
 */
export function nextCheckinConsecutiveDay(
  currentStreak: number,
  lastCheckin: Date | null | undefined,
  now: Date = new Date(),
): { checkedInToday: boolean; nextDay: number } {
  const safeStreak = Number.isSafeInteger(currentStreak) && currentStreak > 0 ? currentStreak : 0;
  if (!lastCheckin) {
    return { checkedInToday: false, nextDay: 1 };
  }
  const lastDay = utcDay(lastCheckin);
  const today = utcDay(now);
  if (lastDay === today) {
    return { checkedInToday: true, nextDay: safeStreak + 1 };
  }
  if (lastDay === previousUtcDay(now)) {
    return { checkedInToday: false, nextDay: safeStreak + 1 };
  }
  return { checkedInToday: false, nextDay: 1 };
}
