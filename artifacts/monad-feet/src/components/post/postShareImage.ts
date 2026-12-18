import { postShareAssets, type PublishedSharePost } from "../../lib/postShare";
import { canvasToPng, fitText } from "../mint/mintShareCard";

/** Local public-text card. Never loads original media or an authenticated image. */
export function renderPostShareCanvas(post: PublishedSharePost): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 630;
  const c = canvas.getContext("2d");
  if (!c) throw new Error("Your browser could not create the share image.");
  const assets = postShareAssets(post);
  c.fillStyle = "#1b1033";
  c.fillRect(0, 0, 1200, 630);
  c.fillStyle = "#7b5cf0";
  c.fillRect(0, 0, 14, 630);
  c.fillStyle = "#cbb9ff";
  c.font = "bold 30px system-ui, sans-serif";
  c.fillText("MoFeet / Monad", 64, 72);
  c.fillStyle = "#ffb547";
  c.font = "bold 22px system-ui, sans-serif";
  c.fillText(post.isPaid ? "EXCLUSIVE POST · PUBLIC PREVIEW" : "NEW POST", 64, 124);
  c.fillStyle = "#f6f0ff";
  const author = post.authorUsername ? `@${post.authorUsername}` : "MoFeet member";
  const title = fitText(c, author, 1060, "bold", "system-ui, sans-serif", 40, 24);
  c.fillText(title.text, 64, 188);
  // This helper chooses teaserText for paid posts, never their private body.
  const quote = assets.hook;
  c.font = "500 46px system-ui, sans-serif";
  const lines: string[] = [];
  let line = "";
  for (const char of Array.from(quote)) {
    if (c.measureText(line + char).width > 1050 && line) {
      lines.push(line);
      line = "";
    }
    line += char;
  }
  if (line) lines.push(line);
  for (const [index, text] of lines.slice(0, 4).entries()) {
    const clipped = index === 3 && lines.length > 4 ? `${Array.from(text).slice(0, -1).join("")}…` : text;
    c.fillText(clipped, 64, 272 + index * 58);
  }
  c.fillStyle = "#ffb547";
  c.font = "bold 28px system-ui, sans-serif";
  c.fillText(assets.cta, 64, 554);
  c.fillStyle = "#cbb9ff";
  const link = fitText(c, assets.url.replace(/^https?:\/\//, ""), 1060, "500", "system-ui, sans-serif", 22, 16);
  c.fillText(link.text, 64, 598);
  return canvas;
}

export function createPostShareImage(post: PublishedSharePost): Promise<Blob> {
  return canvasToPng(renderPostShareCanvas(post));
}

/** Invoke directly in the click handler to retain Safari's clipboard activation. */
export function copyPostShareImage(blob: Blob): Promise<void> {
  if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) {
    return Promise.reject(new Error("This browser cannot copy images. Use Download PNG instead."));
  }
  try {
    return navigator.clipboard.write([new ClipboardItem({ "image/png": Promise.resolve(blob) })]);
  } catch {
    return Promise.reject(new Error("Image copy is unavailable. Use Download PNG instead."));
  }
}
