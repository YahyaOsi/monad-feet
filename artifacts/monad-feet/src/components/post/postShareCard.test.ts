import test from "node:test";
import assert from "node:assert/strict";
import { renderPostShareCanvas } from "./postShareImage";
import { canvasToPng } from "../mint/mintShareCard";

test("local cards draw only public copy and produce a PNG without fetching", async () => {
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
  const previousFetch = globalThis.fetch;
  const texts: string[] = [];
  const ctx = new Proxy({
    measureText: (value: string) => ({ width: Array.from(value).length * 20 }),
    fillText: (value: string) => { texts.push(value); },
    createLinearGradient: () => ({ addColorStop() {} }),
  }, {
    get: (target, key) => key in target ? target[key as keyof typeof target] : () => {},
    set: () => true,
  });
  const canvas = { width: 0, height: 0, getContext: () => ctx,
    toBlob: (cb: (blob: Blob) => void) => cb(new Blob(["png"], { type: "image/png" })) };
  Object.defineProperty(globalThis, "document", { configurable: true, value: { createElement: () => canvas } });
  globalThis.fetch = () => { throw new Error("Failed to fetch"); };
  try {
    const base = { id: 1, authorId: 1, authorName: "Creator", authorUsername: "creator", publicationConfirmed: true };
    const exclusive = renderPostShareCanvas({ ...base, isPaid: true, content: "PRIVATE SECRET",
      teaserText: "Only this public teaser" });
    assert.equal(exclusive.width, 1200);
    assert.equal(exclusive.height, 630);
    assert.ok(texts.includes("Only this public teaser"));
    assert.ok(texts.includes("Subscribe to unlock on MoFeet."));
    assert.ok(!texts.some(text => text.includes("PRIVATE SECRET")));
    assert.equal((await canvasToPng(exclusive)).type, "image/png");

    texts.length = 0;
    renderPostShareCanvas({ ...base, isPaid: true, content: "PRIVATE SECRET" });
    assert.ok(texts.includes("A new exclusive drop is live on MoFeet."));
    assert.ok(!texts.some(text => text.includes("PRIVATE SECRET")));

    texts.length = 0;
    renderPostShareCanvas({ ...base, isPaid: false, content: "Public caption" });
    assert.ok(texts.includes("Public caption"));
    assert.ok(texts.includes("Read it on MoFeet."));

    texts.length = 0;
    renderPostShareCanvas({ ...base, isPaid: false, content: "🙂".repeat(180) });
    assert.ok(!texts.some(text => /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(text)));
  } finally {
    globalThis.fetch = previousFetch;
    if (previousDocument) Object.defineProperty(globalThis, "document", previousDocument);
    else delete (globalThis as { document?: unknown }).document;
  }
});
