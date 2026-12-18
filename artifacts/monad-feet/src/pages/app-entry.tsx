import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { useAccount, useAccountEffect, useDisconnect } from "wagmi";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import { Wallet, PenLine, ShieldCheck, KeyRound, Fuel, AlertTriangle, Loader2 } from "lucide-react";
import { FootMark, PublicShell } from "@/components/public/PublicShell";
import { useUser } from "@/context/UserContext";
import { usePageMetadata } from "@/hooks/usePageMetadata";
import { APP_SEO } from "@/lib/seo";
import { onboardingPath, postLoginPath } from "@/lib/shareNavigation";
import { trackProductEvent } from "@/lib/analytics";

const STEPS = [
  { icon: Wallet, title: "Connect", text: "Choose a wallet on Monad. Connecting costs no gas." },
  { icon: PenLine, title: "Sign a message", text: "Prove you own the wallet. Signing is free and sends no transaction." },
  { icon: KeyRound, title: "Join or sign in", text: "Members go straight to the feed. New wallets finish a short signup." },
];

export default function AppEntry() {
  usePageMetadata(APP_SEO.title, APP_SEO.description, false);
  const [, setLocation] = useLocation();
  const { address, isConnected, status } = useAccount();
  const { disconnect } = useDisconnect();
  const { openConnectModal } = useConnectModal();
  const [copyStatus, setCopyStatus] = useState("");
  const [waitingLong, setWaitingLong] = useState(false);
  useAccountEffect({ onConnect: ({ isReconnected }) => {
    if (!isReconnected) trackProductEvent("wallet_connected");
  } });
  const { user, isLoading, profileError, session, signIn, retrySession, logout } = useUser();

  const verified = isConnected && session.phase === "verified"
    && session.address?.toLowerCase() === address?.toLowerCase();
  const target = verified && !isLoading && !profileError
    ? user ? "member" : "new" : null;

  useEffect(() => {
    if (!target) return;
    const returnTo = postLoginPath(window.location.search);
    setLocation(target === "member" ? returnTo ?? "/feed" : onboardingPath(returnTo), { replace: true });
  }, [target, setLocation]);

  const connecting = status === "connecting" || status === "reconnecting";
  const busy = connecting || (isConnected && (
    session.address?.toLowerCase() !== address?.toLowerCase()
    || session.phase === "checking" || session.phase === "signing" || (verified && isLoading)));
  useEffect(() => {
    setWaitingLong(false);
    if (!busy) return;
    const timer = setTimeout(() => setWaitingLong(true), 12_000);
    return () => clearTimeout(timer);
  }, [busy, status, session.phase]);
  const err = session.error || (profileError ? `Profile lookup failed: ${profileError}. Please retry.` : undefined);
  const short = address ? `${address.slice(0, 6)}...${address.slice(-4)}` : "";
  const returnPath = postLoginPath(window.location.search);
  const copyWalletLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopyStatus("Link copied. Paste it in your wallet’s browser or your regular browser.");
    } catch { setCopyStatus("Couldn’t copy the link. Use your browser’s Share or Copy link menu."); }
  };

  let body;
  if (busy || target) {
    const msg = target ? "Taking you in..." : session.phase === "signing" ? "Confirm the signature in your wallet." : connecting ? "Connecting to your wallet..." : "Checking your session...";
    body = (
      <div role="status" className="flex items-center gap-3 py-4" data-testid="status-app-loading">
        <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> <span>{msg}</span>
      </div>
    );
  } else if (!isConnected) {
    body = (
      <>
        <button type="button" className="mfp-btn mfp-violet" onClick={() => openConnectModal?.()} disabled={!openConnectModal} data-testid="button-app-connect">
          <Wallet className="h-4 w-4" /> Connect wallet
        </button>
        <p className="mfp-muted mt-3 text-sm">{openConnectModal ? "Choose an existing wallet. No transaction is sent to sign in." : "Preparing wallet connection options..."}</p>
      </>
    );
  } else {
    body = (
      <>
        <p className="mfp-muted text-sm" data-testid="text-app-address">Connected as <span className="mfp-mono">{short}</span></p>
        <div className="mt-5 flex flex-wrap gap-3">
          {verified ? (
            <button type="button" className="mfp-btn mfp-violet" onClick={retrySession} data-testid="button-app-retry">Retry</button>
          ) : (
            <>
              <button type="button" className="mfp-btn mfp-violet" onClick={() => void signIn()} data-testid="button-app-sign">
                <PenLine className="h-4 w-4" /> {session.phase === "error" ? "Retry sign in" : "Sign message to continue"}
              </button>
              {session.phase === "error" && <button type="button" className="mfp-btn" onClick={retrySession} data-testid="button-app-retry-session">Retry session check</button>}
            </>
          )}
          {verified && <button type="button" className="mfp-btn" onClick={logout} data-testid="button-app-logout">Log out</button>}
          <button type="button" className="mfp-btn" onClick={() => disconnect()} data-testid="button-app-disconnect">Disconnect wallet</button>
        </div>
      </>
    );
  }

  return (
    <PublicShell>
      <section className="relative isolate overflow-hidden">
        <div className="mfp-orb -left-24 top-0 h-80 w-80" style={{ background: "hsl(var(--mfp-violet) / .45)" }} aria-hidden />
        <div className="mfp-orb right-0 top-32 h-72 w-72" style={{ background: "hsl(var(--mfp-sun) / .45)" }} aria-hidden />
        <div className="relative mx-auto grid max-w-6xl gap-10 px-5 py-14 sm:px-8 sm:py-20 lg:grid-cols-[1.1fr_1fr]">
          <div>
            <p className="mfp-mono text-xs uppercase tracking-[0.25em] mfp-muted">Sign in or sign up</p>
            <h1 className="mfp-display mt-4 text-[clamp(3rem,9vw,6.5rem)]" data-testid="text-app-title">
              Step <span style={{ color: "hsl(var(--mfp-violet))" }}>in.</span>
            </h1>
            <p className="mfp-muted mt-6 max-w-md text-lg">
              Your wallet is your profile on Monad Mainnet. Connect it and sign a free message to sign in. New members then complete registration.
            </p>
            <Link href={returnPath ?? "/feed"} className="mt-4 inline-block text-sm font-semibold underline underline-offset-4">
              {returnPath ? "Back to browsing" : "Browse creators without signing in"}
            </Link>
            <ol className="mt-8 space-y-4">
              {STEPS.map((s, i) => (
                <li key={s.title} className="flex gap-4">
                  <span className="mfp-sun mfp-mono flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold">{i + 1}</span>
                  <div><p className="font-bold">{s.title}</p><p className="mfp-muted text-sm">{s.text}</p></div>
                </li>
              ))}
            </ol>
          </div>
          <div>
            {returnPath && <div className="mb-4 rounded-xl border border-white/15 p-4 text-sm">
              <p className="font-semibold">Opening from X or another in-app browser?</p>
              <p className="mfp-muted mt-1">If your wallet doesn’t open, use the app’s “Open in browser” menu, or copy this sign-in link and paste it into your wallet’s browser. The link keeps your place and won’t send a transaction.</p>
              <button type="button" className="mt-2 underline underline-offset-4" onClick={() => void copyWalletLink()}>Copy link for wallet or browser</button>
              {copyStatus && <p role="status" className="mfp-muted mt-1">{copyStatus}</p>}
            </div>}
            <div className="mfp-panel p-7 sm:p-9" data-testid="card-app-entry">
              <FootMark className="h-10 w-7" rotate={-12} />
              <h2 className="mt-4 text-2xl font-bold tracking-tight">
                {isConnected ? "Verify your wallet" : "Connect your wallet"}
              </h2>
              {err && <p role="alert" className="mt-4 flex gap-2 rounded-xl border p-3 text-sm" style={{ borderColor: "hsl(0 70% 50%)" }} data-testid="text-app-error"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{err}</p>}
              <div className="mt-5">{body}</div>
              {busy && waitingLong && <div className="mt-4 space-y-3 text-sm" data-testid="wallet-connection-help">
                <p role="status">Open and unlock your wallet. Approve or reject any pending connection request there before trying again.</p>
                <p className="mfp-muted">Using an in-app browser? Open this link in your wallet’s browser or your regular browser.</p>
                <div className="flex flex-wrap gap-3">
                  <button type="button" className="mfp-btn" onClick={() => window.location.reload()} data-testid="button-wallet-reload">Reload connection</button>
                  <button type="button" className="mfp-btn" onClick={() => void copyWalletLink()}>Copy sign-in link</button>
                </div>
                {copyStatus && <p role="status">{copyStatus}</p>}
              </div>}
              {busy && isConnected && <button type="button" className="mfp-btn mt-3" onClick={() => disconnect()} data-testid="button-app-cancel">Disconnect and try another wallet</button>}
              {!isConnected && session.error && <button type="button" className="mfp-btn mt-3" onClick={retrySession}>Retry session check</button>}
            </div>
            <div className="mfp-panel mt-4 space-y-4 p-7 text-sm">
              <p className="flex gap-3"><Fuel className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /><span className="mfp-muted">Connecting and signing cost no gas. Registration and publishing are transactions and need MON for gas.</span></p>
              <p className="flex gap-3"><KeyRound className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /><span className="mfp-muted">CHOG Genesis holders can join without an invite after ownership verification. Otherwise you need an unused invite code. Request one from <a href="https://x.com/mofeetapp" target="_blank" rel="noopener noreferrer" className="font-semibold underline underline-offset-4">@mofeetapp on X</a>. MoFeet NFT minting is coming soon.</span></p>
              <p className="mfp-muted">The app is live on Monad Mainnet, chain ID 143. Use real MON for network gas and paid activities. No testnet faucet is needed. Every member can become a creator from day one and receive MON from subscribers.</p>
              <p className="flex gap-3"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /><span className="mfp-muted">Paid MON subscriptions are live; they are not a guarantee of earnings. The planned $MFEET token is targeted for Q4 2026 and is not currently traded. Points have no cash value.</span></p>
              <p className="mfp-muted">Want details first? Read the <Link href="/docs" className="font-semibold underline underline-offset-4">docs</Link> or <Link href="/" className="font-semibold underline underline-offset-4">go back home</Link>.</p>
            </div>
          </div>
        </div>
      </section>
    </PublicShell>
  );
}
