// Controlled read-only benchmark: synthetic wallets and delayed in-memory reads.
// Never contacts an RPC provider or database, signs, or submits transactions.
// Run: pnpm --filter @workspace/scripts exec tsx testing/leaderboard-performance.mjs
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { createContractPointCache } from "../../artifacts/api-server/src/lib/contractPointCache.ts";
import { readContractPointBatches } from "../../artifacts/api-server/src/lib/leaderboardPoints.ts";

const requests = 8;
const latencyMs = 25;
const delay = () => new Promise(resolve => setTimeout(resolve, latencyMs));
const results = [];

for (const members of [64, 256, 1024]) {
  const wallets = Array.from({ length: members }, (_, index) =>
    `0x${(index + 1).toString(16).padStart(40, "0")}`);
  let oldCalls = 0;
  const oldStart = performance.now();
  // Historical loader: each caller launches its own eight-wide wallet reads.
  await Promise.all(Array.from({ length: requests }, async () => {
    for (let offset = 0; offset < wallets.length; offset += 8) {
      await Promise.all(wallets.slice(offset, offset + 8).map(async () => {
        oldCalls++;
        await delay();
      }));
    }
  }));
  const oldMs = Math.round(performance.now() - oldStart);
  let aggregateCalls = 0, refreshes = 0, active = 0, maxActive = 0;
  const load = createContractPointCache({
    refresh: async (missing, save) => {
      refreshes++;
      await readContractPointBatches(missing, async chunk => {
        aggregateCalls++; active++; maxActive = Math.max(maxActive, active);
        await delay();
        active--;
        return chunk.map(() => ({ registered: true, points: 100n }));
      }, save);
    },
  });
  const start = performance.now();
  const maps = await Promise.all(Array.from({ length: requests }, () => load(wallets)));
  const coldMs = Math.round(performance.now() - start);
  const beforeWarm = aggregateCalls;
  const warmStart = performance.now();
  const warm = await load(wallets);
  const warmMs = Math.round(performance.now() - warmStart);
  assert.equal(refreshes, 1);
  assert.equal(aggregateCalls, Math.ceil(members / 16));
  assert.equal(aggregateCalls - beforeWarm, 0);
  assert.equal(oldCalls, members * requests);
  assert.equal(maxActive, 1);
  assert.equal(warm.size, members);
  for (const balances of maps) {
    assert.equal(balances.size, members);
    assert.deepEqual([...balances], [...maps[0]]);
    assert.ok([...balances.values()].every(balance => balance.points === 100));
  }
  results.push({ members, concurrentRequests: requests, simulatedCallLatencyMs: latencyMs,
    oldMs, coldMs, warmMs, oldCalls, aggregateCalls, refreshes, maxActive });
}

console.log(JSON.stringify({ kind: "controlled-synthetic-not-production", results }, null, 2));
