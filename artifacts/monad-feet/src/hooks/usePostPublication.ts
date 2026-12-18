import { useEffect, useRef, useState } from "react";
import { useAccount, usePublicClient } from "wagmi";
import { useUser } from "@/context/UserContext";
import { MONAD_MAINNET_CHAIN_ID, MONAD_FEET_CONTRACT_ADDRESS } from "@/lib/contract";
import { useContractActions } from "@/lib/useContractActions";
import { useQueryClient } from "@tanstack/react-query";
import { trackProductEvent } from "@/lib/analytics";
import { announcePublishedPost, type PublishedSharePost } from "@/lib/postShare";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");
const activeWallets = new Set<string>();
class PublicationRequestError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}
type Draft = { postId: number; contentUri: string; content: string; imageUrl: string; isPaid: boolean; hash?: string; submissionState?: string; submissionVersion?: number };
type Stage = "idle" | "preparing" | "recovering" | "connecting" | "wallet" | "confirming" | "publishing";
const canRequestSignature = (state?: string) => state === "prepared" || state === "reverted";
const keyFor = (wallet: string) => `mf-publication:${MONAD_MAINNET_CHAIN_ID}:${MONAD_FEET_CONTRACT_ADDRESS.toLowerCase()}:${wallet.toLowerCase()}`;
function readDraft(wallet: string): Draft | null {
  try {
    const draft = JSON.parse(localStorage.getItem(keyFor(wallet)) ?? "null");
    return draft && Number.isSafeInteger(draft.postId) && draft.postId > 0 && typeof draft.contentUri === "string" &&
      typeof draft.imageUrl === "string" && (!draft.hash || /^0x[0-9a-fA-F]{64}$/.test(draft.hash)) ? draft : null;
  } catch { return null; }
}
async function request<T>(path: string, wallet: string, data: unknown, timeout?: number): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${BASE}/api${path}`, { method: "POST", credentials: "include",
      signal: AbortSignal.timeout(timeout ?? (path === "/posts/recover" ? 45_000 : 18_000)),
      headers: { "Content-Type": "application/json", "x-wallet-address": wallet }, body: JSON.stringify(data) });
  } catch {
    throw new PublicationRequestError("Couldn’t reach MoFeet. Your post is kept in the composer. If your wallet already submitted a transaction, resume with its original hash.", 0);
  }
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new PublicationRequestError(body?.error ?? `Publication failed (HTTP ${response.status}).`, response.status);
  if (!body) throw new PublicationRequestError("MoFeet returned an incomplete response. Retry without resending any wallet transaction.", 0);
  return body as T;
}

/** An owned draft is never a published post. Confirm, verify, then expose it. */
export function usePostPublication() {
  const queryClient = useQueryClient();
  const { user } = useUser();
  const { address, chainId } = useAccount();
  const client = usePublicClient({ chainId: MONAD_MAINNET_CHAIN_ID });
  const { createPostOnChain } = useContractActions();
  const wallet = user?.walletAddress ?? "";
  const current = useRef({ wallet, address, chainId });
  current.current = { wallet, address, chainId };
  const locked = useRef(false);
  const [draft, setDraft] = useState<Draft | null>(() => readDraft(wallet));
  const draftRef = useRef(draft);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState<Stage>("idle");
  useEffect(() => {
    const refresh = () => { const saved = readDraft(wallet); draftRef.current = saved; setDraft(saved); };
    refresh();
    window.addEventListener("storage", refresh);
    window.addEventListener("mf-publication-updated", refresh);
    return () => { window.removeEventListener("storage", refresh); window.removeEventListener("mf-publication-updated", refresh); };
  }, [wallet]);
  const save = (owner: string, next: Draft | null) => {
    if (current.current.wallet.toLowerCase() === owner.toLowerCase()) { draftRef.current = next; setDraft(next); }
    try {
      if (next) localStorage.setItem(keyFor(owner), JSON.stringify(next));
      else localStorage.removeItem(keyFor(owner));
      window.dispatchEvent(new Event("mf-publication-updated"));
    } catch { /* The current draft stays in memory; do not discard a submitted hash. */ }
  };
  async function publish(data?: { content: string; imageUrl: string; isPaid: boolean; legacyPostId?: number;
    teaserText?: string; teaserImageUrl?: string }, confirmedHash?: string) {
    if (locked.current || activeWallets.has(wallet.toLowerCase())) throw new Error("Publication is already in progress.");
    const owner = wallet;
    const assertCurrent = () => {
      if (!owner || current.current.wallet.toLowerCase() !== owner.toLowerCase() ||
        current.current.address?.toLowerCase() !== owner.toLowerCase() || current.current.chainId !== MONAD_MAINNET_CHAIN_ID) {
        throw new Error("Use the same signed wallet on Monad Mainnet to resume this publication.");
      }
    };
    assertCurrent();
    locked.current = true; setBusy(true);
    activeWallets.add(owner.toLowerCase());
    try {
      let pending = readDraft(owner) ?? draftRef.current;
      if (pending && data?.legacyPostId && pending.postId !== data.legacyPostId) {
        throw new Error("Resume your other pending publication from the Feed first.");
      }
      if (!pending) {
        if (!data) throw new Error("Add text or an image to prepare a post.");
        setStage("preparing");
        pending = await request<Draft>("/posts/prepare", owner, data);
        assertCurrent(); save(owner, pending);
      }
      let hash = confirmedHash?.trim() || pending.hash;
      if (hash && !/^0x[0-9a-fA-F]{64}$/.test(hash)) throw new Error("Enter the full transaction hash from your wallet (0x followed by 64 characters).");
      // A wallet may confirm while the browser is suspended, before its hash
      // reaches localStorage. Never blindly send createPost again on Resume.
      if (data?.legacyPostId || (!hash && !canRequestSignature(pending.submissionState))) {
        setStage("recovering");
        const recovered = await request<{ anchored: boolean; txHash: string | null; state?: string; submittedTxHash?: string | null; submissionVersion?: number }>("/posts/recover", owner, { postId: pending.postId });
        assertCurrent();
        if (recovered.submissionVersion !== undefined) {
          pending = { ...pending, submissionVersion: recovered.submissionVersion };
        }
        if (recovered.anchored) {
          if (!recovered.txHash) throw new Error("This post is already on Monad. Its original receipt is still needed; no new transaction was requested.");
          hash = recovered.txHash;
          pending = { ...pending, hash }; save(owner, pending);
        } else if (recovered.submittedTxHash) {
          hash = recovered.submittedTxHash;
          pending = { ...pending, hash }; save(owner, pending);
        } else if (!canRequestSignature(recovered.state)) {
          throw new Error("This older draft has an uncertain wallet status. If you didn’t sign, choose Start a new post. The old draft stays in Unfinished posts. No new wallet request was sent.");
        } else {
          pending = { ...pending, submissionState: recovered.state }; save(owner, pending);
        }
      }
      if (hash) {
        if (!client) throw new Error("Monad receipt checking is unavailable. Your draft is kept.");
        pending = { ...pending, hash }; save(owner, pending);
        setStage("confirming");
        const receipt = await client.waitForTransactionReceipt({ hash: hash as `0x${string}`, timeout: 60_000,
          onReplaced: ({ transactionReceipt }) => {
            hash = transactionReceipt.transactionHash;
            pending = { ...pending!, hash }; save(owner, pending);
          },
        });
        if (receipt.status !== "success") {
          // Let the server independently verify the revert before allowing a
          // different device to acquire another submission intent.
          const resolved = await request<{ state: string }>("/posts/recover", owner, {
            postId: pending.postId, txHash: hash, submissionVersion: pending.submissionVersion ?? 0,
          });
          if (resolved.state !== "reverted") throw new Error("The original receipt is kept. The server could not release this submission safely; retry recovery.");
          save(owner, { ...pending, hash: undefined, submissionState: "reverted" });
          throw new Error("The transaction reverted. Nothing was published. Retry to request a new transaction.");
        }
      } else {
        // Persist intent before opening the wallet. A second browser cannot
        // acquire the same draft while the original outcome is uncertain.
        const original = pending;
        const attemptId = crypto.randomUUID();
        const submissionVersion = original.submissionVersion ?? 0;
        const intent = { postId: original.postId, attemptId, submissionVersion };
        const interrupted = (error: unknown) => error instanceof PublicationRequestError && [0, 502, 503, 504].includes(error.status);
        let acquired = false;
        try {
          setStage("connecting");
          hash = await createPostOnChain(pending.postId, pending.contentUri, submitted => {
            setStage("confirming");
            pending = { ...pending!, hash: submitted, submissionState: "pending" }; save(owner, pending);
            void request("/posts/drafts/submission", owner, { postId: original.postId, action: "submitted", txHash: submitted,
              submissionVersion: pending.submissionVersion }).catch(() => {});
          }, assertCurrent, async () => {
            assertCurrent();
            let claim: Draft;
            const start = () => request<Draft>("/posts/drafts/submission", owner, { ...intent, action: "start" }, 5_000);
            try {
              try { claim = await start(); }
              catch (error) {
                if (!interrupted(error)) throw error;
                assertCurrent();
                claim = await start();
              }
            }
            catch (error) {
              const cancelled = interrupted(error)
                ? await request<Draft>("/posts/drafts/submission", owner, { ...intent, action: "cancel-start" }, 5_000).catch(() => null)
                : null;
              if (cancelled) {
                pending = { ...pending!, submissionState: cancelled.submissionState, submissionVersion: cancelled.submissionVersion }; save(owner, pending);
                throw new Error("The connection dropped before the wallet opened. Your draft is safe. Tap Publish to try again; no transaction was requested.");
              }
              if (interrupted(error) || (error instanceof PublicationRequestError && error.status === 409)) {
                pending = { ...pending!, submissionState: "unknown" }; save(owner, pending);
              }
              throw error;
            }
            acquired = true;
            pending = { ...pending!, submissionState: "submitting", submissionVersion: claim.submissionVersion }; save(owner, pending);
            setStage("wallet");
          }) ?? undefined;
        } catch (error) {
          if (acquired && !pending?.hash && ((error as { beforeWalletSubmission?: boolean })?.beforeWalletSubmission || walletDeclined(error))) {
            const released = await request<Draft>("/posts/drafts/submission", owner, { postId: original.postId, action: "declined",
              attemptId, submissionVersion: pending?.submissionVersion }).catch(() => null);
            if (released && pending) {
              pending = { ...pending, submissionState: released.submissionState }; save(owner, pending);
            }
          }
          throw error;
        }
      }
      if (!hash) throw new Error("A confirmed Monad transaction is required. Nothing was published.");
      assertCurrent();
      setStage("publishing");
      const finalize = (txHash: string) => request<PublishedSharePost>("/posts", owner, {
        postId: pending!.postId, txHash, content: pending!.content, imageUrl: pending!.imageUrl,
        isPaid: pending!.isPaid, authorWalletAddress: owner,
      });
      let post: PublishedSharePost;
      try { post = await finalize(hash); }
      catch (error) {
        if (!(error instanceof PublicationRequestError) || error.status !== 422) throw error;
        // Old clients sometimes retained a hash for a different publication.
        // Replace it only with server-verified evidence; never sign on this path.
        const recovered = await request<{ anchored: boolean; txHash: string | null }>("/posts/recover", owner, { postId: pending.postId });
        assertCurrent();
        if (!recovered.anchored || !recovered.txHash) {
          // No anchor isn't proof no wallet request is still in flight.
          throw new Error("That hash didn’t verify for this post. Your draft is safe. Check your wallet activity and paste the original transaction hash. No new transaction was requested.");
        }
        if (recovered.txHash.toLowerCase() === hash.toLowerCase()) throw error;
        pending = { ...pending, hash: recovered.txHash }; save(owner, pending);
        post = await finalize(recovered.txHash);
      }
      assertCurrent(); save(owner, null);
      announcePublishedPost(post);
      if (user?.id) {
        trackProductEvent("core_action", { action_type: "publish_post" });
        if (user.postCount === 0) {
          trackProductEvent("activation", { jtbd_name: "publish_first_post" });
        }
      }
      trackProductEvent(pending.isPaid ? "exclusive_post_created" : "public_post_created");
      // Recovery can originate from either composer or an old pending card.
      // Refresh all projections, including profile counts and exclusive feeds.
      void queryClient.invalidateQueries();
      return post;
    } catch (error) {
      throw new Error(publicationErrorMessage(error));
    } finally { activeWallets.delete(owner.toLowerCase()); locked.current = false; setBusy(false); setStage("idle"); }
  }
  async function deleteDraft(target = draftRef.current) {
    if (locked.current || activeWallets.has(wallet.toLowerCase())) throw new Error("Close this dialog to keep your draft while confirmation finishes.");
    const local = readDraft(wallet);
    if (!target || target.hash || (local?.postId === target.postId && local.hash))
      throw new Error("A draft with a recorded transaction hash must be checked before removal.");
    const owner = wallet;
    locked.current = true; setBusy(true); activeWallets.add(owner.toLowerCase());
    try {
      const response = await fetch(`${BASE}/api/posts/drafts/${target.postId}`, { method: "DELETE",
        headers: { "x-wallet-address": owner }, signal: AbortSignal.timeout(12_000) });
      const result = await response.json().catch(() => null);
      if ((!response.ok && !(response.status === 404 && result?.error === "Draft not found.")) ||
          (response.ok && result?.deleted !== true)) {
        throw new Error(result?.error ?? "Couldn’t delete this draft. Please try again.");
      }
      if ((readDraft(owner) ?? draftRef.current)?.postId === target.postId) save(owner, null);
      void queryClient.invalidateQueries({ queryKey: ["owned-post-drafts"] });
    } catch (error) { throw new Error(publicationErrorMessage(error)); }
    finally { locked.current = false; setBusy(false); activeWallets.delete(owner.toLowerCase()); }
  }
  async function startNewPost() {
    if (locked.current || activeWallets.has(wallet.toLowerCase())) throw new Error("Wait for the current wallet check to finish.");
    const previous = readDraft(wallet) ?? draftRef.current;
    locked.current = true; setBusy(true); activeWallets.add(wallet.toLowerCase());
    try {
      if (previous?.hash) {
        await request("/posts/drafts/submission", wallet, { postId: previous.postId, action: "submitted",
          txHash: previous.hash, submissionVersion: previous.submissionVersion ?? 0 });
      }
      save(wallet, null);
      void queryClient.invalidateQueries({ queryKey: ["owned-post-drafts"] });
    } finally {
      locked.current = false; setBusy(false); activeWallets.delete(wallet.toLowerCase());
    }
  }
  async function selectDraft(next: Draft) {
    if (locked.current || activeWallets.has(wallet.toLowerCase())) throw new Error("Wait for the current publication check.");
    const previous = readDraft(wallet);
    if (previous?.hash && previous.postId !== next.postId) {
      await request("/posts/drafts/submission", wallet, { postId: previous.postId, action: "submitted", txHash: previous.hash,
        submissionVersion: previous.submissionVersion ?? 0 });
    }
    save(wallet, previous?.postId === next.postId && previous.hash && (previous.submissionVersion ?? 0) === (next.submissionVersion ?? 0)
      ? { ...next, hash: previous.hash } : next);
  }
  return { publish, deleteDraft, startNewPost, selectDraft, draft, busy, stage };
}

function walletDeclined(error: unknown): boolean {
  for (let cause = error, depth = 0; cause && typeof cause === "object" && depth < 8; depth++) {
    const next = cause as { code?: number; name?: string; message?: string; cause?: unknown };
    if (next.code === 4001 || next.name === "UserRejectedRequestError" ||
      /user (?:rejected|denied)|request rejected by (?:the )?user/i.test(next.message ?? "")) return true;
    cause = next.cause;
  }
  return false;
}

export const publicationStageLabel: Record<Stage, string> = {
  idle: "Checking publication…", preparing: "Saving draft…", recovering: "Checking original transaction…",
  connecting: "Connecting to Monad…", wallet: "Approve in your wallet…", confirming: "Waiting for Monad confirmation…",
  publishing: "Publishing confirmed post…",
};

export function publicationErrorMessage(error: unknown): string {
  const text = error instanceof Error ? error.message : "Publication could not finish. Your draft is kept.";
  if (/already anchored/i.test(text)) return "This post is already confirmed on Monad. Resume publication will recover its original receipt, without another payment.";
  if (walletDeclined(error)) return "The wallet request was declined. Your draft is kept; you can close this window or resume later.";
  if (/failed to fetch|network request failed|load failed/i.test(text)) return "The wallet or Monad connection was interrupted. Your draft is kept. Check wallet activity before trying again; if a transaction was sent, resume with its original hash.";
  if (/timeout|timed out|took too long/i.test(text)) return "Confirmation is taking longer than expected. Your draft is safe. Close this window and resume to check the existing transaction.";
  // Raw viem errors contain calldata and long unbroken URLs which can make a
  // mobile dialog wider than the screen. Keep technical details out of the UI.
  return text.split(/\n(?:Contract Call|Request Arguments|Details:|Docs:)/)[0].slice(0, 450);
}
