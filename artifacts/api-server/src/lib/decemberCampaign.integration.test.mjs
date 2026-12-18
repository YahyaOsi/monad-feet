import test from "node:test";
import assert from "node:assert/strict";
import { eq, inArray } from "drizzle-orm";
import {
  db,
  pool,
  usersTable,
  verifiedRegistrationsTable,
  postsTable,
  inviteCodesTable,
  streaksTable,
  pointAwardsTable,
  notificationsTable,
  communityCampaignDistributionsTable,
} from "@workspace/db";
import {
  DECEMBER_CAMPAIGN_NOTIFICATION_TITLE,
  DECEMBER_CAMPAIGN_SOURCES,
  computeDecemberCampaignPreview,
  runDecemberCampaignDistribution,
} from "./decemberCampaign.ts";

test("December Community Activity Rewards campaign preview, distribution, and idempotency", async () => {
  const suffix = `dec_camp_${Date.now()}`;
  const campaignKey = `test-${suffix}`;
  const start = new Date("2099-12-01T00:00:00.000Z");
  const endExclusive = new Date("2099-12-13T00:00:00.000Z");
  const createdUserIds = [];

  try {
    // Creator A: 5 posts (1 exclusive, 3 public, 1 exclusive) + 2 valid invited friends -> 25,000 content + 10,000 invite = 35,000
    // Creator B: 2 posts (below threshold) -> 0 points, no notification
    // Creator C: 0 posts + 1 valid invited friend -> 5,000 invite = 5,000
    // Invitees: 3 verified users
    const wallets = Array.from({ length: 6 }, (_, i) => `0x${suffix.slice(-8)}${String(i).padStart(32, "0")}`);
    const insertedUsers = await db
      .insert(usersTable)
      .values([
        { walletAddress: wallets[0], username: `${suffix}_a`, name: "Creator A", admissionMethod: "invite" },
        { walletAddress: wallets[1], username: `${suffix}_b`, name: "Creator B", admissionMethod: "invite" },
        { walletAddress: wallets[2], username: `${suffix}_c`, name: "Creator C", admissionMethod: "invite" },
        { walletAddress: wallets[3], username: `${suffix}_inv1`, name: "Invitee 1", admissionMethod: "invite" },
        { walletAddress: wallets[4], username: `${suffix}_inv2`, name: "Invitee 2", admissionMethod: "invite" },
        { walletAddress: wallets[5], username: `${suffix}_inv3`, name: "Invitee 3", admissionMethod: "invite" },
      ])
      .returning();

    const [userA, userB, userC, inv1, inv2, inv3] = insertedUsers;
    createdUserIds.push(...insertedUsers.map((u) => u.id));

    await db.insert(verifiedRegistrationsTable).values(
      insertedUsers.map((u, idx) => ({
        userId: u.id,
        txHash: `0xreg_${suffix}_${idx}`,
        verifiedAt: new Date("2099-12-02T00:00:00.000Z"),
      })),
    );

    // Give Creator A an existing balance of 1,000 to verify historical balances are preserved.
    await db.insert(streaksTable).values([
      { userId: userA.id, totalPoints: 1000 },
      { userId: userB.id, totalPoints: 500 },
      { userId: userC.id, totalPoints: 200 },
    ]);

    // Posts for Creator A (5 verified + 1 unverified that must be excluded + 1 outside period that must be excluded)
    await db.insert(postsTable).values([
      { authorId: userA.id, content: "p1", isPaid: true, onChainTxHash: `0xp1_${suffix}`, chainVerifiedAt: new Date("2099-12-01T10:00:00Z"), createdAt: new Date("2099-12-01T10:00:00Z") },
      { authorId: userA.id, content: "p2", isPaid: false, onChainTxHash: `0xp2_${suffix}`, chainVerifiedAt: new Date("2099-12-02T10:00:00Z"), createdAt: new Date("2099-12-02T10:00:00Z") },
      { authorId: userA.id, content: "p3", isPaid: false, onChainTxHash: `0xp3_${suffix}`, chainVerifiedAt: new Date("2099-12-03T10:00:00Z"), createdAt: new Date("2099-12-03T10:00:00Z") },
      { authorId: userA.id, content: "p4", isPaid: false, onChainTxHash: `0xp4_${suffix}`, chainVerifiedAt: new Date("2099-12-04T10:00:00Z"), createdAt: new Date("2099-12-04T10:00:00Z") },
      { authorId: userA.id, content: "p5", isPaid: true, onChainTxHash: `0xp5_${suffix}`, chainVerifiedAt: new Date("2099-12-05T10:00:00Z"), createdAt: new Date("2099-12-05T10:00:00Z") },
      // Excluded: unverified post
      { authorId: userA.id, content: "draft", isPaid: false, onChainTxHash: null, chainVerifiedAt: null, createdAt: new Date("2099-12-06T10:00:00Z") },
      // Excluded: outside Dec 1-12 window
      { authorId: userA.id, content: "late", isPaid: false, onChainTxHash: `0xp_late_${suffix}`, chainVerifiedAt: new Date("2099-12-13T00:00:01Z"), createdAt: new Date("2099-12-13T00:00:01Z") },
      // Creator B: only 2 verified posts (below threshold)
      { authorId: userB.id, content: "b1", isPaid: false, onChainTxHash: `0xb1_${suffix}`, chainVerifiedAt: new Date("2099-12-02T10:00:00Z"), createdAt: new Date("2099-12-02T10:00:00Z") },
      { authorId: userB.id, content: "b2", isPaid: true, onChainTxHash: `0xb2_${suffix}`, chainVerifiedAt: new Date("2099-12-03T10:00:00Z"), createdAt: new Date("2099-12-03T10:00:00Z") },
    ]);

    // Invites: 2 for Creator A (inv1, inv2), 1 unused for Creator A (excluded), 1 for Creator C (inv3)
    await db.insert(inviteCodesTable).values([
      { code: `C1_${suffix}`, ownerId: userA.id, usedById: inv1.id, usedAt: new Date("2099-12-04T12:00:00Z") },
      { code: `C2_${suffix}`, ownerId: userA.id, usedById: inv2.id, usedAt: new Date("2099-12-05T12:00:00Z") },
      { code: `C3_${suffix}`, ownerId: userA.id, usedById: null, usedAt: null },
      { code: `C4_${suffix}`, ownerId: userC.id, usedById: inv3.id, usedAt: new Date("2099-12-12T23:59:00Z") },
    ]);

    // 1. Verify preview calculation
    const preview = await computeDecemberCampaignPreview(db, { campaignKey, start, endExclusive });
    assert.equal(preview.eligibleUsers.length, 2);
    assert.equal(preview.excludedUsers.length, 1);
    assert.equal(preview.excludedUsers[0].userId, userB.id);

    const prevA = preview.eligibleUsers.find((u) => u.userId === userA.id);
    assert.ok(prevA);
    assert.equal(prevA.publicPostCount, 3);
    assert.equal(prevA.exclusivePostCount, 2);
    assert.equal(prevA.milestoneBonusPoints, 20_000);
    assert.equal(prevA.additionalPublicPoints, 2_000);
    assert.equal(prevA.additionalExclusivePoints, 3_000);
    assert.equal(prevA.contentRewardPoints, 25_000);
    assert.equal(prevA.invitedFriendsCount, 2);
    assert.equal(prevA.invitationRewardPoints, 10_000);
    assert.equal(prevA.totalRewardPoints, 35_000);

    const prevC = preview.eligibleUsers.find((u) => u.userId === userC.id);
    assert.ok(prevC);
    assert.equal(prevC.contentRewardPoints, 0);
    assert.equal(prevC.invitationRewardPoints, 5_000);
    assert.equal(prevC.totalRewardPoints, 5_000);

    // 2. First distribution run
    const run1 = await runDecemberCampaignDistribution({ campaignKey, start, endExclusive });
    assert.equal(run1.newlyCreditedUsers, 2);
    assert.equal(run1.newlyNotifiedUsers, 2);
    assert.equal(run1.pointsDistributedThisRun, 40_000);

    // Verify balances updated cleanly without overwriting prior balance
    const [streakA] = await db.select().from(streaksTable).where(eq(streaksTable.userId, userA.id));
    const [streakB] = await db.select().from(streaksTable).where(eq(streaksTable.userId, userB.id));
    const [streakC] = await db.select().from(streaksTable).where(eq(streaksTable.userId, userC.id));
    assert.equal(streakA.totalPoints, 36_000);
    assert.equal(streakB.totalPoints, 500);
    assert.equal(streakC.totalPoints, 5_200);

    // Verify separate traceable point_awards rows for Creator A
    const awardsA = await db.select().from(pointAwardsTable).where(eq(pointAwardsTable.userId, userA.id));
    assert.equal(awardsA.length, 4);
    assert.equal(awardsA.find((a) => a.source === DECEMBER_CAMPAIGN_SOURCES.contentMilestone)?.points, 20_000);
    assert.equal(awardsA.find((a) => a.source === DECEMBER_CAMPAIGN_SOURCES.publicContent)?.points, 2_000);
    assert.equal(awardsA.find((a) => a.source === DECEMBER_CAMPAIGN_SOURCES.exclusiveContent)?.points, 3_000);
    assert.equal(awardsA.find((a) => a.source === DECEMBER_CAMPAIGN_SOURCES.invitationReferral)?.points, 10_000);

    // Verify notifications: 1 for A (both lines), 0 for B, 1 for C (invitation line only)
    const notifsA = await db.select().from(notificationsTable).where(eq(notificationsTable.userId, userA.id));
    const notifsB = await db.select().from(notificationsTable).where(eq(notificationsTable.userId, userB.id));
    const notifsC = await db.select().from(notificationsTable).where(eq(notificationsTable.userId, userC.id));
    assert.equal(notifsA.length, 1);
    assert.equal(notifsA[0].title, DECEMBER_CAMPAIGN_NOTIFICATION_TITLE);
    assert.match(notifsA[0].body, /35,000 points/);
    assert.match(notifsA[0].body, /Content creation rewards: 25,000 points/);
    assert.match(notifsA[0].body, /Invitation rewards: 10,000 points/);
    assert.equal(notifsB.length, 0);
    assert.equal(notifsC.length, 1);
    assert.doesNotMatch(notifsC[0].body, /Content creation rewards:/);
    assert.match(notifsC[0].body, /Invitation rewards: 5,000 points/);

    // 3. Second run must be 100% idempotent (0 new credits, 0 duplicate notifications)
    const run2 = await runDecemberCampaignDistribution({ campaignKey, start, endExclusive });
    assert.equal(run2.newlyCreditedUsers, 0);
    assert.equal(run2.newlyNotifiedUsers, 0);
    assert.equal(run2.pointsDistributedThisRun, 0);

    const [streakA2] = await db.select().from(streaksTable).where(eq(streaksTable.userId, userA.id));
    const notifsA2 = await db.select().from(notificationsTable).where(eq(notificationsTable.userId, userA.id));
    assert.equal(streakA2.totalPoints, 36_000);
    assert.equal(notifsA2.length, 1);
  } finally {
    if (createdUserIds.length > 0) {
      await db.transaction(async (tx) => {
        await tx.delete(communityCampaignDistributionsTable).where(inArray(communityCampaignDistributionsTable.userId, createdUserIds));
        await tx.delete(notificationsTable).where(inArray(notificationsTable.userId, createdUserIds));
        await tx.delete(pointAwardsTable).where(inArray(pointAwardsTable.userId, createdUserIds));
        await tx.delete(inviteCodesTable).where(inArray(inviteCodesTable.ownerId, createdUserIds));
        await tx.delete(postsTable).where(inArray(postsTable.authorId, createdUserIds));
        await tx.delete(streaksTable).where(inArray(streaksTable.userId, createdUserIds));
        await tx.delete(verifiedRegistrationsTable).where(inArray(verifiedRegistrationsTable.userId, createdUserIds));
        await tx.delete(usersTable).where(inArray(usersTable.id, createdUserIds));
      });
    }
    await pool.end();
  }
});
