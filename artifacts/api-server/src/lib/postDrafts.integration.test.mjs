import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import express from "express";
import { db, pool, usersTable, verifiedRegistrationsTable, walletSessionsTable, postDraftsTable, postsTable } from "@workspace/db";
import { eq, inArray } from "drizzle-orm";
import { protectApi } from "./walletAuth.ts";
import { createPostDraftRouter } from "../routes/postDrafts.ts";
import postRoutes from "../routes/posts.ts";
import { gameRpc } from "./gameChain.ts";
import { REGISTRY } from "./chainConfig.ts";
import { encodeFunctionData } from "viem";
import { socialAbi } from "./socialChain.ts";

test("owned cross-device drafts stay private and submission intent is acquired once", {
  skip: process.env.RUN_DATABASE_TESTS !== "1" || process.env.NODE_ENV === "production",
}, async () => {
  let server; const ids = [], tokens = [], wallets = [];
  const original = { getBlockNumber: gameRpc.getBlockNumber, readContract: gameRpc.readContract, getTransactionReceipt: gameRpc.getTransactionReceipt, getTransaction: gameRpc.getTransaction };
  try {
    for (let i = 0; i < 2; i++) {
      const hash = `0x${randomBytes(32).toString("hex")}`;
      const [user] = await db.insert(usersTable).values({walletAddress:`0x${randomBytes(20).toString("hex")}`,
        username:`draft_test_${randomBytes(5).toString("hex")}`,registrationTxHash:hash}).returning();
      ids.push(user.id);
      wallets.push(user.walletAddress);
      await db.insert(verifiedRegistrationsTable).values({userId:user.id,txHash:hash});
      const token = randomBytes(32).toString("hex"); tokens.push(token);
      await db.insert(walletSessionsTable).values({tokenHash:createHash("sha256").update(token).digest("hex"),
        walletAddress:user.walletAddress,expiresAt:new Date(Date.now()+60000)});
    }
    const draftIds=[910001,910002,910003];
    const txHash=`0x${"ab".repeat(32)}`;
    await db.insert(postDraftsTable).values(draftIds.map((id,i)=>({id,authorId:ids[i===1?1:0],
      content:`private draft ${i}`,imageUrl:"",isPaid:true,contentUri:`synthetic:${id}`,
      submissionState:i>=2?"unknown":"prepared"})).concat([{id:910004,authorId:ids[0],content:"hash not persisted",
       imageUrl:"",isPaid:false,contentUri:"synthetic:910004",submissionState:"prepared"},
      {id:910005,authorId:ids[0],content:"reverted draft with retained hash",imageUrl:"",isPaid:false,
       contentUri:"synthetic:910005",submissionState:"reverted",submittedTxHash:txHash}]));
    gameRpc.getBlockNumber = async () => 1n;
    gameRpc.readContract = async () => `0x${"00".repeat(20)}`;
    gameRpc.getTransactionReceipt = async () => { const error = new Error("Receipt unavailable"); error.name = "TransactionReceiptNotFoundError"; throw error; };
    const app=express(); app.use(express.json(),protectApi,createPostDraftRouter(),postRoutes);
    server=await new Promise(resolve=>{const s=app.listen(0,"127.0.0.1",()=>resolve(s));});
    const base=`http://127.0.0.1:${server.address().port}`;
    const request=async(path,body,who=0,method=body?"POST":"GET")=>{
      const response=await fetch(base+path,{method,headers:{
        Origin:base,"Content-Type":"application/json",...(who===null?{}:{Cookie:`mf_session=${tokens[who]}`})},
        ...(body?{body:JSON.stringify(body)}:{})});
      return {status:response.status,body:await response.json()};
    };
    assert.equal((await request("/posts/drafts",undefined,null)).status,401);
    const own=await request("/posts/drafts");
    assert.equal(own.status,200);
    assert.deepEqual(own.body.drafts.map(d=>d.postId),[910005,910004,910003,910001]);
    assert.equal(JSON.stringify(own.body).includes("private draft 1"),false);
    assert.equal((await request("/posts/drafts/submission",{postId:910001,action:"start"},1)).status,404);
    assert.equal((await request("/posts/drafts/submission",{postId:910003,action:"start"})).status,409);
    const races=await Promise.all(Array.from({length:4},()=>request("/posts/drafts/submission",{postId:910001,action:"start"})));
    assert.deepEqual(races.map(r=>r.status).sort(),[200,409,409,409]);
    assert.equal((await request("/posts/drafts/submission",{postId:910001,action:"submitted",txHash,submissionVersion:1})).status,200);
    assert.equal((await request("/posts/drafts")).body.drafts.find(d=>d.postId===910001).hash,txHash);
    assert.equal((await request("/posts/drafts/submission",{postId:910001,action:"declined"})).status,409);
    assert.equal((await request("/posts/recover",{postId:910001},1)).status,403);
    assert.equal((await request("/posts/recover",{postId:910001})).body.state,"pending");
    const txFor = (id, uri, from=wallets[0]) => ({ hash:txHash,from,to:REGISTRY,
      input:encodeFunctionData({abi:socialAbi,functionName:"createPost",args:[BigInt(id),uri]}) });
    gameRpc.getTransaction = async () => txFor(910001,"synthetic:910001");
    gameRpc.getTransactionReceipt = async () => ({ status:"reverted",from:wallets[1],to:REGISTRY });
    assert.equal((await request("/posts/recover",{postId:910001})).body.state,"pending","foreign receipt cannot release the submission");
    gameRpc.getTransactionReceipt = async () => ({ status:"reverted",from:wallets[0],to:REGISTRY });
    let resumeSlow, reachedSlow;
    const paused = new Promise(resolve => { resumeSlow = resolve; });
    const reached = new Promise(resolve => { reachedSlow = resolve; });
    let receiptCalls = 0;
    gameRpc.getTransactionReceipt = async () => {
      if (++receiptCalls === 1) { reachedSlow(); await paused; }
      return {status:"reverted",from:wallets[0],to:REGISTRY};
    };
    const slowRecovery = request("/posts/recover",{postId:910001});
    await reached;
    try {
    assert.equal((await request("/posts/recover",{postId:910001})).body.state,"reverted");
    assert.equal((await request("/posts/drafts")).body.drafts.find(d=>d.postId===910001).hash,null);
    assert.equal((await request("/posts/drafts/submission",{postId:910001,action:"start"})).status,200);
    } finally { resumeSlow(); }
    assert.equal((await slowRecovery).body.state,"submitting","delayed revert cannot erase the newer submission");
    assert.equal((await request("/posts/drafts/submission",{postId:910001,action:"start"})).status,409);
    assert.equal((await request("/posts/drafts/submission",{postId:910001,action:"submitted",txHash,submissionVersion:1})).status,409);
    assert.equal((await request("/posts/drafts/submission",{postId:910004,action:"start"})).status,200);
    gameRpc.getTransaction = async () => txFor(910004,"synthetic:910004");
    gameRpc.getTransactionReceipt = async () => ({status:"reverted",from:wallets[0],to:REGISTRY});
    const reconciled=await request("/posts/recover",{postId:910004,txHash,submissionVersion:1});
    assert.equal(reconciled.body.state,"reverted","a hash that never persisted can be checked against the owned draft");
    const remove = (id, who=0) => request(`/posts/drafts/${id}`, undefined, who, "DELETE");
    assert.deepEqual((await remove(910003)).body,{deleted:true},"hashless unknown draft can be removed");
    assert.deepEqual((await remove(910003)).body,{deleted:true},"dismissal is idempotent");
    const [retained] = await db.select().from(postDraftsTable).where(eq(postDraftsTable.id,910003));
    assert.ok(retained.dismissedAt,"recovery record is retained privately");
    assert.equal(retained.submissionState,"unknown","removal does not invent an unsigned state");
    assert.ok(!(await request("/posts/drafts")).body.drafts.some(d=>d.postId===910003),"dismissal persists across list requests");
    assert.equal((await remove(910005)).status,409,"a reverted draft with a retained transaction hash is not removable");
    assert.deepEqual((await remove(910004)).body,{deleted:true},"a server-verified revert with no hash can be removed");
    assert.equal((await remove(910002)).status,404,"foreign ownership is not disclosed");
    const intent = {postId:910002,submissionVersion:0,attemptId:randomUUID()};
    const submit = (action, overrides={}) => request("/posts/drafts/submission",{...intent,action,...overrides},1);
    assert.equal((await submit("start")).body.submissionVersion,1);
    assert.equal((await submit("start")).body.submissionVersion,1,"same invocation can recover its lost start response");
    assert.equal((await submit("start",{attemptId:randomUUID()})).status,409);
    assert.equal((await submit("cancel-start",{attemptId:randomUUID()})).status,409);
    assert.equal((await submit("cancel-start")).body.submissionState,"prepared");
    assert.equal((await submit("start")).status,409,"delayed start cannot reopen a cancelled attempt");
    const cancelledEarly={attemptId:randomUUID(),submissionVersion:2};
    assert.equal((await submit("cancel-start",cancelledEarly)).body.submissionVersion,4);
    assert.equal((await submit("start",cancelledEarly)).status,409,"cancellation arriving before start also fences it out");
    assert.deepEqual((await remove(910002,1)).body,{deleted:true});
    assert.equal((await remove(910002,1)).status,404);
    await db.insert(postDraftsTable).values({ id:910006, authorId:ids[0], content:"Abandoned wallet prompt",
      imageUrl:"", contentUri:"synthetic:910006", submissionState:"prepared" });
    const abandoned={postId:910006,submissionVersion:0,attemptId:randomUUID()};
    assert.equal((await request("/posts/drafts/submission",{...abandoned,action:"start"})).status,200);
    assert.equal((await remove(910006,1)).status,404,"another member cannot dismiss the draft");
    assert.deepEqual((await remove(910006)).body,{deleted:true},"hashless submitting draft can be removed");
    const [archived] = await db.select().from(postDraftsTable).where(eq(postDraftsTable.id,910006));
    assert.equal(archived.submissionState,"submitting");
    assert.equal(archived.submissionVersion,1);
    assert.ok(archived.dismissedAt);
    assert.ok(archived.submissionAttempt,"original wallet attempt remains recoverable");
    assert.equal((await request("/posts/drafts/submission",{...abandoned,action:"cancel-start"})).status,200);
    assert.equal((await request("/posts/drafts/submission",{...abandoned,submissionVersion:2,
      attemptId:randomUUID(),action:"start"})).status,409,"dismissed drafts cannot request a new signature even after cancellation");
    await db.insert(postsTable).values({id:910001,authorId:ids[0],content:"published",chainVerifiedAt:new Date(),onChainTxHash:txHash});
    assert.equal((await remove(910001)).status,409,"a draft with a published post cannot be removed");
    assert.deepEqual((await request("/posts/drafts")).body.drafts.map(d=>d.postId),[910005]);
  } finally {
    Object.assign(gameRpc, original);
    if(server) await new Promise(resolve=>server.close(resolve));
    if(ids.length) {
      await db.delete(postsTable).where(inArray(postsTable.authorId,ids));
      await db.delete(postDraftsTable).where(inArray(postDraftsTable.authorId,ids));
      for(const token of tokens) await db.delete(walletSessionsTable).where(eq(walletSessionsTable.tokenHash,createHash("sha256").update(token).digest("hex")));
      await db.delete(verifiedRegistrationsTable).where(inArray(verifiedRegistrationsTable.userId,ids));
      await db.delete(usersTable).where(inArray(usersTable.id,ids));
    }
    await pool.end();
  }
});
