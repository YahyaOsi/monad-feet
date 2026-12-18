// Review aid: exact installed-package notices for rendered browser modules.
// It cannot establish legal permission or cover native/server/external assets.
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolve, dirname, join } from "node:path";
import { existsSync, readFileSync, readdirSync, statSync, mkdirSync, writeFileSync } from "node:fs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const web = resolve(root, "artifacts/monad-feet");
const require = createRequire(resolve(web, "package.json"));
const { build } = await import(pathToFileURL(require.resolve("vite")).href);
const result = await build({ root: web, configFile: resolve(web, "vite.config.ts"),
  logLevel: "error", build: { write: false, minify: false, sourcemap: false, reportCompressedSize: false } });
const packages = new Map();
for (const build of Array.isArray(result) ? result : [result]) {
  for (const chunk of build.output ?? []) {
    if (chunk.type !== "chunk") continue;
    for (const [id, info] of Object.entries(chunk.modules)) {
      if (!info.renderedLength || !id.includes("/node_modules/")) continue;
      let directory = dirname(id.replace(/^\0/, "").split("?")[0]);
      while (directory !== dirname(directory)) {
        const manifest = join(directory, "package.json");
        if (existsSync(manifest)) {
          const pkg = JSON.parse(readFileSync(manifest, "utf8"));
          if (pkg.name && pkg.version) {
            const files = readdirSync(directory).filter(file =>
              /^(licen[cs]e|copying|notice)([._-]|$)/i.test(file) && statSync(join(directory, file)).isFile());
            packages.set(`${pkg.name}@${pkg.version}`, {
              name: pkg.name, version: pkg.version, declaredLicense: pkg.license ?? "UNDECLARED",
              notices: files.map(file => ({ file, text: readFileSync(join(directory, file), "utf8") })),
            });
            break;
          }
        }
        directory = dirname(directory);
      }
    }
  }
}
const entries = [...packages.values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
mkdirSync(resolve(root, "docs/licenses"), { recursive: true });
writeFileSync(resolve(root, "docs/licenses/browser-inventory.json"), JSON.stringify(entries.map(({ notices, ...pkg }) =>
  ({ ...pkg, noticeFiles: notices.map(n => n.file) })), null, 2) + "\n");
const text = "MoFeet browser dependency notices\n\nCollected from installed packages with rendered production modules. Original notices follow verbatim. Missing notices and undeclared licenses require review. This file does not grant permission, resolve copyleft/commercial obligations, or cover server/native binaries, source-derived components, remote fonts and trademarks. See THIRD_PARTY_NOTICES.md and docs/REDISTRIBUTION.md.\n\n" +
  entries.map(pkg => `${"=".repeat(72)}\n${pkg.name}@${pkg.version}\nManifest license: ${typeof pkg.declaredLicense === "string" ? pkg.declaredLicense : JSON.stringify(pkg.declaredLicense)}\n` +
    (pkg.notices.length ? pkg.notices.map(n => `\n--- ${n.file} ---\n${n.text}`).join("\n") : "\nNO TOP LEVEL LICENSE OR NOTICE FILE FOUND: REVIEW REQUIRED.\n")).join("\n\n");
writeFileSync(resolve(web, "public/third-party-notices.txt"), text);
console.log(JSON.stringify({ browserPackages: entries.length, noticeBytes: Buffer.byteLength(text),
  needsReview: entries.filter(e => !e.notices.length || e.declaredLicense === "UNDECLARED" ||
    /AGPL|LGPL|MPL/.test(String(e.declaredLicense))).map(e => ({name:e.name,version:e.version,license:e.declaredLicense,noticeCount:e.notices.length})) }, null, 2));
