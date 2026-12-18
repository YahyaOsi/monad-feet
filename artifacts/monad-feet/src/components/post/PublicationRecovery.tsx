import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function PublicationRecovery({ draft, busy, onDelete, onStartNew, onError, transactionHash, onTransactionHashChange }: {
  draft: { postId: number; hash?: string; submissionState?: string } | null;
  busy: boolean;
  onDelete?: () => Promise<void>;
  onStartNew?: () => Promise<void>;
  onError: (message: string) => void;
  transactionHash: string;
  onTransactionHashChange: (hash: string) => void;
}) {
  if (!draft) return null;
  const unsigned = !draft.hash && draft.submissionState === "prepared";
  const needsRecovery = !unsigned && (draft.hash || draft.submissionState !== "reverted");
  const run = (action: () => Promise<void>) => {
    void action().catch(error => onError(error instanceof Error ? error.message : "Something went wrong. Please try again."));
  };
  return <div className="min-w-0 rounded-lg bg-muted p-3 text-sm space-y-2">
    <p>{unsigned ? "Your draft is saved and ready to sign. No transaction hash is needed."
      : needsRecovery ? "If you didn’t sign, you can start a new post. This draft stays private in Unfinished posts."
      : "The last transaction reverted. You can try signing again."}</p>
    {draft.hash && <p className="break-all font-mono text-xs">Transaction: {draft.hash}</p>}
    <div className="flex flex-wrap gap-2">
      {onStartNew && <Button type="button" variant="outline" size="sm" disabled={busy}
        onClick={() => run(onStartNew)}>Start a new post</Button>}
      {unsigned && onDelete && <Button type="button" variant="outline" size="sm" disabled={busy}
        onClick={() => { if (window.confirm("Delete this unsigned draft? This can’t be undone.")) run(onDelete); }}>
        Delete draft
      </Button>}
    </div>
    {needsRecovery && <details>
      <summary className="cursor-pointer text-xs">Use a confirmed transaction hash</summary>
      <label className="mt-2 block text-xs space-y-1">
        <span>Optional: paste the original transaction hash from your wallet, then resume. This does not send another transaction.</span>
        <Input value={transactionHash} onChange={event => onTransactionHashChange(event.target.value)}
          disabled={busy} placeholder="0x…" autoComplete="off" spellCheck={false}
          aria-label="Confirmed publication transaction hash" className="w-full min-w-0 font-mono text-xs" />
      </label>
    </details>}
  </div>;
}
