import { Router, type IRouter } from "express";
import { viewerId } from "../lib/contentPrivacy";
import { getMintChecklist } from "@workspace/db/mintChecklist";
import { GetMintWalletResponse, SubmitMintWalletBody, SubmitMintWalletResponse } from "@workspace/api-zod";
import { getMemberMintWallet, submitMemberMintWallet, MintWalletError } from "../lib/mintWallet";

const router: IRouter = Router();
router.get("/mint/wallet", async (req, res): Promise<void> => {
  const userId = await viewerId(req);
  if (!userId) { res.status(401).json({ error: "Sign in to see your mint wallet." }); return; }
  const wallet = req.headers["x-wallet-address"] as string; // Overwritten by verified protectApi identity.
  res.json(GetMintWalletResponse.parse(await getMemberMintWallet(userId, wallet)));
});
router.post("/mint/wallet", async (req, res): Promise<void> => {
  const userId = await viewerId(req);
  if (!userId) { res.status(401).json({ error: "Sign in to submit your mint wallet." }); return; }
  const input = SubmitMintWalletBody.safeParse(req.body);
  if (!input.success || input.data.confirmed !== true) {
    res.status(400).json({ error: "Confirm that the submitted mint wallet cannot be changed." }); return;
  }
  const wallet = req.headers["x-wallet-address"] as string;
  try {
    res.json(SubmitMintWalletResponse.parse(await submitMemberMintWallet(userId, wallet, input.data.mintAddress)));
  } catch (error) {
    if (!(error instanceof MintWalletError)) throw error;
    res.status(error.status).json({ error: error.message });
  }
});
router.get("/mint/checklist", async (req, res) => {
  const userId = await viewerId(req);
  if (!userId) { res.status(401).json({ error: "Sign in to see your Mint Checklist" }); return; }
  // protectApi establishes verified membership. No target ID or wallet is accepted.
  res.json(await getMintChecklist(userId));
});
export default router;
