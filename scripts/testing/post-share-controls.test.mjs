// Local visual regression: real modal + shared Button, synthetic state only.
// Requires the web preview workflow. Never signs in or publishes a real post.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile, writeFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const web = fileURLToPath(new URL("../../artifacts/monad-feet/", import.meta.url));
const require = createRequire(web + "package.json");
const { build } = createRequire(new URL("../../artifacts/api-server/package.json", import.meta.url))("esbuild");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const fixture = { id: 99, authorId: 1, content: "A public fixture post", publicationConfirmed: true, isPaid: false };
let stateIndex = 0;
const reactMock = { ...React, useState(initial) {
  const index = stateIndex++;
  return React.useState(index === 0 ? [fixture] : index === 1 ? true :
    initial?.kind === "loading" ? { kind: "ready", blob: new Blob(), url: "blob:fixture" } : initial);
} };
const mocks = {
  "@/context/UserContext": "export const useUser=()=>({user:{id:1}})",
  "@/hooks/use-toast": "export const useToast=()=>({toast:()=>{}})",
  "@/components/ui/dialog": `import React from "react";
    export const Dialog=({children})=><div>{children}</div>;
    export const DialogContent=({children,...props})=><section {...props}>{children}</section>;
    export const DialogHeader=DialogContent, DialogFooter=DialogContent;
    export const DialogTitle=({children,...props})=><h1 {...props}>{children}</h1>;
    export const DialogDescription=({children,...props})=><p {...props}>{children}</p>;`,
  "@/lib/postShare": `export const POST_PUBLISHED_EVENT="fixture";
    export const postShareAssets=()=>({copy:"Public fixture",url:"https://example.com/post/99",
    cardUrl:"https://example.com/card.png",intentUrl:"https://x.com/intent/tweet?text=fixture"});`,
};
const bundle = await build({
  entryPoints: [web + "src/components/post/PostPublishShareModal.tsx"],
  bundle: true, write: false, platform: "node", format: "cjs", jsx: "automatic",
  define: { "import.meta.env.BASE_URL": '"/"' },
  loader: { ".css": "empty" },
  plugins: [{ name: "isolated-modal", setup(builder) {
    builder.onResolve({ filter: /^react$/ }, () => ({ path: "react", external: true }));
    builder.onResolve({ filter: /^react\// }, args => ({ path: require.resolve(args.path), external: true }));
    builder.onResolve({ filter: /^@\/.+/ }, args => mocks[args.path]
      ? { path: args.path, namespace: "fixture" }
      : builder.resolve(web + "src/" + args.path.slice(2), { kind: args.kind, resolveDir: web }));
    builder.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ contents: mocks[args.path], loader: "jsx" }));
  } }],
});
const mod = { exports: {} };
new Function("require", "module", "exports", bundle.outputFiles[0].text)(
  name => name === "react" ? reactMock : require(name), mod, mod.exports);
stateIndex = 0;
const markup = renderToStaticMarkup(React.createElement(mod.exports.PostPublishShareModal));
assert.doesNotMatch(markup, /Copy image URL|button-copy-card-url/);
assert.match(markup, /href="blob:fixture" download="mofeet-post-99.png"/);

test("real post-share controls retain readable colors, focus, and mobile bounds", async () => {
  const response = await fetch("http://localhost:80/src/index.css?direct");
  assert.ok(response.ok, "Start the web preview workflow first");
  const css = await response.text();
  const scoped = await readFile(web + "src/components/post/postShareControls.css", "utf8");
  const dir = await mkdtemp(join(tmpdir(), "post-share-controls-"));
  try {
    const html = join(dir, "controls.html");
    for (const theme of ["light", "dark"]) {
      await writeFile(html, `<!doctype html><html class="${theme}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}\n${scoped}
        body{margin:0;padding:16px} .post-share-dialog{position:static;transform:none;margin:auto;width:100%;max-width:576px}
        </style></head><body>${markup}<pre id="result"></pre><script>
        // Chromium enforces a 500px minimum outer window. Constrain the body
        // for the 390px case; both widths use the same below-sm media rules.
        window.addEventListener('load',()=>setTimeout(()=>{
        document.body.style.width=new URLSearchParams(location.search).get('width')+'px';
        const linear=v=>(v/=255)<=.04045?v/12.92:((v+.055)/1.055)**2.4;
        const lum=c=>{const [r,g,b]=c.match(/[\\d.]+/g).slice(0,3).map(Number).map(linear);return .2126*r+.7152*g+.0722*b};
        const results=[...document.querySelectorAll('.post-share-control')].map(el=>{
          el.focus();const s=getComputedStyle(el),a=lum(s.color),b=lum(s.backgroundColor),r=el.getBoundingClientRect();
          return {id:el.dataset.testid,contrast:(Math.max(a,b)+.05)/(Math.min(a,b)+.05),
            outline:s.outlineStyle,outlineWidth:s.outlineWidth,left:r.left,right:r.right,height:r.height};
        });document.getElementById('result').textContent=JSON.stringify(results);
        },200));
        </script></body></html>`);
      for (const width of [390, 1280]) {
        const dom = execFileSync("chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--no-first-run",
          `--user-data-dir=${join(dir, `${theme}-${width}`)}`,
          "--allow-file-access-from-files", "--virtual-time-budget=1500", `--window-size=${width},900`, "--dump-dom", `file://${html}?width=${width}`],
        { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 30000 });
        const results = JSON.parse(dom.match(/<pre id="result">([^<]+)<\/pre>/)[1]);
        assert.equal(results.length, 5);
        for (const result of results) {
          assert.ok(result.contrast >= 4.5, `${theme}/${width} ${result.id}: ${result.contrast}`);
          assert.equal(result.outline, "solid", `${result.id} focus outline`);
          assert.equal(result.outlineWidth, "3px");
          assert.ok(result.left >= 0 && result.right <= width, `${result.id} fits ${width}px viewport: ${JSON.stringify(result)}`);
          assert.ok(result.height >= 44, `${result.id} touch target`);
        }
        console.log(`${theme} ${width}px: all 5 controls meet contrast, focus and size checks`);
      }
    }
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("PNG generation and image clipboard work without fetching a card URL", async () => {
  const browserBundle = await build({
    entryPoints: [web + "src/components/post/postShareImage.ts"],
    bundle: true, write: false, platform: "browser", format: "iife", globalName: "PostImage",
    tsconfigRaw: { compilerOptions: { baseUrl: web, paths: { "@/*": ["src/*"] } } },
  });
  const dir = await mkdtemp(join(tmpdir(), "post-share-png-"));
  try {
    const html = join(dir, "image.html");
    await writeFile(html, `<!doctype html><meta charset="utf-8"><pre id="result">pending</pre>
      <script>${browserBundle.outputFiles[0].text}</script><script>
      window.addEventListener('load',()=>setTimeout(async()=>{
        try {
          let networkCalls=0;
          window.fetch=()=>{networkCalls++;throw Error('No image network allowed')};
          const drawn=[];
          const original=CanvasRenderingContext2D.prototype.fillText;
          CanvasRenderingContext2D.prototype.fillText=function(text,...args){drawn.push(text);return original.call(this,text,...args)};
          const post={id:99,authorId:1,authorUsername:'fixture',isPaid:true,publicationConfirmed:true,
            content:'PRIVATE ORIGINAL SECRET',teaserText:'Safe public preview'};
          const blob=await PostImage.createPostShareImage(post);
          let items,invoked=false;
          window.ClipboardItem=class{constructor(data){this.data=data}};
          Object.defineProperty(navigator,'clipboard',{configurable:true,value:{write(value){invoked=true;items=value;return Promise.resolve()}}});
          const copying=PostImage.copyPostShareImage(blob);
          const synchronous=invoked;
          await copying;
          const copied=await items[0].data['image/png'];
          const bytes=[...new Uint8Array(await copied.arrayBuffer())];
          navigator.clipboard.write=()=>Promise.reject(Error('Permission denied'));
          let denied=false;try{await PostImage.copyPostShareImage(blob)}catch{denied=true}
          window.ClipboardItem=undefined;
          let unsupported='';try{await PostImage.copyPostShareImage(blob)}catch(e){unsupported=e.message}
          document.getElementById('result').textContent=JSON.stringify({
            type:blob.type,size:blob.size,header:bytes.slice(0,8),sameBlob:copied===blob,synchronous,
            drawn,networkCalls,denied,unsupported});
        }catch(e){document.getElementById('result').textContent=JSON.stringify({error:e.message})}
      },200));
      </script>`);
    const dom = execFileSync("chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--no-first-run",
      `--user-data-dir=${join(dir, "browser")}`, "--virtual-time-budget=5000", "--dump-dom", `file://${html}`],
    { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 30000 });
    const result = JSON.parse(dom.match(/<pre id="result">([^<]+)<\/pre>/)[1]);
    assert.equal(result.error, undefined);
    assert.equal(result.type, "image/png");
    assert.ok(result.size > 1000);
    assert.deepEqual(result.header, [137, 80, 78, 71, 13, 10, 26, 10]);
    assert.equal(result.sameBlob, true);
    assert.equal(result.synchronous, true);
    assert.equal(result.networkCalls, 0);
    assert.equal(result.denied, true);
    assert.match(result.unsupported, /Download PNG/);
    assert.match(result.drawn.join(" "), /Safe public preview/);
    assert.doesNotMatch(result.drawn.join(" "), /PRIVATE ORIGINAL SECRET/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
