import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import {
  db,
  pool,
  usersTable,
  streaksTable,
  inviteCodesTable,
  notificationsTable,
  pointAwardsTable,
  chainRewardClaimsTable,
  streakShieldsTable,
  teamMemberBoostsTable,
  teamMemberBoostEventsTable,
} from "@workspace/db";
import {
  activateConfiguredTeamBoosts,
  getActiveTeamBoost,
  getTeamBoostStatusForUser,
  TEAM_BOOST_EXPIRES_AT,
  TEAM_BOOST_NOTIFICATION_TITLE,
} from "./teamBoosts";
import { saveVerifiedCheckin } from "./checkinClaims";
import { saveVerifiedGameReward } from "./gameRewards";

const suffix = randomBytes(4).toString("hex");
const createdUserIds = [];

async function run() {
  try {
    const teamUsernames = [
      `tb_6aruch_${suffix}`,
      `tb_seintaro_${suffix}`,
      `tb_alasrambus_${suffix}`,
      `tb_cryptotesteer_${suffix}`,
      `tb_feet_${suffix}`,
    ];
    const regularUsername = `tb_regular_${suffix}`;

    // Create 5 team test users (one mixed-case query target) + 1 regular user
    const inserted = await db
      .insert(usersTable)
      .values(
        [...teamUsernames, regularUsername].map((username, idx) => ({
          walletAddress: `0x${suffix}${String(idx + 1).padStart(32, "0")}`,
          username,
          name: username,
        })),
      )
      .returning();

    for (const u of inserted) createdUserIds.push(u.id);
    const teamUsers = inserted.slice(0, 5);
    const regularUser = inserted[5];

    // Give first team user a pre-existing invite code to verify preservation
    const existingCode = `PRE${suffix.toUpperCase()}`;
    await db.insert(inviteCodesTable).values({ code: existingCode, ownerId: teamUsers[0].id });

    // Query with mixed-case username for Cryptotesteer + one non-existent username
    const requestedList = [
      teamUsernames[0],
      teamUsernames[1],
      teamUsernames[2],
      teamUsernames[3].toUpperCase(),
      teamUsernames[4],
      `tb_missing_${suffix}`,
    ];
    const now = new Date("2026-12-10T18:00:00.000Z");
    const campaignKey = `test_campaign_${suffix}`;

    // 1. First activation
    const report1 = await activateConfiguredTeamBoosts({
      usernames: requestedList,
      campaignKey,
      expiresAt: TEAM_BOOST_EXPIRES_AT,
      now,
    });

    assert.equal(report1.filter((r) => r.found).length, 5, "all 5 existing accounts found");
    assert.equal(report1.find((r) => r.requestedUsername === `tb_missing_${suffix}`).found, false, "missing account reported and not created");
    for (const r of report1.filter((x) => x.found)) {
      assert.equal(r.newlyActivated, true);
      assert.equal(r.codesAdded.length, 5);
      assert.equal(r.notificationDelivered, true);
      assert.equal(r.expiresAt, TEAM_BOOST_EXPIRES_AT.toISOString());
    }

    // 2. Retry activation (idempotency check — no duplicate codes or notifications)
    const report2 = await activateConfiguredTeamBoosts({
      usernames: requestedList,
      campaignKey,
      expiresAt: TEAM_BOOST_EXPIRES_AT,
      now,
    });
    for (const r of report2.filter((x) => x.found)) {
      assert.equal(r.newlyActivated, false);
      assert.equal(r.codesAdded.length, 0);
      assert.equal(r.notificationDelivered, false);
    }

    // Verify existing code preserved + 5 new codes added = 6 total for teamUsers[0]
    const user0Codes = await db.select().from(inviteCodesTable).where(eq(inviteCodesTable.ownerId, teamUsers[0].id));
    assert.equal(user0Codes.length, 6);
    assert.ok(user0Codes.some((c) => c.code === existingCode), "existing invite code preserved");

    // Verify notification delivered exactly once per team user, zero for regular user
    for (const tu of teamUsers) {
      const notifs = await db.select().from(notificationsTable).where(eq(notificationsTable.userId, tu.id));
      assert.equal(notifs.length, 1);
      assert.equal(notifs[0].title, TEAM_BOOST_NOTIFICATION_TITLE);
    }
    const regularNotifs = await db.select().from(notificationsTable).where(eq(notificationsTable.userId, regularUser.id));
    assert.equal(regularNotifs.length, 0);

    // 3. Verify progressive daily check-in boost on DB (Day 1 = +10 base + 100 bonus = 110; Day 2 = +10 base + 200 bonus = 210)
    const day1Ts = BigInt(Math.floor(Date.parse("2026-12-11T10:00:00.000Z") / 1000));
    const day2Ts = BigInt(Math.floor(Date.parse("2026-12-12T10:00:00.000Z") / 1000));
    const hash1 = `0x${randomBytes(32).toString("hex")}`;
    const hash2 = `0x${randomBytes(32).toString("hex")}`;
    const hashReg = `0x${randomBytes(32).toString("hex")}`;

    const s1 = await saveVerifiedCheckin({ id: teamUsers[0].id, nftHolder: false }, hash1, { timestamp: day1Ts, streak: 1 });
    assert.equal(s1.totalPoints, 110, "Day 1 check-in credits 10 base + 100 team bonus");

    const s2 = await saveVerifiedCheckin({ id: teamUsers[0].id, nftHolder: false }, hash2, { timestamp: day2Ts, streak: 2 });
    assert.equal(s2.totalPoints, 320, "Day 2 check-in credits 10 base + 200 team bonus (total 320)");

    // Regular user check-in gets only normal 10 points
    const sReg = await saveVerifiedCheckin({ id: regularUser.id, nftHolder: false }, hashReg, { timestamp: day1Ts, streak: 1 });
    assert.equal(sReg.totalPoints, 10, "Regular user receives normal 10 points");

    // Verify base and bonus recorded separately in point_awards
    const awards0 = await db.select().from(pointAwardsTable).where(eq(pointAwardsTable.userId, teamUsers[0].id));
    assert.equal(awards0.find((a) => a.source === "checkin" && a.sourceRef === hash1).points, 10);
    assert.equal(awards0.find((a) => a.source === "checkin-team-boost" && a.sourceRef === hash1).points, 100);
    assert.equal(awards0.find((a) => a.source === "checkin-team-boost" && a.sourceRef === hash2).points, 200);

    // 4. Verify Foot Spa game +150% boost (Wash Feet base 5 -> +8 bonus = 13 total) vs regular user (5)
    const gameHashTeam = `0x${randomBytes(32).toString("hex")}`;
    const gameHashReg = `0x${randomBytes(32).toString("hex")}`;
    const gameResTeam = await saveVerifiedGameReward(teamUsers[1].id, gameHashTeam, {
      points: 5,
      invites: 0,
      timestamp: day1Ts,
      actionType: 1,
    });
    assert.equal(gameResTeam.pointsAwarded, 13, "Team member Wash Feet 5 base + 8 bonus = 13");

    const gameResReg = await saveVerifiedGameReward(regularUser.id, gameHashReg, {
      points: 5,
      invites: 0,
      timestamp: day1Ts,
      actionType: 1,
    });
    assert.equal(gameResReg.pointsAwarded, 5, "Regular user Wash Feet receives normal 5 points");

    // 5. Verify server-side expiration cutoff
    const activeStatus = await getTeamBoostStatusForUser(teamUsers[0].id, new Date("2026-12-29T23:59:59.000Z"));
    assert.ok(activeStatus && activeStatus.active === true);
    assert.equal(activeStatus.invitationRewardPoints, 5000);
    assert.equal(activeStatus.accountWideBonusPercent, 150);

    const expiredStatus = await getTeamBoostStatusForUser(teamUsers[0].id, new Date("2026-12-30T00:00:00.000Z"));
    assert.equal(expiredStatus, null, "Boost status stops after December 29, 2026 23:59:59 UTC");

    const expiredBoost = await getActiveTeamBoost(db, teamUsers[0].id, new Date("2026-12-30T00:00:00.000Z"));
    assert.equal(expiredBoost, null, "getActiveTeamBoost returns null after expiration");

    console.log("teamBoosts.integration.test.mjs passed");
  } finally {
    if (createdUserIds.length > 0) {
      await db.transaction(async (tx) => {
        await tx.delete(teamMemberBoostEventsTable).where(inArray(teamMemberBoostEventsTable.userId, createdUserIds));
        await tx.delete(teamMemberBoostsTable).where(inArray(teamMemberBoostsTable.userId, createdUserIds));
        await tx.delete(notificationsTable).where(inArray(notificationsTable.userId, createdUserIds));
        await tx.delete(pointAwardsTable).where(inArray(pointAwardsTable.userId, createdUserIds));
        await tx.delete(chainRewardClaimsTable).where(inArray(chainRewardClaimsTable.userId, createdUserIds));
        await tx.delete(streakShieldsTable).where(inArray(streakShieldsTable.userId, createdUserIds));
        await tx.delete(streaksTable).where(inArray(streaksTable.userId, createdUserIds));
        await tx.delete(inviteCodesTable).where(inArray(inviteCodesTable.ownerId, createdUserIds));
        await tx.delete(usersTable).where(inArray(usersTable.id, createdUserIds));
      });
    }
    await pool.end();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
