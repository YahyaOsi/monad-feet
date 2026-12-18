// Local production-build probe, not a physical-wallet or production-speed test.
// Uses an empty injected wallet and rejects all signing / transaction requests.
import { createServer } from "node:http";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { chromium } from "/mnt/pid2/node_modules/playwright-core/index.mjs";

const label = process.argv[2] ?? "local";
const wallet = process.argv[3] ?? "metamask";
const root = path.resolve("artifacts/monad-feet/dist/public");
const output = path.resolve("generated-artifacts/wallet-performance");
const served = new Map();
const cache = new Map();
const server = createServer(async (req, res) => {
  try {
    const pathname = new URL(req.url, "http://localhost").pathname;
    let file = path.resolve(root, `.${pathname === "/app" ? "/app/index.html" : pathname}`);
    if (!file.startsWith(`${root}/`)) throw new Error("Invalid path");
    if (pathname.startsWith("/api/")) {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end('{"error":"Disconnected performance fixture"}'); return;
    }
    let asset = cache.get(file);
    if (!asset) {
      const source = await readFile(file);
      const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".png": "image/png" };
      const zipped = [".html", ".js", ".css", ".svg"].includes(path.extname(file));
      asset = { body: zipped ? gzipSync(source) : source, sourceBytes: source.length,
        type: types[path.extname(file)] ?? "application/octet-stream", zipped };
      cache.set(file, asset);
    }
    served.set(path.relative(root, file), { bytes: asset.sourceBytes, transferred: asset.body.length });
    res.writeHead(200, { "Content-Type": asset.type, ...(asset.zipped ? { "Content-Encoding": "gzip" } : {}) });
    res.end(asset.body);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const browser = await chromium.launch({ executablePath: "/repl/tools/bin/chromium", args: ["--no-sandbox"] });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, deviceScaleFactor: 1,
    userAgent: `Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36 ${wallet === "rabby" ? "Rabby" : "MetaMaskMobile"}` });
  await page.addInitScript(({ wallet }) => {
    const listeners = new Map();
    const provider = {
      isMetaMask: true, ...(wallet === "rabby" ? { isRabby: true } : {}),
      _metamask: { isUnlocked: async () => true },
      request: async ({ method }) => {
        if (method === "eth_accounts" || method === "wallet_getPermissions") return [];
        if (method === "eth_chainId") return "0x8f";
        throw new Error(`Performance fixture forbids ${method}`);
      },
      on: (event, fn) => { const set = listeners.get(event) ?? new Set(); set.add(fn); listeners.set(event, set); },
      removeListener: (event, fn) => listeners.get(event)?.delete(fn),
    };
    window.ethereum = provider;
    const announce = () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: {
      info: { uuid: "0f50e924-36fe-4d3a-b593-921e9cb50202", name: wallet === "rabby" ? "Rabby Wallet" : "MetaMask",
        icon: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'/>", rdns: wallet === "rabby" ? "io.rabby" : "io.metamask" },
      provider,
    } }));
    window.addEventListener("eip6963:requestProvider", announce);
    announce();
  }, { wallet });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable");
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const start = Date.now();
  await page.goto(`http://127.0.0.1:${server.address().port}/app`, { waitUntil: "domcontentloaded" });
  await page.locator('[data-testid="button-app-connect"]:enabled').waitFor({ timeout: 30000 });
  const readyMs = Date.now() - start;
  await page.waitForTimeout(2500);
  const metrics = new Map((await cdp.send("Performance.getMetrics")).metrics.map(metric => [metric.name, metric.value]));
  const navigation = await page.evaluate(() => {
    const entry = performance.getEntriesByType("navigation")[0];
    return entry ? { responseEnd: entry.responseEnd, domContentLoaded: entry.domContentLoadedEventEnd, load: entry.loadEventEnd } : null;
  });
  const scripts = [...served].filter(([file]) => file.endsWith(".js")).map(([file, size]) => ({ file, ...size }));
  const result = { label, wallet, cpuSlowdown: 4, readyMs, errors,
    scriptDurationMs: Math.round((metrics.get("ScriptDuration") ?? 0) * 1000),
    taskDurationMs: Math.round((metrics.get("TaskDuration") ?? 0) * 1000), navigation,
    scriptRequests: scripts.length, scriptBytes: scripts.reduce((n, a) => n + a.bytes, 0),
    compressedScriptBytes: scripts.reduce((n, a) => n + a.transferred, 0), scripts };
  await mkdir(output, { recursive: true });
  await writeFile(path.join(output, `${label}-${wallet}.json`), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
