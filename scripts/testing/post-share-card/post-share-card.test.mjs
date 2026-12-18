// Retained browser test: real PostPublishShareModal + real postShare.ts in an isolated fixture.
// Mocks ONLY: @/context/UserContext (synthetic user id 1), @/hooks/use-toast (visible output),
// No share-card response is supplied: all network fetches are deliberately rejected.
// The real local canvas renderer must produce the image. No sign-in, wallet, API, DB, or X contact.
//
// Engines: Playwright Chromium only. WebKit/Safari, Firefox, and real iOS/Android devices are
// NOT available in this environment; the "mobile" profiles are Chromium device emulation.
//
// Run (from repo root):
//   CHROMIUM_PATH=/repl/tools/bin/chromium \
//   PLAYWRIGHT_CORE=/mnt/pid2/node_modules/playwright-core \
//   node --test scripts/testing/post-share-card/post-share-card.test.mjs
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startPostShareFixture } from "./fixture.mjs";

const require = createRequire(import.meta.url);
const { chromium, devices } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");
const root = fileURLToPath(new URL("../../../", import.meta.url));
const evidenceDir = join(root, "generated-artifacts", "post-share-card");

const { defaultBrowserType, ...pixel7 } = devices["Pixel 7"];
const profiles = {
  "android-chrome-emulated-pixel7": { label: "Chromium device emulation: Pixel 7 descriptor (not a real phone)", options: pixel7 },
  "iphone-size-chromium-390x844": { label: "Chromium 390x844 touch viewport (not Safari/WebKit, not a real iPhone)",
    options: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true } },
};
const posts = {
  public: { id: 990123, rgb: [32, 96, 200], text: "Synthetic public post\n\nRead it on MoFeet.", url: "https://mofeet.app/fixture/990123",
    detail: { id: 990123, publicationConfirmed: true, authorId: 1, authorUsername: "fixture", authorName: "Fixture", isPaid: false, content: "Synthetic public post" } },
  exclusive: { id: 990124, rgb: [140, 40, 180], text: "Synthetic public teaser\n\nSubscribe to unlock on MoFeet.", url: "https://mofeet.app/fixture/990124",
    detail: { id: 990124, publicationConfirmed: true, authorId: 1, authorUsername: "fixture", authorName: "Fixture", isPaid: true,
      teaserText: "Synthetic public teaser", content: "PRIVATE_SENTINEL_MUST_NOT_LEAK" } },
};
const SENTINEL = "PRIVATE_SENTINEL_MUST_NOT_LEAK";
const DENY_MESSAGE = "Image copying was blocked or is unavailable. Use Download PNG and attach the image instead.";
const UNSUPPORTED_MESSAGE = DENY_MESSAGE;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

let fixture, browser, engine;
const results = [];

// Mocked denial/unsupported are installed before page scripts run, keyed by a query flag.
// Native mode installs nothing. Mocks are labelled "mocked" in every result row.
const clipboardInit = () => {
  // Reproduce "Failed to fetch" for every click-time fetch. The new actions
  // must use the already-generated PNG, never a second server request.
  window.fetch = async () => { throw new TypeError("Failed to fetch"); };
  const mode = new URLSearchParams(location.search).get("clipboard");
  const original = navigator.clipboard?.write?.bind(navigator.clipboard);
  if (original) {
    Object.defineProperty(navigator.clipboard, "write", { configurable: true, value: items => {
      window.__clipboardActivated = navigator.userActivation.isActive;
      window.__copiedPng = items[0].getType("image/png").then(async blob =>
        btoa(Array.from(new Uint8Array(await blob.arrayBuffer()), byte => String.fromCharCode(byte)).join("")));
      return original(items);
    } });
  }
  if (mode === "deny" || mode === "throw") {
    Object.defineProperty(navigator.clipboard, "write", { configurable: true, value: () => {
      const error = new DOMException("Clipboard write denied by fixture", "NotAllowedError");
      if (mode === "throw") throw error;
      return Promise.reject(error);
    } });
  } else if (mode === "unsupported") {
    Object.defineProperty(Navigator.prototype, "clipboard", { configurable: true, get: () => undefined });
  }
};

async function openScenario(profile, mode) {
  const context = await browser.newContext({ ...profile.options, acceptDownloads: true });
  const rec = { requests: [], blocked: [], popups: [], pageErrors: [] };
  await context.addInitScript(clipboardInit);
  await context.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    rec.requests.push({ method: request.method(), url: request.url() });
    if (url.origin === fixture.origin) {
      if (url.pathname.startsWith("/share-card/")) return route.abort("failed");
      return route.continue();
    }
    rec.blocked.push({ method: request.method(), url: request.url() });
    return route.abort("blockedbyclient");
  });
  const page = await context.newPage();
  // rel=noopener target=_blank links emit no page.on("popup"); context "page" events catch them.
  context.on("page", other => { if (other !== page) rec.popups.push(other); });
  page.on("pageerror", error => rec.pageErrors.push(String(error)));
  await page.goto(fixture.origin + "/" + (mode === "native" ? "" : `?clipboard=${mode}`));
  return { context, page, rec };
}

async function dispatchPublished(page, post) {
  await page.waitForFunction(() => window.__mfFixtureReady === true, null, { timeout: 10000 });
  await page.evaluate(detail => window.dispatchEvent(new CustomEvent("mf-post-published", { detail })), post.detail);
  await page.getByTestId("modal-post-share").waitFor({ state: "visible", timeout: 5000 });
  await page.waitForFunction(() => {
    const img = document.querySelector("[data-testid=img-share-card]");
    return img && img.complete && img.naturalWidth === 1200;
  }, null, { timeout: 8000 });
}

function assertPng(bytes) {
  assert.deepEqual([...bytes.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], "PNG signature");
  assert.equal(bytes.toString("ascii", 12, 16), "IHDR", "first chunk is IHDR");
  assert.equal(bytes.readUInt32BE(16), 1200, "IHDR width");
  assert.equal(bytes.readUInt32BE(20), 630, "IHDR height");
}

async function downloadCard(page, post, label) {
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 10000 }),
    page.getByTestId("button-download-card").click(),
  ]);
  const name = download.suggestedFilename();
  assert.equal(name, `mofeet-post-${post.id}.png`, `${label} filename`);
  const file = join(evidenceDir, `${label}-${name}`);
  await download.saveAs(file);
  const bytes = await readFile(file);
  assertPng(bytes);
  const preview = await page.getByTestId("img-share-card").getAttribute("src");
  const link = await page.getByTestId("button-download-card").getAttribute("href");
  assert.equal(link, preview, "download uses exactly the image shown, not an image URL from the server");
  assert.ok(link.startsWith("blob:"), "ready local PNG");
  const decoded = await page.evaluate(async b64 => {
    const img = new Image(); img.src = "data:image/png;base64," + b64; await img.decode();
    return [img.naturalWidth, img.naturalHeight];
  }, bytes.toString("base64"));
  assert.deepEqual(decoded, [1200, 630], `${label} decoded dimensions`);
  return { name, bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex"),
    ihdr: [bytes.readUInt32BE(16), bytes.readUInt32BE(20)], decoded };
}

before(async () => {
  fixture = await startPostShareFixture();
  await mkdir(evidenceDir, { recursive: true });
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, headless: true });
  engine = { browser: browser.version(), playwrightCore: process.env.PLAYWRIGHT_CORE || "playwright-core", chromiumPath: process.env.CHROMIUM_PATH || "(bundled)" };
});

after(async () => {
  await browser?.close();
  await fixture?.close();
  await writeFile(join(evidenceDir, "results.json"), JSON.stringify({ engine, results }, null, 2));
});

for (const [profileName, profile] of Object.entries(profiles)) {
  for (const [postName, post] of Object.entries(posts)) {
    for (const mode of ["native", "deny", "throw", "unsupported"]) {
      test(`${profileName} ${postName} post: Download PNG and image copy (${mode})`, async () => {
        const { context, page, rec } = await openScenario(profile, mode);
        const row = { profile: profileName, profileLabel: profile.label, post: postName, postId: post.id, clipboardMode: mode,
          clipboardNature: mode === "native" ? "native Chromium API" : "MOCKED fixture " + mode };
        try {
          await dispatchPublished(page, post);
          const modal = page.getByTestId("modal-post-share");
          assert.equal((await page.getByTestId("status-post-published").textContent()).trim(), "Published");
          assert.equal(await modal.getByText("Exclusive", { exact: true }).count(), post.detail.isPaid ? 1 : 0, "Exclusive badge");

          // Post copy and X link are built from the event; the exclusive body must never appear.
          assert.equal(await page.getByTestId("input-share-text").inputValue(), `${post.text}\n${post.url}`, "post copy");
          const href = await page.getByTestId("link-share-x").getAttribute("href");
          const intent = new URL(href);
          assert.equal(intent.origin + intent.pathname, "https://x.com/intent/tweet", "intent is GET x.com/intent/tweet");
          assert.deepEqual([...intent.searchParams.keys()].sort(), ["text", "url"], "only text and url params");
          assert.equal(intent.searchParams.get("text"), post.text, "encoded text param");
          assert.equal(intent.searchParams.get("url"), post.url, "encoded url param");
          const html = await page.content();
          assert.ok(!html.includes(SENTINEL) && !href.includes(SENTINEL), "private sentinel absent from DOM and href");
          assert.equal(await page.getByTestId("button-copy-card-url").count(), 0, "no confusing image URL action");
          assert.equal(await page.getByTestId("button-copy-share-link").count(), 0, "link is already included in Copy text");
          assert.ok(!rec.requests.some(r => r.url.includes(SENTINEL)), "private sentinel absent from requests");

          // Safety: nothing external or mutating before an explicit Open in X click.
          assert.equal(rec.popups.length, 0, "no popup before Open in X");
          assert.equal(rec.blocked.length, 0, "no external request before Open in X");

          row.download = await downloadCard(page, post, "before-copy");

          // Image copy in this clipboard mode.
          await page.getByTestId("button-copy-card-image").click();
          await page.waitForFunction(() =>
            /copied|blocked|cannot copy/.test(document.querySelector("[data-testid=text-post-image-notice]")?.textContent || ""));
          const notice = await page.getByTestId("text-post-image-notice").textContent();
          row.copyNotice = notice;
          if (mode === "native") {
            assert.equal(notice, "Image copied. Paste it into your X post.");
            const copiedPng = Buffer.from(await page.evaluate(() => window.__copiedPng), "base64");
            assertPng(copiedPng);
            assert.equal(createHash("sha256").update(copiedPng).digest("hex"), row.download.sha256,
              "clipboard contains the exact PNG shown and downloaded, not a URL");
            assert.equal(await page.evaluate(() => window.__clipboardActivated), true, "write called during the original click");
          } else {
            assert.equal(notice, mode === "unsupported" ? UNSUPPORTED_MESSAGE : DENY_MESSAGE, "clear download fallback");
            assert.equal(await modal.isVisible(), true, "modal stays open after denial");
          }

          // Download must still work after the copy attempt.
          row.downloadAfterCopy = await downloadCard(page, post, "after-copy");

          // Open in X: single explicit click; only a GET to the intent is attempted, and it is aborted.
          const blockedBefore = rec.blocked.length;
          await page.getByTestId("link-share-x").click();
          for (let i = 0; i < 50 && !(rec.popups.length >= 1 && rec.blocked.length > blockedBefore); i++) await sleep(100);
          const external = rec.blocked.slice(blockedBefore);
          assert.equal(rec.popups.length >= 1, true,
            `explicit click opens the intent tab (popups=${rec.popups.length}, external=${JSON.stringify(external.map(e => e.url.slice(0, 60)))})`);
          assert.equal(external.length, 1, "exactly one external request (aborted)");
          assert.equal(external[0].method, "GET", "intent is a GET");
          assert.equal(external[0].url, href, "requested URL equals the link href");
          assert.ok(rec.requests.every(r => r.method === "GET"), "no POST or other mutating request in the whole run");
          assert.ok(!rec.requests.some(r => new URL(r.url).pathname.startsWith("/api")), "no API requests");
          assert.ok(!rec.requests.some(r => new URL(r.url).pathname.startsWith("/share-card/")), "no card network dependency");
          assert.equal(await modal.isVisible(), true, "modal still open after Open in X (nothing published)");
          row.openInX = { popupCount: rec.popups.length, abortedExternal: external.map(e => `${e.method} ${new URL(e.url).origin}${new URL(e.url).pathname}`) };

          await page.screenshot({ path: join(evidenceDir, `${profileName}-${postName}-${mode}.png`) });
          assert.deepEqual(rec.pageErrors, [], "no uncaught page errors");
          row.status = "pass";
        } catch (error) {
          row.status = "fail";
          row.error = String(error.message ?? error).split("\n").slice(0, 3).join(" | ");
          throw error;
        } finally {
          row.pageErrors = rec.pageErrors;
          results.push(row);
          await context.close();
        }
      });
    }
  }
}

test("PNG generation failure disables actions and Try again recovers without a fetch", async () => {
  const { context, page, rec } = await openScenario(profiles["iphone-size-chromium-390x844"], "native");
  try {
    await page.waitForFunction(() => window.__mfFixtureReady === true);
    await page.evaluate(detail => {
      const original = HTMLCanvasElement.prototype.toBlob;
      let first = true;
      HTMLCanvasElement.prototype.toBlob = function(callback, ...args) {
        if (first) { first = false; callback(null); return; }
        return original.call(this, callback, ...args);
      };
      window.dispatchEvent(new CustomEvent("mf-post-published", { detail }));
    }, posts.public.detail);
    await page.getByRole("button", { name: "Try again", exact: true }).waitFor();
    assert.equal(await page.getByTestId("button-download-card").isDisabled(), true);
    assert.equal(await page.getByTestId("button-copy-card-image").isDisabled(), true);
    await page.getByRole("button", { name: "Try again", exact: true }).click();
    await page.waitForFunction(() => {
      const img = document.querySelector("[data-testid=img-share-card]");
      return img?.complete && img.naturalWidth === 1200;
    });
    await downloadCard(page, posts.public, "retry");
    assert.ok(!rec.requests.some(r => new URL(r.url).pathname.startsWith("/share-card/")));
    assert.deepEqual(rec.pageErrors, []);
  } finally {
    await context.close();
  }
});
