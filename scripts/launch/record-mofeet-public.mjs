import { chromium } from "/mnt/pid2/node_modules/playwright-core/index.mjs";
import { mkdir, writeFile, rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import path from "node:path";

// True sequential browser frames. No fabricated UI, response mocking or wallet.
const out = path.resolve("generated-artifacts/mofeet-launch");
const browser = await chromium.launch({ executablePath: "/repl/tools/bin/chromium", args: ["--no-sandbox"] });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "light" });
const page = await context.newPage();
const manifest = [];

async function prepare(route) {
  await page.goto(`https://mofeet.app${route}`, { waitUntil: "networkidle", timeout: 45000 });
  await page.getByRole("button", { name: "No thanks", exact: true }).click({ timeout: 1000 }).catch(() => {});
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(800);
}

async function record(name, action) {
  const frames = path.join(out, `${name}-frames`);
  await mkdir(frames, { recursive: true });
  const times = [];
  const start = performance.now();
  let actionDone = false;
  let actionPromise;
  for (let index = 0; index < 32; index++) {
    const wait = start + index * 250 - performance.now();
    if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
    if (!actionDone && performance.now() - start >= 2000) {
      actionPromise = action();
      actionDone = true;
    }
    await page.screenshot({ path: path.join(frames, `${String(index).padStart(3, "0")}.jpg`), type: "jpeg", quality: 88 });
    times.push(Math.round(performance.now() - start));
  }
  await actionPromise;
  const output = path.join(out, `${name}.mp4`);
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", "4", "-i", path.join(frames, "%03d.jpg"), "-c:v", "libx264", "-preset", "medium", "-crf", "19", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-an", output]);
  const info = JSON.parse(execFileSync("ffprobe", ["-v", "quiet", "-print_format", "json", "-show_format", "-show_streams", output], { encoding: "utf8" }));
  manifest.push({ file: `${name}.mp4`, url: page.url(), duration: Number(info.format.duration), frames: 32, fps: 4, captureElapsedMs: times.at(-1), captureTimestampsMs: times, description: "Sequential recording of live public UI at four frames per second. No wallet connection, signing, or payment. Not a performance benchmark." });
  await rm(frames, { recursive: true, force: true });
}

try {
  await prepare("/");
  await record("09-public-pages-8s", async () => {
    await page.evaluate(() => window.scrollTo({ top: 720, behavior: "smooth" }));
  });
  await prepare("/app");
  await record("10-wallet-selector-8s", async () => {
    await page.getByTestId("button-app-connect").click();
  });
} finally {
  await writeFile(path.join(out, "video-manifest.json"), JSON.stringify(manifest, null, 2));
  await browser.close();
}
console.log(JSON.stringify(manifest.map(({ captureTimestampsMs, ...entry }) => entry), null, 2));
