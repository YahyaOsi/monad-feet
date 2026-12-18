import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const script = readFileSync(new URL("./monad-feet-browser-wallet.js", import.meta.url), "utf8");
const runtime = readFileSync(new URL("./monad-registry-runtime.hex", import.meta.url), "utf8").trim();
const registry = "0x616929D84ED483a26a568fC97A364e5c5eCBe39D";
const wallet = "0x1111111111111111111111111111111111111111";

function browser(storage = new Map()) {
  const window = new EventTarget();
  window.fetch = () => { throw new Error("The fixture must not make a network request"); };
  runInNewContext(script, { window, URL, Request, Response, EventTarget, Event,
    CustomEvent, queueMicrotask, location: new URL("https://fixture.example"),
    sessionStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: key => storage.delete(key),
    },
  });
  window.__MF_TEST_WALLET__.setRuntimeCode(runtime);
  const request = (method, params) => window.ethereum.request({ method, params });
  const rpc = async (method, params) => (await (await window.fetch("https://rpc.monad.xyz", {
    method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  })).json());
  return { fixture: window.__MF_TEST_WALLET__, request, rpc };
}

test("wallet fixture rejects by default and never accepts real payment methods", async () => {
  const { fixture, request, rpc } = browser();
  assert.equal((await request("eth_accounts")).length, 0);
  assert.equal((await request("eth_requestAccounts"))[0], wallet);
  const tx = { from: wallet, to: registry, data: "0x725009d3" };
  await assert.rejects(request("eth_sendTransaction", [tx]), { code: 4001 });
  fixture.setTransactionMode("accept");
  for (const changed of [{ value: "0x1" }, { to: wallet }, { data: "0x00000000" }, { from: registry }]) {
    await assert.rejects(request("eth_sendTransaction", [{ ...tx, ...changed }]), { code: 4001 });
  }
  for (const method of ["eth_sendRawTransaction", "wallet_sendCalls"]) {
    await assert.rejects(request(method), { code: 4001 });
    assert.equal((await rpc(method, [])).error.code, -32000);
  }
  assert.equal(fixture.hashes.length, 0);
});

test("synthetic social receipts and permissions survive a tab reload without signing again", async () => {
  const storage = new Map();
  const first = browser(storage);
  assert.equal((await first.rpc("eth_getCode", [registry])).result, runtime);
  await first.request("eth_requestAccounts");
  first.fixture.setTransactionMode("accept");
  const tx = { from: wallet, to: registry, data: "0x725009d3" };
  const hash = await first.request("eth_sendTransaction", [tx]);
  const reloaded = browser(storage);
  assert.equal((await reloaded.request("eth_accounts"))[0], wallet);
  assert.equal((await reloaded.rpc("eth_getTransactionReceipt", [hash])).result.transactionHash, hash);
  assert.equal(reloaded.fixture.attempts.length, 0);
  await assert.rejects(reloaded.request("eth_sendTransaction", [tx]), { code: 4001 });
  reloaded.fixture.setTransactionMode("accept");
  assert.notEqual(await reloaded.request("eth_sendTransaction", [tx]), hash);
});

test("synthetic game mode rejects by default and accepts only exact action fees", async () => {
  const { fixture, request, rpc } = browser();
  const calldata = action => `0x69c3b6e2${BigInt(action).toString(16).padStart(64, "0")}`;
  const tx = (action, value) => ({ from: wallet, to: registry, data: calldata(action), value });
  await request("eth_requestAccounts");
  fixture.setTransactionMode("accept");
  await assert.rejects(request("eth_sendTransaction", [tx(1, "0x13d8616c6ccf0000")]), { code: 4001 });
  assert.equal(fixture.attempts.length, 1, "no game transaction is accepted before explicit fixture opt-in");

  fixture.setSyntheticGameMode(true);
  const prices = { 1: "0x13d8616c6ccf0000", 2: "0xc673ce3c40160000", 3: "0x7c0860e5a80dc0000" };
  for (const action of [1, 2, 3]) {
    const hash = await request("eth_sendTransaction", [tx(action, prices[action])]);
    const receipt = await rpc("eth_getTransactionReceipt", [hash]);
    assert.equal(receipt.result.status, "0x1");
    assert.equal(receipt.result.from, wallet);
    assert.equal(receipt.result.to.toLowerCase(), registry.toLowerCase());
  }
  for (const bad of [tx(1, prices[2]), tx(4, "0x0"), { ...tx(1, prices[1]), to: wallet }]) {
    await assert.rejects(request("eth_sendTransaction", [bad]), { code: 4001 });
  }
  const checkin = await request("eth_sendTransaction", [{ from: wallet, to: registry, data: "0xd8edeb1b", value: "0x0" }]);
  assert.equal((await rpc("eth_getTransactionReceipt", [checkin])).result.status, "0x1");
  assert.equal(fixture.hashes.length, 4);
});
