// Compile a separate candidate and optionally simulate it. Never sends transactions.
import { createRequire } from "node:module";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
const require = createRequire(new URL("../package.json", import.meta.url));
const solc = require("solc");
const apiRequire = createRequire(new URL("../../artifacts/api-server/package.json", import.meta.url));
const {createPublicClient,http,encodeFunctionData,keccak256} = apiRequire("viem");
const root = new URL("../../", import.meta.url);
const sources = Object.fromEntries(["MonadFeetPriceEnforced.sol","PriceEnforcementChecks.sol"].map(name=>[
  name,{content:readFileSync(new URL(`contracts/${name}`,root),"utf8")}]));
const input = {language:"Solidity", sources, settings:{
  optimizer:{enabled:true,runs:200},evmVersion:"osaka",
  outputSelection:{"*":{"*":["abi","evm.bytecode","evm.deployedBytecode","storageLayout"]}},
}};
const output = JSON.parse(solc.compile(JSON.stringify(input)));
const errors = (output.errors??[]).filter(e=>e.severity==="error");
if(errors.length) throw new Error(errors.map(e=>e.formattedMessage).join("\n"));
const candidate = output.contracts["MonadFeetPriceEnforced.sol"].MonadFeetPriceEnforced;
const harness = output.contracts["PriceEnforcementChecks.sol"].PriceEnforcementChecks;
const out = new URL("generated-artifacts/price-enforcement/",root);
mkdirSync(out,{recursive:true});
writeFileSync(new URL("compiler-input.json",out),JSON.stringify(input,null,2));
writeFileSync(new URL("candidate.json",out),JSON.stringify({status:"UNDEPLOYED; NOT APPROVED FOR CUTOVER",
  compiler:solc.version(),...candidate},null,2));
console.log("Candidate compiled:",solc.version());
console.log("Creation bytecode hash:",keccak256(`0x${candidate.evm.bytecode.object}`));
console.log("Runtime template bytes:",candidate.evm.deployedBytecode.object.length/2);
console.log("Runtime template is NOT a deployed runtime pin; substitute verified immutable values after deployment.");
if(process.argv.includes("--simulate")) {
  const client=createPublicClient({transport:http("https://rpc.monad.xyz",{timeout:60000,retryCount:0})});
  if(await client.getChainId()!==143) throw new Error("Wrong chain");
  const harnessAddress=`0x${"33".repeat(20)}`;
  // EVM creates candidate/creator only inside this discarded read-only call.
  await client.call({to:harnessAddress,data:encodeFunctionData({abi:harness.abi,functionName:"run"}),
    gas:15000000n,stateOverride:[{address:harnessAddress,code:`0x${harness.evm.deployedBytecode.object}`,balance:10n**18n},
      {address:"0x23b4c6ddca73ba99045e1c0def939bd41932e773",code:"0x"}]});
  console.log("Read-only EVM harness passed: setter, exact prices, stale price, 88/12, expiry, pause, callback guard, transfer rollback, legacy selector.");
  await client.call({to:harnessAddress,data:encodeFunctionData({abi:harness.abi,functionName:"treasuryRejects"}),
    gas:15000000n,stateOverride:[{address:harnessAddress,code:`0x${harness.evm.deployedBytecode.object}`,balance:10n**18n},
      {address:"0x23b4c6ddca73ba99045e1c0def939bd41932e773",code:"0x5f5ffd"}]});
  console.log("Rejecting treasury simulation passed: creator funds and entitlement rolled back.");
  console.log("Synthetic treasury receiver; no persistent deployment, signature, broadcast or real funds.");
}
