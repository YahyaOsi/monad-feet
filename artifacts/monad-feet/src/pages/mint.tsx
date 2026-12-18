import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Lock, RefreshCw, ShieldAlert } from "lucide-react";
import { getGetMintWalletQueryKey, useGetMintWallet, useSubmitMintWallet, type MintWallet } from "@workspace/api-client-react";
import { usePageMetadata } from "@/hooks/usePageMetadata";
import { useMintChecklist } from "@/hooks/useMintChecklist";
import { useUser } from "@/context/UserContext";
import { MintLayout, MintProgress } from "@/components/mint/MintRules";
import { EligibleMintCard } from "@/components/mint/EligibleMintCard";
import { MINT_ADDRESS_RE, publicShareUrl, resolveMintAddress } from "@/components/mint/mintShareCard";
import { SITE_ORIGIN } from "@/lib/seo";

function Skeleton() {
  return <div className="space-y-4" data-testid="status-mint-loading" aria-busy="true">
    {[0, 1].map(i => <div key={i} className="mintx-panel mf-bone h-40" />)}
  </div>;
}

function WalletForm({ appWallet, eligible, onSaved, onRecover }: {
  appWallet: string; eligible: boolean; onSaved: (w: MintWallet) => void; onRecover: () => Promise<MintWallet | null>;
}) {
  const submit = useSubmitMintWallet({ request: { credentials: "include" } });
  const [mode, setMode] = useState<"app" | "alt">("app");
  const [alt, setAlt] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState("");
  const resolved = mode === "app" ? appWallet : resolveMintAddress(alt, appWallet);
  const altInvalid = mode === "alt" && alt.trim() !== "" && !MINT_ADDRESS_RE.test(alt.trim());
  const canSubmit = eligible && !!resolved && confirmed && !submit.isPending;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setError("");
    const mintAddress = mode === "alt" && alt.trim() ? alt.trim() : undefined;
    try {
      const saved = await submit.mutateAsync({ data: { mintAddress, confirmed: true } });
      onSaved(saved);
    } catch (err) {
      const status = (err as { status?: number }).status;
      const recovered = await onRecover();
      if (recovered?.walletAddress) return; // server already holds a wallet; locked view takes over
      if (!recovered) {
        setError("Your mint wallet status could not be confirmed. Retry loading its status before choosing or submitting an address.");
        return;
      }
      if (status === 409) setError("A different mint wallet is already locked for this account. Refresh to see it.");
      else if (status === 400 || status === 422) setError("The server rejected this address. Check it is a valid 0x Monad-compatible address.");
      else if (status === 403) setError("All five tasks must be complete before you can lock a wallet.");
      else setError("No saved wallet was returned by the latest check. If the request was interrupted, retry with this same address to recover it safely.");
    }
  }

  return (
    <form className="mintx-panel" onSubmit={onSubmit} data-testid="form-mint-wallet" aria-labelledby="mint-wallet-title">
      <p className="mintx-kicker">Step 02 / mint wallet</p>
      <h2 id="mint-wallet-title" className="mintx-h2">Where should your spot live?</h2>
      <p className="mintx-muted">Pick once. This wallet receives your GTD eligibility and cannot be changed later.</p>
      {!eligible && <p className="mintx-callout" data-testid="status-mint-wallet-locked-until">Complete all five tasks to unlock wallet submission.</p>}

      <fieldset className="mintx-options" disabled={!eligible || submit.isPending}>
        <legend className="sr-only">Mint wallet</legend>
        <label className={`mintx-option ${mode === "app" ? "is-on" : ""}`}>
          <input type="radio" name="mint-mode" checked={mode === "app"} onChange={() => { setMode("app"); setConfirmed(false); }} data-testid="radio-mint-app-wallet" />
          <span><b>Use my app wallet</b><code>{appWallet}</code></span>
        </label>
        <label className={`mintx-option ${mode === "alt" ? "is-on" : ""}`}>
          <input type="radio" name="mint-mode" checked={mode === "alt"} onChange={() => { setMode("alt"); setConfirmed(false); }} data-testid="radio-mint-alt-wallet" />
          <span><b>Use a different wallet</b><small>Any Monad-compatible 0x address. Leave blank to use your app wallet.</small></span>
        </label>
        {mode === "alt" && (
          <div className="mintx-field">
            <label htmlFor="mint-address" className="sr-only">Alternate mint address</label>
            <input id="mint-address" className="mintx-input" placeholder="0x..." value={alt} spellCheck={false} autoComplete="off"
              maxLength={42} onChange={e => { setAlt(e.target.value); setConfirmed(false); }} aria-invalid={altInvalid} data-testid="input-mint-address" />
            {altInvalid && <p className="mintx-err" data-testid="text-mint-address-error">Enter 0x followed by 40 hex characters.</p>}
          </div>
        )}
      </fieldset>

      <div className="mintx-resolved" data-testid="text-mint-resolved-address">
        <span>Will lock</span>
        <code>{resolved ?? "Invalid address"}</code>
      </div>

      <label className="mintx-confirm">
        <input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} disabled={!eligible || !resolved || submit.isPending} data-testid="checkbox-mint-confirm" />
        <span><ShieldAlert aria-hidden="true" /> I understand this is permanent. This address cannot be edited, replaced or removed.</span>
      </label>

      <button type="submit" className="mintx-btn mintx-btn-amber mintx-submit" disabled={!canSubmit} data-testid="button-mint-submit-wallet">
        {submit.isPending ? <><RefreshCw className="animate-spin" aria-hidden="true" /> Locking...</> : <><Lock aria-hidden="true" /> Lock mint wallet</>}
      </button>
      {error && <p className="mintx-err" role="alert" data-testid="status-mint-wallet-error">{error}</p>}
    </form>
  );
}

export default function MintChecklistPage() {
  usePageMetadata("Mint eligibility | MoFeet", "Complete five verified MoFeet tasks and lock a mint wallet to earn a GTD spot for the upcoming Monad NFT mint.");
  const state = useMintChecklist();
  const { user, session } = useUser();
  const queryClient = useQueryClient();
  const walletLower = user?.walletAddress.toLowerCase() ?? "";
  const verified = !!user && session.phase === "verified" && session.address?.toLowerCase() === walletLower;
  const key = [...getGetMintWalletQueryKey(), walletLower] as const;
  const wallet = useGetMintWallet({
    query: { queryKey: key, enabled: verified, staleTime: 0 },
    request: { credentials: "include" },
  });
  // Never show another account's wallet data.
  const walletData = wallet.data && wallet.data.appWalletAddress.toLowerCase() === walletLower ? wallet.data : undefined;

  async function recover() {
    const r = await wallet.refetch();
    return r.isSuccess && r.data && r.data.appWalletAddress.toLowerCase() === walletLower ? r.data : null;
  }
  function onSaved(saved: MintWallet) {
    queryClient.setQueryData(key, saved);
    void queryClient.invalidateQueries({ queryKey: key });
  }

  let body;
  if (state.kind === "guest" || !verified) {
    body = <Skeleton />;
  } else if (state.kind === "loading") {
    body = <Skeleton />;
  } else if (state.kind === "error") {
    body = <div className="mintx-panel" role="alert" data-testid="status-mint-error">
      <h2 className="mintx-h2">Checklist did not load.</h2>
      <p className="mintx-muted">No status is shown until it loads again.</p>
      <button className="mintx-btn mt-4" onClick={state.retry} disabled={state.retrying} data-testid="button-mint-retry">
        <RefreshCw className={state.retrying ? "animate-spin" : ""} aria-hidden="true" /> Retry
      </button>
    </div>;
  } else {
    const eligible = state.data.eligible;
    let walletSection;
    if (wallet.isError && !walletData?.walletAddress) {
      walletSection = <div className="mintx-panel" role="alert" data-testid="status-mint-wallet-load-error">
        <h2 className="mintx-h2">Mint wallet status unavailable.</h2>
        <p className="mintx-muted">We will not show the form until we know whether a wallet is already locked.</p>
        <button className="mintx-btn mt-4" onClick={() => void wallet.refetch()} disabled={wallet.isFetching} data-testid="button-mint-wallet-retry">
          <RefreshCw className={wallet.isFetching ? "animate-spin" : ""} aria-hidden="true" /> Retry
        </button>
      </div>;
    } else if (!walletData) {
      walletSection = <div className="mintx-panel mf-bone h-56" data-testid="status-mint-wallet-loading" aria-busy="true" />;
    } else if (walletData.walletAddress) {
      walletSection = <section className="mintx-panel mintx-locked" data-testid="card-mint-wallet-locked" aria-labelledby="mint-locked-title">
        <p className="mintx-kicker">Step 02 / mint wallet</p>
        <h2 id="mint-locked-title" className="mintx-h2"><Lock aria-hidden="true" /> Wallet locked.</h2>
        <code className="mintx-locked-addr" data-testid="text-mint-locked-address">{walletData.walletAddress}</code>
        <p className="mintx-muted">
          {eligible ? "Your GTD eligibility spot for the upcoming mint is held for this address." : "Your wallet is saved. Your current checklist is no longer complete, so the GTD card is paused until it is."}
          {walletData.submittedAt && <> Locked {new Date(walletData.submittedAt).toLocaleDateString()}.</>}
        </p>
        {state.data.reviewRequired && <p className="mintx-fine">Spots remain subject to the community review policy.</p>}
      </section>;
    } else {
      walletSection = <WalletForm key={walletLower} appWallet={walletData.appWalletAddress} eligible={eligible} onSaved={onSaved} onRecover={recover} />;
    }
    const showCard = eligible && !!walletData?.walletAddress && !!user?.username?.trim();
    body = <div className="space-y-6">
      <MintProgress data={state.data} />
      {walletSection}
      {showCard && <EligibleMintCard key={walletLower} username={user!.username!.trim()} avatarUrl={user!.avatarUrl}
        publicUrl={publicShareUrl(SITE_ORIGIN, user!.id)} />}
    </div>;
  }

  return <MintLayout progress={body} />;
}
