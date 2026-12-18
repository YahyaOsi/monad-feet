import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canShowEligibleMintCard, canvasToPng, fitText, initialsFor, mintShareCopy, mintShareXUrl,
  publicShareUrl, renderMintShareCanvas, resolveMintAddress,
} from "./mintShareCard.ts";

test("copy says GTD eligibility without claiming ownership", () => {
  const copy = mintShareCopy("@@mofeet_member");
  assert.equal(copy.username, "@mofeet_member");
  assert.equal(copy.headline, "GTD ELIGIBLE");
  assert.match(copy.status, /coming soon/);
  assert.match(copy.disclaimer, /Not a minted or owned NFT/);
});

test("card is gated on verified, eligible, username and submitted wallet", () => {
  assert.equal(canShowEligibleMintCard(true, { eligible: true }, "creator", true), true);
  assert.equal(canShowEligibleMintCard(true, { eligible: true }, "creator", false), false);
  assert.equal(canShowEligibleMintCard(true, { eligible: true }, "creator"), false);
  assert.equal(canShowEligibleMintCard(false, { eligible: true }, "creator", true), false);
  assert.equal(canShowEligibleMintCard(true, { eligible: false }, "creator", true), false);
  assert.equal(canShowEligibleMintCard(true, { eligible: true }, "   ", true), false);
});

test("X intent uses /intent/tweet and a public URL, never /mint", () => {
  const url = mintShareXUrl(publicShareUrl("https://mofeet.app/", 42));
  assert.match(url, /^https:\/\/x\.com\/intent\/tweet\?/);
  assert.match(decodeURIComponent(url), /mofeet\.app\/profile\/42/);
  assert.doesNotMatch(url, /%2Fmint/);
  assert.equal(publicShareUrl("https://mofeet.app", null), "https://mofeet.app/feed");
});

test("mint address resolution", () => {
  const app = "0x1111111111111111111111111111111111111111";
  assert.equal(resolveMintAddress("  ", app), app);
  assert.equal(resolveMintAddress("0xabcdefabcdefabcdefabcdefabcdefabcdefabcd", app), "0xabcdefabcdefabcdefabcdefabcdefabcdefabcd");
  assert.equal(resolveMintAddress("0x123", app), null);
  assert.equal(resolveMintAddress(`0x${"0".repeat(40)}`, app), null);
  assert.equal(initialsFor("@x"), "X");
  assert.equal(initialsFor("__"), "MF");
});

function mockContext(calls: string[], images: unknown[]) {
  let font = "10px a";
  const base: Record<string, unknown> = {
    get font() { return font; }, set font(v: string) { font = v; },
    measureText: (t: string) => ({ width: t.length * (parseInt(font.split(" ")[1]) || 10) * 0.6 }),
    fillText: (t: string) => { calls.push(t); },
    drawImage: (img: unknown) => { images.push(img); },
    createRadialGradient: () => ({ addColorStop() {} }),
    createLinearGradient: () => ({ addColorStop() {} }),
  };
  return new Proxy(base, {
    get: (o, k) => (k in o ? (o as Record<string | symbol, unknown>)[k] : () => {}),
    set: (o, k, v) => { (o as Record<string | symbol, unknown>)[k] = v; return true; },
  });
}

test("PNG includes handle, GTD and the member picture; long names fit", async () => {
  const calls: string[] = [];
  const images: unknown[] = [];
  const ctx = mockContext(calls, images);
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: {
    createElement: () => ({ width: 0, height: 0, getContext: () => ctx,
      toBlob: (cb: (b: Blob) => void) => cb(new Blob(["x"], { type: "image/png" })) }),
  } });
  try {
    const avatar = { naturalWidth: 200, naturalHeight: 100 };
    const canvas = renderMintShareCanvas("creator", avatar as unknown as CanvasImageSource);
    assert.equal(canvas.width, 1200);
    assert.ok(calls.includes("@creator"));
    assert.ok(calls.includes("GTD"));
    assert.ok(calls.includes("MINT COMING SOON"));
    assert.equal(images[0], avatar);
    assert.ok(!calls.some(t => /0x[0-9a-f]{40}/i.test(t)));
    assert.equal((await canvasToPng(canvas)).type, "image/png");

    calls.length = 0;
    renderMintShareCanvas("x".repeat(80), null);
    assert.ok(calls.includes("XX"));
    const fitted = fitText(ctx as unknown as CanvasRenderingContext2D, "@" + "y".repeat(80), 560, "700", "a", 52, 26);
    assert.equal(fitted.size, 26);
    assert.ok(fitted.text.endsWith("..."));
  } finally {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else delete (globalThis as { document?: unknown }).document;
  }
});
