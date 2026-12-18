import { getAddress, isAddress, zeroAddress } from "viem";
import { eq } from "drizzle-orm";
import { db, mintWalletSubmissionsTable } from "@workspace/db";
import { getMintChecklist, MINT_RULES_VERSION } from "@workspace/db/mintChecklist";

export class MintWalletError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export function resolveMintAddress(input: string | undefined, appWallet: string): string {
  const address = input?.trim() || appWallet;
  if (!isAddress(address) || address.toLowerCase() === zeroAddress) {
    throw new MintWalletError("Enter a valid, non-zero Monad wallet address (0x followed by 40 hexadecimal characters).", 400);
  }
  return getAddress(address).toLowerCase();
}

export async function getMemberMintWallet(userId: number, appWallet: string) {
  const [saved] = await db.select().from(mintWalletSubmissionsTable)
    .where(eq(mintWalletSubmissionsTable.userId, userId));
  return {
    appWalletAddress: appWallet,
    walletAddress: saved?.walletAddress ?? null,
    submittedAt: saved?.submittedAt.toISOString() ?? null,
  };
}

export async function submitMemberMintWallet(userId: number, appWallet: string, input?: string) {
  const address = resolveMintAddress(input, appWallet);
  const existing = await getMemberMintWallet(userId, appWallet);
  if (existing.walletAddress) {
    if (existing.walletAddress !== address) throw new MintWalletError("Your mint wallet is already submitted and cannot be changed.", 409);
    return existing; // Recover a lost successful response without changing its timestamp.
  }
  const checklist = await getMintChecklist(userId);
  if (!checklist.eligible) throw new MintWalletError("Complete all five mint tasks before submitting your mint wallet.", 403);
  // The primary key elects one winner even across concurrent requests/instances.
  // Never use an upsert update: an already committed choice is permanent.
  await db.insert(mintWalletSubmissionsTable).values({
    userId, walletAddress: address, rulesVersion: MINT_RULES_VERSION,
  }).onConflictDoNothing({ target: mintWalletSubmissionsTable.userId });
  const saved = await getMemberMintWallet(userId, appWallet);
  if (saved.walletAddress !== address) throw new MintWalletError("Your mint wallet is already submitted and cannot be changed.", 409);
  return saved;
}
