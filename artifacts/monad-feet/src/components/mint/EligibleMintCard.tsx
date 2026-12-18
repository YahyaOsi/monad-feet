import { useEffect, useRef, useState } from "react";
import { Copy, Download, RefreshCw, Sparkles } from "lucide-react";
import { SiX } from "react-icons/si";
import { canvasToPng, fontsReady, loadAvatar, mintShareCopy, mintShareXUrl, renderMintShareCanvas } from "./mintShareCard";

interface EligibleMintCardProps {
  username: string;
  avatarUrl: string | null | undefined;
  publicUrl: string;
}

type Gen =
  | { kind: "idle" }
  | { kind: "generating" }
  | { kind: "ready"; blob: Blob; url: string; usedFallback: boolean }
  | { kind: "error"; message: string };

/**
 * Click-to-generate eligibility card. Parent must remount it (key) per account
 * so a generated image can never leak to another member.
 */
export function EligibleMintCard({ username, avatarUrl, publicUrl }: EligibleMintCardProps) {
  const [gen, setGen] = useState<Gen>({ kind: "idle" });
  const [notice, setNotice] = useState<{ tone: "ok" | "warn"; text: string } | null>(null);
  const runId = useRef(0);
  const urlRef = useRef<string | null>(null);
  const display = mintShareCopy(username);

  useEffect(() => () => {
    runId.current++;
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
  }, []);

  async function generate() {
    const id = ++runId.current;
    setNotice(null);
    setGen({ kind: "generating" });
    try {
      const [avatar] = await Promise.all([loadAvatar(avatarUrl), fontsReady()]);
      const blob = await canvasToPng(renderMintShareCanvas(username, avatar));
      if (id !== runId.current) return;
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      const url = URL.createObjectURL(blob);
      urlRef.current = url;
      setGen({ kind: "ready", blob, url, usedFallback: !avatar });
      if (!avatar) setNotice({ tone: "warn", text: avatarUrl
        ? "Your profile picture could not be loaded, so your initials were used. Regenerate to try again."
        : "No profile picture found, so your initials were used. Add one in your profile and regenerate." });
    } catch {
      if (id !== runId.current) return;
      setGen({ kind: "error", message: "The card could not be generated in this browser. Try again." });
    }
  }

  function copyImage() {
    if (gen.kind !== "ready") return;
    if (typeof ClipboardItem === "undefined" || typeof navigator.clipboard?.write !== "function") {
      setNotice({ tone: "warn", text: "This browser cannot copy images. Use Download PNG and attach it to your post." });
      return;
    }
    // Synchronous invocation inside the click with a Promise<Blob> keeps Safari's user-activation.
    let write: Promise<void>;
    try {
      write = navigator.clipboard.write([new ClipboardItem({ "image/png": Promise.resolve(gen.blob) })]);
    } catch {
      setNotice({ tone: "warn", text: "Image copy is not available here. Use Download PNG instead." });
      return;
    }
    write.then(
      () => setNotice({ tone: "ok", text: "Card copied. Paste it into your X post." }),
      () => setNotice({ tone: "warn", text: "Copy was blocked or denied. Use Download PNG and attach the file instead." }),
    );
  }

  const busy = gen.kind === "generating";

  return (
    <section className="mintx-gen" aria-labelledby="mint-card-title" data-testid="card-mint-eligible">
      <div className="mintx-gen-head">
        <div>
          <p className="mintx-kicker">Step 03 / your card</p>
          <h2 id="mint-card-title" className="mintx-h2">Pull your GTD card.</h2>
          <p className="mintx-muted">Rendered from your picture and {display.username}. Your mint wallet never appears on it.</p>
        </div>
        {gen.kind !== "idle" && gen.kind !== "generating" && (
          <button type="button" className="mintx-btn mintx-btn-ghost" onClick={generate} data-testid="button-mint-regenerate">
            <RefreshCw aria-hidden="true" /> Regenerate
          </button>
        )}
      </div>

      <div className={`mintx-stage is-${gen.kind}`} aria-busy={busy}>
        {(gen.kind === "idle" || gen.kind === "generating") && (
          <button type="button" className="mintx-pack" onClick={generate} disabled={busy} data-testid="button-mint-generate">
            <span className="mintx-pack-foil" aria-hidden="true" />
            <span className="mintx-pack-inner">
              <Sparkles aria-hidden="true" />
              <span className="mintx-pack-title">{busy ? "Generating your card..." : "Generate eligibility card"}</span>
              <span className="mintx-pack-sub">{busy ? "Loading your picture" : "Tap to reveal"}</span>
            </span>
          </button>
        )}
        {gen.kind === "ready" && (
          <figure className="mintx-reveal" data-testid="status-mint-card-revealed">
            <img src={gen.url} width={1200} height={630} alt={`MoFeet GTD eligibility card for ${display.username}, mint coming soon`} data-testid="img-mint-card" />
            <span className="mintx-shine" aria-hidden="true" />
          </figure>
        )}
        {gen.kind === "error" && (
          <div className="mintx-stage-error" role="alert" data-testid="status-mint-card-error">
            <p>{gen.message}</p>
            <button type="button" className="mintx-btn" onClick={generate} data-testid="button-mint-generate-retry"><RefreshCw aria-hidden="true" /> Try again</button>
          </div>
        )}
      </div>

      {gen.kind === "ready" && (
        <>
          <div className="mintx-actions" role="group" aria-label="Share your card">
            <a className="mintx-btn mintx-btn-amber" href={gen.url} download={`mofeet-gtd-${username.replace(/[^a-z0-9_-]/gi, "")}.png`}
              onClick={() => setNotice({ tone: "ok", text: "Save the PNG if your browser prompts, then attach it to your X post." })} data-testid="button-mint-download">
              <Download aria-hidden="true" /> Download PNG
            </a>
            <button type="button" className="mintx-btn" onClick={copyImage} data-testid="button-mint-copy-image">
              <Copy aria-hidden="true" /> Copy image
            </button>
            <a className="mintx-btn mintx-btn-ink" href={mintShareXUrl(publicUrl)} target="_blank" rel="noopener noreferrer" data-testid="button-mint-share-x">
              <SiX aria-hidden="true" /> Share on X
            </a>
          </div>
          <p className="mintx-fine">X cannot attach images from a link. Copy the image and paste it into the post, or attach the downloaded PNG. The link in the post points to MoFeet, not to this card.</p>
        </>
      )}
      <p className={`mintx-notice ${notice?.tone === "warn" ? "is-warn" : ""}`} aria-live="polite" data-testid="text-mint-share-notice">{notice?.text}</p>
    </section>
  );
}
