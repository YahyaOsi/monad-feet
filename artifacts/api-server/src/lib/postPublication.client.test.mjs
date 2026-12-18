// Deterministic tests of the real client hook. No wallet, RPC, DB or browser
// is contacted. Bundle in-memory with its external boundaries substituted.
import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

const clientDir = fileURLToPath(new URL("../../../monad-feet/src/", import.meta.url));
const mocks = {
  react: `export const useEffect=()=>{}; export const useRef=x=>({current:x}); export const useState=x=>[typeof x==='function'?x():x,()=>{}];`,
  wagmi: `export const useAccount=()=>({address:globalThis.__pub.wallet,chainId:143}); export const usePublicClient=()=>({waitForTransactionReceipt:async()=>({status:globalThis.__pub.receipt})});`,
  "@/context/UserContext": `export const useUser=()=>({user:{walletAddress:globalThis.__pub.wallet}});`,
  "@/lib/useContractActions": `export const useContractActions=()=>({createPostOnChain:async(id,uri,onSubmitted,assertCurrent,beforeWrite)=>{if(globalThis.__pub.preflightError)throw globalThis.__pub.preflightError;await beforeWrite?.();globalThis.__pub.writes++;if(globalThis.__pub.walletError)throw globalThis.__pub.walletError;onSubmitted(globalThis.__pub.hash);return globalThis.__pub.hash;}});`,
  "@/lib/analytics": `export const trackProductEvent=event=>globalThis.__pub.events.push(event);`,
  "@tanstack/react-query": `export const useQueryClient=()=>({invalidateQueries:async()=>{globalThis.__pub.invalidated++;}});`,
};
const bundle = await build({
  entryPoints: [clientDir + "hooks/usePostPublication.ts"],
  bundle: true, write: false, format: "esm", platform: "node",
  define: { "import.meta.env.BASE_URL": '"/"' },
  plugins: [{ name: "test-boundaries", setup(builder) {
    builder.onResolve({ filter: /.*/ }, args => {
      if (mocks[args.path]) return { path: args.path, namespace: "mock" };
      if (args.path.startsWith("@/")) return { path: clientDir + args.path.slice(2) + ".ts" };
    });
    builder.onLoad({ filter: /.*/, namespace: "mock" }, args => ({ contents: mocks[args.path], loader: "js" }));
  } }],
});
const { usePostPublication } = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64"));
const wallet = "0x" + "11".repeat(20);
const hash = "0x" + "ab".repeat(32);
const key = `mf-publication:143:0x616929d84ed483a26a568fc97a364e5c5ecbe39d:${wallet}`;
const draft = { postId: 98, contentUri: "original", content: "original caption", imageUrl: "/api/storage/original", isPaid: true };
function setup({ anchored = true, status = 200, finalStatus = 200, storedHash, receipt = "success", rejectFirstHash = false, state = "prepared", preflightError, localState, walletError, lostClaims = 0, cancellationFails = false, empty = false } = {}) {
  const items = new Map(empty ? [] : [[key, JSON.stringify({ ...draft, submissionState: localState, ...(storedHash ? { hash: storedHash } : {}) })]]);
  globalThis.__pub = { wallet, hash, writes: 0, invalidated: 0, receipt, requests: [], events: [], preflightError, walletError };
  globalThis.localStorage = { getItem: key => items.get(key) ?? null, setItem: (key, value) => items.set(key, value), removeItem: key => items.delete(key) };
  globalThis.window = new EventTarget();
  globalThis.fetch = async (url, init) => {
    globalThis.__pub.requests.push({ url, body: init.body ? JSON.parse(init.body) : undefined, method: init.method });
    if (init.method === "DELETE") return { ok: true, status: 200, json: async () => ({ deleted: true }) };
    if (url.endsWith("/prepare")) {
      return { ok:true,status:200,json:async()=>({ ...draft, submissionState:"prepared",submissionVersion:0 }) };
    }
    if (url.endsWith("/drafts/submission")) {
      const body = JSON.parse(init.body);
      if (body.action === "start" && lostClaims-- > 0) throw new TypeError("Failed to fetch");
      if (body.action === "cancel-start") {
        if (cancellationFails) throw new TypeError("Failed to fetch");
        return { ok:true,status:200,json:async()=>({ submissionVersion:2, submissionState:"prepared" }) };
      }
      return { ok:true,status:200,json:async()=>({submissionVersion:1,submissionState:body.action==="declined"?"prepared":"submitting"}) };
    }
    const recover = url.endsWith("/recover");
    const code = !recover && rejectFirstHash && JSON.parse(init.body).txHash !== hash ? 422 : recover ? status : finalStatus;
    return { ok: code === 200, status: code, json: async () => code !== 200 ? { error: "RPC unavailable" } :
      recover ? { anchored, txHash: anchored ? hash : null, state } : { id: 98 } };
  };
  return { hook: usePostPublication(), items, state: globalThis.__pub };
}
test("hash missing after wallet confirmation: recover then finalize original content, never sign again", async () => {
  const f = setup();
  assert.deepEqual(await f.hook.publish(), { id: 98 });
  assert.equal(f.state.writes, 0);
  assert.equal(f.items.has(key), false);
  assert.equal(f.state.invalidated, 1);
  assert.deepEqual(f.state.events, ["exclusive_post_created"]);
  assert.deepEqual(f.state.requests[1].body, { postId: 98, txHash: hash, content: draft.content, imageUrl: draft.imageUrl, isPaid: true, authorWalletAddress: wallet });
});
test("recovery outage cannot trigger another wallet transaction or lose draft", async () => {
  const f = setup({ status: 503 });
  await assert.rejects(f.hook.publish(), /RPC unavailable/);
  assert.equal(f.state.writes, 0);
  assert.equal(JSON.parse(f.items.get(key)).content, draft.content);
});
test("finalization failure retains recovered hash for later retry", async () => {
  const f = setup({ finalStatus: 503 });
  await assert.rejects(f.hook.publish(), /RPC unavailable/);
  assert.equal(f.state.writes, 0);
  assert.equal(JSON.parse(f.items.get(key)).hash, hash);
  assert.deepEqual(f.state.events, []);
});
test("confirmed-hash fallback bypasses discovery, but still finalizes through server verification", async () => {
  const f = setup({ status: 503 });
  await f.hook.publish(undefined, hash);
  assert.equal(f.state.writes, 0);
  assert.equal(f.state.requests.length, 1);
  assert.equal(f.state.requests[0].url, "/api/posts");
});
test("unsigned draft is cleared only after server deletion", async () => {
  const f = setup({ localState: "prepared" });
  await f.hook.deleteDraft();
  assert.equal(f.items.has(key), false);
  assert.deepEqual(f.state.requests.map(r => [r.method, r.url]), [["DELETE", "/api/posts/drafts/98"]]);
});
test("server-confirmed reverted draft without a hash can be deleted", async () => {
  const f = setup({ localState: "reverted" });
  await f.hook.deleteDraft();
  assert.equal(f.items.has(key), false);
  assert.deepEqual(f.state.requests.map(r => [r.method, r.url]), [["DELETE", "/api/posts/drafts/98"]]);
});
test("uncertain drafts without a hash can be removed without another signature", async () => {
  const f = setup({ localState: "submitting" });
  await f.hook.deleteDraft();
  assert.equal(f.items.has(key), false);
  assert.equal(f.state.requests.length, 1);
  assert.equal(f.state.writes, 0);
});
test("reverted draft with a transaction hash cannot be deleted", async () => {
  const f = setup({ localState: "reverted", storedHash: hash });
  await assert.rejects(f.hook.deleteDraft(), /recorded transaction hash/);
  assert.ok(f.items.has(key));
  assert.equal(f.state.requests.length, 0);
});
test("failed server deletion retains the local draft and does not report success", async () => {
  const f = setup({ localState: "prepared" });
  globalThis.fetch = async () => ({ ok: false, status: 409, json: async () => ({ error: "Transaction still pending" }) });
  await assert.rejects(f.hook.deleteDraft(), /Transaction still pending/);
  assert.ok(f.items.has(key));
  assert.equal(f.state.invalidated, 0);
});
test("deleting another safe draft does not clear the current composer", async () => {
  const f = setup({ localState: "prepared" });
  await f.hook.deleteDraft({ ...draft, postId: 99, submissionState: "prepared" });
  assert.equal(JSON.parse(f.items.get(key)).postId, 98);
  assert.equal(f.state.invalidated, 1);
});
test("hashless unknown and pending drafts can request removal without signing", async () => {
  for (const localState of ["unknown", "pending"]) {
    const f = setup({ localState });
    await f.hook.deleteDraft();
    assert.equal(f.items.has(key), false);
    assert.equal(f.state.requests.length, 1);
    assert.equal(f.state.writes, 0);
  }
});
test("unanchored draft requests one signature, persists and finalizes", async () => {
  const f = setup({ anchored: false });
  await f.hook.publish();
  assert.equal(f.state.writes, 1);
  assert.equal(f.items.has(key), false);
});
test("reverted receipt keeps draft but removes failed hash for an explicit retry", async () => {
  const f = setup({ storedHash: hash, receipt: "reverted", state: "reverted" });
  await assert.rejects(f.hook.publish(), /reverted/);
  assert.equal(f.state.writes, 0);
  assert.equal(JSON.parse(f.items.get(key)).hash, undefined);
});
test("historical card replaces a stale stored hash automatically and never asks to sign again", async () => {
  const f = setup({ storedHash: "0x" + "cd".repeat(32) });
  await f.hook.publish({ legacyPostId: 98 });
  assert.equal(f.state.writes, 0);
  assert.equal(f.state.requests[0].url, "/api/posts/recover");
  assert.equal(f.state.requests[1].body.txHash, hash);
  assert.equal(f.items.has(key), false);
});
test("Feed retry recovers a mismatched saved hash after server rejection without another signature", async () => {
  const f = setup({ storedHash: "0x" + "cd".repeat(32), rejectFirstHash: true });
  await f.hook.publish();
  assert.equal(f.state.writes, 0);
  assert.deepEqual(f.state.requests.map(r => r.url), ["/api/posts", "/api/posts/recover", "/api/posts"]);
  assert.equal(f.state.requests[2].body.txHash, hash);
  assert.equal(f.items.has(key), false);
});
test("negative chain check after mismatched hash preserves that reference without automatic signing", async () => {
  const wrong = "0x" + "cd".repeat(32);
  const f = setup({ anchored: false, storedHash: wrong, rejectFirstHash: true });
  await assert.rejects(f.hook.publish(), /paste the original transaction hash/);
  assert.equal(f.state.writes, 0);
  assert.equal(JSON.parse(f.items.get(key)).hash, wrong);
});
test("recovery outage after mismatched hash keeps the original reference and cannot sign", async () => {
  const wrong = "0x" + "cd".repeat(32);
  const f = setup({ status: 503, storedHash: wrong, rejectFirstHash: true });
  await assert.rejects(f.hook.publish(), /RPC unavailable/);
  assert.equal(f.state.writes, 0);
  assert.equal(JSON.parse(f.items.get(key)).hash, wrong);
});
test("cross-device unknown or pending submissions never request another wallet transaction", async () => {
  for (const state of ["unknown", "submitting", "pending"]) {
    const f = setup({ anchored: false, state });
    await assert.rejects(f.hook.publish(), /Start a new post/);
    assert.equal(f.state.writes, 0);
    assert.ok(f.items.has(key));
  }
});
test("wallet/RPC preflight failure happens before submission intent is acquired", async () => {
  const f=setup({anchored:false,preflightError:new Error("Synthetic deployment RPC outage")});
  await assert.rejects(f.hook.publish(),/Synthetic deployment RPC outage/);
  assert.equal(f.state.writes,0);
  assert.equal(f.state.requests.some(r=>r.url.endsWith("/drafts/submission")),false);
  assert.ok(f.items.has(key));
});
test("revert is released only after the server acknowledges its verified receipt", async () => {
  const f=setup({anchored:false,storedHash:hash,receipt:"reverted",state:"pending"});
  // Local revert detection alone does not drop the cross-device reference.
  await assert.rejects(f.hook.publish(),/could not release this submission safely/);
  assert.equal(JSON.parse(f.items.get(key)).hash,hash);
  assert.equal(f.state.writes,0);
});
test("a restored server draft recovers its original receipt with empty browser storage", async () => {
  const f = setup();
  f.items.clear();
  await f.hook.selectDraft(draft);
  await f.hook.publish();
  assert.equal(f.state.writes, 0);
  assert.equal(f.items.size, 0);
});
test("new post goes directly from preparation to intent and wallet without receipt discovery", async () => {
  const f = setup({ status: 503, empty: true });
  await f.hook.publish({ content: draft.content, imageUrl: draft.imageUrl, isPaid: true });
  assert.equal(f.state.writes, 1);
  assert.equal(f.state.requests[0].url, "/api/posts/prepare");
  assert.equal(f.state.requests[1].body.action, "start");
  assert.equal(f.state.requests.some(r => r.url.endsWith("/recover")), false);
});
test("a lost start response uses the same attempt and opens the wallet only once", async () => {
  const f = setup({ localState: "prepared", lostClaims: 1 });
  await f.hook.publish();
  const starts = f.state.requests.filter(r => r.body?.action === "start");
  assert.equal(starts.length, 2);
  assert.deepEqual(starts[0].body, starts[1].body);
  assert.equal(f.state.writes, 1);
});
test("two lost start responses cancel before the wallet is called and leave a retryable draft", async () => {
  const f = setup({ localState: "prepared", lostClaims: 2 });
  await assert.rejects(f.hook.publish(), /before the wallet opened/);
  assert.equal(f.state.writes, 0);
  assert.equal(JSON.parse(f.items.get(key)).submissionState, "prepared");
  assert.equal(JSON.parse(f.items.get(key)).submissionVersion, 2);
});
test("if cancellation also cannot reach the server, do not open the wallet", async () => {
  const f = setup({ localState: "prepared", lostClaims: 2, cancellationFails: true });
  await assert.rejects(f.hook.publish(), /Couldn’t reach MoFeet/);
  assert.equal(f.state.writes, 0);
  assert.equal(JSON.parse(f.items.get(key)).submissionState, "unknown");
});
test("explicit nested wallet rejection releases its own intent; unknown wallet failures do not", async () => {
  const declined = setup({ localState: "prepared", walletError: new Error("Wallet failed", { cause: { code: 4001 } }) });
  await assert.rejects(declined.hook.publish(), /wallet request was declined/);
  assert.equal(declined.state.requests.at(-1).body.action, "declined");
  assert.equal(JSON.parse(declined.items.get(key)).submissionState, "prepared");
  const uncertain = setup({ localState: "prepared", walletError: new TypeError("Failed to fetch") });
  await assert.rejects(uncertain.hook.publish(), /Check wallet activity/);
  assert.equal(uncertain.state.requests.at(-1).body.action, "start");
  assert.equal(JSON.parse(uncertain.items.get(key)).submissionState, "submitting");
});
