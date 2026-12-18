// Explicit opt-in, disposable development schema, synthetic receipt evidence.
// No RPC, wallet signatures, production traffic, or real member writes.
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";
import { once } from "node:events";
import pg from "../../../../lib/db/node_modules/pg/lib/index.js";

test("Daily Drops enforce membership, public selection and atomic replay; Shields preserve rewards", {
  skip: process.env.RUN_DATABASE_TESTS !== "1" || process.env.NODE_ENV === "production",
}, async () => {
  const original = process.env.DATABASE_URL;
  const admin = new pg.Pool({ connectionString: original });
  const schema = `drops_test_${randomBytes(8).toString("hex")}`;
  let pool, server;
  try {
    await admin.query(`CREATE SCHEMA "${schema}"`);
    const { rows: tables } = await admin.query("select tablename from pg_tables where schemaname='public'");
    for (const { tablename: table } of tables) {
      assert.match(table, /^[a-z_][a-z0-9_]*$/);
      await admin.query(`CREATE TABLE "${schema}"."${table}" (LIKE public."${table}" INCLUDING ALL)`);
    }
    const { rows: serials } = await admin.query(
      "select table_name,column_name from information_schema.columns where table_schema=$1 and column_default like 'nextval%'", [schema]);
    for (const { table_name: table, column_name: column } of serials) {
      assert.match(table, /^[a-z_][a-z0-9_]*$/);
      assert.match(column, /^[a-z_][a-z0-9_]*$/);
      const seq = `${table}_${column}_fixture_seq`;
      await admin.query(`CREATE SEQUENCE "${schema}"."${seq}" OWNED BY "${schema}"."${table}"."${column}"`);
      await admin.query(`ALTER TABLE "${schema}"."${table}" ALTER COLUMN "${column}" SET DEFAULT nextval('"${schema}"."${seq}"')`);
    }
    const url = new URL(original);
    url.searchParams.set("options", `-c search_path=${schema}`);
    process.env.DATABASE_URL = url.toString();
    process.env.LOG_LEVEL = "silent";
    ({ pool } = await import("@workspace/db"));
    const { default: app } = await import("../app.ts");
    const { saveVerifiedCheckin } = await import("./checkinClaims.ts");
    const { dailyDrop } = await import("./dailyDrops.ts");
    const { REGISTRY } = await import("./chainConfig.ts");
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const base = `http://127.0.0.1:${server.address().port}`;
    const wallet = `0x${"12".repeat(20)}`, hash = `0x${"ab".repeat(32)}`, token = "ab".repeat(32);
    const { rows: [member] } = await pool.query(
      "insert into users(wallet_address,username,name,registration_tx_hash) values($1,'dropfixture','Drop Fixture',$2) returning id",
      [wallet, hash]);
    await pool.query("insert into verified_registrations(user_id,tx_hash) values($1,$2)", [member.id, hash]);
    await pool.query("insert into wallet_sessions(token_hash,wallet_address,expires_at) values($1,$2,now()+interval '1 hour')",
      [createHash("sha256").update(token).digest("hex"), wallet]);
    const headers = { Cookie: `mf_session=${token}`, Origin: base, "Content-Type": "application/json" };
    const unverifiedWallet = `0x${"34".repeat(20)}`, unverifiedToken = "cd".repeat(32);
    await pool.query("insert into users(wallet_address,username,name) values($1,'unverifiedfixture','Unverified Fixture')", [unverifiedWallet]);
    await pool.query("insert into wallet_sessions(token_hash,wallet_address,expires_at) values($1,$2,now()+interval '1 hour')",
      [createHash("sha256").update(unverifiedToken).digest("hex"), unverifiedWallet]);
    const today = new Date().toISOString().slice(0, 10);
    assert.deepEqual((await dailyDrop()).items, []);
    const { rows: posts } = await pool.query(
      `insert into posts(author_id,content,is_paid,on_chain_tx_hash,chain_verified_at) values
       ($1,'PUBLIC DROP',false,$2,now()), ($1,'PAID SECRET',true,$2,now()), ($1,'UNSIGNED SECRET',false,null,null) returning id`,
      [member.id, hash]);
    const [publicPost, paidPost] = posts;
    const fallback = await dailyDrop();
    assert.equal(fallback.featured, false);
    assert.equal(fallback.items.length, 1);
    assert.equal(fallback.items[0].teaser, "PUBLIC DROP");
    await pool.query("insert into daily_drops(day_key,post_id) values($1,$2)", [today, publicPost.id]);
    assert.equal((await dailyDrop()).featured, true);
    await pool.query("update daily_drops set post_id=$1 where day_key=$2", [paidPost.id, today]);
    assert.equal((await dailyDrop()).featured, false); // Unsafe scheduled items fail closed to public fallback.
    await pool.query("update daily_drops set post_id=$1 where day_key=$2", [publicPost.id, today]);
    const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + 86400000);
    assert.equal((await dailyDrop(tomorrow)).featured, false);
    const guest = await fetch(`${base}/api/public/daily-drop`);
    assert.equal(guest.status, 200);
    assert.equal(JSON.stringify(await guest.json()).includes("SECRET"), false);
    const claim = (data, customHeaders = headers) => fetch(`${base}/api/daily-drop/complete`, {
      method: "POST", headers: customHeaders, body: JSON.stringify(data),
    });
    const input = { dayKey: today, postId: publicPost.id };
    assert.equal((await claim(input, { Origin: base, "Content-Type": "application/json" })).status, 401);
    assert.equal((await claim(input, { ...headers, Cookie: `mf_session=${unverifiedToken}` })).status, 403);
    assert.equal((await claim(input, { ...headers, "x-wallet-address": unverifiedWallet })).status, 403);
    assert.equal((await claim(input, { ...headers, Origin: "https://evil.example" })).status, 403);
    assert.equal((await claim({ ...input, dayKey: "2000-01-01" })).status, 409);
    assert.equal((await claim({ ...input, postId: paidPost.id })).status, 409);
    const results = await Promise.all(Array.from({ length: 6 }, () => claim(input)));
    assert.ok(results.every(r => r.status === 200));
    for (const response of results) assert.equal((await response.json()).completed, true);
    const { rows: [count] } = await pool.query("select count(*)::int as n, sum(points)::int as points, sum(invites)::int as invites from reward_claims");
    assert.deepEqual(count, { n: 1, points: 0, invites: 0 });
    await pool.query("insert into streaks(user_id,total_points) values($1,500)", [member.id]);
    const fakeUser = { id: member.id, nftHolder: false };
    const receipt = day => ({
      timestamp: BigInt(Date.parse(`2026-01-${String(day).padStart(2, "0")}T12:00:00Z`) / 1000),
      streak: day <= 7 ? day : 1,
    });
    for (let d = 1; d <= 7; d++) await saveVerifiedCheckin(fakeUser, `0x${String(d).padStart(64, "0")}`, receipt(d));
    const { rows: [before] } = await pool.query("select total_points, current_streak from streaks where user_id=$1", [member.id]);
    assert.ok(Number(before.total_points) > 500);
    await Promise.all(Array.from({ length: 4 }, () => saveVerifiedCheckin(fakeUser, `0x${"9".padStart(64, "0")}`, receipt(9))));
    const { rows: [shield] } = await pool.query("select * from streak_shields where user_id=$1", [member.id]);
    assert.equal(shield.actual_days, 8);
    assert.equal(shield.protected_streak, 8);
    assert.equal(shield.available, false);
    assert.deepEqual(shield.shielded_days, ["2026-01-08"]);
    const { rows: [after] } = await pool.query("select total_points, current_streak from streaks where user_id=$1", [member.id]);
    assert.equal(after.current_streak, 1); // Chain/reward streak never uses Shield continuity.
    const { rows: [claims] } = await pool.query(
      "select count(*)::int as n, sum(points_awarded) as points from chain_reward_claims where contract_address=$1", [REGISTRY.toLowerCase()]);
    assert.equal(claims.n, 8);
    assert.equal(Number(after.total_points), 500 + Number(claims.points));
    await saveVerifiedCheckin(fakeUser, `0x${"8".padStart(64, "0")}`, { ...receipt(8), streak: 8 });
    const { rows: [repaired] } = await pool.query("select * from streak_shields where user_id=$1", [member.id]);
    assert.equal(repaired.actual_days, 9);
    assert.equal(repaired.available, true);
    assert.deepEqual(repaired.shielded_days, []);
    assert.equal((await pool.query("select count(*)::int as n from invite_codes")).rows[0].n, 0);
    assert.equal((await pool.query("select count(*)::int as n from badges")).rows[0].n, 0);
    // Mint eligibility uses actual evidence, never reward balances or Shields.
    const { getMintChecklist } = await import("@workspace/db/mintChecklist");
    let checklist = await getMintChecklist(member.id);
    assert.equal(checklist.checkinDays, 9);
    assert.equal(checklist.publicPosts, 1);
    assert.equal(checklist.subscriberPosts, 1);
    assert.equal(checklist.eligible, false);
    assert.equal((await pool.query("select creator_id from daily_drop_completions where user_id=$1", [member.id])).rows[0].creator_id, member.id);
    assert.equal(checklist.reviewRequired, true);
    assert.equal((await fetch(`${base}/api/mint/checklist`)).status, 401);
    assert.equal((await fetch(`${base}/api/mint/checklist`, { headers })).status, 200);
    assert.equal((await fetch(`${base}/api/mint/checklist`, { headers: { ...headers, Cookie: `mf_session=${unverifiedToken}` } })).status, 403);
    const { rows: [reader] } = await pool.query("select id from users where wallet_address=$1", [unverifiedWallet]);
    const readerHash = `0x${"ef".repeat(32)}`;
    await pool.query("update users set registration_tx_hash=$1, created_at='2025-01-01' where id=$2", [readerHash, reader.id]);
    await pool.query("insert into verified_registrations(user_id,tx_hash) values($1,$2)", [reader.id, readerHash]);
    await pool.query("insert into streaks(user_id,current_streak,total_points) values($1,999,99999)", [reader.id]);
    await pool.query("insert into streak_shields(user_id,actual_days,protected_streak,available) values($1,999,999,true)", [reader.id]);
    assert.equal((await getMintChecklist(reader.id)).checkinDays, 0);
    // Two distinct UTC days, nonconsecutive. Duplicate receipts on one day do not count twice.
    for (const [n, day] of [[10, 1], [11, 1], [12, 4]]) {
      await pool.query("insert into chain_reward_claims(contract_address,tx_hash,user_id,kind,points_awarded,block_timestamp) values($1,$2,$3,'checkin',0,$4)",
        [REGISTRY.toLowerCase(), `0x${String(n).padStart(64, "0")}`, reader.id, `2026-01-0${day}T12:00:00Z`]);
    }
    assert.equal((await getMintChecklist(reader.id)).checkinDays, 2);
    const { rows: [anotherCreator] } = await pool.query(
      "insert into users(wallet_address,username,name) values($1,'othercreator','Other Creator') returning id", [`0x${"56".repeat(20)}`]);
    await pool.query("insert into invite_codes(code,owner_id,used_by_id,used_at) values('SELFREF',$1,$1,now()),('UNREGISTERED',$1,$2,now()),('CLICKONLY',$1,null,null)",
      [member.id, anotherCreator.id]);
    assert.equal((await getMintChecklist(member.id)).qualifiedReferrals, 0);
    await pool.query("delete from chain_reward_claims where user_id=$1", [reader.id]);
    await pool.query("insert into invite_codes(code,owner_id,used_by_id,used_at) values('REALREF',$1,$2,'2026-01-01')", [member.id, reader.id]);
    checklist = await getMintChecklist(member.id);
    assert.equal(checklist.qualifiedReferrals, 1); // Verified signup needs no check in by the invitee.
    assert.equal(checklist.eligible, true);
    assert.equal((await (await fetch(`${base}/api/mint/checklist`, { headers })).json()).eligible, true);
    assert.equal((await getMintChecklist(reader.id)).eligible, false);
    // Eligibility/status reads did not create a holder badge, subscription or review.
    assert.equal((await pool.query("select count(*)::int as n from badges")).rows[0].n, 0);
    assert.equal((await pool.query("select count(*)::int as n from subscriptions")).rows[0].n, 0);
    assert.equal((await pool.query("select count(*)::int as n from mint_allowlist_reviews")).rows[0].n, 0);
  } finally {
    if (server) {
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
    if (pool) await pool.end();
    process.env.DATABASE_URL = original;
    await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await admin.end();
  }
});
