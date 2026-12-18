// Read-only mainnet calls. No private key, signer, broadcast or state writes.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { REGISTRY, TREASURY, REGISTRY_RUNTIME_HASH, CHAIN_ID } from "../../artifacts/api-server/src/lib/chainConfig.ts";
const require = createRequire(new URL("../../artifacts/api-server/package.json", import.meta.url));
const { createPublicClient, http, parseAbi, encodeFunctionData, encodeAbiParameters, keccak256, padHex } = require("viem");
const client = createPublicClient({ transport: http("https://rpc.monad.xyz", { timeout: 20000, retryCount: 1 }) });
const abi = parseAbi(["function feeRecipient() view returns(address)", "function subscribe(address creator) payable"]);
assert.equal(await client.getChainId(), CHAIN_ID);
const code = await client.getCode({ address: REGISTRY });
assert.equal(keccak256(code), REGISTRY_RUNTIME_HASH);
assert.equal((await client.readContract({ address: REGISTRY, abi, functionName: "feeRecipient" })).toLowerCase(), TREASURY);
console.log("Live Monad chain, pinned runtime and treasury: matched");
const caller = `0x${"11".repeat(20)}`, creator = `0x${"22".repeat(20)}`;
const registeredSlot = keccak256(encodeAbiParameters([{type:"address"},{type:"uint256"}], [creator,0n]));
const assertValue = value => `0x3460${Number(value).toString(16).padStart(2,"0")}14600a575f5ffd5b00`;
for (const value of [100n, 1n]) {
  const creatorAmount = value * 8800n / 10000n;
  const stateOverride = [
    { address: caller, balance: 10n ** 18n },
    { address: REGISTRY, stateDiff: [{ slot: registeredSlot, value: padHex("0x01", {size:32}) }] },
    { address: creator, code: assertValue(creatorAmount) },
    { address: TREASURY, code: assertValue(value - creatorAmount) },
  ];
  await client.call({ account: caller, to: REGISTRY, value,
    data: encodeFunctionData({abi,functionName:"subscribe",args:[creator]}), stateOverride });
  console.log(`Read-only simulation: ${value} wei accepted, creator ${creatorAmount}, treasury ${value - creatorAmount}`);
}
// Check today's real treasury receiving behavior separately from split stubs.
await client.call({account:caller,to:REGISTRY,value:100n,
  data:encodeFunctionData({abi,functionName:"subscribe",args:[creator]}),
  stateOverride:[
    {address:caller,balance:10n**18n},
    {address:REGISTRY,stateDiff:[{slot:registeredSlot,value:padHex("0x01",{size:32})}]},
    {address:creator,code:assertValue(88n)},
  ]});
console.log("Real treasury accepted the simulated transfer; no transaction was broadcast");
