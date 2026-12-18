import { chromium } from "/mnt/pid2/node_modules/playwright-core/index.mjs";
import { mkdir, writeFile, rm } from "node:fs/promises";
import path from "node:path";

const root = path.resolve("generated-artifacts/mofeet-launch");
await mkdir(root, { recursive: true });
const fontCSS = await (await fetch("https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,400;12..96,600;12..96,800&display=swap")).text();
const fontUrls = [...new Set([...fontCSS.matchAll(/url\((https:[^)]+)\)/g)].map(m => m[1]))];
let localFonts = fontCSS;
for (const url of fontUrls) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Font download failed: ${response.status}`);
  const data = Buffer.from(await response.arrayBuffer()).toString("base64");
  localFonts = localFonts.replaceAll(url, `data:font/ttf;base64,${data}`);
}
await writeFile(path.join(root, "brand-font.css"), localFonts);

// Official in-app FootMark geometry, not an AI approximation or a new logo.
const mark = `<svg viewBox="0 0 42 62" fill="currentColor" aria-hidden="true"><ellipse cx="21" cy="41" rx="11" ry="19"/><circle cx="11" cy="11" r="6"/><circle cx="24" cy="7" r="5"/><circle cx="34" cy="13" r="4"/><circle cx="38" cy="23" r="3"/></svg>`;
const baseCSS = `
${localFonts}
*{box-sizing:border-box}html,body{margin:0;width:100%;height:100%;overflow:hidden}
body{font-family:'Bricolage Grotesque',sans-serif;font-weight:600;color:#231632;background:#f9f6f0}
.art{width:1600px;height:900px;position:relative;overflow:hidden}
.brand{font-size:48px;letter-spacing:-2px;position:absolute;top:66px;left:90px;display:flex;align-items:center;gap:18px}
.brand svg{width:31px;height:46px;transform:rotate(-12deg)}
.title{letter-spacing:-.055em;font-weight:800;line-height:.97;margin:0}
.paper{background:#f9f6f0;color:#231632}.violet{background:#7030d8;color:#f9f6f0}
.gold{background:#fba62a;color:#231632}.circle{position:absolute;border-radius:50%}
.foot{position:absolute;transform:rotate(18deg)}.foot svg{width:100%;height:100%}
.caption{font-size:52px;line-height:1.1;letter-spacing:-1.6px}
.line{height:2px;background:currentColor;opacity:.16;position:absolute}
`;
const wordmark = `<span>Mo<span style="color:#7030d8">Feet</span></span>`;

function cover(height = 640) {
  const top = height === 640 ? 154 : 240;
  return `<div class="art paper" style="height:${height}px">
    <div class="circle" style="width:620px;height:620px;right:-95px;top:${height === 640 ? 10 : 145}px;background:#eee5fb"></div>
    <div class="circle" style="width:375px;height:375px;right:35px;top:${height === 640 ? 122 : 257}px;background:#fba62a"></div>
    <div class="foot" style="width:235px;height:347px;right:110px;top:${height === 640 ? 100 : 235}px;color:#7030d8">${mark}</div>
    <h1 class="title" style="position:absolute;left:105px;top:${top}px;font-size:230px">${wordmark}</h1>
    <p class="caption" style="position:absolute;left:115px;top:${top + 216}px;font-size:65px">For creators.<br>For our community.</p>
  </div>`;
}

function launch() {
  return `<div class="art violet">
    <div class="circle" style="width:790px;height:790px;right:-180px;top:40px;border:2px solid #ffffff30"></div>
    <div class="circle" style="width:645px;height:645px;right:-108px;top:112px;border:2px solid #ffffff24"></div>
    <div class="circle" style="width:420px;height:420px;right:6px;top:225px;background:#fba62a"></div>
    <div class="foot" style="width:270px;height:400px;right:87px;top:186px;color:#231632">${mark}</div>
    <div class="brand" style="left:105px;top:85px;font-size:54px">${mark}<span>MoFeet</span></div>
    <h1 class="title" style="position:absolute;left:104px;top:265px;font-size:111px">Creators share<br>beyond the feed.</h1>
    <p class="caption" style="position:absolute;left:115px;bottom:98px;font-size:44px">Public previews. Monthly MON subscriptions.</p>
  </div>`;
}

function publicPreview() {
  return `<div class="art paper">
    <div class="brand">${mark}${wordmark}</div>
    <div class="circle" style="width:590px;height:590px;right:-60px;top:142px;background:#eee5fb"></div>
    <div class="circle" style="width:310px;height:310px;right:78px;top:278px;background:#fba62a"></div>
    <div class="foot" style="width:170px;height:250px;right:150px;top:306px;color:#7030d8">${mark}</div>
    <h1 class="title" style="position:absolute;left:90px;top:238px;font-size:112px">Browse public.<br>Join by invite<br>or CHOG.</h1>
    <p class="caption" style="position:absolute;left:98px;bottom:66px;font-size:42px">Start at mofeet.app/feed</p>
  </div>`;
}

function creatorCommunity() {
  return `<div class="art violet">
    <div class="brand">${mark}<span>MoFeet</span></div>
    <div class="circle" style="width:590px;height:590px;right:-100px;top:180px;background:#fba62a"></div>
    <div class="foot" style="width:245px;height:365px;right:73px;top:279px;color:#7030d8">${mark}</div>
    <h1 class="title" style="position:absolute;left:90px;top:236px;font-size:111px">Public posts.<br>Exclusive posts.<br>Monthly MON.</h1>
    <p class="caption" style="position:absolute;left:98px;bottom:66px;font-size:42px">What would you create?</p>
  </div>`;
}

function points() {
  return `<div class="art paper">
    <div class="brand">${mark}MoFeet</div>
    <h1 class="title" style="position:absolute;left:90px;top:183px;font-size:95px">Your activity.<br>Clearer rankings.</h1>
    <div style="position:absolute;left:90px;right:90px;top:435px;display:grid;grid-template-columns:1fr 1fr;gap:32px">
      <div style="background:#7030d8;color:#f9f6f0;border-radius:38px;padding:43px 44px"><div style="font-size:45px">All time</div><div class="title" style="font-size:66px;margin-top:32px">App + contract</div></div>
      <div style="background:#eee5fb;border-radius:38px;padding:43px 44px"><div style="font-size:45px">Weekly</div><div class="title" style="font-size:66px;margin-top:32px">App activity</div></div>
    </div>
    <p style="position:absolute;left:98px;bottom:55px;font-size:43px">Points are not tokens.</p>
  </div>`;
}

function sharing() {
  return `<div class="art violet">
    <div class="brand">${mark}MoFeet</div>
    <div style="position:absolute;right:74px;top:245px;width:337px;height:395px;border-radius:40px;background:#eee5fb;transform:rotate(12deg)"></div>
    <div style="position:absolute;right:125px;top:205px;width:337px;height:395px;border-radius:40px;background:#fba62a;transform:rotate(-8deg);display:flex;align-items:center;justify-content:center;color:#7030d8">${mark.replace("<svg ", '<svg style="width:139px;height:205px" ')}</div>
    <h1 class="title" style="position:absolute;left:90px;top:230px;font-size:105px">Share a preview.<br>Keep the rest<br>exclusive.</h1>
    <p style="position:absolute;left:98px;bottom:65px;font-size:46px">Public cards. Private content stays locked.</p>
  </div>`;
}

function creator() {
  return `<div class="art gold">
    <div class="brand">${mark}MoFeet</div>
    <div class="foot" style="width:420px;height:620px;right:-20px;top:110px;color:#231632;opacity:.08">${mark}</div>
    <h1 class="title" style="position:absolute;left:90px;top:227px;font-size:160px">Create from<br>day one.</h1>
    <p class="caption" style="position:absolute;left:103px;bottom:85px;font-size:62px">Public photos.<br>Exclusive MON subscriptions.</p>
  </div>`;
}

const browser = await chromium.launch({ executablePath: "/repl/tools/bin/chromium", args: ["--no-sandbox"] });
const results = [];
try {
  for (const [name, html, height, scale] of [
    ["mofeet-article-cover", cover(), 640, 1.5],
    ["mofeet-article-cover-alternate", cover(900), 900, 1.5],
    ["mofeet-launch-post", launch(), 900, 1],
    ["mofeet-public-preview", publicPreview(), 900, 1],
    ["mofeet-creator-community", creatorCommunity(), 900, 1],
    ["mofeet-points-explainer", points(), 900, 1],
    ["mofeet-sharing-explainer", sharing(), 900, 1],
    ["mofeet-creator-subscriptions", creator(), 900, 1],
  ]) {
    const source = `<!doctype html><html lang="en"><meta charset="utf-8"><title>${name}</title><style>${baseCSS}</style><body>${html}</body></html>`;
    await writeFile(path.join(root, `${name}.html`), source);
    const context = await browser.newContext({ viewport: { width: 1600, height }, deviceScaleFactor: scale });
    const page = await context.newPage();
    await page.setContent(source);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: path.join(root, `${name}.png`), animations: "disabled" });
    // A small preview makes the mobile readability review repeatable.
    await page.locator(".art").evaluate((element) => {
      element.style.transformOrigin = "top left";
      element.style.transform = "scale(.25)";
    });
    await page.screenshot({ path: path.join(root, `${name}-mobile-check.png`), clip: { x: 0, y: 0, width: 400, height: height / 4 }, scale: "css" });
    results.push({ file: `${name}.png`, width: 1600 * scale, height: height * scale });
    await context.close();
  }
} finally {
  await browser.close();
}
await writeFile(path.join(root, "graphics-manifest.json"), JSON.stringify(results, null, 2));
for (const extension of [".html", ".png", "-mobile-check.png"]) {
  await rm(path.join(root, `mofeet-creator-program${extension}`), { force: true });
}
console.log(JSON.stringify(results, null, 2));
