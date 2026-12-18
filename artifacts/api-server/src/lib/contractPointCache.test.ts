import test from "node:test";
import assert from "node:assert/strict";
import { createContractPointCache } from "./contractPointCache";

test("list, rank and discovery requests share a single cold refresh", async () => {
  let reads = 0;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const load = createContractPointCache<number>({
    refresh: async (wallets, save) => {
      reads++;
      await gate;
      for (const wallet of wallets) save(wallet, 0);
    },
  });
  const requests = [load(["a", "b"]), load(["a", "b"]), load(["b"])];
  release();
  const maps = await Promise.all(requests);
  assert.equal(reads, 1);
  assert.equal(maps[0].get("a"), 0, "verified zero remains a real balance");
  assert.equal(maps[2].get("b"), 0);
});

test("overlapping wallet sets serialize refreshes without duplicating balances", async () => {
  const seen: string[][] = [];
  let active = 0, maxActive = 0;
  const load = createContractPointCache<number>({
    refresh: async (wallets, save) => {
      seen.push(wallets);
      active++; maxActive = Math.max(maxActive, active);
      await new Promise(resolve => setTimeout(resolve, 5));
      for (const wallet of wallets) save(wallet, 10);
      active--;
    },
  });
  await Promise.all([load(["a"]), load(["a", "b"]), load(["b", "c"])]);
  assert.equal(maxActive, 1);
  assert.deepEqual(seen, [["a"], ["b"], ["c"]]);
});

test("failed reads back off rather than triggering a retry storm, then recover", async () => {
  let now = 100, attempts = 0;
  const load = createContractPointCache<number>({
    now: () => now, failureBackoffMs: 50,
    refresh: async (wallets, save) => {
      attempts++;
      if (attempts === 1) throw new Error("RPC unavailable");
      for (const wallet of wallets) save(wallet, 5);
    },
  });
  await assert.rejects(load(["a"]), /RPC unavailable/);
  await assert.rejects(load(["a"]), /RPC unavailable/);
  assert.equal(attempts, 1);
  now += 51;
  assert.equal((await load(["a"])).get("a"), 5);
});

test("refresh failure never fabricates missing balances or serves expired data", async () => {
  let now = 100;
  let fail = false;
  const load = createContractPointCache<number>({
    now: () => now, ttlMs: 10,
    refresh: async (wallets, save) => {
      if (fail) throw new Error("outage");
      for (const wallet of wallets) save(wallet, 20);
    },
  });
  assert.equal((await load(["a"])).get("a"), 20);
  now += 11; fail = true;
  await assert.rejects(load(["a"]), /outage/);
});

test("timed-out callers do not release the in-flight lock or duplicate RPC work", async () => {
  let attempts = 0;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const load = createContractPointCache<number>({
    waitTimeoutMs: 10,
    refresh: async (wallets, save) => {
      attempts++;
      await gate;
      for (const wallet of wallets) save(wallet, 30);
    },
  });
  await assert.rejects(load(["a"]), /timed out/);
  await assert.rejects(load(["a"]), /timed out/);
  assert.equal(attempts, 1);
  release();
  assert.equal((await load(["a"])).get("a"), 30);
  assert.equal(attempts, 1);
});
