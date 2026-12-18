import test from "node:test";
import assert from "node:assert/strict";
import {
  buildDecemberCampaignNotificationBody,
  calculateContentRewards,
  calculateInvitationRewards,
  type EligibleCampaignPost,
} from "./decemberCampaignRules";

function makePosts(types: Array<"public" | "exclusive">): EligibleCampaignPost[] {
  const base = Date.parse("2026-12-01T12:00:00.000Z");
  return types.map((t, i) => ({
    id: i + 1,
    isPaid: t === "exclusive",
    createdAt: new Date(base + i * 3_600_000),
  }));
}

test("content rewards match every specification example", () => {
  assert.equal(calculateContentRewards(makePosts(["public"])).contentRewardPoints, 0);
  assert.equal(calculateContentRewards(makePosts(["public", "public"])).contentRewardPoints, 0);
  assert.equal(calculateContentRewards(makePosts(["public", "public", "public"])).contentRewardPoints, 20_000);
  assert.equal(
    calculateContentRewards(makePosts(["public", "public", "public", "public"])).contentRewardPoints,
    22_000,
  );
  assert.equal(
    calculateContentRewards(makePosts(["public", "public", "public", "public", "public"])).contentRewardPoints,
    24_000,
  );
  assert.equal(
    calculateContentRewards(makePosts(["public", "public", "public", "public", "public", "public"])).contentRewardPoints,
    26_000,
  );
  assert.equal(
    calculateContentRewards(makePosts(["public", "public", "public", "exclusive"])).contentRewardPoints,
    23_000,
  );
  assert.equal(
    calculateContentRewards(makePosts(["public", "public", "public", "exclusive", "exclusive"])).contentRewardPoints,
    26_000,
  );
  // 2 public + 2 exclusive chronologically: if 4th is exclusive -> 23,000; if 4th is public -> 22,000
  const mixed = calculateContentRewards(makePosts(["public", "exclusive", "public", "exclusive"]));
  assert.equal(mixed.milestoneBonusPoints, 20_000);
  assert.equal(mixed.additionalExclusivePoints, 3_000);
  assert.equal(mixed.additionalPublicPoints, 0);
  assert.equal(mixed.contentRewardPoints, 23_000);

  // 3 public + 1 public + 1 exclusive = 20,000 + 2,000 + 3,000 = 25,000
  const mixed5 = calculateContentRewards(
    makePosts(["public", "public", "public", "public", "exclusive"]),
  );
  assert.equal(mixed5.contentRewardPoints, 25_000);
});

test("content rewards sort unsorted posts chronologically before slicing the 4th onward", () => {
  const posts: EligibleCampaignPost[] = [
    { id: 40, isPaid: true, createdAt: new Date("2026-12-10T00:00:00Z") }, // 4th -> +3,000
    { id: 10, isPaid: false, createdAt: new Date("2026-12-01T00:00:00Z") }, // 1st
    { id: 30, isPaid: false, createdAt: new Date("2026-12-05T00:00:00Z") }, // 3rd
    { id: 20, isPaid: true, createdAt: new Date("2026-12-02T00:00:00Z") }, // 2nd
  ];
  const result = calculateContentRewards(posts);
  assert.deepEqual(result.orderedPostIds, [10, 20, 30, 40]);
  assert.equal(result.milestoneBonusPoints, 20_000);
  assert.equal(result.additionalPublicPoints, 0);
  assert.equal(result.additionalExclusivePoints, 3_000);
  assert.equal(result.contentRewardPoints, 23_000);
});

test("invitation rewards exclude self-referrals and deduplicate referred accounts", () => {
  const result = calculateInvitationRewards([
    // valid friend 1
    { inviteCodeId: 1, ownerUserId: 10, ownerWalletAddress: "0xAAA", inviteeUserId: 21, inviteeWalletAddress: "0x111" },
    // duplicate invitee userId
    { inviteCodeId: 2, ownerUserId: 10, ownerWalletAddress: "0xAAA", inviteeUserId: 21, inviteeWalletAddress: "0x111" },
    // duplicate invitee wallet (case-insensitive)
    { inviteCodeId: 3, ownerUserId: 10, ownerWalletAddress: "0xAAA", inviteeUserId: 22, inviteeWalletAddress: "0x111" },
    // self-referral by userId
    { inviteCodeId: 4, ownerUserId: 10, ownerWalletAddress: "0xAAA", inviteeUserId: 10, inviteeWalletAddress: "0x222" },
    // self-referral by wallet
    { inviteCodeId: 5, ownerUserId: 10, ownerWalletAddress: "0xAAA", inviteeUserId: 23, inviteeWalletAddress: "0xaaa" },
    // valid friend 2
    { inviteCodeId: 6, ownerUserId: 10, ownerWalletAddress: "0xAAA", inviteeUserId: 24, inviteeWalletAddress: "0x444" },
  ]);

  assert.equal(result.invitedFriendsCount, 2);
  assert.equal(result.invitationRewardPoints, 10_000);
  assert.deepEqual(result.eligibleInviteeUserIds, [21, 24]);
});

test("notification body shows only applicable breakdown lines and formats totals", () => {
  const both = buildDecemberCampaignNotificationBody({
    totalReward: 60_000,
    contentRewards: 25_000,
    invitationRewards: 35_000,
  });
  assert.match(both, /credited 60,000 points/);
  assert.match(both, /- Content creation rewards: 25,000 points\./);
  assert.match(both, /- Invitation rewards: 35,000 points\./);

  const contentOnly = buildDecemberCampaignNotificationBody({
    totalReward: 42_000,
    contentRewards: 42_000,
    invitationRewards: 0,
  });
  assert.match(contentOnly, /credited 42,000 points/);
  assert.match(contentOnly, /- Content creation rewards: 42,000 points\./);
  assert.doesNotMatch(contentOnly, /Invitation rewards:/);

  const inviteOnly = buildDecemberCampaignNotificationBody({
    totalReward: 15_000,
    contentRewards: 0,
    invitationRewards: 15_000,
  });
  assert.match(inviteOnly, /credited 15,000 points/);
  assert.doesNotMatch(inviteOnly, /Content creation rewards:/);
  assert.match(inviteOnly, /- Invitation rewards: 15,000 points\./);
});
