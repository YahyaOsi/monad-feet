# Post-card image sharing verification

## Current behavior

After a real-phone report of “Failed to fetch,” post cards now use the working
Mint-card approach: render a PNG locally, show it, and reuse the same ready Blob
for both downloading and image copying. Neither action fetches a server card.
The public X crawler/card endpoints remain unchanged.

- **Download PNG** is a direct link to the ready local image, not an asynchronous
  fetch followed by a synthetic click.
- **Copy image** writes actual `image/png` bytes during the original click,
  using a promised Blob as on Mint. It never copies an image URL.
- Image-copy denial or unsupported browsers show an inline instruction to
  download and attach the PNG instead.
- “Copy image URL” and the redundant “Copy link” control were removed.
  **Copy text** already includes the public post link.
- **Open in X** opens a draft intent. Nothing posts automatically.
- The local image contains creator identity and public caption/teaser text only.
  It never loads original media, private captions, avatars, or remote images.
  The downloaded image is the one displayed in the modal; it is not a screenshot
  of the surrounding controls or a promise of X's own link-preview appearance.

## Verification results

**17/17 isolated browser checks passed** in Chromium 155.0.8059.79:

- Two mobile profiles: Pixel 7 descriptor (412×915) and a 390×844 touch viewport.
- Public and exclusive synthetic publication events.
- Four clipboard modes: native, rejected promise, synchronous denial, unsupported.
- Every page's `fetch()` deliberately throws `TypeError("Failed to fetch")`;
  any `/share-card/` network request is also aborted. No such request occurs.
- Download works before and after copying: expected filename, valid PNG signature,
  IHDR and browser-decoded size 1200×630.
- The native clipboard receives the exact same PNG bytes as the downloaded file,
  and `write()` runs while the click's user activation is active.
- Denied and unsupported copy modes show a clear Download PNG fallback.
- A failed canvas export disables both image actions; **Try again** regenerates
  a valid downloadable PNG.
- The exclusive private-body sentinel never appears in DOM, copy or requests.
- No external navigation occurs before the explicit X click. After it, just one
  intent GET is attempted and aborted; there are no POSTs or API calls.

Additional checks passed:

- Frontend TypeScript check.
- Four focused unit tests for public/exclusive copy and local PNG rendering,
  including missing teasers and Unicode text.
- Light/dark control checks at narrow and desktop sizes: five controls meet
  contrast, keyboard-focus and minimum touch-target checks.
- Restarted frontend workflow and public landing-page screenshot smoke check.

No wallet, sign-in, database mutation, payment, real publication, or actual X
posting was used. User context and toast output are fixture-only substitutes;
the modal, Dialog, Button, copy builder, canvas renderer and PNG export are real.

## Device limitation

These are Chromium emulation results, **not real Safari or Android Chrome**.
No iOS device, iOS simulator, Android device or WebKit binary is available here.
The user plans to verify on their phones after the changes reach the main app.
Do not describe the new version as verified on those browsers until those
results are provided.

## Reproduce

With the web preview running, from the repository root:

```sh
CHROMIUM_PATH=/repl/tools/bin/chromium \
PLAYWRIGHT_CORE=/mnt/pid2/node_modules/playwright-core \
node --test --test-reporter=spec scripts/testing/post-share-card/post-share-card.test.mjs

pnpm --filter @workspace/monad-feet run typecheck
pnpm --filter @workspace/scripts exec tsx --test \
  ../artifacts/monad-feet/src/components/post/postShareCard.test.ts \
  ../artifacts/monad-feet/src/lib/postShare.test.ts
node --test scripts/testing/post-share-controls.test.mjs
```

`PLAYWRIGHT_CORE` and `CHROMIUM_PATH` are environment-specific overrides, not
new project dependencies. Point them at local installations as needed.
Generated PNGs, screenshots and the 16-case clipboard matrix JSON are in the
ignored `generated-artifacts/post-share-card/` directory. The separate recovery
check is reported by the test runner.
