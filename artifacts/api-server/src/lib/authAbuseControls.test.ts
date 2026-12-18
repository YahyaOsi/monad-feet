import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { once } from "node:events";
import test from "node:test";
import express from "express";
import { createAttemptLimiter } from "./authAttemptLimiter";

test("local wallet limits allow the configured budget and recover at one minute", () => {
  const allow = createAttemptLimiter();
  for (let n = 0; n < 5; n++) assert.equal(allow("challenge:peer:wallet", 5, 1000), true);
  assert.equal(allow("challenge:peer:wallet", 5, 60999), false);
  assert.equal(allow("challenge:peer:wallet", 5, 61000), true);
  assert.equal(allow("challenge:peer:other-wallet", 5, 1000), true);
  for (let n = 0; n < 100; n++) assert.equal(allow("verify-ip:peer", 100, 1000), true);
  assert.equal(allow("verify-ip:peer", 100, 1001), false);
});

test("local budgets are bounded but independent across processes", () => {
  const first = createAttemptLimiter();
  const second = createAttemptLimiter();
  assert.equal(first("same-key", 1, 0), true);
  assert.equal(first("same-key", 1, 0), false);
  assert.equal(second("same-key", 1, 0), true);
  for (let n = 0; n < 10000; n++) assert.equal(first(`key-${n}`, 1, 0), true);
  assert.equal(first("overflow", 1, 0), false);
  assert.equal(first("overflow", 1, 60000), true);
});

test("current Express proxy policy ignores spoofed forwarding headers", async () => {
  // Guard this fixture's premise: a deliberate future policy change must update
  // these tests and document the evidence for the trusted proxy boundary.
  const source = readFileSync(new URL("../app.ts", import.meta.url), "utf8");
  assert.doesNotMatch(source, /\.set\(\s*["']trust proxy["']/);
  const app = express();
  assert.equal(app.get("trust proxy"), false);
  const allow = createAttemptLimiter();
  app.get("/", (req, res) => res.status(allow(`verify-ip:${req.ip}`, 2) ? 200 : 429).json({
    ip: req.ip, peer: req.socket.remoteAddress, ips: req.ips, protocol: req.protocol,
  }));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const url = `http://127.0.0.1:${address.port}/`;
    for (const [n, forwarded] of ["198.51.100.1", "203.0.113.2", "192.0.2.3"].entries()) {
      const response = await fetch(url, { headers: {
        "x-forwarded-for": forwarded, "x-real-ip": forwarded,
        "forwarded": `for=${forwarded};proto=https`, "x-forwarded-proto": "https",
      } });
      assert.equal(response.status, n < 2 ? 200 : 429);
      const body = await response.json() as { ip: string; peer: string; ips: string[]; protocol: string };
      assert.equal(body.ip, body.peer);
      assert.notEqual(body.ip, forwarded);
      assert.deepEqual(body.ips, []);
      assert.equal(body.protocol, "http");
    }
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
