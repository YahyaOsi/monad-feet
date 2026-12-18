import sharp from "sharp";
import { escapeHtml } from "./seoHtml.ts";
import type { SharePreview } from "./sharePages.ts";

async function managedThumbnail(origin: string, url: string | null, width: number, height: number, blur = false) {
  // The server fetches only the protected same-service endpoint, without any
  // viewer identity. Remote avatars remain visible in HTML but aren't fetched here.
  if (!url?.startsWith("/api/storage/objects/")) return null;
  try {
    const response = await fetch(new URL(url, origin), {
      credentials: "omit", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(3_000),
    });
    const bytes = Number(response.headers.get("content-length"));
    if (!response.ok || bytes < 1 || bytes > 10 * 1024 * 1024 ||
      !/^image\/(?:png|jpeg|webp|gif|avif)$/.test(response.headers.get("content-type") ?? "")) {
      await response.body?.cancel(); return null;
    }
    const source = await sharp(Buffer.from(await response.arrayBuffer()), { limitInputPixels: 20_000_000 })
      .autoOrient().resize(blur ? 24 : width, blur ? 30 : height, { fit: "cover" }).toBuffer();
    const pipeline = sharp(source).resize(width, height, { fit: "cover" });
    if (blur) pipeline.blur(18);
    const image = await pipeline.flatten({ background: "#1e1433" }).jpeg({ quality: 82 }).toBuffer();
    return `data:image/jpeg;base64,${image.toString("base64")}`;
  } catch { return null; }
}

function wrap(value: string, columns: number, maxLines: number) {
  const lines: string[] = [];
  for (const word of value.split(/\s+/).filter(Boolean)) {
    const chars = Array.from(word);
    const chunks = Array.from({ length: Math.ceil(chars.length / columns) },
      (_, i) => chars.slice(i * columns, (i + 1) * columns).join(""));
    for (const chunk of chunks) {
      const last = lines.at(-1);
      if (last && Array.from(`${last} ${chunk}`).length <= columns) lines[lines.length - 1] = `${last} ${chunk}`;
      else lines.push(chunk);
    }
  }
  if (lines.length > maxLines) lines[maxLines - 1] = `${Array.from(lines[maxLines - 1]).slice(0, columns - 1).join("")}…`;
  return lines.slice(0, maxLines);
}

export async function renderShareCard(preview: SharePreview, origin: string) {
  const [avatar, illustration] = await Promise.all([
    managedThumbnail(origin, preview.avatar, 108, 108),
    managedThumbnail(origin, preview.illustration, 350, 430, preview.label !== "CREATOR PROFILE"),
  ]);
  const e = escapeHtml;
  const name = wrap(preview.name, illustration ? 22 : 34, 1)[0];
  const description = wrap(preview.notes || preview.description, illustration ? 36 : 54, 3);
  const initials = Array.from(preview.name).slice(0, 2).join("").toUpperCase();
  const subscribers = preview.subscribers === undefined ? "" :
    `${preview.subscribers} active ${preview.subscribers === 1 ? "subscriber" : "subscribers"}`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
    <defs>
      <linearGradient id="bg" x2="1" y2="1"><stop stop-color="#24173c"/><stop offset="1" stop-color="#100c1b"/></linearGradient>
      <clipPath id="avatar"><circle cx="124" cy="189" r="54"/></clipPath>
      <clipPath id="picture"><rect x="780" y="100" width="350" height="430" rx="28"/></clipPath>
      <filter id="textBlur"><feGaussianBlur stdDeviation="9"/></filter>
    </defs>
    <rect width="1200" height="630" fill="url(#bg)"/>
    <rect x="28" y="28" width="1144" height="574" rx="36" fill="none" stroke="#a489cf" stroke-opacity=".35" />
    <g font-family="DejaVu Sans, sans-serif">
      <text x="70" y="98" font-size="29" font-weight="700" fill="#e9dbff">MoFeet</text>
      <circle cx="124" cy="189" r="54" fill="#7434df"/>
      ${avatar ? `<image href="${avatar}" x="70" y="135" width="108" height="108" clip-path="url(#avatar)"/>` :
        `<text x="124" y="202" text-anchor="middle" fill="#ffffff" font-size="36" font-weight="700">${e(initials)}</text>`}
      <text x="202" y="170" font-size="19" letter-spacing="3" font-weight="700" fill="#c7a8ff">${e(preview.label)}</text>
      <text x="202" y="216" font-size="${illustration ? 37 : 44}" font-weight="700" fill="#faf7ff">${e(name)}</text>
      ${preview.handle ? `<text x="202" y="252" font-size="24" fill="#bfb0d4">@${e(preview.handle)}</text>` : ""}
      <path d="M70 292H${illustration ? 730 : 1130}" stroke="#a489cf" stroke-opacity=".45"/>
      ${description.map((line, i) => `<text x="70" y="${350 + i * 48}" font-size="31" fill="#faf7ff">${e(line)}</text>`).join("")}
      ${preview.locked ? `<rect x="60" y="477" width="690" height="105" rx="18" fill="#7434df"/>
        <text x="80" y="510" font-size="23" font-weight="700" fill="white">LOCKED ON MOFEET</text>
        <text x="80" y="540" font-size="22" fill="white">Subscribe to Unlock</text>
        <text x="80" y="566" font-size="18" fill="#eee0ff">${e(preview.price ?? "See subscription price")}</text>` :
        `<text x="70" y="540" font-size="24" font-weight="700" fill="#d9bbff">${e(subscribers || (preview.label === "PUBLIC POST" ? "PUBLIC ON MOFEET · Read the post" : "Discover creators and drops"))}</text>`}
    </g>
    ${illustration ? `<image href="${illustration}" x="780" y="100" width="350" height="430" clip-path="url(#picture)"/>` : ""}
    ${!illustration && preview.label !== "CREATOR PROFILE" ? `<g filter="url(#textBlur)" opacity=".24" fill="#cfb4ff">
      <rect x="800" y="130" width="280" height="25" rx="10"/>
      <rect x="820" y="185" width="220" height="25" rx="10"/>
      <rect x="800" y="240" width="270" height="25" rx="10"/>
    </g>` : ""}
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}
