import { chromium } from "/mnt/pid2/node_modules/playwright-core/index.mjs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const escape = value => value.replace(/[&<>"']/g, character => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[character]);

function selectable(text, label) {
  return `<details class="selectable"><summary>${label}</summary><p class="small">Select this text and use your device’s Copy command.</p><textarea readonly rows="12" aria-label="${label}" spellcheck="false">${escape(text)}</textarea></details>`;
}

/**
 * Everything required to read the review is in normal HTML attributes.
 * Original PNGs and videos have ordinary relative download links in ZIP index.
 * The standalone review uses small embedded previews and native text selection.
 */
export async function portableReview({ html, uriCache, texts, root }) {
  const browser = await chromium.launch({
    executablePath: "/repl/tools/bin/chromium",
    args: ["--no-sandbox"],
  });
  const page = await browser.newPage();
  let standalone = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "").replaceAll(' loading="lazy"', "");
  standalone = standalone.replace(/<button data-copy="([^"]+)">[^<]*<\/button>/g, (_, key) =>
    selectable(texts[key], key.startsWith("post") ? "Select post text" : key === "growth" ? "Select growth plan" : key === "rollout" ? "Select rollout text" : key === "all" ? "Select complete copy kit" : "Select article text"));
  standalone = standalone.replace("</style>", `
    .selectable{width:100%;margin:12px 0;padding:14px 18px;break-inside:avoid}
    .selectable summary{font-size:16px}
    textarea{width:100%;min-height:220px;resize:vertical;border:1px solid var(--line);border-radius:10px;padding:16px;font:16px/1.6 system-ui,sans-serif;background:#fff;color:#231632}
    .original-note{display:block;font-size:13px;overflow-wrap:anywhere;color:#635271;margin-top:10px}
    @media print{.selectable,.original-note{display:none!important}}
    </style>`);
  const notice = `<aside class="note"><strong>Use this kit without an HTML preview</strong><p>The PDF and text files contain the copy for review. For original images and videos, download and extract the asset ZIP, then open index.html. This page contains compressed image previews and selectable text. It does not need scripts or an internet connection to display its content.</p></aside>`;
  standalone = standalone.replace('<div class="note"><strong>Important corrections preserved</strong>', `${notice}<div class="note"><strong>Important corrections preserved</strong>`);
  let offline = standalone;

  try {
    for (const [file, original] of uriCache) {
      if (file.endsWith(".mp4")) {
        // Browser video previews can be unavailable in document viewers. A
        // still frame remains visible, and the original MP4 is in the ZIP.
        const posterName = `${file.slice(0, -4)}-poster.jpg`;
        const poster = `data:image/jpeg;base64,${(await readFile(path.join(root, posterName))).toString("base64")}`;
        const video = `<video controls preload="none" playsinline src="${original}"></video>`;
        standalone = standalone.replaceAll(video, `<img class="clip-preview" src="${poster}" alt="${file.startsWith("09") ? "Public pages" : "Wallet selection"} clip preview"><p class="small">The eight second MP4 is included in the asset ZIP.</p>`);
        offline = offline.replaceAll(`src="${original}"`, `src="videos/${file}" poster="${poster}"`);
      } else {
        const preview = await page.evaluate(async source => {
          const image = new Image();
          image.src = source;
          await image.decode();
          const scale = Math.min(1, 960 / image.naturalWidth, 1200 / image.naturalHeight);
          const canvas = document.createElement("canvas");
          canvas.width = Math.round(image.naturalWidth * scale);
          canvas.height = Math.round(image.naturalHeight * scale);
          const context = canvas.getContext("2d");
          context.fillStyle = "#f9f6f0";
          context.fillRect(0, 0, canvas.width, canvas.height);
          context.drawImage(image, 0, 0, canvas.width, canvas.height);
          return canvas.toDataURL("image/jpeg", .76);
        }, original);
        standalone = standalone.replaceAll(`src="${original}"`, `src="${preview}"`);
        offline = offline.replaceAll(`src="${original}"`, `src="${preview}"`);
      }
      const filePattern = file.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const linkPattern = new RegExp(`<a\\b[^>]*download="${filePattern}"[^>]*>[\\s\\S]*?<\\/a>`, "g");
      standalone = standalone.replace(linkPattern, match => match.includes("<img")
        ? match.replace(/^<a\b[^>]*>/, "").replace(/<\/a>$/, "")
        : `<span class="original-note">${escape(file)} · original included in the ZIP</span>`);
      const directory = file.endsWith(".mp4") ? "videos" : "images";
      offline = offline.replaceAll(`href="${original}"`, `href="${directory}/${file}"`);
      // The files are already on disk after extraction. Browsers can ignore
      // the download attribute on file URLs, so open originals normally.
      offline = offline.replaceAll(`download="${file}"`, 'target="_blank" rel="noopener"');
    }
  } finally {
    await browser.close();
  }
  const extraCSS = `<style>.clip-preview{display:block;width:100%;height:auto;border-radius:18px}</style>`;
  offline = offline.replaceAll(">Download cover<", ">Open original cover<")
    .replaceAll(">Download PNG<", ">Open original PNG<")
    .replaceAll(">Download MP4<", ">Open original MP4<")
    .replaceAll(">Download paired image<", ">Open paired image<");
  standalone = standalone.replace("</head>", `${extraCSS}</head>`);
  offline = offline.replace("</head>", `${extraCSS}</head>`);
  await writeFile(path.join(root, "mofeet-launch-kit-portable.html"), standalone);
  return { standalone, offline };
}
