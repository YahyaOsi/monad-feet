import { test } from "node:test";
import { strict as assert } from "node:assert";
import { encodeFunctionData, encodeEventTopics, encodeAbiParameters, parseAbiParameters, parseEther } from "viem";
import { gameAbi, validateRewardReceipt, validateRelayedCheckinReceipt, verifyRewardReceipt, gameActionState, InvalidReceiptError } from "./gameChain.ts";
import { REGISTRY } from "./chainConfig.ts";

const wallet = "0x1111111111111111111111111111111111111111";
const hash = `0x${"ab".repeat(32)}`;
const blockHash = `0x${"cd".repeat(32)}`;
const timestamp = 1790726400n;
function fixture(action = 1, points = 5n, invite = false) {
  const tx = {
    chainId: 143, from: wallet, to: REGISTRY, value: parseEther(["1.43", "14.3", "143"][action - 1]),
    input: encodeFunctionData({ abi: gameAbi, functionName: "playFeetGame", args: [action] }), hash, blockHash, blockNumber: 123n,
  };
  const logs = [{
    address: REGISTRY,
    topics: encodeEventTopics({ abi: gameAbi, eventName: "GamePlayed", args: { user: wallet } }),
    data: encodeAbiParameters(parseAbiParameters("uint8, uint256, uint256"), [action, points, timestamp]),
  }];
  if (invite) logs.push({
    address: REGISTRY,
    topics: encodeEventTopics({ abi: gameAbi, eventName: "InviteEarned", args: { user: wallet } }),
    data: encodeAbiParameters(parseAbiParameters("uint256"), [timestamp]),
  });
  return { tx, receipt: { status: "success", from: wallet, to: REGISTRY, logs, transactionHash: hash, blockHash, blockNumber: 123n } };
}
test("all 30 valid game point awards and fees verify", () => {
  for (let action = 1; action <= 3; action++) for (let count = 0; count < 10; count++) {
    const points = BigInt([5, 7, 15][action - 1] * 2 ** count);
    const { tx, receipt } = fixture(action, points);
    assert.equal(validateRewardReceipt("game", wallet, tx, receipt, timestamp).points, Number(points));
  }
});
test("one matching invite event grants exactly one invite", () => {
  const { tx, receipt } = fixture(1, 80n, true);
  assert.equal(validateRewardReceipt("game", wallet, tx, receipt, timestamp).invites, 1);
});
test("reject wrong sender, chain, destination, value, revert and mismatched block", () => {
  const { tx, receipt } = fixture();
  for (const patch of [
    { from: REGISTRY }, { chainId: 1 }, { to: wallet }, { value: 0n }, { blockHash: hash },
  ]) assert.throws(() => validateRewardReceipt("game", wallet, { ...tx, ...patch }, receipt, timestamp), InvalidReceiptError);
  assert.throws(() => validateRewardReceipt("game", wallet, tx, { ...receipt, status: "reverted" }, timestamp), InvalidReceiptError);
});
test("reject invalid points, event timestamp, duplicate game/invite events", () => {
  const invalid = fixture(1, 6n);
  assert.throws(() => validateRewardReceipt("game", wallet, invalid.tx, invalid.receipt, timestamp), InvalidReceiptError);
  const { tx, receipt } = fixture(1, 5n, true);
  assert.throws(() => validateRewardReceipt("game", wallet, tx, receipt, timestamp + 1n), InvalidReceiptError);
  for (const index of [0, 1]) assert.throws(() =>
    validateRewardReceipt("game", wallet, tx, { ...receipt, logs: [...receipt.logs, receipt.logs[index]] }, timestamp), InvalidReceiptError);
});
test("UTC rollover resets EACH action, daily cap is ten, lifetime total retained", () => {
  const day = timestamp / 86400n;
  assert.deepEqual(gameActionState(day, [day, 10, 3, 0, 13n]).map(a => [a.remaining, a.nextPoints]), [[0, 0], [7, 56], [10, 30]]);
  assert.deepEqual(gameActionState(day + 1n, [day, 10, 3, 0, 13n]).map(a => [a.count, a.nextPoints]), [[0, 5], [0, 7], [0, 30]]);
});
test("check-in must be matching nonpayable calldata and one timestamped event", () => {
  const { tx, receipt } = fixture();
  tx.value = 0n;
  tx.input = encodeFunctionData({ abi: gameAbi, functionName: "dailyCheckin" });
  receipt.logs = [{
    address: REGISTRY,
    topics: encodeEventTopics({ abi: gameAbi, eventName: "StreakCheckin", args: { user: wallet } }),
    data: encodeAbiParameters(parseAbiParameters("uint256, uint256, uint256"), [7n, 40n, timestamp]),
  }];
  assert.equal(validateRewardReceipt("checkin", wallet, tx, receipt, timestamp).streak, 7);
  assert.throws(() => validateRewardReceipt("game", wallet, tx, receipt, timestamp), InvalidReceiptError);
});

function relayedCheckin() {
  const f = fixture();
  const relayer = "0x2222222222222222222222222222222222222222";
  const manager = "0x3333333333333333333333333333333333333333";
  f.tx = { ...f.tx, from: relayer, to: manager, value: 0n, input: "0x12345678" };
  f.receipt = { ...f.receipt, from: relayer, to: manager, logs: [{
    address: REGISTRY,
    topics: encodeEventTopics({ abi: gameAbi, eventName: "StreakCheckin", args: { user: wallet } }),
    data: encodeAbiParameters(parseAbiParameters("uint256, uint256, uint256"), [1n, 25n, timestamp]),
  }] };
  f.inner = { type: "CALL", from: wallet, to: REGISTRY, value: "0x0",
    input: encodeFunctionData({ abi: gameAbi, functionName: "dailyCheckin" }) };
  f.trace = { type: "CALL", from: relayer, to: manager, value: "0x0", input: f.tx.input,
    calls: [{ type: "DELEGATECALL", from: manager, to: relayer, calls: [f.inner] }] };
  return f;
}
test("relayed check-in proves the member's inner call, without relaxing paid games", () => {
  const f = relayedCheckin();
  assert.equal(validateRelayedCheckinReceipt(wallet, f.tx, f.receipt, timestamp, f.trace).streak, 1);
  assert.throws(() => validateRewardReceipt("game", wallet, f.tx, f.receipt, timestamp), InvalidReceiptError);
});
test("relayed check-ins reject spoofed senders, failed ancestors, missing calls and ambiguous evidence", () => {
  for (const mutate of [
    f => f.inner.from = REGISTRY,
    f => f.inner.to = wallet,
    f => f.inner.type = "DELEGATECALL",
    f => f.inner.value = "0x1",
    f => f.inner.input = encodeFunctionData({ abi: gameAbi, functionName: "playFeetGame", args: [1] }),
    f => f.inner.error = "execution reverted",
    f => f.trace.calls[0].error = "execution reverted",
    f => f.trace.error = "execution reverted",
    f => f.trace.calls = [],
    f => f.trace.calls.push(f.inner),
    f => f.trace.from = wallet,
    f => f.trace.to = wallet,
    f => f.trace.input = "0xbad0",
    f => f.trace.value = "0x1",
    f => f.tx.value = 1n,
    f => f.tx.chainId = 1,
    f => f.receipt.status = "reverted",
    f => f.receipt.from = wallet,
    f => f.receipt.to = wallet,
    f => f.receipt.transactionHash = blockHash,
    f => f.receipt.blockHash = hash,
    f => f.receipt.blockNumber = 124n,
    f => f.receipt.logs = [],
    f => f.receipt.logs[0].address = wallet,
    f => f.receipt.logs[0].topics = encodeEventTopics({ abi: gameAbi, eventName: "StreakCheckin", args: { user: REGISTRY } }),
    f => f.receipt.logs[0].data = encodeAbiParameters(parseAbiParameters("uint256, uint256, uint256"), [1n, 25n, timestamp + 1n]),
    f => f.receipt.logs.push(f.receipt.logs[0]),
  ]) {
    const f = relayedCheckin(); mutate(f);
    assert.throws(() => validateRelayedCheckinReceipt(wallet, f.tx, f.receipt, timestamp, f.trace), InvalidReceiptError);
  }
});
test("RPC verification fetches its own trace and rejects noncanonical blocks or unavailable tracing", async () => {
  const f = relayedCheckin();
  let traces = 0;
  const client = {
    getTransactionReceipt: async () => f.receipt,
    getTransaction: async () => f.tx,
    getBlock: async ({ blockNumber }) => { assert.equal(blockNumber, 123n); return { hash: blockHash, timestamp }; },
    request: async args => {
      traces++;
      assert.equal(args.method, "debug_traceTransaction");
      assert.deepEqual(args.params, [hash, { tracer: "callTracer" }]);
      return f.trace;
    },
  };
  const verify = () => verifyRewardReceipt("checkin", hash, wallet, client, async () => {});
  assert.equal((await verify()).streak, 1);
  assert.equal(traces, 1);
  client.getBlock = async () => ({ hash, timestamp });
  await assert.rejects(verify, InvalidReceiptError);
  client.getBlock = async () => ({ hash: blockHash, timestamp });
  client.request = async () => { throw new Error("trace unavailable"); };
  await assert.rejects(verify, /trace unavailable/);
});