import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import { chromium } from "/mnt/pid2/node_modules/playwright-core/index.mjs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve("generated-artifacts/mofeet-launch");
const article = await readFile("docs/launch/mofeet-article.txt", "utf8");
const growth = await readFile("docs/launch/mofeet-growth-kit.md", "utf8");
const posts = JSON.parse(await readFile("docs/launch/mofeet-posts.json", "utf8"));
const graphics = JSON.parse(await readFile(path.join(root, "graphics-manifest.json"), "utf8"));
const captures = JSON.parse(await readFile(path.join(root, "capture-report.json"), "utf8"));
const videos = JSON.parse(await readFile(path.join(root, "video-manifest.json"), "utf8"));
const expectedImages = 1 + 1 + posts.followUps.length + graphics.length + captures.filter(entry => entry.file).length + videos.length;
const browser = await chromium.launch({
  executablePath: "/repl/tools/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage({
    javaScriptEnabled: false,
    acceptDownloads: true,
    viewport: { width: 390, height: 844 },
  });
  await page.goto(`file://${path.join(root, "mofeet-growth-kit.html")}`);
  const state = await page.evaluate(() => ({
    images: document.images.length,
    missing: [...document.images].filter(image => !image.getAttribute("src") || !image.complete || image.naturalWidth === 0).length,
    scripts: document.scripts.length,
    width: innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  assert.equal(state.images, expectedImages);
  assert.equal(state.missing, 0);
  assert.equal(state.scripts, 0);
  assert.ok(state.scrollWidth <= state.width);
  await page.getByText("Select article text", { exact: true }).click();
  assert.equal(await page.getByRole("textbox", { name: "Select article text", exact: true }).inputValue(), article);
  await page.getByText("Select growth plan", { exact: true }).click();
  assert.equal(await page.getByRole("textbox", { name: "Select growth plan", exact: true }).inputValue(), growth);

  await page.goto(`file://${path.join(root, "download", "index.html")}`);
  const relativeLinks = await page.locator("a[href]").evaluateAll(links => links.map(link => link.href).filter(href => href.startsWith("file:") && !href.includes("#")));
  for (const link of new Set(relativeLinks)) await access(fileURLToPath(link));
  const [original] = await Promise.all([
    page.context().waitForEvent("page", { timeout: 10000 }),
    page.getByText("Open original cover", { exact: true }).click(),
  ]);
  await original.waitForLoadState("load");
  assert.ok(original.url().endsWith("/images/mofeet-article-cover.png"));
  assert.equal(await original.locator("img").evaluate(image => image.naturalWidth), 2400);
  console.log(JSON.stringify({ scriptsDisabled: true, imageCount: state.images, brokenImages: state.missing, selectableArticleMatches: true, mobileOverflow: false, localOriginalLinksChecked: new Set(relativeLinks).size, originalCoverOpened: "passed" }));
} finally {
  await browser.close();
}
const pdfText = execFileSync("pdftotext", [path.join(root, "mofeet-complete-launch-kit.pdf"), "-"], { encoding: "utf8" }).replace(/\s+/g, " ");
  for (const heading of ["For creators on Monad", "Main X post and nine follow ups", "Monad App Hub inquiry", "DeltaV weekly update guidance", "30 day review calendar", "Creator feedback"]) assert.ok(pdfText.includes(heading), heading);
  console.log("Complete PDF contains the article, X drafts, outreach, DeltaV guidance, and calendar.");
