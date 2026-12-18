export const MINT_SHARE_WIDTH = 1200;
export const MINT_SHARE_HEIGHT = 630;

export function mintShareCopy(username: string) {
  return {
    username: username.startsWith("@") ? username : `@${username}`,
    headline: "ELIGIBLE FOR THE MINT",
    disclaimer: "Eligibility only. This does not mean an NFT is owned or reserved, and does not guarantee an allocation.",
  };
}

export function canShowEligibleMintCard(
  verified: boolean,
  checklist: { eligible: boolean } | null | undefined,
  username: string | null | undefined,
) {
  return verified && checklist?.eligible === true && Boolean(username?.trim());
}

export const MINT_SHARE_TEXT =
  "I’ve completed MoFeet’s Mint Checklist and am eligible for the mint. Join the community and check your eligibility:";

export function mintShareXUrl(mintUrl = "https://mofeet.app/mint") {
  return `https://x.com/intent/post?${new URLSearchParams({ text: MINT_SHARE_TEXT, url: mintUrl })}`;
}

export function renderMintShareCanvas(username: string): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = MINT_SHARE_WIDTH;
  canvas.height = MINT_SHARE_HEIGHT;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Your browser could not create the share image.");
  const c = context;
  const card = mintShareCopy(username);

  c.fillStyle = "#f5eee1";
  c.fillRect(0, 0, MINT_SHARE_WIDTH, MINT_SHARE_HEIGHT);
  c.fillStyle = "#ebe0d0";
  c.beginPath();
  c.arc(1100, 84, 220, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#e9d8ad";
  c.beginPath();
  c.arc(1080, 65, 143, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#34215c";
  c.fillRect(0, 0, 25, MINT_SHARE_HEIGHT);

  // A restrained orbit motif, drawn as print-like linework rather than an icon.
  c.strokeStyle = "rgba(73, 48, 113, .24)";
  c.lineWidth = 2;
  c.beginPath();
  c.arc(1037, 129, 160, -0.4, 2.8);
  c.stroke();
  c.beginPath();
  c.arc(1037, 129, 190, 0.1, 3.4);
  c.stroke();
  for (const [x, y, size, color] of [
    [1010, 45, 7, "#6a4aa2"], [1126, 155, 9, "#d18b2f"], [935, 117, 5, "#6a4aa2"],
    [1090, 5, 5, "#d18b2f"], [1164, 83, 4, "#6a4aa2"], [973, 220, 6, "#d18b2f"],
  ] as const) {
    c.fillStyle = color;
    c.beginPath();
    c.arc(x, y, size, 0, Math.PI * 2);
    c.fill();
  }

  c.fillStyle = "#554078";
  c.font = "700 20px 'JetBrains Mono', monospace";
  c.letterSpacing = "4px";
  c.fillText("MOFEET  /  MEMBER CHECKLIST", 78, 83);
  c.fillStyle = "#302047";
  c.font = "800 68px 'Bricolage Grotesque', sans-serif";
  c.letterSpacing = "-2px";
  c.fillText("Participation looks good on you.", 78, 194);

  c.fillStyle = "#34215c";
  c.beginPath();
  c.roundRect(78, 250, 556, 88, 44);
  c.fill();
  c.fillStyle = "#fff7eb";
  c.font = "700 27px 'JetBrains Mono', monospace";
  c.letterSpacing = "2px";
  c.fillText(card.headline, 112, 305);

  c.fillStyle = "#c58a31";
  c.beginPath();
  c.arc(722, 294, 7, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#43315d";
  c.font = "600 25px 'DM Sans', sans-serif";
  c.letterSpacing = "0px";
  c.fillText(card.username, 78, 405);

  c.strokeStyle = "rgba(52, 33, 92, .22)";
  c.lineWidth = 1;
  c.beginPath();
  c.moveTo(78, 461);
  c.lineTo(1120, 461);
  c.stroke();
  c.fillStyle = "#5b5261";
  c.font = "500 18px 'DM Sans', sans-serif";
  c.fillText("Eligibility only. This does not mean an NFT is owned or reserved,", 78, 507);
  c.fillText("and does not guarantee an allocation.", 78, 535);
  c.fillStyle = "#554078";
  c.font = "700 16px 'JetBrains Mono', monospace";
  c.letterSpacing = "1.5px";
  c.fillText("MOFEET.APP/MINT", 78, 589);
  c.fillStyle = "#6b5b82";
  c.font = "500 16px 'DM Sans', sans-serif";
  c.letterSpacing = "0px";
  c.textAlign = "right";
  c.fillText("A community on Monad", 1120, 589);
  return canvas;
}

export function canvasToPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("The PNG could not be created.")), "image/png");
  });
}
