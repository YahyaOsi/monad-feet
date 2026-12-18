import test from "node:test";
import assert from "node:assert/strict";
import { createServer, request } from "node:http";
import { buildHomepageMarkdown, prefersHomepageMarkdown } from "./homepageMarkdown";
import { serveHomepageRequest } from "./homepageHttp";
import { HOMEPAGE_CONTENT } from "../content/homepageContent";
import { TREATMENTS } from "../content/publicContent";
import { PUBLIC_CONTENT_SIGNAL, buildRobots } from "./discovery";

test("only an explicit, strictly preferred Markdown range selects Markdown", () => {
  for (const accept of [
    "text/markdown", "TEXT/MARKDOWN", "application/json, text/markdown;q=0.7",
    "text/html;q=0.5, text/markdown;q=0.8", "text/markdown, */*;q=0.9",
    "text/markdown;q=0.8, text/*;q=0.5", "text/markdown, text/html;q=0",
    'text/markdown;charset="utf-8"',
    "text/markdown;q=0.8, text/html;charset=iso-8859-1, */*;q=0.5",
  ]) assert.equal(prefersHomepageMarkdown(accept), true, accept);
  for (const accept of [
    undefined, "", "*/*", "text/*", "application/json",
    "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
    "text/markdown, text/html", "text/html, text/markdown",
    "text/markdown;q=0.2,text/html;q=0.9", "text/markdown;q=0",
    "text/markdown;q=0,*/*;q=1", "text/markdown;q=0.8,*/*",
    "text/markdown;variant=private", "text/markdown;charset=iso-8859-1",
    "text/markdown;q=no", "text/markdown;q=1.1", "text/markdown;q=-1",
    "text/markdown;q=0.1234", "text/markdown;q=1;q=0",
    "text/markdown," + " ".repeat(8192),
    ["text/markdown", ...Array(64).fill("application/json")].join(","),
    "text/markdown;q=0.8, text/html;charset=iso-8859-1, */*;q=0.9",
  ]) assert.equal(prefersHomepageMarkdown(accept), false, String(accept));
});

test("Markdown shares public homepage copy and prices, never a personalized projection", () => {
  const body = buildHomepageMarkdown();
  for (const text of [
    HOMEPAGE_CONTENT.tagline, HOMEPAGE_CONTENT.welcome, HOMEPAGE_CONTENT.network, HOMEPAGE_CONTENT.spa,
    ...HOMEPAGE_CONTENT.features.flatMap(feature => [feature.title, feature.desc]),
    ...TREATMENTS.flatMap(treatment => [treatment.name, treatment.price]),
  ]) assert.ok(body.includes(text), text);
  assert.match(body, /Reading public pages does not require a wallet/);
  assert.match(body, /member actions require wallet sign-in and verified admission/);
  assert.match(body, /never grants access to subscriber-only originals/);
  assert.match(body, /https:\/\/mofeet.app\/feed/);
  assert.doesNotMatch(body, /<script|0x[a-f0-9]{40}|session=|private-original/i);
  assert.equal(body, buildHomepageMarkdown());
});

test("real HTTP helper preserves Vary, HEAD parity, base scope and anonymous output", async () => {
  for (const base of ["/", "/fixture/"]) {
    const server = createServer((req, res) => {
      const mode = req.headers["x-test-vary"];
      if (mode === "array") res.setHeader("Vary", ["Origin", "Accept-Encoding"]);
      else if (mode === "star") res.setHeader("Vary", "*");
      else if (mode === "existing") res.setHeader("Vary", "Origin, aCcEpT");
      else res.setHeader("Vary", "Origin");
      if (!serveHomepageRequest(req, res, base)) {
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.end(req.method === "HEAD" ? undefined : "<html>Existing page</html>");
      }
    });
    server.listen(0, "127.0.0.1");
    await new Promise<void>(resolve => server.once("listening", resolve));
    const port = (server.address() as { port: number }).port;
    const get = (path: string, headers: Record<string, string> = {}, method = "GET") =>
      new Promise<{ headers: import("node:http").IncomingHttpHeaders; body: string }>((resolve, reject) => {
        const req = request({ host: "127.0.0.1", port, path, method, headers }, res => {
          let body = "";
          res.setEncoding("utf8").on("data", chunk => body += chunk);
          res.on("end", () => resolve({ headers: res.headers, body }));
        });
        req.on("error", reject);
        req.end();
      });
    try {
      const markdown = await get(`${base}?returnTo=private&token=secret`, {
        accept: "text/markdown", cookie: "session=private-original", "x-wallet-address": "SECRET_WALLET",
      });
      assert.equal(markdown.headers["content-type"], "text/markdown; charset=utf-8");
      assert.equal(markdown.headers["content-signal"], PUBLIC_CONTENT_SIGNAL);
      assert.equal(markdown.headers.vary, "Origin, Accept");
      assert.equal(markdown.headers["x-content-type-options"], "nosniff");
      assert.equal(markdown.headers["cache-control"], "public, max-age=300");
      assert.equal(markdown.body, buildHomepageMarkdown());
      assert.doesNotMatch(markdown.body, /SECRET_WALLET|private-original|token=secret/);
      const head = await get(base, { accept: "text/markdown" }, "HEAD");
      assert.equal(head.body, "");
      for (const key of ["content-type", "content-length", "content-signal", "vary", "cache-control"]) {
        assert.equal(head.headers[key], markdown.headers[key], key);
      }
      for (const accept of ["text/html", "*/*", "text/markdown;q=0", "text/html,text/markdown"]) {
        const html = await get(base, { accept });
        assert.match(String(html.headers["content-type"]), /text\/html/);
        assert.equal(html.headers.vary, "Origin, Accept");
      }
      assert.equal((await get(base)).headers.vary, "Origin, Accept");
      assert.equal((await get(base, { "x-test-vary": "array" })).headers.vary, "Origin, Accept-Encoding, Accept");
      assert.equal((await get(base, { "x-test-vary": "existing" })).headers.vary, "Origin, aCcEpT");
      assert.equal((await get(base, { "x-test-vary": "star" })).headers.vary, "*");
      if (base !== "/") assert.equal((await get(base.slice(0, -1), { accept: "text/markdown" })).body, buildHomepageMarkdown());
      for (const path of [`${base}settings`, `${base}messages`, `${base}api/users/me`, `${base}docs`, `${base}feed`, `${base}creator/42`, `${base}index.html`, "/outside/"]) {
        const other = await get(path, { accept: "text/markdown" });
        assert.match(other.body, /Existing page/);
        assert.equal(other.headers["content-signal"], undefined);
        assert.equal(other.headers.vary, "Origin");
      }
      const post = await get(base, { accept: "text/markdown" }, "POST");
      assert.match(post.body, /Existing page/);
      assert.equal(post.headers["content-signal"], undefined);
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
  }
});

test("public search agents remain allowed while training crawler restrictions remain deliberate", () => {
  const groups = buildRobots().split(/\n\s*\n/).map(group => ({
    agents: [...group.matchAll(/^User-agent:\s*(.+)$/gm)].map(match => match[1]),
    blocked: /^Disallow:\s*\/$/m.test(group),
  }));
  for (const agent of ["OAI-SearchBot", "ChatGPT-User", "Claude-SearchBot", "Claude-User", "PerplexityBot"]) {
    assert.equal((groups.find(group => group.agents.includes(agent)) ?? groups.find(group => group.agents.includes("*")))?.blocked, false, agent);
  }
  for (const agent of ["GPTBot", "ClaudeBot", "Applebot-Extended"]) {
    assert.equal(groups.find(group => group.agents.includes(agent))?.blocked, true, agent);
  }
});
