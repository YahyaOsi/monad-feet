import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useListPostDrafts } from "@workspace/api-client-react";
import { useUser } from "@/context/UserContext";
import { usePostPublication } from "@/hooks/usePostPublication";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MONAD_FEET_CONTRACT_ADDRESS, MONAD_MAINNET_CHAIN_ID } from "@/lib/contract";

export function SavedPublications() {
  const { user } = useUser();
  return user ? <WalletSavedPublications key={user.walletAddress} wallet={user.walletAddress} /> : null;
}

function WalletSavedPublications({ wallet }: { wallet: string }) {
  const publication = usePostPublication();
  const queryClient = useQueryClient();
  const [cursor, setCursor] = useState<number | undefined>();
  const [hashes, setHashes] = useState<Record<number, string>>({});
  const [message, setMessage] = useState("");
  const key = ["owned-post-drafts", wallet, cursor];
  const drafts = useListPostDrafts({ cursor }, { request: { headers: { "x-wallet-address": wallet } },
    query: { queryKey: key, refetchOnWindowFocus: true } });
  const page = drafts.data;
  const matching = page?.chainId === MONAD_MAINNET_CHAIN_ID && page.contract.toLowerCase() === MONAD_FEET_CONTRACT_ADDRESS.toLowerCase();
  if (!drafts.isError && !page?.drafts.length && !cursor && !message) return null;
  return <section className="rounded-xl border p-4 space-y-3" data-testid="saved-publications">
    <h2 className="font-semibold">Unfinished posts</h2>
    <p className="text-sm text-muted-foreground">Remove drafts you no longer want when no transaction hash is recorded. This clears them from this list without sending a wallet transaction.</p>
    {drafts.isError && <p role="alert">Could not load saved drafts. <button className="underline" onClick={() => void drafts.refetch()}>Retry</button></p>}
    {message && <p role="status" className="text-sm break-words">{message}</p>}
    {page && !matching && <p role="alert">This draft list belongs to a different deployment. Recovery is unavailable.</p>}
    {matching && page.drafts.map(draft => {
      const canDelete = !draft.hash;
      const uncertain = !["prepared", "reverted"].includes(draft.submissionState);
      return <div key={draft.postId} className="border-t pt-3 space-y-2">
        <p className="text-sm font-medium">Draft {draft.postId} · {draft.isPaid ? "Exclusive" : "Public"}</p>
        <p className="text-sm whitespace-pre-wrap break-words line-clamp-3">{draft.content || "Image post"}</p>
        <p className="text-xs text-muted-foreground">{({
          prepared: "Ready for your wallet signature", submitting: "Wallet submission needs checking",
          pending: "Transaction submitted. Check confirmation", reverted: "Transaction reverted. You can retry",
          unknown: "Earlier draft. Recover the original receipt or enter its hash",
        } as Record<string, string>)[draft.submissionState] ?? "Status needs checking"}</p>
        {(draft.hash || !["prepared", "reverted"].includes(draft.submissionState)) && <Input aria-label={`Original transaction hash for draft ${draft.postId}`} placeholder="Original transaction hash if needed"
          value={hashes[draft.postId] ?? ""} disabled={publication.busy}
          onChange={event => setHashes(previous => ({ ...previous, [draft.postId]: event.target.value }))} />}
        {!canDelete && <p className="text-xs text-muted-foreground" role="note" data-testid={`text-draft-removal-blocked-${draft.postId}`}>
          This draft has a transaction hash. Check its transaction before removing it.
        </p>}
        {canDelete && uncertain && <p className="text-xs text-muted-foreground">
          No transaction hash is recorded. You can remove this draft from the list. This does not cancel a transaction already sent by your wallet; a private recovery record is kept.
        </p>}
        {canDelete && <Button size="sm" variant="outline" disabled={publication.busy}
          onClick={() => {
            if (!window.confirm(uncertain
              ? "Remove this draft from Unfinished posts? No hash is required. Any transaction already sent can still complete; a private recovery record will be kept."
              : "Remove this unpublished draft? This can’t be undone.")) return;
            void publication.deleteDraft({ ...draft, hash: undefined }).then(() => setMessage("Draft removed."))
              .catch(error => setMessage(error instanceof Error ? error.message : "Could not remove this draft."));
          }} data-testid={`button-remove-post-draft-${draft.postId}`}>Remove draft</Button>}
        <Button size="sm" disabled={publication.busy} onClick={() => { void (async () => {
          setMessage("");
          try {
            await publication.selectDraft({ ...draft, hash: draft.hash ?? undefined });
            // selectDraft writes synchronously to wallet storage; publish reads it.
            await publication.publish(undefined, hashes[draft.postId]);
            setMessage(`Post ${draft.postId} is confirmed and published.`);
            await queryClient.invalidateQueries({ queryKey: ["owned-post-drafts"] });
          } catch (error) {
            setMessage(error instanceof Error ? error.message : "Could not check this draft. It is still saved.");
            void drafts.refetch();
          }
        })(); }}>{publication.busy ? "Working…" : !draft.hash && ["prepared", "reverted"].includes(draft.submissionState) ? "Publish on Monad" : "Check transaction"}</Button>
      </div>;
    })}
    <div className="flex gap-2">
      {cursor && <Button size="sm" variant="outline" onClick={() => setCursor(undefined)}>Newest drafts</Button>}
      {page?.nextCursor && <Button size="sm" variant="outline" onClick={() => setCursor(page.nextCursor!)}>Older drafts</Button>}
    </div>
  </section>;
}
