# Third party redistribution review

Reviewed November 18, 2026 against the installed lockfile and browser module
graph. This is an engineering inventory, not legal advice or approval to
distribute. Obtain qualified review for the obligations and unresolved terms
below. The original project MIT license and repository history are unchanged.

## Highest priority

| Component | Exact observed version | Evidence and next action |
| --- | --- | --- |
| ua-parser-js | 2.0.10 | AGPL-3.0-or-later in package manifest and supplied LICENSE.md; rendered in browser via RainbowKit 2.2.11. Review corresponding-source, notices and network-use obligations for the actual combined distribution, or obtain an appropriate alternative license. Do not assume the app is entirely MIT or downgrade to a vulnerable version. |
| @metamask/sdk | 0.33.1 | No manifest license field, but the supplied LICENSE contains custom ConsenSys terms and is included in the browser notice file. It is rendered in the browser. Review those terms or obtain appropriate permission before redistribution outside their scope. |
| @metamask/sdk-communication-layer, sdk-install-modal-web | 0.33.1, 0.32.1 | Supplied packages contain the same custom terms. Nested prebundled code is not fully resolved by a Rollup module inventory. |
| @metamask/eth-json-rpc-provider | 1.0.1 | No manifest license or top-level license file found. Resolve exact-release upstream terms; do not infer MIT from adjacent MetaMask packages. |
| @img/sharp-libvips-linux-x64 | 1.3.4 | Native server package declares LGPL-3.0-or-later. Its README lists LGPL, MPL, BSD, patent and other constituent library terms. Sharp's Apache license alone does not cover all bundled binaries. |

The supplied MetaMask license grants specified uses under its definition of
“Non-Commercial Use,” which includes a clause for no more than 10,000 monthly
active users across versions/platforms. It also requires prominent ConsenSys
notice and propagation of the stated restrictions. This wording is not a
conclusion that MoFeet qualifies: account counts are not monthly active users,
and the rights holder's terms and applicable permissions need review.
No wallet provider was removed, replaced, relicensed or assumed commercially
approved by this task.

## Replit development packages

Installed versions:

* @replit/vite-plugin-cartographer 0.5.1
* @replit/vite-plugin-dev-banner 0.1.2
* @replit/vite-plugin-runtime-error-modal 0.0.6

None supplied a manifest license field or a top-level LICENSE/NOTICE file.
The official Replit documentation search returned no package-specific license
answer. Npm availability and use inside Replit do not establish a grant to
redistribute package binaries.

All three web plugins now load only in non-production managed Replit development.
The sandbox's error overlay is gated the same way. Plain local development
uses Vite's own overlay. No Replit package appeared among the rendered browser
modules. These boundaries reduce distribution scope but do not resolve the
rights to ship node_modules, a full development environment, or proprietary
template-derived code. Do not vendor or label these packages MIT without
explicit authoritative terms. They remain development dependencies for managed
workspace use.

## Adapted components, icons and fonts

* Adapted shadcn/ui source retains its MIT attribution and a full copy of the
  upstream license under `docs/licenses/shadcn-ui-LICENSE.txt`.
* lucide-react 0.545.0 declares ISC. Its shipped LICENSE, including upstream
  portions, is preserved in the browser notices. Retain copyright and grant.
* react-icons 5.6.0 has an MIT wrapper, but its LICENSE lists separate icon-set
  terms. App-owned imports use Simple Icons' `SiX`; do not treat the wrapper's
  MIT label as a grant over all sets or trademarks. Preserve the supplied list.
* Bricolage Grotesque and JetBrains Mono are requested remotely through Google
  Fonts, not shipped as local font binaries. Full OFL notices from the upstream
  Google Fonts repositories are retained. If self-hosting, carry the notices
  with font files and review reserved-name/modification requirements.
* Wallet logos, brand marks and member media are not granted by the code's MIT
  license. No permission over those materials is inferred.

Authoritative copied source notices:

* https://github.com/shadcn-ui/ui/blob/main/LICENSE.md
* https://github.com/google/fonts/blob/main/ofl/bricolagegrotesque/OFL.txt
* https://github.com/google/fonts/blob/main/ofl/jetbrainsmono/OFL.txt

These describe upstream notices observed on the review date; remotely delivered
font binaries are not pinned or independently inventoried by this task.

## Built artifacts and complete-package distribution

`pnpm licenses list --json` inventoried the installed graph, including packages
that do not ship to browsers. The browser graph independently identified 170
rendered package versions. Their top-level LICENSE/COPYING/NOTICE texts are
retained verbatim in `artifacts/monad-feet/public/third-party-notices.txt`,
served as `/third-party-notices.txt` when published. Missing files are labeled,
not filled with an assumed license. Adding this file alone does not satisfy
every prominent-notice, source-disclosure or commercial-permission condition.

Rebuild that evidence after dependency changes:

```sh
PORT=22664 BASE_PATH=/ NODE_ENV=production node scripts/testing/collect-browser-notices.mjs
```

The generator covers rendered browser modules and exact installed top-level
notices only. It does not flatten code already bundled inside an SDK, collect
native source, or certify the final server deployment image.

For source archives, retain adapted-component notices and package licensing
references; do not copy node_modules indiscriminately. For browser bundles,
retain included notices and resolve AGPL/custom terms and missing root notices.
For server packages or native binaries, retain each package's original
LICENSE/NOTICE/COPYING files and review applicable source/relinking obligations.

Other installed terms include MPL-2.0 for EthereumJS components, lightningcss
and webextension-polyfill; CC-BY-4.0 for caniuse-lite; Python-2.0 for tooling;
and Apache, ISC, BSD and Unlicense grants. Their obligations depend on what is
actually distributed. “Development only” does not exempt a shipped development
tool archive. No blanket legal clearance or complete transitive audit is claimed.
