import { readFile, writeFile, mkdir, copyFile, rm } from "node:fs/promises";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { chromium } from "/mnt/pid2/node_modules/playwright-core/index.mjs";
import { portableReview } from "./portable-mofeet-review.mjs";

const root = path.resolve("generated-artifacts/mofeet-launch");
const article = await readFile("docs/launch/mofeet-article.txt", "utf8");
const posts = JSON.parse(await readFile("docs/launch/mofeet-posts.json", "utf8"));
const rollout = await readFile("docs/launch/mofeet-rollout.txt", "utf8");
const growthKit = await readFile("docs/launch/mofeet-growth-kit.md", "utf8");
const fonts = await readFile(path.join(root, "brand-font.css"), "utf8");
const graphics = JSON.parse(await readFile(path.join(root, "graphics-manifest.json"), "utf8"));
const captures = JSON.parse(await readFile(path.join(root, "capture-report.json"), "utf8"));
const videos = JSON.parse(await readFile(path.join(root, "video-manifest.json"), "utf8"));
const esc = value => value.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const withLinks = value => esc(value).replace(/https?:\/\/[^\s<]+/g, match => {
  const url = match.replace(/[),.;`]+$/, "");
  const trailing = match.slice(url.length);
  return `<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>${trailing}`;
});
function inlineMarkdown(value) {
  const saved = [];
  const store = html => `MOFEETTOKEN${saved.push(html) - 1}END`;
  let text = value
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, (_, label, url) =>
      store(`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`))
    .replace(/`([^`]+)`/g, (_, code) => store(`<code>${esc(code)}</code>`))
    .replace(/\*\*(.+?)\*\*/g, (_, strong) => store(`<strong>${esc(strong)}</strong>`))
    .replace(/https?:\/\/[^\s]+/g, match => {
      const url = match.replace(/[),.;]+$/, "");
      const trailing = match.slice(url.length);
      return store(`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(url)}</a>${esc(trailing)}`);
    });
  text = esc(text);
  return text.replace(/MOFEETTOKEN(\d+)END/g, (_, index) => saved[Number(index)]);
}
function markdownToHTML(markdown, { calendarCards = false } = {}) {
  const output = [];
  let paragraph = [];
  let listType = "";
  let quote = [];
  let table = [];
  const flushParagraph = () => {
    if (!paragraph.length) return;
    output.push(`<p>${paragraph.map(inlineMarkdown).join(" ")}</p>`);
    paragraph = [];
  };
  const flushList = () => {
    if (!listType) return;
    const tag = listType;
    output.push(`<${tag}>${listItems.map(item => `<li>${inlineMarkdown(item)}</li>`).join("")}</${tag}>`);
    listType = "";
    listItems = [];
  };
  const flushQuote = () => {
    if (!quote.length) return;
    output.push(`<blockquote>${quote.map(line => `<p>${inlineMarkdown(line)}</p>`).join("")}</blockquote>`);
    quote = [];
  };
  const flushTable = () => {
    if (!table.length) return;
    const rows = table.filter(line => !/^\|?[\s:|-]+\|?$/.test(line.trim()));
    if (rows.length) {
      const cells = line => line.trim().replace(/^\||\|$/g, "").split("|").map(cell => cell.trim());
      const [head, ...body] = rows;
      const headers = cells(head);
      if (calendarCards && headers[0] === "Day" && headers.includes("Draft activity")) {
        const draftIndex = headers.indexOf("Draft activity");
        const assetIndex = headers.indexOf("Asset or measure");
        const ownerIndex = headers.indexOf("Owner check");
        output.push(`<div class="calendar-list">${body.map(row => {
          const values = cells(row);
          return `<article class="calendar-entry"><h3>Day ${inlineMarkdown(values[0])} · ${inlineMarkdown(values[1])}</h3><p><strong>Draft activity:</strong> ${inlineMarkdown(values[draftIndex])}</p><p><strong>Asset or measure:</strong> ${inlineMarkdown(values[assetIndex])}</p><p><strong>Owner check:</strong> ${inlineMarkdown(values[ownerIndex])}</p></article>`;
        }).join("")}</div>`);
      } else {
        output.push(`<table><thead><tr>${headers.map(cell => `<th>${inlineMarkdown(cell)}</th>`).join("")}</tr></thead><tbody>${body.map(row => `<tr>${cells(row).map(cell => `<td>${inlineMarkdown(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table>`);
      }
    }
    table = [];
  };
  let listItems = [];
  for (const rawLine of markdown.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) {
      flushParagraph();
      flushList();
      flushQuote();
      flushTable();
      continue;
    }
    if (line.startsWith("|") && line.endsWith("|")) {
      flushParagraph();
      flushList();
      flushQuote();
      table.push(line);
      continue;
    }
    if (table.length) flushTable();
    if (line.startsWith(">")) {
      flushParagraph();
      flushList();
      quote.push(line.replace(/^>\s?/, ""));
      continue;
    }
    if (quote.length) flushQuote();
    const heading = line.match(/^(#{1,4})\s+(.+)$/);
    if (heading) {
      flushParagraph();
      flushList();
      const level = Math.min(heading[1].length + 1, 6);
      output.push(`<h${level}>${inlineMarkdown(heading[2])}</h${level}>`);
      continue;
    }
    const list = line.match(/^[-*]\s+(.*)$/);
    const ordered = line.match(/^\d+\.\s+(.*)$/);
    if (list || ordered) {
      flushParagraph();
      const type = ordered ? "ol" : "ul";
      if (listType && listType !== type) flushList();
      if (!listType) listType = type;
      listItems.push((list || ordered)[1].replace(/^\[ \]\s+/, "□ "));
      continue;
    }
    if (/^---+$/.test(line)) {
      flushParagraph();
      flushList();
      output.push("<hr>");
      continue;
    }
    flushList();
    paragraph.push(line);
  }
  flushParagraph();
  flushList();
  flushQuote();
  flushTable();
  return output.join("\n");
}
const uriCache = new Map();
async function uri(file) {
  if (!uriCache.has(file)) {
    const type = file.endsWith(".mp4") ? "video/mp4" : "image/png";
    uriCache.set(file, `data:${type};base64,${(await readFile(path.join(root, file))).toString("base64")}`);
  }
  return uriCache.get(file);
}
const allPosts = [posts.main, ...posts.followUps];
const copy = [article.trim(), "Main X post", posts.main.text, ...posts.followUps.flatMap(p => [`Day ${p.day}: ${p.feature}`, p.text]), growthKit.trim(), rollout.trim()].join("\n\n\n");
await writeFile(path.join(root, "mofeet-launch-copy.txt"), `${copy}\n`);
await writeFile(path.join(root, "mofeet-growth-copy.txt"), `${copy}\n`);
await copyFile("docs/launch/mofeet-article.txt", path.join(root, "mofeet-article.txt"));
await copyFile("docs/launch/mofeet-rollout.txt", path.join(root, "mofeet-rollout.txt"));
await copyFile("docs/launch/mofeet-growth-kit.md", path.join(root, "mofeet-growth-kit.md"));
await copyFile("docs/launch/mofeet-posts.json", path.join(root, "mofeet-posts.json"));

const mainSections = new Set(["For creators on Monad"]);
const subheadings = new Set(["Browse before you join", "Create from day one", "Membership and network fees", "Points and planned mint", "Share carefully", "An invitation to explore"]);
const articleHTML = article.trim().split("\n\n").map((part, index) => {
  if (index === 0) return `<h2 class="article-title">${esc(part)}</h2>`;
  if (mainSections.has(part)) return `<h3>${esc(part)}</h3>`;
  if (subheadings.has(part)) return `<h4>${esc(part)}</h4>`;
  return `<p>${withLinks(part)}</p>`;
}).join("\n");

let postsHTML = "";
for (const [index, post] of allPosts.entries()) {
  const label = index ? `Day ${post.day} · ${post.feature}` : "Main creator campaign post";
  postsHTML += `<article class="post"><div class="row"><h3>${esc(label)}</h3><button data-copy="post-${index}">Copy post</button></div><p class="post-copy">${withLinks(post.text)}</p>
    <figure><img loading="lazy" src="${await uri(post.asset)}" alt="${esc(post.assetNote || "Prepared MoFeet launch graphic")}" /></figure>
    <p class="small">${esc(post.assetNote || "Attach this image after replacing the article URL placeholder.")}</p>
    <a class="download" download="${post.asset}" href="${await uri(post.asset)}">Download paired image</a>
  </article>`;
}

const labels = {
  "mofeet-article-cover.png": "Article cover · 2400 × 960",
  "mofeet-article-cover-alternate.png": "Alternate cover · 2400 × 1350",
  "mofeet-launch-post.png": "Creator focused announcement artwork · 1600 × 900",
  "mofeet-public-preview.png": "Public browsing and membership explainer artwork",
  "mofeet-creator-community.png": "Creator and community prompt artwork",
  "mofeet-points-explainer.png": "Points explainer artwork",
  "mofeet-sharing-explainer.png": "Sharing explainer artwork",
  "mofeet-creator-subscriptions.png": "Creator subscriptions artwork",
  "01-public-home-desktop.png": "Live public home",
  "02-creators-desktop.png": "Live creator information page",
  "03-wallet-entry-desktop.png": "Live wallet entry",
  "04-wallet-selector-desktop.png": "Live wallet selector",
  "05-public-roadmap-desktop.png": "Live public roadmap",
  "06-public-docs-desktop.png": "Live public docs",
  "07-public-home-mobile.png": "Live public home · mobile viewport",
  "08-wallet-selector-mobile.png": "Live wallet selector · mobile viewport",
};
let library = "";
for (const file of [...graphics.map(g => g.file).filter(file => labels[file]), ...captures.filter(c => c.file).map(c => c.file)]) {
  library += `<figure class="asset"><a download="${file}" href="${await uri(file)}"><img loading="lazy" src="${await uri(file)}" alt="${esc(labels[file] || file)}"></a><figcaption>${esc(labels[file] || file)}</figcaption><a class="download" download="${file}" href="${await uri(file)}">Download PNG</a></figure>`;
}
let videoHTML = "";
for (const clip of videos) {
  videoHTML += `<figure><video controls preload="none" playsinline src="${await uri(clip.file)}"></video><figcaption>${clip.file.startsWith("09") ? "Public pages" : "Wallet selection"} · 8 seconds · no wallet connection or signature</figcaption><a class="download" download="${clip.file}" href="${await uri(clip.file)}">Download MP4</a></figure>`;
}

const growthHTML = markdownToHTML(growthKit);
const growthPDFHTML = markdownToHTML(growthKit, { calendarCards: true });
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MoFeet Creator Growth Kit</title>
<style>${fonts}
:root{--paper:#f9f6f0;--ink:#231632;--violet:#7030d8;--line:#ded4eb}
*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;background:var(--paper);color:var(--ink);font:18px/1.6 'Bricolage Grotesque',sans-serif}
header{padding:24px max(6vw,20px);display:flex;align-items:center;justify-content:space-between;gap:20px;border-bottom:1px solid var(--line)}
header strong{font-size:28px;letter-spacing:-1px}nav{display:flex;flex-wrap:wrap;gap:20px}a{color:var(--violet);text-underline-offset:4px}
main{width:min(1120px,90%);margin:48px auto 96px}.eyebrow{font-size:14px;letter-spacing:2px;text-transform:uppercase;font-weight:800;color:var(--violet)}
h1{font-size:clamp(40px,6vw,76px);line-height:1;letter-spacing:-.055em;margin:16px 0 24px}h2{font-size:36px;line-height:1.1;letter-spacing:-1.4px}
h3{font-size:25px;line-height:1.25}h4{font-size:21px;margin-bottom:8px}p{margin:12px 0 24px}.lead{max-width:750px;font-size:22px}
.hero{width:100%;display:block;border-radius:22px;margin:32px 0}.note{padding:22px 26px;background:#eee5fb;border:1px solid #d8c5ef;border-radius:18px;margin:32px 0}
.note p:last-child{margin-bottom:0}.small,figcaption{font-size:15px;line-height:1.5;color:#635271}.actions,.row{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap}
button,.download{font-family:inherit;font-size:15px;font-weight:700;border:1px solid #d7c5ec;border-radius:100px;padding:10px 18px;cursor:pointer;text-decoration:none;display:inline-block;background:#fffaf2;color:var(--violet)}
button{background:var(--violet);color:white;border-color:var(--violet)}button:focus-visible,a:focus-visible{outline:3px solid #fba62a;outline-offset:4px}
section{margin-top:72px;scroll-margin-top:24px}.article{max-width:790px;padding:32px 0}.article-title{font-size:44px;letter-spacing:-1.8px}.article h3{font-size:31px;margin-top:44px}.article p{line-height:1.75}
.posts{display:grid;grid-template-columns:1fr 1fr;gap:24px}.post{padding:26px;border:1px solid var(--line);border-radius:22px;background:#fffaf5;min-width:0}.post h3{font-size:21px;margin:0}
.post-copy{white-space:pre-wrap;font-size:18px}.post figure{margin:20px 0}.post img{width:100%;height:260px;object-fit:contain;background:#eee5fb;border-radius:12px}.post .row button{font-size:13px}
.library{display:grid;grid-template-columns:repeat(3,1fr);gap:20px}.asset{margin:0;padding:16px;border:1px solid var(--line);border-radius:18px;min-width:0}.asset img{width:100%;height:220px;object-fit:contain;background:#ede7f3;border-radius:10px}.asset figcaption{margin:10px 0}
details{border:1px solid var(--line);border-radius:18px;padding:22px;margin-top:24px}summary{cursor:pointer;font-weight:700}.videos{display:grid;grid-template-columns:1fr 1fr;gap:24px}.videos figure{margin:0}video{width:100%;border-radius:18px;background:#231632}figcaption{margin:8px 0}
pre{white-space:pre-wrap;font:17px/1.7 'Bricolage Grotesque',sans-serif;word-break:break-word;max-width:850px}.growth-copy{max-width:none;padding:28px;border:1px solid var(--line);border-radius:20px;background:#fffaf5;font-size:16px;line-height:1.65}.growth-copy h2,.growth-copy h3,.growth-copy h4{line-height:1.25}.growth-copy table{display:block;max-width:100%;overflow-x:auto;border-collapse:collapse;font-size:14px}.growth-copy th,.growth-copy td{border:1px solid var(--line);padding:8px 10px;text-align:left;vertical-align:top;min-width:88px}.growth-copy th{background:#eee5fb}.growth-copy blockquote{border-left:4px solid #7030d8;padding:4px 18px;margin:16px 0;color:#42334f}.growth-copy code{overflow-wrap:anywhere;background:#eee5fb;padding:1px 4px;border-radius:3px}footer{border-top:1px solid var(--line);padding-top:25px;margin-top:60px}.toast{min-height:24px;font-size:14px;color:var(--violet)}
@media(max-width:700px){body{font-size:17px}header{align-items:flex-start;flex-direction:column}nav{font-size:14px;gap:14px}main{margin-top:30px}.posts,.videos{grid-template-columns:1fr}.library{grid-template-columns:1fr 1fr;gap:12px}.asset{padding:10px}.asset img{height:160px}.article-title{font-size:36px}.post{padding:20px}h2{font-size:30px}}
@media print{header,nav,button,.download,video,.library,details,.posts,#clips,#rollout,.note,.hero,footer,.eyebrow,.lead,.actions,#assets,main>:not(#article){display:none!important}main{width:100%;margin:0}.article{max-width:none;padding:0}section{margin:0}.article p{font-size:12pt;line-height:1.5}.article h3{break-after:avoid}body{background:white}}
</style></head><body>
<header><strong>MoFeet</strong><nav><a href="#article">Article</a><a href="#posts">X posts</a><a href="#growth">Growth plan</a><a href="#assets">Assets</a><a href="#rollout">Checklist</a></nav></header>
<main><div class="eyebrow">Creator growth kit · Prepared for review</div><h1>Creators share<br>beyond the feed.</h1><p class="lead">A creator focused announcement, ready to adapt X posts, onboarding guidance, community introductions, Monad inquiry drafts, a 30 day review calendar, and visual assets.</p>
<img class="hero" src="${await uri("mofeet-article-cover.png")}" alt="MoFeet. For creators. For our community.">
<div class="actions"><button data-copy="article">Copy article</button><button data-copy="all">Copy complete kit text</button><button data-copy="growth">Select growth plan</button><a class="download" download="mofeet-article-cover.png" href="${await uri("mofeet-article-cover.png")}">Download cover</a><a class="download" download="mofeet-growth-copy.txt" href="data:text/plain;charset=utf-8,${encodeURIComponent(copy)}">Download all copy</a></div><div class="toast" role="status"></div>
<div class="note"><strong>Prepared for review only</strong><p>Membership still requires an unused invite or verified CHOG Genesis ownership and successful registration. Registration needs MON for gas.</p><p>The former 55 percent creator program ended on October 28, 2026. It is not promoted as active. Live monthly MON subscriptions remain separate.</p><p>No current traction values are claimed. Nothing has been posted, sent, scheduled, or submitted. The Monad App Hub draft is an inquiry, not a listing application.</p></div>
<section id="article"><div class="eyebrow">Creator overview · Project account voice</div><div class="article">${articleHTML}</div></section>
<section id="posts"><h2>Main X post and nine follow ups</h2><p>Each X draft is checked against the 280 character limit with links counted conservatively. Paired assets are available below each post.</p><div class="posts">${postsHTML}</div></section>
<section id="growth"><h2>Creator growth and Monad outreach</h2><p>Drafts for opt in creator recruitment, onboarding, community introductions, the App Hub inquiry, DeltaV guidance, and a 30 day review calendar.</p><div class="growth-copy">${growthHTML}</div></section>
<section id="clips"><h2>Short public UI clips</h2><p>Eight second recordings at four frames per second. The wallet clip shows selection only, not a connected wallet or completed sign in. These are demonstrations, not speed benchmarks.</p><div class="videos">${videoHTML}</div></section>
<section id="assets"><h2>Download the visual assets</h2><p>Two cover crops, creator focused campaign cards, supporting feature artwork, refreshed public page captures, and current public UI clips.</p><p class="small">The home page labels its creator panel as an example. Campaign artwork is not a screenshot. No signed in member screenshots or private content are included. The composer and recovery controls were not captured.</p><details><summary>Open the asset library</summary><div class="library">${library}</div></details></section>
<section id="rollout"><div class="row"><h2>Rollout and community kit</h2><button data-copy="rollout">Copy rollout kit</button></div><pre>${withLinks(rollout)}</pre></section>
<footer><strong>Ready for review, not automatically published.</strong><p class="small">Approve every message and external step separately. Use voluntary, honest outreach. Replace placeholders only with confirmed values.</p></footer>
</main><script>
const texts=${JSON.stringify({ article, rollout, growth: growthKit, all: copy, ...Object.fromEntries(allPosts.map((p, i) => [`post-${i}`, p.text])) }).replaceAll("<", "\\u003c")};
for(const button of document.querySelectorAll('[data-copy]'))button.addEventListener('click',async()=>{const text=texts[button.dataset.copy];try{await navigator.clipboard.writeText(text);button.textContent='Copied';}catch{const area=document.createElement('textarea');area.value=text;area.style.position='fixed';area.style.top='0';document.body.append(area);area.select();const copied=document.execCommand('copy');area.remove();button.textContent=copied?'Copied':'Use the text download';}setTimeout(()=>{button.textContent=button.dataset.copy.startsWith('post')?'Copy post':button.dataset.copy==='article'?'Copy article':button.dataset.copy==='rollout'?'Copy rollout kit':button.dataset.copy==='growth'?'Select growth plan':'Copy complete kit text';},1800);});
</script></body></html>`;
// Make reading independent of JavaScript and document-viewer permissions.
for (const clip of videos) {
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-ss", "4", "-i", path.join(root, clip.file), "-frames:v", "1", "-vf", "scale=960:-2", path.join(root, `${clip.file.slice(0, -4)}-poster.jpg`)]);
}
const portable = await portableReview({
  html, uriCache, root,
  texts: { article, rollout, growth: growthKit, all: copy, ...Object.fromEntries(allPosts.map((post, index) => [`post-${index}`, post.text])) },
});
await writeFile(path.join(root, "mofeet-growth-kit.html"), portable.standalone);
await copyFile(path.join(root, "mofeet-growth-kit.html"), path.join(root, "mofeet-launch-kit.html"));

// A copy-only PDF is useful for review without needing any external services.
const browser = await chromium.launch({ executablePath: "/repl/tools/bin/chromium", args: ["--no-sandbox"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, javaScriptEnabled: false });
try {
  await page.goto(`file://${path.join(root, "mofeet-growth-kit.html")}`);
  await page.evaluate(() => document.fonts.ready);
  await page.pdf({ path: path.join(root, "mofeet-article-review.pdf"), format: "A4", printBackground: true, margin: { top: "18mm", right: "18mm", bottom: "18mm", left: "18mm" } });
  // A complete readable PDF is the primary fallback for unavailable HTML
  // previews. It contains all copy, paired images and the rollout instructions.
  const coverPreview = await page.locator(".hero").getAttribute("src");
  const postPreviews = await page.locator(".posts").innerHTML();
  const pdfDocument = `<!doctype html><meta charset="utf-8"><title>MoFeet creator growth kit</title><style>
    body{font:12px/1.6 Arial,sans-serif;color:#231632;margin:0}
    h1{font-size:28px}h2{font-size:24px}h3{font-size:20px;break-after:avoid}h4{font-size:16px;break-after:avoid}
    .cover{width:100%;max-height:210px;object-fit:contain}.post{break-inside:avoid;border-top:1px solid #ddd;margin-top:22px;padding-top:16px}
    .post img{max-width:100%;max-height:200px;object-fit:contain}.post-copy,pre{white-space:pre-wrap;overflow-wrap:anywhere;font:11px/1.55 Arial,sans-serif}
    .growth-copy h2,.growth-copy h3,.growth-copy h4{margin:16px 0 6px;break-after:avoid}.growth-copy p{margin:6px 0 10px}.growth-copy ul,.growth-copy ol{padding-left:20px;margin:6px 0 10px}.growth-copy li{margin:3px 0}.growth-copy table{border-collapse:collapse;width:100%;font-size:8px;line-height:1.35}.growth-copy th,.growth-copy td{border:1px solid #bbb;padding:4px;vertical-align:top;overflow-wrap:anywhere}.growth-copy blockquote{border-left:3px solid #7030d8;padding:3px 10px;margin:10px 0}.growth-copy blockquote p{margin:4px 0}.growth-copy hr{border:0;border-top:1px solid #ddd}
    .calendar-list{display:grid;grid-template-columns:1fr 1fr;gap:8px}.calendar-entry{border:1px solid #bbb;padding:8px;break-inside:avoid}.calendar-entry h3{font-size:12px;margin:0 0 5px}.calendar-entry p{font-size:9px;line-height:1.4;margin:3px 0}
    .selectable,.original-note,.download{display:none}section{break-before:page}
    </style><h1>MoFeet creator growth kit</h1><p>Prepared November 25, 2026 for owner review. Nothing has been published, scheduled, or sent.</p><img class="cover" src="${coverPreview}">
    ${articleHTML}<section><h2>Main X post and nine follow ups</h2>${postPreviews}</section>
    <section class="growth-copy"><h2>Creator growth and Monad outreach</h2>${growthPDFHTML}</section>
    <section><h2>Launch checklist</h2><pre>${withLinks(rollout)}</pre></section>`;
  await page.setContent(pdfDocument, { waitUntil: "load" });
  await page.pdf({ path: path.join(root, "mofeet-growth-kit.pdf"), format: "A4", printBackground: true, margin: { top: "14mm", right: "14mm", bottom: "14mm", left: "14mm" } });
  await copyFile(path.join(root, "mofeet-growth-kit.pdf"), path.join(root, "mofeet-complete-launch-kit.pdf"));
  await page.goto(`file://${path.join(root, "mofeet-growth-kit.html")}`);
  await page.emulateMedia({ media: "screen" });
  await page.screenshot({ path: path.join(root, "kit-desktop-check.jpg"), type: "jpeg", quality: 80 });
  await page.setViewportSize({ width: 390, height: 844 });
  const layout = await page.evaluate(() => ({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth }));
  if (layout.scrollWidth > layout.width) throw new Error("Launch kit overflows the mobile viewport");
  await page.screenshot({ path: path.join(root, "kit-mobile-check.jpg"), type: "jpeg", quality: 80 });
} finally {
  await browser.close();
}

const archive = path.join(root, "download");
await rm(archive, { recursive: true, force: true });
for (const dir of ["images", "videos", "copy", "editable", "evidence"]) await mkdir(path.join(archive, dir), { recursive: true });
for (const file of Object.keys(labels)) await copyFile(path.join(root, file), path.join(archive, "images", file));
for (const clip of videos) await copyFile(path.join(root, clip.file), path.join(archive, "videos", clip.file));
for (const file of ["mofeet-article.txt", "mofeet-growth-kit.md", "mofeet-posts.json", "mofeet-rollout.txt", "mofeet-launch-copy.txt", "mofeet-growth-copy.txt", "mofeet-article-review.pdf", "mofeet-growth-kit.pdf"]) await copyFile(path.join(root, file), path.join(archive, "copy", file));
for (const file of ["mofeet-article-cover.html", "mofeet-launch-post.html", "mofeet-public-preview.html", "mofeet-creator-community.html"]) await copyFile(path.join(root, file), path.join(archive, "editable", file));
for (const file of ["capture-report.json", "graphics-manifest.json", "video-manifest.json"]) await copyFile(path.join(root, file), path.join(archive, "evidence", file));
await copyFile("docs/launch/mofeet-evidence.md", path.join(archive, "evidence", "review-notes.md"));
await copyFile(path.join(root, "mofeet-growth-kit.pdf"), path.join(archive, "copy", "mofeet-complete-launch-kit.pdf"));
await writeFile(path.join(archive, "index.html"), portable.offline);
await writeFile(path.join(archive, "READ-ME.txt"), `MoFeet creator growth kit\n\nPrepared November 25, 2026 for owner review. Extract the entire ZIP, then open index.html in your browser. The offline page displays compressed previews, and original PNG and MP4 files open from the images and videos folders. Keep those folders beside index.html.\n\nFor a document viewer, open copy/mofeet-growth-kit.pdf. The editable source files are in copy/ and editable/. The evidence folder identifies current public captures and records known limits and links. Private member screenshots and private content are not included.\n\nThe former 55 percent creator program ended on October 28, 2026. It is not an active offer. Points have no fixed cash value. Creator income is not guaranteed. Membership still requires an unused invite or verified CHOG Genesis ownership and successful registration. Registration needs MON for gas.\n\nThe App Hub wording is an inquiry draft, not a listing application. MonadVision is a separate listing process. The old DeltaV startup URL returned not found during this review. Verify current paths and claims before use.\n\nNothing has been posted, sent, scheduled, or submitted. Fill only confirmed placeholders, check current channel rules, and approve each external action separately.\n`);
execFileSync("zip", ["-q", "-r", "-FS", path.join(root, "mofeet-growth-kit-assets.zip"), "."], { cwd: archive });
await copyFile(path.join(root, "mofeet-growth-kit-assets.zip"), path.join(root, "mofeet-launch-assets.zip"));
await copyFile(path.join(root, "mofeet-growth-kit-assets.zip"), path.join(root, "mofeet-launch-offline-kit.zip"));
console.log(JSON.stringify({ html: path.join(root, "mofeet-growth-kit.html"), pdf: path.join(root, "mofeet-growth-kit.pdf"), archive: path.join(root, "mofeet-growth-kit-assets.zip"), articleWords: article.trim().split(/\s+/).length, followUpCount: posts.followUps.length, imageCount: Object.keys(labels).length, clipCount: videos.length }, null, 2));
