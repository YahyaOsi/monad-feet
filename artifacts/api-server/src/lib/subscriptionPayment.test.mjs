import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { encodeFunctionData, encodeEventTopics, encodeAbiParameters, parseAbi, parseAbiParameters, parseEther } from "viem";
import { validateSubscriptionReceipt, verifyPayment } from "../routes/subscriptions.ts";
import { REGISTRY, TREASURY } from "./chainConfig.ts";

const abi = parseAbi([
  "function subscribe(address creator) payable",
  "event Subscribed(address indexed subscriber, address indexed creator, uint256 priceWei, uint256 expiresAt)",
]);
const subscriber = `0x${"11".repeat(20)}`, creator = `0x${"22".repeat(20)}`;
const hash = `0x${"aa".repeat(32)}`, blockHash = `0x${"bb".repeat(32)}`;
const timestamp = BigInt(Math.floor(Date.now() / 1000));
function fixture() {
  return {
    tx: { hash, blockHash, chainId: 143, from: subscriber, to: REGISTRY, value: parseEther("2"),
      input: encodeFunctionData({ abi, functionName: "subscribe", args: [creator] }) },
    receipt: { transactionHash: hash, blockHash, from: subscriber, to: REGISTRY, status: "success", logs: [{
      address: REGISTRY,
      topics: encodeEventTopics({ abi, eventName: "Subscribed", args: { subscriber, creator } }),
      data: encodeAbiParameters(parseAbiParameters("uint256,uint256"), [parseEther("2"), timestamp + 30n * 86400n]),
    }] },
    quote: { createdAt: new Date(Number(timestamp - 10n) * 1000), expiresAt: new Date(Number(timestamp + 10n) * 1000) },
  };
}
function verify(f, price = "2", who = subscriber, to = creator, time = timestamp) {
  return validateSubscriptionReceipt(f.tx, f.receipt, time, hash, who, to, price, f.quote);
}
test("quoted price remains valid regardless of later listing price; recovery uses mining time", () => {
  assert.ok(verify(fixture()));
  assert.equal(verify(fixture(), "3"), null);
});
test("quote boundaries reject before issuance and after expiry", () => {
  const f = fixture();
  f.quote.createdAt = new Date(Number(timestamp + 1n) * 1000);
  assert.equal(verify(f), null);
  f.quote.createdAt = new Date(Number(timestamp - 20n) * 1000);
  f.quote.expiresAt = new Date(Number(timestamp - 1n) * 1000);
  assert.equal(verify(f), null);
});
test("wrong wallet, creator, price, chain, destination, reverted receipt and replay identity fail closed", () => {
  assert.equal(verify(fixture(), "2", creator), null);
  assert.equal(verify(fixture(), "2", subscriber, subscriber), null);
  for (const [field, value] of [["chainId", 1], ["to", creator], ["value", 0n], ["hash", blockHash], ["blockHash", hash], ["input", "0x"]]) {
    const f = fixture(); f.tx[field] = value;
    assert.equal(verify(f), null, field);
  }
  const f = fixture(); f.receipt.status = "reverted"; assert.equal(verify(f), null);
  const g = fixture(); g.receipt.logs = []; assert.equal(verify(g), null);
});

test("forged event participants, amount, emitter and expiry cannot grant access", () => {
  for (const change of [
    { subscriber: creator }, { creator: subscriber }, { value: 1n },
    { expiry: timestamp + 60n }, { emitter: creator },
  ]) {
    const f = fixture();
    f.receipt.logs[0] = {
      address: change.emitter ?? REGISTRY,
      topics: encodeEventTopics({ abi, eventName: "Subscribed",
        args: { subscriber: change.subscriber ?? subscriber, creator: change.creator ?? creator } }),
      data: encodeAbiParameters(parseAbiParameters("uint256,uint256"),
        [change.value ?? parseEther("2"), change.expiry ?? timestamp + 30n * 86400n]),
    };
    assert.equal(verify(f), null);
  }
});
test("one wei cannot redeem a two MON quote even with a matching onchain event", () => {
  const f = fixture();
  f.tx.value = 1n;
  f.receipt.logs[0].data = encodeAbiParameters(parseAbiParameters("uint256,uint256"), [1n, timestamp + 30n * 86400n]);
  assert.equal(verify(f), null);
});
test("a mined in-window payment can be recovered after its quote expires", () => {
  const mined = timestamp - 3600n;
  const f = fixture();
  f.quote = { createdAt: new Date(Number(mined - 20n) * 1000), expiresAt: new Date(Number(mined + 20n) * 1000) };
  f.receipt.logs[0].data = encodeAbiParameters(parseAbiParameters("uint256,uint256"), [parseEther("2"), mined + 30n * 86400n]);
  assert.ok(verify(f, "2", subscriber, creator, mined));
});

test("only a matching reverted RPC receipt returns the retry-safe error", async () => {
  const originalFetch = globalThis.fetch;
  let from = subscriber;
  const runtime = readFileSync(new URL("../../../../scripts/testing/monad-registry-runtime.hex", import.meta.url), "utf8").trim();
  globalThis.fetch = async (_url, options) => {
    const request = JSON.parse(options.body);
    let result;
    if (request.method === "eth_chainId") result = "0x8f";
    else if (request.method === "eth_getCode") result = runtime;
    else if (request.method === "eth_call") result = encodeAbiParameters([{ type: "address" }], [TREASURY]);
    else if (request.method === "eth_getTransactionReceipt") result = {
      transactionHash: hash, blockHash, blockNumber: "0x1", from, to: REGISTRY,
      transactionIndex: "0x0", cumulativeGasUsed: "0x1", gasUsed: "0x1",
      effectiveGasPrice: "0x1", status: "0x0", type: "0x2", logs: [],
      logsBloom: `0x${"00".repeat(256)}`, contractAddress: null,
    };
    else throw new Error(`Unexpected RPC method: ${request.method}`);
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: request.id, result }), {
      headers: { "Content-Type": "application/json" },
    });
  };
  try {
    await assert.rejects(verifyPayment(hash, subscriber, creator, "2", fixture().quote),
      error => error.code === "TRANSACTION_REVERTED");
    from = creator;
    assert.equal(await verifyPayment(hash, subscriber, creator, "2", fixture().quote), null);
  } finally { globalThis.fetch = originalFetch; }
});