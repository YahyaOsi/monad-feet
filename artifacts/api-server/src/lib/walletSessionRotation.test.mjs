// Real auth routes and session transactions; only the database and signature
// provider are isolated. No live wallet, RPC, database, or authentication bypass.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const require = createRequire(import.meta.url);
const wallet = `0x${"12".repeat(20)}`;
const previousToken = "a".repeat(64);
const hash = value => createHash("sha256").update(value).digest("hex");
const names = ["walletChallengesTable", "walletSessionsTable", "usersTable", "verifiedRegistrationsTable"];

test("wallet session issuance, replay rejection, rotation and logout", async t => {
  let rows, validSignature, failInsert, failDelete, closedWallet;
  let queue = Promise.resolve();
  const tables = Object.fromEntries(names.map(name => [name,
    new Proxy({ name }, { get: (target, key) => key === "name" ? target.name : `${name}.${String(key)}` }),
  ]));
  const field = column => column.split(".")[1];
  const eq = (column, value) => row => row[field(column)] === value;
  const gt = (column, value) => row => row[field(column)] > value;
  const and = (...conditions) => row => conditions.every(condition => condition(row));
  const reset = () => {
    rows = Object.fromEntries(names.map(name => [name, []]));
    validSignature = true; failInsert = false; failDelete = false; closedWallet = null;
    rows.walletChallengesTable.push({
      id: "challenge", walletAddress: wallet, origin: "https://fixture.example",
      message: "fixture message", consumedAt: null, expiresAt: new Date(Date.now() + 60_000),
    });
    rows.walletSessionsTable.push({
      tokenHash: hash(previousToken), walletAddress: wallet, expiresAt: new Date(Date.now() + 60_000),
    });
  };
  const db = {
    select: () => ({ from: table => ({ where: predicate => {
      const result = () => structuredClone(rows[table.name].filter(predicate));
      return { for: async () => result(), then: (resolve, reject) => Promise.resolve(result()).then(resolve, reject) };
    } }) }),
    insert: table => ({ values: async value => {
      if (failInsert) throw new Error("Fixture insert failure");
      rows[table.name].push(structuredClone(value));
    } }),
    update: table => ({ set: value => ({ where: async predicate => {
      for (const row of rows[table.name].filter(predicate)) Object.assign(row, value);
    } }) }),
    delete: table => ({ where: async predicate => {
      if (failDelete) throw new Error("Fixture deletion failure");
      rows[table.name] = rows[table.name].filter(row => !predicate(row));
    } }),
    transaction: callback => {
      const result = queue.then(async () => {
        const snapshot = structuredClone(rows);
        try { return await callback(db); } catch (error) { rows = snapshot; throw error; }
      });
      queue = result.catch(() => {});
      return result;
    },
  };
  globalThis.__walletSessionFixture = {
    ...tables, db, eq, gt, and,
    verifyMessage: async () => validSignature,
    closeWalletSockets: address => { closedWallet = address; },
  };
  try {
    const bundle = await build({
      stdin: {
        contents: 'export { default as router } from "../routes/auth"; export { issueCookie } from "./walletAuth";',
        resolveDir: fileURLToPath(new URL(".", import.meta.url)), loader: "ts",
      },
      bundle: true, platform: "node", format: "esm", packages: "external", write: false,
      plugins: [{
        name: "isolated-wallet-session",
        setup(b) {
          b.onResolve({ filter: /^express$/ }, () => ({ path: pathToFileURL(require.resolve("express")).href, external: true }));
          b.onResolve({ filter: /^(@workspace\/db|drizzle-orm|viem)$|\/(chog|presence)$/ },
            args => ({ path: args.path, namespace: "fixture" }));
          b.onLoad({ filter: /.*/, namespace: "fixture" }, args => {
            let contents;
            if (args.path === "@workspace/db") {
              contents = `export const {db,${names.join(",")}}=globalThis.__walletSessionFixture`;
            } else if (args.path === "drizzle-orm") {
              contents = "export const {eq,gt,and}=globalThis.__walletSessionFixture; export const lt=(c,v)=>r=>r[c.split('.')[1]]<v;";
            } else if (args.path === "viem") {
              contents = "export const defineChain=x=>x,http=x=>x,isAddress=x=>/^0x[0-9a-fA-F]{40}$/.test(x); export const createPublicClient=()=>({verifyMessage:globalThis.__walletSessionFixture.verifyMessage});";
            } else if (args.path.endsWith("presence")) {
              contents = "export const closeWalletSockets=globalThis.__walletSessionFixture.closeWalletSockets;";
            } else contents = "export const hasChogNft=async()=>true;";
            return { contents, loader: "js" };
          });
        },
      }],
    });
    const { router, issueCookie } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`);
    async function call(path = "/auth/verify", overrides = {}) {
      let status = 200, body;
      const headers = {};
      const handler = router.stack.find(layer => layer.route?.path === path).route.stack[0].handle;
      await handler({
        ip: "127.0.0.1",
        headers: { host: "fixture.example", origin: "https://fixture.example", cookie: `mf_session=${previousToken}` },
        body: { walletAddress: wallet, message: "fixture message", signature: "0x11", token: previousToken },
        ...overrides,
      }, {
        status(code) { status = code; return this; },
        setHeader(name, value) { headers[name] = value; },
        json(value) { body = value; },
        sendStatus(code) { status = code; },
      });
      return { status, body, headers };
    }

    await t.test("fresh server token replaces the supplied cookie and only its hash is stored", async () => {
      reset();
      const response = await call();
      assert.equal(response.status, 200);
      const cookie = response.headers["Set-Cookie"];
      const token = cookie.match(/^mf_session=([a-f0-9]{64});/)[1];
      assert.notEqual(token, previousToken);
      assert.match(cookie, /; HttpOnly; SameSite=Lax; Path=\/api; Max-Age=/);
      assert.equal(cookie.includes("; Secure"), process.env.NODE_ENV === "production");
      assert.equal(rows.walletSessionsTable.length, 1);
      assert.equal(rows.walletSessionsTable[0].tokenHash, hash(token));
      assert.equal(JSON.stringify(rows).includes(token), false);
      assert.ok(rows.walletChallengesTable[0].consumedAt);
    });
    await t.test("bad signatures cannot consume challenges or replace sessions", async () => {
      reset(); validSignature = false;
      const response = await call();
      assert.equal(response.status, 401);
      assert.equal(response.headers["Set-Cookie"], undefined);
      assert.equal(rows.walletChallengesTable[0].consumedAt, null);
      assert.equal(rows.walletSessionsTable[0].tokenHash, hash(previousToken));
    });
    await t.test("expired challenges do not issue cookies", async () => {
      reset(); rows.walletChallengesTable[0].expiresAt = new Date(0);
      assert.equal((await call()).status, 401);
      assert.equal(rows.walletSessionsTable.length, 1);
    });
    await t.test("foreign origins and malformed signatures fail before issuance", async () => {
      reset();
      assert.equal((await call("/auth/verify", { headers: { host: "fixture.example", origin: "https://other.example" } })).status, 403);
      assert.equal((await call("/auth/verify", { body: { walletAddress: wallet, message: "fixture message", signature: "bad" } })).status, 400);
      assert.equal(rows.walletChallengesTable[0].consumedAt, null);
    });
    for (const failure of ["insert", "delete"]) {
      await t.test(`${failure} failure rolls back rotation and retains the old session`, async () => {
        reset();
        if (failure === "insert") failInsert = true;
        else failDelete = true;
        const response = await call();
        assert.equal(response.status, 503);
        assert.equal(response.headers["Set-Cookie"], undefined);
        assert.equal(rows.walletChallengesTable[0].consumedAt, null);
        assert.deepEqual(rows.walletSessionsTable.map(row => row.tokenHash), [hash(previousToken)]);
      });
    }
    await t.test("a signed challenge is single-use, including simultaneous verification", async () => {
      reset();
      const responses = await Promise.all([call(), call()]);
      assert.deepEqual(responses.map(response => response.status).sort(), [200, 401]);
      assert.equal(rows.walletSessionsTable.length, 1);
      assert.equal((await call()).status, 401);
    });
    await t.test("logout revokes the new session and clears its cookie", async () => {
      reset();
      const login = await call();
      const cookie = login.headers["Set-Cookie"].split(";")[0];
      const response = await call("/auth/logout", { headers: { cookie } });
      assert.equal(response.status, 204);
      assert.match(response.headers["Set-Cookie"], /^mf_session=;.*Max-Age=0/);
      assert.equal(rows.walletSessionsTable.length, 0);
      assert.equal(closedWallet, wallet);
    });
    await t.test("cookie serialization rejects injected or client-shaped tokens", () => {
      assert.throws(() => issueCookie("chosen-by-client"), /Invalid server-generated/);
      assert.throws(() => issueCookie(`${previousToken}\r\nSet-Cookie: attacker=value`), /Invalid server-generated/);
    });
  } finally {
    delete globalThis.__walletSessionFixture;
  }
});
