// Run after a frontend build. Optionally pass the running managed preview URL.
// Temporary production servers use only built files; no database or wallet reads.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { buildHomepageMarkdown } from "../src/lib/homepageMarkdown.ts";
import { PUBLIC_CONTENT_SIGNAL } from "../src/lib/discovery.ts";

const markdown = buildHomepageMarkdown();
const artifactConfig = await readFile(new URL("../.replit-artifact/artifact.toml", import.meta.url), "utf8");
assert.match(artifactConfig, /\[services\.production\.build\][\s\S]*?args = \["pnpm", "--filter", "@workspace\/monad-feet", "run", "build"\]/);
assert.match(artifactConfig, /\[services\.production\.run\][\s\S]*?args = \["node", "artifacts\/monad-feet\/scripts\/serve\.mjs"\]/);
let checks = 0;
async function check(origin, base, production) {
  const url = `${origin}${base}`;
  for (const [accept, isMarkdown] of [
    [undefined, false], ["*/*", false], ["text/*", false], ["text/html", false],
    ["text/markdown", true], ["text/html, text/markdown", false],
    ["text/markdown;q=0", false], ["text/html;q=0.8,text/markdown;q=0.9", true],
    ["application/json", false], ["text/markdown;q=0,*/*;q=1", false],
  ]) {
    const headers = accept === undefined ? {} : { Accept: accept };
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(15000) });
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), isMarkdown ? /^text\/markdown; charset=utf-8$/ : /^text\/html/);
    assert.ok(response.headers.get("vary")?.toLowerCase().split(/,\s*/).includes("accept"));
    assert.equal(response.headers.get("content-signal"), PUBLIC_CONTENT_SIGNAL);
    if (isMarkdown) assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    const body = await response.text();
    if (isMarkdown) assert.equal(body, markdown);
    else {
      assert.match(body, /<title>MoFeet/);
      assert.match(body, /rel="canonical" href="https:\/\/mofeet.app\/"/);
      if (production) assert.match(body, /data-prerendered="\/"/);
    }
    checks++;
  }
  const cookieResponse = await fetch(`${url}?private=DO_NOT_ECHO`, {
    headers: { Accept: "text/markdown", Cookie: "session=DO_NOT_ECHO", "X-Wallet-Address": "DO_NOT_ECHO" },
  });
  assert.equal(await cookieResponse.text(), markdown);
  const head = await fetch(url, { method: "HEAD", headers: { Accept: "text/markdown" } });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
  assert.equal(head.headers.get("content-length"), String(Buffer.byteLength(markdown)));
  assert.equal(head.headers.get("content-type"), "text/markdown; charset=utf-8");
  assert.equal(head.headers.get("cache-control"), "public, max-age=300");
  assert.equal(head.headers.get("content-signal"), PUBLIC_CONTENT_SIGNAL);
  assert.ok(head.headers.get("vary")?.toLowerCase().split(/,\s*/).includes("accept"));
  assert.equal(head.headers.get("x-content-type-options"), "nosniff");
  const privatePage = await fetch(`${url}settings`, { headers: { Accept: "text/markdown, text/html;q=0.9" } });
  assert.match(privatePage.headers.get("content-type"), /^text\/html/);
  assert.equal(privatePage.headers.get("content-signal"), null);
  const privateBody = await privatePage.text();
  if (production) assert.match(privateBody, /noindex/);
  assert.notEqual(privateBody, markdown);
  for (const path of ["llms.txt", "llms-full.txt", "robots.txt", "sitemap.xml", "docs"]) {
    // Non-homepage routes deliberately retain their existing negotiation:
    // Vite only supplies a docs shell when HTML is acceptable.
    const response = await fetch(`${url}${path}`, {
      headers: { Accept: path === "docs" && !production ? "text/markdown,text/html;q=0.9" : "text/markdown" },
    });
    assert.equal(response.status, 200, path);
    assert.doesNotMatch(response.headers.get("content-type"), /^text\/markdown/);
    const body = await response.text();
    if (path === "robots.txt") {
      assert.match(body, /User-agent: \*[\s\S]*?Allow: \//);
      assert.match(body, /User-agent: GPTBot\nUser-agent: ClaudeBot\nUser-agent: Applebot-Extended\nDisallow: \//);
    }
    if (path === "sitemap.xml") assert.match(body, /<urlset|<sitemapindex/);
    checks++;
  }
  checks += 3;
}

async function freePort() {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}

for (const base of ["/", "/fixture/"]) {
  const port = await freePort();
  const child = spawn(process.execPath, ["scripts/serve.mjs"], {
    cwd: fileURLToPath(new URL("../", import.meta.url)),
    env: { ...process.env, PORT: String(port), BASE_PATH: base, NODE_ENV: "production" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Server startup timeout: ${output}`)), 15000);
    child.stdout.on("data", chunk => {
      output += chunk;
      if (output.includes("web server ready")) { clearTimeout(timer); resolve(); }
    });
    child.stderr.on("data", chunk => output += chunk);
    child.once("error", error => { clearTimeout(timer); reject(error); });
    child.once("exit", code => { clearTimeout(timer); reject(new Error(`Server exited ${code}: ${output}`)); });
  });
  try {
    await ready;
    await check(`http://127.0.0.1:${port}`, base, true);
    if (base !== "/") {
      const outside = await fetch(`http://127.0.0.1:${port}/`, { headers: { Accept: "text/markdown" } });
      assert.equal(outside.status, 404);
    }
  } finally {
    const exited = once(child, "exit");
    child.kill("SIGTERM");
    if (child.exitCode === null && child.signalCode === null) await exited;
  }
}
if (process.argv[2]) {
  const preview = new URL(process.argv[2]);
  await check(preview.origin, preview.pathname.endsWith("/") ? preview.pathname : `${preview.pathname}/`, false);
}
console.log(`Passed ${checks} homepage HTTP checks across production root/prefix${process.argv[2] ? " and managed development preview" : ""}.`);
