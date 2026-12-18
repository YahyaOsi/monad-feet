import { useState } from "react";
import { Check, Copy, Download, Share2 } from "lucide-react";
import { canShowEligibleMintCard, canvasToPng, mintShareCopy, mintShareXUrl, renderMintShareCanvas } from "./_mintShareCard";

interface EligibleMintCardProps {
  verified: boolean;
  eligible: boolean;
  username: string | null | undefined;
  reviewRequired: boolean;
}

export function EligibleMintCard({ verified, eligible, username, reviewRequired }: EligibleMintCardProps) {
  const [notice, setNotice] = useState("");
  if (!canShowEligibleMintCard(verified, { eligible }, username)) return null;
  const display = mintShareCopy(username!.trim());

  async function makePng() {
    return canvasToPng(renderMintShareCanvas(username!.trim()));
  }

  async function downloadImage() {
    try {
      const blob = await makePng();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "mofeet-mint-eligibility.png";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice("Your PNG is ready to share.");
    } catch {
      setNotice("The image could not be created. Please try again.");
    }
  }

  async function copyImage() {
    if (typeof ClipboardItem === "undefined" || typeof navigator.clipboard?.write !== "function") {
      setNotice("Image copy is not supported here. Use Download PNG to save your card.");
      return;
    }
    try {
      const blob = await makePng();
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      setNotice("Share image copied to your clipboard.");
    } catch {
      setNotice("Could not copy the image. Use Download PNG to save your card.");
    }
  }

  function shareOnX() {
    window.open(mintShareXUrl(), "_blank", "noopener,noreferrer");
  }

  return (
    <section className="mint-eligible mfp-reveal is-in" aria-labelledby="mint-eligible-title" data-testid="card-mint-eligible">
      <div className="mint-eligible-orbit" aria-hidden="true"><span /><i /><b /></div>
      <div className="mint-eligible-topline">
        <span className="mint-eligible-kicker">MoFeet / member checklist</span>
        <span className="mint-eligible-mark"><Check aria-hidden="true" /> Verified activity</span>
      </div>
      <div className="mint-eligible-copy">
        <p className="mint-eligible-eyebrow">Your participation brought you here</p>
        <h2 id="mint-eligible-title">Eligible<br />for the mint.</h2>
        <p className="mint-eligible-user" data-testid="text-mint-share-username">{display.username}</p>
      </div>
      <div className="mint-eligible-foot">
        <p className="mint-eligible-disclaimer">Eligibility only. This does not mean an NFT is owned or reserved, and does not guarantee an allocation.</p>
        <span className="mint-eligible-url">MOFEET.APP/MINT</span>
      </div>
      {reviewRequired && <p className="mint-review-note" role="note">Eligibility is shown separately from the restricted review policy. Review may still be required.</p>}
      <div className="mint-share-actions" aria-label="Share your eligibility">
        <button type="button" className="mfp-btn mint-share-primary" onClick={downloadImage} data-testid="button-mint-download">
          <Download aria-hidden="true" /> Download PNG
        </button>
        <button type="button" className="mfp-btn mint-share-secondary" onClick={copyImage} data-testid="button-mint-copy-image">
          <Copy aria-hidden="true" /> Copy image
        </button>
        <button type="button" className="mfp-btn mint-share-secondary" onClick={shareOnX} data-testid="button-mint-share-x">
          <Share2 aria-hidden="true" /> Share on X
        </button>
      </div>
      <p className="mint-share-notice" aria-live="polite">{notice}</p>
    </section>
  );
}
