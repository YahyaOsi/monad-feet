// Opt-in integration harness. Creates and removes ONLY its own empty development
// database, and starts services from a separately installed source directory.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { randomBytes, createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { writeFileSync, openSync, closeSync } from "node:fs";
import { once } from "node:events";

if (process.env.RUN_DATABASE_TESTS !== "1" || process.env.NODE_ENV === "production")
  throw new Error("Explicit development database test opt-in required");
const directory = resolve(process.argv[2] ?? "");
if (!directory.includes("/.local/")) throw new Error("Use a disposable checkout under .local");
const req = createRequire(resolve(directory, "lib/db/package.json"));
const { Pool } = req("pg");
const webRequire = createRequire(resolve(directory, "artifacts/api-server/package.json"));
const WebSocket = webRequire("ws");
const database = `checkout_fixture_${randomBytes(8).toString("hex")}`;
const admin = new Pool({ connectionString: process.env.DATABASE_URL });
const target = new URL(process.env.DATABASE_URL);
target.pathname = `/${database}`;
target.search = "";
const env = {
  PATH: process.env.PATH, HOME: process.env.HOME, CI: "true", NODE_ENV: "development",
  DATABASE_URL: target.href, SESSION_SECRET: randomBytes(32).toString("hex"),
  LOG_LEVEL: "silent", BASE_PATH: "/", PORT: "28881",
  LOCAL_API_ORIGIN: "http://127.0.0.1:28880",
};
const processes = [];
const logs = [];
let pool;
function run(args, label) {
  const result = spawnSync("pnpm", args, { cwd: directory, env, encoding: "utf8", timeout: 180000 });
  writeFileSync(resolve(directory, `${label}.log`), `${result.stdout ?? ""}\n${result.stderr ?? ""}`);
  assert.equal(result.status, 0, `${label} failed; inspect the isolated checkout log`);
  console.log(`${label}: passed`);
}
function start(args, overrides, label) {
  const log = openSync(resolve(directory, `${label}.log`), "w"); logs.push(log);
  const child = spawn("pnpm", args, { cwd: directory, env: { ...env, ...overrides }, detached: true, stdio: ["ignore", log, log] });
  processes.push(child);
}
async function wait(url) {
  for (let i = 0; i < 100; i++) {
    try { const response = await fetch(url); if (response.ok) return; } catch {}
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw new Error("Isolated service did not start");
}
try {
  await admin.query(`CREATE DATABASE "${database}"`);
  pool = new Pool({ connectionString: target.href });
  run(["--filter", "@workspace/db", "run", "push"], "empty-database-setup");
  run(["run", "typecheck"], "clean-types");
  run(["--filter", "@workspace/api-server", "run", "build"], "clean-api-build");
  run(["--filter", "@workspace/monad-feet", "run", "build"], "clean-web-build");
  start(["--filter", "@workspace/api-server", "run", "start"], { PORT: "28880" }, "isolated-api");
  start(["--filter", "@workspace/monad-feet", "run", "dev"], {}, "isolated-web");
  const origin = "http://127.0.0.1:28881";
  await wait(`${origin}/api/healthz`);
  assert.equal((await fetch(`${origin}/app`)).status, 200);
  assert.equal((await fetch(`${origin}/api/mint/checklist`)).status, 401);
  const feed = await fetch(`${origin}/api/posts`);
  assert.equal(feed.status, 200);
  assert.equal((await feed.json()).posts.length, 0);
  assert.equal((await fetch(`${origin}/feed`)).status, 200);
  assert.equal((await pool.query("select count(*)::int as n from users")).rows[0].n, 0);
  console.log("Signed out HTTP and public share startup: passed; no members created");
  const wallet = `0x${"12".repeat(20)}`, hash = `0x${"ab".repeat(32)}`, token = "cd".repeat(32);
  const { rows: [member] } = await pool.query("insert into users(wallet_address,username,name,registration_tx_hash) values($1,'checkoutfixture','Checkout Fixture',$2) returning id", [wallet, hash]);
  await pool.query("insert into verified_registrations(user_id,tx_hash) values($1,$2)", [member.id, hash]);
  await pool.query("insert into wallet_sessions(token_hash,wallet_address,expires_at) values($1,$2,now()+interval '1 hour')",
    [createHash("sha256").update(token).digest("hex"), wallet]);
  const ws = new WebSocket("ws://127.0.0.1:28881/api/ws", {
    origin, headers: { Cookie: `mf_session=${token}` }, handshakeTimeout: 5000,
  });
  const [message] = await once(ws, "message", { signal: AbortSignal.timeout(7000) });
  assert.equal(JSON.parse(String(message)).type, "presence");
  ws.close();
  console.log("Same-origin WebSocket proxy with synthetic membership: passed");
  console.log("Storage omitted intentionally: no sidecar credentials or uploaded member media used");
} finally {
  for (const child of processes) { try { process.kill(-child.pid, "SIGTERM"); } catch {} }
  await new Promise(resolve => setTimeout(resolve, 500));
  for (const log of logs) closeSync(log);
  if (pool) await pool.end();
  await admin.query(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`);
  await admin.end();
  console.log("Disposable database and service processes removed");
}
