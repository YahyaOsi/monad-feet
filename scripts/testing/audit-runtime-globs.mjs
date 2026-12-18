// Build the browser module graph without writing artifacts or changing Vite's
// dependency cache. This is reachability evidence, not a vulnerability scanner.
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolve } from "node:path";

const root = fileURLToPath(new URL("../../", import.meta.url));
const web = resolve(root, "artifacts/monad-feet");
const require = createRequire(resolve(web, "package.json"));
const { build } = await import(pathToFileURL(require.resolve("vite")).href);
const names = ["picomatch", "micromatch", "anymatch", "tinyglobby", "fast-glob"];
const result = await build({
  root: web,
  configFile: resolve(web, "vite.config.ts"),
  logLevel: "error",
  build: { write: false, minify: false, sourcemap: false, reportCompressedSize: false },
});
const included = new Map();
for (const output of (Array.isArray(result) ? result : [result])) {
  for (const chunk of output.output ?? []) {
    if (chunk.type !== "chunk") continue;
    for (const [id, info] of Object.entries(chunk.modules)) {
      if (!info.renderedLength) continue;
      const name = names.find(name => id.replaceAll("\\", "/").includes(`/node_modules/${name}/`));
      if (name) included.set(id, { package: name, renderedLength: info.renderedLength });
    }
  }
}
console.log(JSON.stringify({
  scope: "Current browser production build only; not server, tooling or future builds",
  renderedGlobModules: [...included.values()],
}, null, 2));
if (included.size) process.exitCode = 1;
