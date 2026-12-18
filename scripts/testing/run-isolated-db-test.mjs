// Run explicitly selected tests against an empty disposable development DB.
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { writeFileSync } from "node:fs";

if (process.env.RUN_DATABASE_TESTS !== "1" || process.env.NODE_ENV === "production")
  throw new Error("Explicit development database test opt-in required");
const tests = process.argv.slice(2);
if (!tests.length || tests.some(p => !/^artifacts\/api-server\/src\/lib\/[a-zA-Z0-9.]+\.test\.mjs$/.test(p)))
  throw new Error("Specify API test files under artifacts/api-server/src/lib");
const root = fileURLToPath(new URL("../../", import.meta.url));
const require = createRequire(new URL("../../lib/db/package.json", import.meta.url));
const { Pool } = require("pg");
const admin = new Pool({ connectionString: process.env.DATABASE_URL });
const name = `isolated_test_${randomBytes(8).toString("hex")}`;
const target = new URL(process.env.DATABASE_URL);
target.pathname = `/${name}`;
target.search = "";
const env = { PATH:process.env.PATH, HOME:process.env.HOME, CI:"true",
  DATABASE_URL:target.href, NODE_ENV:"test", RUN_DATABASE_TESTS:"1", LOG_LEVEL:"silent",
  SESSION_SECRET:randomBytes(32).toString("hex") };
try {
  await admin.query(`CREATE DATABASE "${name}"`);
  const setup = spawnSync("pnpm", ["--filter","@workspace/db","run","push"], {
    cwd:root, env, encoding:"utf8", timeout:90000,
  });
  if (setup.status !== 0) {
    writeFileSync("/tmp/isolated-db-setup.log", `${setup.stdout}\n${setup.stderr}`);
    throw new Error("Empty database setup failed; see /tmp/isolated-db-setup.log");
  }
  const result = spawnSync("pnpm", ["--filter","@workspace/scripts","exec","tsx","--test",...tests.map(p=>`../${p}`)], {
    cwd:root, env, stdio:"inherit", timeout:120000,
  });
  process.exitCode = result.status ?? 1;
} finally {
  await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  await admin.end();
  console.log("Disposable development test database removed");
}
