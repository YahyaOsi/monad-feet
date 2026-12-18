// Render the real list with isolated data; no wallet, network, or database.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const web = fileURLToPath(new URL("../../../monad-feet/", import.meta.url));
const require = createRequire(web + "package.json");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const contract = "0x616929d84ed483a26a568fc97a364e5c5ecbe39d";
const mocks = {
  "@tanstack/react-query": "export const useQueryClient=()=>({invalidateQueries:async()=>{}});",
  "@workspace/api-client-react": "export const useListPostDrafts=()=>({data:globalThis.__savedDrafts,isError:false});",
  "@/context/UserContext": 'export const useUser=()=>({user:{walletAddress:"fixture"}});',
  "@/hooks/usePostPublication": "export const usePostPublication=()=>({busy:false});",
  "@/components/ui/button": 'import React from "react"; export const Button=({variant,size,...props})=>React.createElement("button",props);',
  "@/components/ui/input": 'import React from "react"; export const Input=props=>React.createElement("input",props);',
  "@/lib/contract": `export const MONAD_MAINNET_CHAIN_ID=143; export const MONAD_FEET_CONTRACT_ADDRESS="${contract}";`,
};
const bundle = await build({
  entryPoints: [web + "src/components/post/SavedPublications.tsx"],
  bundle: true, write: false, platform: "node", format: "cjs", jsx: "automatic",
  plugins: [{ name: "isolated-list", setup(builder) {
    builder.onResolve({ filter: /^react(?:\/.*)?$/ }, args => ({ path: require.resolve(args.path), external: true }));
    builder.onResolve({ filter: /.*/ }, args => mocks[args.path] ? { path: args.path, namespace: "mock" } : undefined);
    builder.onLoad({ filter: /.*/, namespace: "mock" }, args => ({ contents: mocks[args.path], loader: "js" }));
  } }],
});
const output = { exports: {} };
new Function("require", "module", "exports", bundle.outputFiles[0].text)(require, output, output.exports);

test("unfinished list allows removal without a hash, including uncertain drafts", () => {
  globalThis.__savedDrafts = {
    chainId: 143, contract, nextCursor: null,
    drafts: ["prepared", "reverted", "submitting", "pending", "unknown"].map((submissionState, index) => ({
      postId: index + 1, content: "Private fixture", submissionState, hash: null, isPaid: false,
    })).concat([{ postId: 6, content: "Has hash", submissionState: "reverted", hash: "0xfixture", isPaid: true }]),
  };
  const html = renderToStaticMarkup(React.createElement(output.exports.SavedPublications));
  for (const id of [1, 2, 3, 4, 5]) assert.ok(html.includes(`button-remove-post-draft-${id}`));
  for (const id of [6]) {
    assert.ok(!html.includes(`button-remove-post-draft-${id}`));
    assert.ok(html.includes(`text-draft-removal-blocked-${id}`));
  }
  assert.match(html, /No transaction hash is recorded/);
  assert.match(html, /private recovery record is kept/);
  assert.match(html, /Check transaction/);
});

test("resolved empty lists disappear and foreign deployments expose no actions", () => {
  globalThis.__savedDrafts = { chainId: 143, contract, drafts: [], nextCursor: null };
  assert.equal(renderToStaticMarkup(React.createElement(output.exports.SavedPublications)), "");
  globalThis.__savedDrafts = {
    chainId: 1, contract, drafts: [{ postId: 1, submissionState: "prepared", content: "Fixture" }],
  };
  const html = renderToStaticMarkup(React.createElement(output.exports.SavedPublications));
  assert.match(html, /different deployment/);
  assert.doesNotMatch(html, /button-remove-post-draft/);
});
