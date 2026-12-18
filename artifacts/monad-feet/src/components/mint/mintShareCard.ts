export const MINT_SHARE_WIDTH = 1200;
export const MINT_SHARE_HEIGHT = 630;
export const AVATAR_TIMEOUT_MS = 4000;
export const FONT_TIMEOUT_MS = 1500;

export function mintShareCopy(username: string) {
  const clean = username.trim().replace(/^@+/, "");
  return {
    username: `@${clean}`,
    headline: "GTD ELIGIBLE",
    status: "MoFeet NFT mint on Monad - coming soon",
    disclaimer: "Eligibility spot for the upcoming mint. Not a minted or owned NFT.",
  };
}

/** The eligibility card is only available for a verified member, a currently eligible checklist, a username and a server-confirmed mint wallet. */
export function canShowEligibleMintCard(
  verified: boolean,
  checklist: { eligible: boolean } | null | undefined,
  username: string | null | undefined,
  walletSubmitted = false,
) {
  return verified && checklist?.eligible === true && Boolean(username?.trim()) && walletSubmitted;
}

export const MINT_SHARE_TEXT =
  "Locked my GTD spot for the upcoming MoFeet NFT mint on Monad. Five verified tasks, zero shortcuts. Come earn yours:";

/** Public link only. /mint is private, so we share the feed or the member's public profile. */
export function mintShareXUrl(publicUrl = "https://mofeet.app/feed") {
  return `https://x.com/intent/tweet?${new URLSearchParams({ text: MINT_SHARE_TEXT, url: publicUrl })}`;
}

export function publicShareUrl(origin: string, userId?: number | null) {
  const base = origin.replace(/\/$/, "");
  return userId ? `${base}/profile/${userId}` : `${base}/feed`;
}

export function initialsFor(username: string) {
  const clean = username.trim().replace(/^@+/, "").replace(/[^a-zA-Z0-9]/g, "");
  return (clean.slice(0, 2) || "MF").toUpperCase();
}

type Ctx = CanvasRenderingContext2D;

/** Shrinks the font until the text fits, then ellipsizes at the minimum size. */
export function fitText(c: Ctx, text: string, maxWidth: number, weight: string, family: string, start: number, min: number) {
  let size = start;
  c.font = `${weight} ${size}px ${family}`;
  while (size > min && c.measureText(text).width > maxWidth) {
    size -= 2;
    c.font = `${weight} ${size}px ${family}`;
  }
  let out = text;
  if (c.measureText(out).width > maxWidth) {
    while (out.length > 2 && c.measureText(`${out}...`).width > maxWidth) out = out.slice(0, -1);
    out = `${out}...`;
  }
  return { text: out, size };
}

function isSameOrigin(url: string) {
  if (url.startsWith("/") && !url.startsWith("//")) return true;
  try { return typeof location !== "undefined" && new URL(url).origin === location.origin; } catch { return false; }
}

function decode(src: string, crossOrigin: boolean, signal: AbortSignal): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(new Error("timeout")); return; }
    const img = new Image();
    if (crossOrigin) img.crossOrigin = "anonymous";
    img.decoding = "async";
    const abort = () => { img.src = ""; reject(new Error("timeout")); };
    signal.addEventListener("abort", abort, { once: true });
    img.onload = () => { signal.removeEventListener("abort", abort); resolve(img); };
    img.onerror = () => { signal.removeEventListener("abort", abort); reject(new Error("decode")); };
    img.src = src;
  });
}

/** Loads the member picture with a bounded wait. Managed avatars use an authenticated same-origin fetch. Resolves null when unavailable. */
export async function loadAvatar(url: string | null | undefined, timeoutMs = AVATAR_TIMEOUT_MS): Promise<HTMLImageElement | null> {
  if (!url) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let objectUrl: string | null = null;
  try {
    if (isSameOrigin(url)) {
      const res = await fetch(url, { credentials: "include", signal: controller.signal });
      if (!res.ok) return null;
      const blob = await res.blob();
      if (!blob.type.startsWith("image/")) return null;
      objectUrl = URL.createObjectURL(blob);
      return await decode(objectUrl, false, controller.signal);
    }
    return await decode(url, true, controller.signal);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    if (objectUrl) { const u = objectUrl; setTimeout(() => URL.revokeObjectURL(u), 0); }
  }
}

/** Waits for the app fonts, but never longer than a short bound. */
export async function fontsReady(timeoutMs = FONT_TIMEOUT_MS) {
  if (typeof document === "undefined" || !document.fonts) return;
  const loads = Promise.all([
    document.fonts.load("800 80px 'Bricolage Grotesque'"),
    document.fonts.load("700 20px 'JetBrains Mono'"),
  ]).catch(() => undefined);
  await Promise.race([loads, new Promise(r => setTimeout(r, timeoutMs))]);
}

const INK = "#1b1033";
const VIOLET = "#7b5cf0";
const LILAC = "#cbb9ff";
const AMBER = "#ffb547";
const PAPER = "#f6f0ff";
const DISPLAY = "'Bricolage Grotesque', system-ui, sans-serif";
const MONO = "'JetBrains Mono', ui-monospace, monospace";

function rr(c: Ctx, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

export function renderMintShareCanvas(username: string, avatar: CanvasImageSource | null = null): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = MINT_SHARE_WIDTH;
  canvas.height = MINT_SHARE_HEIGHT;
  const c = canvas.getContext("2d");
  if (!c) throw new Error("Your browser could not create the share image.");
  const card = mintShareCopy(username);
  const W = MINT_SHARE_WIDTH, H = MINT_SHARE_HEIGHT;

  // Field
  c.fillStyle = INK;
  c.fillRect(0, 0, W, H);
  const glow = c.createRadialGradient(880, 300, 20, 880, 300, 520);
  glow.addColorStop(0, "rgba(123,92,240,0.55)");
  glow.addColorStop(1, "rgba(27,16,51,0)");
  c.fillStyle = glow;
  c.fillRect(0, 0, W, H);

  // Orbit rings around the portrait
  const cx = 905, cy = 300;
  c.lineWidth = 2;
  for (const [r, a] of [[200, 0.35], [240, 0.2], [282, 0.1]] as const) {
    c.strokeStyle = `rgba(203,185,255,${a})`;
    c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.stroke();
  }
  for (const [ang, r, s, col] of [[-0.6, 200, 9, AMBER], [2.3, 240, 6, LILAC], [1.1, 282, 5, AMBER], [3.9, 282, 7, LILAC]] as const) {
    c.fillStyle = col;
    c.beginPath(); c.arc(cx + Math.cos(ang) * r, cy + Math.sin(ang) * r, s, 0, Math.PI * 2); c.fill();
  }

  // Portrait
  const pr = 150;
  c.save();
  c.beginPath(); c.arc(cx, cy, pr, 0, Math.PI * 2); c.closePath(); c.clip();
  if (avatar) {
    const iw = (avatar as HTMLImageElement).naturalWidth || (avatar as { width?: number }).width || pr * 2;
    const ih = (avatar as HTMLImageElement).naturalHeight || (avatar as { height?: number }).height || pr * 2;
    const scale = Math.max((pr * 2) / iw, (pr * 2) / ih);
    c.drawImage(avatar, cx - (iw * scale) / 2, cy - (ih * scale) / 2, iw * scale, ih * scale);
  } else {
    const g = c.createLinearGradient(cx - pr, cy - pr, cx + pr, cy + pr);
    g.addColorStop(0, VIOLET); g.addColorStop(1, "#3b2390");
    c.fillStyle = g;
    c.fillRect(cx - pr, cy - pr, pr * 2, pr * 2);
    c.fillStyle = PAPER;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.font = `800 110px ${DISPLAY}`;
    c.fillText(initialsFor(username), cx, cy + 6);
    c.textAlign = "left";
    c.textBaseline = "alphabetic";
  }
  c.restore();
  c.strokeStyle = AMBER;
  c.lineWidth = 6;
  c.beginPath(); c.arc(cx, cy, pr + 3, 0, Math.PI * 2); c.stroke();

  // GTD stamp on the portrait
  c.save();
  c.translate(cx + 112, cy + 118);
  c.rotate(-0.18);
  c.fillStyle = AMBER;
  rr(c, -62, -26, 124, 52, 26); c.fill();
  c.fillStyle = INK;
  c.textAlign = "center";
  c.font = `800 30px ${DISPLAY}`;
  c.fillText("GTD", 0, 11);
  c.restore();
  c.textAlign = "left";

  // Left column
  const L = 72, maxW = 560;
  c.fillStyle = LILAC;
  c.font = `700 18px ${MONO}`;
  c.fillText("MOFEET  //  MONAD NFT MINT", L, 92);

  c.fillStyle = PAPER;
  c.font = `800 96px ${DISPLAY}`;
  c.fillText("GTD", L, 210);
  c.fillStyle = AMBER;
  c.fillText("eligible.", L, 300);

  const name = fitText(c, card.username, maxW, "700", DISPLAY, 52, 26);
  c.fillStyle = PAPER;
  c.font = `700 ${name.size}px ${DISPLAY}`;
  c.fillText(name.text, L, 386);

  c.fillStyle = "rgba(203,185,255,0.85)";
  c.font = `500 22px ${DISPLAY}`;
  c.fillText("Earned through five verified tasks.", L, 428);

  // Coming soon pill
  c.fillStyle = "rgba(255,181,71,0.14)";
  rr(c, L, 466, 320, 48, 24); c.fill();
  c.strokeStyle = AMBER; c.lineWidth = 2;
  rr(c, L, 466, 320, 48, 24); c.stroke();
  c.fillStyle = AMBER;
  c.beginPath(); c.arc(L + 28, 490, 6, 0, Math.PI * 2); c.fill();
  c.font = `700 17px ${MONO}`;
  c.fillText("MINT COMING SOON", L + 48, 496);

  // Footer
  c.strokeStyle = "rgba(203,185,255,0.2)"; c.lineWidth = 1;
  c.beginPath(); c.moveTo(L, 556); c.lineTo(W - L, 556); c.stroke();
  c.fillStyle = "rgba(203,185,255,0.7)";
  c.font = `500 15px ${MONO}`;
  c.fillText("Eligibility spot, not a minted NFT", L, 592);
  c.textAlign = "right";
  c.fillStyle = LILAC;
  c.font = `700 15px ${MONO}`;
  c.fillText("MOFEET.APP", W - L, 592);
  c.textAlign = "left";
  return canvas;
}

export function canvasToPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("The PNG could not be created.")), "image/png");
  });
}

export const MINT_ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

/** Blank means the current app wallet. Returns null for an invalid alternate. */
export function resolveMintAddress(input: string, appWallet: string): string | null {
  const v = input.trim();
  if (!v) return appWallet;
  return MINT_ADDRESS_RE.test(v) && !/^0x0{40}$/i.test(v) ? v : null;
}
