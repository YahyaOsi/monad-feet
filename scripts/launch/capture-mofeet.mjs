import { chromium } from "/mnt/pid2/node_modules/playwright-core/index.mjs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

// Public browsing only. Never connect a wallet, sign, publish, or intercept APIs.
const output = path.resolve("generated-artifacts/mofeet-launch");
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || "/repl/tools/bin/chromium",
  headless: true,
  args: ["--no-sandbox"],
});
const report = [];
const context = await browser.newContext({
  viewport: { width: 1440, height: 960 },
  deviceScaleFactor: 1,
  colorScheme: "light",
  reducedMotion: "reduce",
});
const page = await context.newPage();
page.setDefaultTimeout(20000);

async function settle() {
  await page.evaluate(() => document.fonts.ready);
  await page.getByRole("button", { name: "No thanks", exact: true }).click({ timeout: 1500 }).catch(() => {});
  await page.waitForTimeout(1200);
}

async function shot(file, route, description) {
  await page.goto(`https://mofeet.app${route}`, { waitUntil: "networkidle", timeout: 45000 });
  await settle();
  await page.screenshot({ path: path.join(output, file) });
  report.push({ file, url: page.url(), description, capturedAt: new Date().toISOString(), width: 1440, height: 960 });
}

try {
  await shot("01-public-home-desktop.png", "/", "Real public landing page with sample creator panel explicitly labeled by the app.");
  await shot("02-creators-desktop.png", "/creators", "Real public creator information page.");
  await shot("03-wallet-entry-desktop.png", "/app", "Real disconnected wallet sign in page.");
  await page.getByTestId("button-app-connect").click();
  await page.getByRole("dialog").waitFor();
  await settle();
  await page.screenshot({ path: path.join(output, "04-wallet-selector-desktop.png") });
  const walletText = await page.getByRole("dialog").innerText();
  report.push({ file: "04-wallet-selector-desktop.png", url: page.url(), description: "Real RainbowKit wallet selector. No wallet connection or signature attempted.", walletText, capturedAt: new Date().toISOString(), width: 1440, height: 960 });
  await page.keyboard.press("Escape");
  await shot("05-public-roadmap-desktop.png", "/roadmap", "Real public roadmap, including planned rather than completed milestones.");
  await shot("06-public-docs-desktop.png", "/docs", "Real public documentation page.");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("https://mofeet.app/", { waitUntil: "networkidle", timeout: 45000 });
  await settle();
  await page.screenshot({ path: path.join(output, "07-public-home-mobile.png") });
  report.push({ file: "07-public-home-mobile.png", url: page.url(), description: "Real public landing page at mobile viewport.", capturedAt: new Date().toISOString(), width: 390, height: 844 });
  await page.goto("https://mofeet.app/app", { waitUntil: "networkidle", timeout: 45000 });
  await settle();
  await page.getByTestId("button-app-connect").click();
  await page.getByRole("dialog").waitFor();
  await settle();
  await page.screenshot({ path: path.join(output, "08-wallet-selector-mobile.png") });
  report.push({ file: "08-wallet-selector-mobile.png", url: page.url(), description: "Real mobile viewport wallet selector; not proof of a physical mobile wallet connection.", capturedAt: new Date().toISOString(), width: 390, height: 844 });
  await page.keyboard.press("Escape");

  // Establish the capture boundary without bypassing authentication.
  await page.goto("https://mofeet.app/leaderboard", { waitUntil: "networkidle", timeout: 45000 });
  await settle();
  report.push({ requested: "/leaderboard", finalUrl: page.url(), protected: true, visibleHeading: await page.locator("h1").first().textContent().catch(() => null), description: "Guest visit only. Not a leaderboard capture." });
} finally {
  await writeFile(path.join(output, "capture-report.json"), JSON.stringify(report, null, 2));
  await browser.close();
}
console.log(JSON.stringify(report, null, 2));
