import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import path from "node:path";

const out = path.resolve("generated-artifacts/mofeet-launch");
const article = await readFile("docs/launch/mofeet-article.txt", "utf8");
const posts = JSON.parse(await readFile("docs/launch/mofeet-posts.json", "utf8"));
const growth = await readFile("docs/launch/mofeet-growth-kit.md", "utf8");
const rollout = await readFile("docs/launch/mofeet-rollout.txt", "utf8");
const headings = [
  "For creators on Monad",
  "Browse before you join",
  "Create from day one",
  "Membership and network fees",
  "Points and planned mint",
  "Share carefully",
  "An invitation to explore",
];
for (const heading of headings) assert.ok(article.split("\n").includes(heading), heading);
assert.match(article, /public profiles and posts without connecting a wallet/i);
assert.match(article, /unused invite code or verified CHOG Genesis ownership/i);
assert.match(article, /registration and other on chain actions require MON for network gas/i);
assert.match(article, /55 percent creator program ended on October 28, 2026/i);
assert.match(article, /GTD eligibility spot/i);
assert.match(article, /not an NFT that has already been minted or received/i);
assert.doesNotMatch(article, /\b(?:Backpack|Phantom|MetaMask)\b/i);
assert.equal(posts.followUps.length, 9);

const checked = [];
for (const [label, text] of [
  ["Article", article],
  ["Main post", posts.main.text],
  ...posts.followUps.map(post => [post.feature, post.text]),
]) {
  assert.doesNotMatch(text, /[#\u2013\u2014]/u, `${label}: hashtag or decorative dash`);
  assert.doesNotMatch(text, /\b(?:I|my|I'm|I've)\b/u, `${label}: personal account voice`);
  assert.doesNotMatch(text, /creator program gives 55/i, `${label}: ended program offered as current`);
  const weightedLength = [...text.replace(/\[ARTICLE_URL\]|https?:\/\/[^\s]+/g, "x".repeat(23))].length;
  if (label !== "Article") assert.ok(weightedLength <= 280, `${label}: ${weightedLength} characters`);
  checked.push({ label, characters: [...text].length, weightedLength: label === "Article" ? undefined : weightedLength });
}

assert.match(growth, /https:\/\/monad\.xyz\/contact/);
assert.match(growth, /https:\/\/app\.monad\.xyz\/app-hub/);
assert.match(growth, /https:\/\/monadvision\.com\/listing/);
assert.match(growth, /Startup not found/);
assert.match(growth, /30 day review calendar/i);
assert.match(growth, /At most one update may be posted per week/);
assert.match(growth, /do not mass DM/i);
assert.match(growth, /contains no current follower counts/i);
assert.match(rollout, /Nothing has been posted, sent, scheduled, or submitted/);

for (const post of [posts.main, ...posts.followUps]) {
  await access(path.join(out, post.asset));
  assert.ok(post.assetNote, `${post.asset}: asset evidence note`);
}

const graphics = JSON.parse(await readFile(path.join(out, "graphics-manifest.json"), "utf8"));
for (const graphic of graphics) {
  const image = await readFile(path.join(out, graphic.file));
  assert.equal(image.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", graphic.file);
  assert.equal(image.readUInt32BE(16), graphic.width, graphic.file);
  assert.equal(image.readUInt32BE(20), graphic.height, graphic.file);
}
const captures = JSON.parse(await readFile(path.join(out, "capture-report.json"), "utf8"));
for (const capture of captures.filter(entry => entry.file)) {
  const image = await readFile(path.join(out, capture.file));
  assert.equal(image.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", capture.file);
}

const clips = JSON.parse(await readFile(path.join(out, "video-manifest.json"), "utf8"));
assert.equal(clips.length, 2);
for (const clip of clips) {
  assert.ok(clip.duration >= 5 && clip.duration <= 10);
  assert.ok(Math.abs(clip.captureElapsedMs - clip.duration * 1000) <= 1500, clip.file);
  await access(path.join(out, clip.file));
}

const html = await readFile(path.join(out, "mofeet-growth-kit.html"), "utf8");
assert.match(html, /data:image\/jpeg;base64/);
assert.match(html, /Creator growth and Monad outreach/);
assert.match(html, /Registration needs MON for gas/i);
assert.match(html, /Select growth plan/);
assert.match(html, /href="https:\/\/monad\.xyz\/contact"/);
assert.match(html, /href="https:\/\/app\.monad\.xyz\/app-hub"/);
assert.doesNotMatch(html, /<script\b/i);
assert.doesNotMatch(html, /data-asset-(?:src|href)/);
assert.match(html, /<textarea readonly/);
assert.doesNotMatch(html, /<script[^>]+src=/);
assert.doesNotMatch(html, /<link[^>]+href=/);
assert.doesNotMatch(html, /src="https?:/);

const pdf = path.join(out, "mofeet-growth-kit.pdf");
await access(pdf);
const pdfText = execFileSync("pdftotext", [pdf, "-"], { encoding: "utf8" }).replace(/\s+/g, " ");
for (const phrase of [
  "MoFeet creator growth kit",
  "Creators need more than a feed",
  "Monad App Hub inquiry",
  "Draft inquiry",
  "DeltaV weekly update guidance",
  "30 day review calendar",
  "Nothing has been posted",
]) assert.ok(pdfText.includes(phrase), `PDF missing: ${phrase}`);

const zip = path.join(out, "mofeet-growth-kit-assets.zip");
const zipIndex = execFileSync("unzip", ["-Z1", zip], { encoding: "utf8" });
for (const entry of [
  "READ-ME.txt",
  "index.html",
  "copy/mofeet-growth-kit.pdf",
  "copy/mofeet-growth-kit.md",
  "copy/mofeet-posts.json",
  "evidence/review-notes.md",
  "images/mofeet-launch-post.png",
  "images/mofeet-public-preview.png",
  "videos/09-public-pages-8s.mp4",
]) assert.ok(zipIndex.split("\n").includes(entry), `ZIP missing: ${entry}`);
assert.doesNotMatch(zipIndex, /11-rankings-owner|12-posting-share-owner|13-mint-eligibility-owner|14-rankings-detail-owner|mofeet-recovery-explainer/);

console.log(JSON.stringify({
  xDrafts: checked,
  imageDimensionsChecked: graphics.length,
  publicCapturesChecked: captures.filter(entry => entry.file).length,
  videoDurationsSeconds: clips.map(clip => clip.duration),
  articleHeadings: headings,
  pdfPages: Number(execFileSync("pdfinfo", [pdf], { encoding: "utf8" }).match(/Pages:\s+(\d+)/)?.[1] || 0),
  zipEntries: zipIndex.trim().split("\n").length,
  result: "passed",
}, null, 2));
