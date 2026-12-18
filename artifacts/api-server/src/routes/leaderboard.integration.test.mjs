import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import express from "express";
import { eq, inArray } from "drizzle-orm";
import { db, pool, usersTable, streaksTable, pointAwardsTable } from "@workspace/db";
import { createLeaderboardRouter } from "./leaderboard.ts";
import { ContractPointsUnavailableError } from "../lib/leaderboardPoints.ts";

test("rolling seven-day points use dated awards and match personal rank", {
  skip: process.env.RUN_DATABASE_TESTS !== "1" || process.env.NODE_ENV === "production",
}, async () => {
  const ids = [];
  let failReads = false;
  let calls = 0;
  const chainPoints = new Map();
  const serverApp = express().use(createLeaderboardRouter(async wallets => {
    calls++;
    if (failReads) throw new ContractPointsUnavailableError();
    return new Map(wallets.map(wallet => [wallet.toLowerCase(), chainPoints.get(wallet.toLowerCase()) ?? { points: 0, status: "not_registered" }]));
  }));
  const server = serverApp.listen(0);
  try {
    for (let i = 0; i < 3; i++) {
      const [user] = await db.insert(usersTable).values({
        walletAddress: `0x${randomBytes(20).toString("hex")}`,
        username: `weekly_lb_${randomBytes(8).toString("hex")}`,
      }).returning();
      ids.push(user.id);
      await db.insert(streaksTable).values({ userId: user.id, totalPoints: [500, 80, 20][i] });
    }
    const now = Date.now();
    const currentUtcDate = new Date(now);
    const utcMidnight = new Date(Date.UTC(currentUtcDate.getUTCFullYear(), currentUtcDate.getUTCMonth(), currentUtcDate.getUTCDate()));
    await db.insert(pointAwardsTable).values([
      { userId: ids[0], source: "fixture", sourceRef: "in-window", points: 5, awardedAt: new Date(now - 1_000) },
      { userId: ids[0], source: "fixture", sourceRef: "before-cutoff", points: 100, awardedAt: new Date(now - 7 * 86_400_000 - 2_000) },
      { userId: ids[1], source: "fixture", sourceRef: "same-points", points: 5, awardedAt: new Date(now - 1_000) },
      { userId: ids[2], source: "fixture", sourceRef: "utc-midnight", points: 2, awardedAt: utcMidnight },
    ]);

    const address = server.address();
    const base = `http://127.0.0.1:${address.port}`;
    const listResponse = await fetch(`${base}/leaderboard?period=weekly&sortBy=points`);
    assert.equal(listResponse.status, 200);
    const entries = await listResponse.json();
    const ownEntry = entries.find(entry => entry.userId === ids[0]);
    assert.equal(ownEntry.totalPoints, 5, "lifetime points and pre-window awards are excluded");
    assert.equal(ownEntry.appPoints, 5);
    assert.equal(ownEntry.contractPoints, null);
    assert.equal(ownEntry.contractPointsStatus, "not_included");
    assert.equal(entries.find(entry => entry.userId === ids[2]).totalPoints, 2, "UTC-timestamped award inside the window is counted");
    assert.deepEqual(entries.slice(0, 2).map(entry => entry.userId), ids.slice(0, 2), "ties break by ascending user id");
    assert.deepEqual(entries.map(entry => entry.rank), entries.map((_, i) => i + 1));

    const meResponse = await fetch(`${base}/leaderboard/me?period=weekly`, {
      headers: { "x-wallet-address": `0x${"0".repeat(40)}` },
    });
    assert.equal(meResponse.status, 404, "unknown wallets cannot receive a personal rank");
    const [me] = await db.select().from(usersTable).where(eq(usersTable.id, ids[0]));
    const ownRankResponse = await fetch(`${base}/leaderboard/me?period=weekly`, {
      headers: { "x-wallet-address": me.walletAddress },
    });
    assert.equal(ownRankResponse.status, 200);
    const ownRank = await ownRankResponse.json();
    assert.equal(ownRank.rank, ownEntry.rank);
    assert.equal(ownRank.totalPoints, ownEntry.totalPoints);
    assert.equal(calls, 0, "weekly list and rank never query lifetime contract points");

    const allTimeResponse = await fetch(`${base}/leaderboard?period=alltime&sortBy=points`);
    const allTime = await allTimeResponse.json();
    const allTimeOwn = allTime.find(entry => entry.userId === ids[0]);
    assert.equal(allTimeOwn.appPoints, 500);
    assert.equal(allTimeOwn.contractPoints, 0);
    assert.equal(allTimeOwn.contractPointsStatus, "not_registered");
    assert.equal(allTimeOwn.totalPoints, 500);
    const allTimeMe = await fetch(`${base}/leaderboard/me?period=alltime`, {
      headers: { "x-wallet-address": me.walletAddress },
    });
    const allTimeRank = await allTimeMe.json();
    assert.equal(allTimeRank.rank, allTimeOwn.rank);
    assert.equal(allTimeRank.totalPoints, allTimeOwn.totalPoints);
    assert.equal(allTimeRank.appPoints, allTimeOwn.appPoints);
    assert.equal(allTimeRank.contractPoints, allTimeOwn.contractPoints);
    const [other] = await db.select().from(usersTable).where(eq(usersTable.id, ids[1]));
    chainPoints.set(other.walletAddress.toLowerCase(), { points: 1000, status: "available" });
    const combined = await (await fetch(`${base}/leaderboard?period=alltime`)).json();
    const promoted = combined.find(entry => entry.userId === ids[1]);
    assert.equal(promoted.totalPoints, 1080);
    assert.equal(promoted.appPoints, 80);
    assert.equal(promoted.contractPoints, 1000);
    assert.ok(promoted.rank < combined.find(entry => entry.userId === ids[0]).rank);
    const promotedRank = await (await fetch(`${base}/leaderboard/me`, { headers: { "x-wallet-address": other.walletAddress } })).json();
    assert.equal(promotedRank.rank, promoted.rank);
    assert.equal(promotedRank.totalPoints, promoted.totalPoints);
    failReads = true;
    assert.equal((await fetch(`${base}/leaderboard`)).status, 503);
    assert.equal((await fetch(`${base}/leaderboard/me`, { headers: { "x-wallet-address": me.walletAddress } })).status, 503);
    assert.equal((await fetch(`${base}/leaderboard?period=weekly`)).status, 200);
  } finally {
    await new Promise(resolve => server.close(resolve));
    if (ids.length) await db.transaction(async tx => {
      await tx.delete(pointAwardsTable).where(inArray(pointAwardsTable.userId, ids));
      await tx.delete(streaksTable).where(inArray(streaksTable.userId, ids));
      await tx.delete(usersTable).where(inArray(usersTable.id, ids));
    });
    await pool.end();
  }
});
