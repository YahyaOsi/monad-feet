// Opt-in, disposable database only. Synthetic evidence, no RPC or real wallets.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";

test("mint wallet submission is private, eligible-only, atomic and permanent", {
  skip: process.env.RUN_DATABASE_TESTS !== "1" || process.env.NODE_ENV === "production",
}, async () => {
  assert.match(new URL(process.env.DATABASE_URL).pathname, /^\/isolated_test_[a-f0-9]+$/);
  const { pool } = await import("@workspace/db");
  const { default: app } = await import("../app.ts");
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = `http://127.0.0.1:${server.address().port}`;
  let sequence = 1000;
  const hash = () => `0x${(++sequence).toString(16).padStart(64, "0")}`;
  async function member(hex, verified = true) {
    const wallet = `0x${hex.repeat(40)}`, proof = hash(), token = hex.repeat(64);
    const { rows: [row] } = await pool.query(
      "INSERT INTO users(wallet_address,username,registration_tx_hash) VALUES($1,$2,$3) RETURNING id",
      [wallet, `mint_${hex}`, proof]);
    if (verified) await pool.query("INSERT INTO verified_registrations(user_id,tx_hash) VALUES($1,$2)", [row.id, proof]);
    await pool.query("INSERT INTO wallet_sessions(token_hash,wallet_address,expires_at) VALUES($1,$2,now()+interval '1 hour')",
      [createHash("sha256").update(token).digest("hex"), wallet]);
    return { ...row, wallet, headers: { Cookie: `mf_session=${token}`, Origin: origin, "Content-Type": "application/json" } };
  }
  async function qualify(owner, referralHex) {
    const friend = await member(referralHex);
    await pool.query("INSERT INTO invite_codes(code,owner_id,used_by_id,used_at) VALUES($1,$2,$3,now())",
      [`mint_${owner.id}`, owner.id, friend.id]);
    await pool.query(`INSERT INTO posts(author_id,content,is_paid,on_chain_tx_hash,chain_verified_at)
      VALUES($1,'Synthetic public evidence',false,$2,now()),($1,'Synthetic exclusive evidence',true,$3,now())`,
    [owner.id, hash(), hash()]);
    await pool.query(`INSERT INTO chain_reward_claims(contract_address,tx_hash,user_id,kind,points_awarded,block_timestamp)
      VALUES($1,$2,$3,'checkin',0,now()-interval '2 days'),($1,$4,$3,'checkin',0,now()-interval '1 day')`,
    [`0x${"a".repeat(40)}`, hash(), owner.id, hash()]);
  }
  const request = (owner, method = "GET", data, extra = {}) => fetch(`${origin}/api/mint/wallet`, {
    method, headers: { ...owner?.headers, ...extra }, ...(data === undefined ? {} : { body: JSON.stringify(data) }),
  });
  try {
    const a = await member("1"), b = await member("2"), c = await member("3"), unverified = await member("4", false);
    assert.equal((await request(null)).status, 401);
    assert.equal((await request(unverified)).status, 403);
    assert.equal((await request(a, "POST", { confirmed: true })).status, 403);
    assert.equal((await request(a)).status, 200);
    assert.equal((await (await request(a)).json()).walletAddress, null);
    for (const bad of ["not-a-wallet", "0x123", `0x${"0".repeat(40)}`]) {
      assert.equal((await request(a, "POST", { mintAddress: bad, confirmed: true })).status, 400);
    }
    await qualify(a, "5");
    await qualify(b, "6");
    await qualify(c, "7");
    assert.equal((await request(a, "POST", { confirmed: false })).status, 400);
    assert.equal((await request(a, "POST", {})).status, 400);
    assert.equal((await request(a, "POST", { confirmed: true }, { "x-wallet-address": b.wallet })).status, 403);
    // Blank uses the real signed-in app wallet, not a body-supplied owner.
    const first = await request(a, "POST", { mintAddress: "", confirmed: true });
    assert.equal(first.status, 200);
    const savedA = await first.json();
    assert.equal(savedA.walletAddress, a.wallet);
    assert.ok(savedA.submittedAt);
    const retry = await request(a, "POST", { confirmed: true });
    assert.deepEqual(await retry.json(), savedA);
    assert.equal((await request(a, "POST", { mintAddress: b.wallet, confirmed: true })).status, 409);
    assert.deepEqual(await (await request(a)).json(), savedA);
    const alternate = `0x${"b".repeat(40)}`;
    // Alternate mint addresses are intentionally NOT authentication identities.
    const alt = await request(b, "POST", { mintAddress: alternate, confirmed: true });
    assert.equal(alt.status, 200);
    assert.equal((await alt.json()).walletAddress, alternate);
    assert.notEqual((await (await request(b)).json()).walletAddress, savedA.walletAddress);
    const choices = [`0x${"c".repeat(40)}`, `0x${"d".repeat(40)}`];
    const racing = await Promise.all(choices.map(mintAddress => request(c, "POST", { mintAddress, confirmed: true })));
    assert.deepEqual(racing.map(r => r.status).sort(), [200, 409]);
    const winner = await (await request(c)).json();
    assert.ok(choices.includes(winner.walletAddress));
    for (const method of ["PATCH", "PUT", "DELETE"]) assert.equal((await request(a, method)).status, 404);
    assert.deepEqual(await (await request(a)).json(), savedA);
    const { rows } = await pool.query("SELECT count(*)::int AS n FROM mint_wallet_submissions");
    assert.equal(rows[0].n, 3);
  } finally {
    await new Promise(resolve => server.close(resolve));
    await pool.end();
  }
});
