import { useEffect, useState, type ReactNode } from "react";
import { getDefaultConfig, RainbowKitProvider, darkTheme, lightTheme } from "@rainbow-me/rainbowkit";
import { metaMaskWallet, rabbyWallet, okxWallet, walletConnectWallet } from "@rainbow-me/rainbowkit/wallets";
import "@rainbow-me/rainbowkit/styles.css";
import { WagmiProvider, http } from "wagmi";
import { monad } from "wagmi/chains";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { SITE_ORIGIN } from "@/lib/seo";
import { deferUnusedRemoteWallet, preferNativeWallet } from "@/lib/walletStartup";
import { WALLET_CONNECTION_FAILURE } from "@/lib/walletConnectionFeedback";
import { WalletConnectionNotice } from "@/components/WalletConnectionNotice";
import { UserProvider } from "@/context/UserContext";

// Official Monad mainnet chain definition (143, MON, https://rpc.monad.xyz).
export const monadMainnet = monad;
const projectId = "0f8b4abd0914345866418eee18a790bb";
const config = getDefaultConfig({
  appName: "MoFeet",
  // WalletConnect verifies the actual browser origin, including preview and
  // the old host during the staged transition. Canonical SEO stays separate.
  appUrl: typeof window === "undefined" ? SITE_ORIGIN : window.location.origin,
  // Keep exactly these four choices in the main picker. Other wallets remain
  // available through WalletConnect's wallet explorer instead of extra cards.
  multiInjectedProviderDiscovery: false,
  wallets: [{
    groupName: "Wallets",
    wallets: [metaMaskWallet, rabbyWallet, okxWallet, walletConnectWallet]
      .map(factory => options => {
        const wallet = preferNativeWallet(factory(options));
        // Ordinary mobile browsers should not start every remote SDK either.
        // Explicit selections and saved sessions still activate normally.
        return { ...wallet, createConnector: details => deferUnusedRemoteWallet(wallet.createConnector(details)) };
      }),
  }],
  projectId,
  chains: [monadMainnet],
  transports: { [monadMainnet.id]: http("https://rpc.monad.xyz", { batch: { wait: 16, batchSize: 20 } }) },
  // Defer persisted-wallet hydration to Wagmi's mount effect. Eager hydration
  // can update RainbowKit's dialog while Hydrate is rendering after navigation.
  ssr: true,
});

export function Web3Provider({ children, queryClient }: { children: ReactNode; queryClient: QueryClient }) {
  const [modalVersion, setModalVersion] = useState(0);
  const [connectionError, setConnectionError] = useState("");
  const [isDark, setIsDark] = useState(() =>
    typeof document !== "undefined" && document.documentElement.classList.contains("dark")
  );

  useEffect(() => {
    const root = document.documentElement;
    const observer = new MutationObserver(() => setIsDark(root.classList.contains("dark")));
    observer.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const failure = (event: Event) => {
      const message = (event as CustomEvent<{ message?: unknown }>).detail?.message;
      if (typeof message !== "string") return;
      setConnectionError(message);
      // RainbowKit can clear a very fast rejection while mounting its
      // "Opening..." view. Reset only its UI, only while disconnected.
      // Do not remount Wagmi, clear storage or disturb a connected member.
      if (config.state.status === "disconnected") setModalVersion(version => version + 1);
    };
    window.addEventListener(WALLET_CONNECTION_FAILURE, failure);
    const unsubscribe = config.subscribe(state => state.status, status => {
      if (status === "connecting" || status === "connected") setConnectionError("");
    });
    return () => {
      window.removeEventListener(WALLET_CONNECTION_FAILURE, failure);
      unsubscribe();
    };
  }, []);

  return (
    <WagmiProvider config={config}>
      <QueryClientProvider client={queryClient}>
        <UserProvider>
          <RainbowKitProvider key={modalVersion} theme={isDark ? darkTheme() : lightTheme()}>
            {children}
            {connectionError && <WalletConnectionNotice message={connectionError} dismiss={() => setConnectionError("")} />}
          </RainbowKitProvider>
        </UserProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}