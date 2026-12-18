import { test } from "node:test";
import assert from "node:assert/strict";
import { encodeAbiParameters, toFunctionSelector } from "viem";
import { hasChogNft, CHOG_COLLECTION } from "./chog.ts";

test("CHOG ownership verifies chain and ERC721, fails closed, and fresh reads bypass cache", async () => {
  const original = globalThis.fetch;
  let chain = "0x8f", code = "0x6000", supported = true, balance = 1n, calls = 0;
  globalThis.fetch = async (_url, options) => {
    const request = JSON.parse(options.body);
    let result;
    if (request.method === "eth_chainId") result = chain;
    else if (request.method === "eth_getCode") {
      assert.equal(request.params[0].toLowerCase(), CHOG_COLLECTION);
      result = code;
    } else if (request.method === "eth_call") {
      assert.equal(request.params[0].to.toLowerCase(), CHOG_COLLECTION);
      const data = request.params[0].data;
      if (data.startsWith(toFunctionSelector("supportsInterface(bytes4)")))
        result = encodeAbiParameters([{ type: "bool" }], [supported]);
      else if (data.startsWith(toFunctionSelector("balanceOf(address)"))) {
        calls++;
        result = encodeAbiParameters([{ type: "uint256" }], [balance]);
      } else throw new Error("Unexpected NFT method");
    } else throw new Error("Unexpected RPC call");
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: request.id, result }),
      { headers: { "Content-Type": "application/json" } });
  };
  const wallet = `0x${"77".repeat(20)}`;
  try {
    assert.equal(await hasChogNft("not an address", true), false);
    assert.equal(await hasChogNft(wallet, true), true);
    balance = 0n;
    assert.equal(await hasChogNft(wallet), true, "normal member reads have a bounded cache");
    assert.equal(calls, 1);
    assert.equal(await hasChogNft(wallet, true), false, "signup must bypass stale positive cache");
    chain = "0x1";
    await assert.rejects(hasChogNft(wallet, true), /Wrong NFT network/);
    chain = "0x8f"; code = "0x";
    await assert.rejects(hasChogNft(wallet, true), /collection unavailable/);
    code = "0x6000"; supported = false;
    await assert.rejects(hasChogNft(wallet, true), /collection unavailable/);
  } finally { globalThis.fetch = original; }
});
