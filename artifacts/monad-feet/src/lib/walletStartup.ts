import { createConnector, type CreateConnectorFn } from "wagmi";
import { injected } from "wagmi/connectors";
import type { Wallet } from "@rainbow-me/rainbowkit";
import type { EIP1193Provider } from "viem";
import { responsiveProvider, deadline } from "./walletRequests";
import { findNativeWallet, type NativeWalletId } from "./nativeWallets";
import { reportConnectionFailure } from "./walletConnectionFeedback";

/** Use the selected wallet, not window.ethereum's current default extension.
 * Keep disconnect persistence while using one eth_requestAccounts prompt
 * instead of a permissions prompt followed by a second accounts request. */
export function preferNativeWallet(wallet: Wallet): Wallet {
  const id: NativeWalletId | undefined = wallet.id === "metaMask" ? "io.metamask"
    : wallet.id === "rabby" ? "io.rabby" : wallet.id === "okx" ? "com.okex.wallet" : undefined;
  if (!id || !findNativeWallet(id)) return wallet;
  const providers = new WeakMap<EIP1193Provider, EIP1193Provider>();
  const provider = () => {
    const native = findNativeWallet(id);
    if (!native) return;
    if (!providers.has(native)) providers.set(native, responsiveProvider(native));
    return providers.get(native)!;
  };
  return {
    ...wallet, id, installed: true,
    // A detected native wallet must never start a competing QR/deep-link path.
    mobile: undefined, qrCode: undefined,
    createConnector: details => createConnector(config => {
      const native = injected({ shimDisconnect: false, target: { id, name: wallet.name, provider } })(config);
      let connecting = false;
      return {
        ...native, ...details, id,
        async isAuthorized() {
          try {
            if (await config.storage?.getItem(`${id}.disconnected`)) return false;
            // One bounded, non-interactive account read. The injected
            // connector's built-in retries can otherwise multiply a stalled
            // mobile-provider read across the whole startup reconnect loop.
            return (await native.getAccounts()).length > 0;
          } catch { return false; }
        },
        async connect<withCapabilities extends boolean = false>(parameters?: Parameters<typeof native.connect<withCapabilities>>[0]) {
          if (connecting) throw Object.assign(new Error("A connection request is already open. Check your wallet before retrying."), { code: -32002 });
          connecting = true;
          return native.connect<withCapabilities>(parameters).then(async result => {
            if (!result.accounts.length) throw new Error("No account was approved. Open your wallet and try again.");
            await config.storage?.removeItem(`${id}.disconnected`);
            return result;
          }).catch(error => {
            if (!parameters?.isReconnecting) reportConnectionFailure(error, wallet.name);
            throw error;
          }).finally(() => { connecting = false; });
        },
        async disconnect() {
          await config.storage?.setItem(`${id}.disconnected`, true);
          await native.disconnect();
        },
      };
    }),
  };
}

/** Keep MetaMask branding and its persisted connector ID, but use the actual
 * injected provider inside MetaMask instead of starting its remote/mobile SDK. */
export function preferNativeMetaMask(wallet: Wallet, provider?: EIP1193Provider): Wallet {
  if (wallet.id !== "metaMask" || wallet.installed !== true || !provider) return wallet;
  return {
    ...wallet,
    createConnector: details => createConnector(config => ({
      ...injected({ target: { id: "io.metamask", name: "MetaMask", provider: () => provider } })(config),
      ...details,
    })),
  };
}

/** Keep saved EIP-6963 identities when using the official injected connectors
 * without auto-listing every other installed wallet in the main picker. */
export function preserveInjectedIdentity(wallet: Wallet): Wallet {
  const id = wallet.id === "rabby" ? "io.rabby"
    : wallet.id === "okx" ? "com.okex.wallet" : undefined;
  if (!id || wallet.installed !== true) return wallet;
  return {
    ...wallet,
    // RainbowKit flattens rkDetails.id over the connector id when selecting a
    // wallet, so the picker metadata and injected target must agree as well.
    id,
    createConnector: details => createConnector(config => {
      const connector = wallet.createConnector(details)(config);
      return connector.type === "injected" ? { ...connector, id } : connector;
    }),
  };
}

function storedConnector(snapshot: unknown, id: string): boolean {
  if (!snapshot || typeof snapshot !== "object" || !("state" in snapshot)) return false;
  const state = snapshot.state;
  if (!state || typeof state !== "object" || !("connections" in state)) return false;
  const connections = state.connections;
  return connections instanceof Map && [...connections.values()].some(connection =>
    connection?.connector?.id === id);
}

/** Wagmi probes getProvider on EVERY connector while reconnecting, even if it
 * was never used. In an injected wallet browser, only initialize remote SDKs
 * for a saved connection or an explicit connect. Keep the normal SDK methods,
 * event listeners and QR flow once activated; never alter permissions/signing. */
export function deferUnusedRemoteWallet(factory: CreateConnectorFn): CreateConnectorFn {
  return createConnector(config => {
    const original = factory(config);
    if (!["walletConnect", "metaMask", "baseAccount", "coinbaseWallet"].includes(original.type)) return original;
    // RainbowKit passes its display identity into Wagmi when the user selects
    // a card. Restored storage may therefore contain that alias rather than
    // the underlying remote connector's ID. Accept both without renaming it.
    const pickerId = (original as { rkDetails?: { id?: string } }).rkDetails?.id;
    const restoreIds = [...new Set([original.id, pickerId].filter((id): id is string => !!id))];
    let activated = false;
    let setup: Promise<unknown> | undefined;
    async function mayRestore() {
      try {
        const recent = await config.storage?.getItem("recentConnectorId");
        if (recent && restoreIds.includes(recent)) return true;
        const snapshot = await config.storage?.getItem("store");
        return restoreIds.some(id => storedConnector(snapshot, id));
      } catch {
        // Private/blocked storage must not strand a previously connected user.
        // Fall back to the SDK's own session check, not an authenticated state.
        return true;
      }
    }
    async function activate() {
      activated = true;
      if (!setup) setup = Promise.resolve().then(() => original.setup?.()).catch(error => {
        setup = undefined;
        throw error;
      });
      await deadline(setup, 15_000, "Wallet connection services did not respond. Check your connection and try again.");
    }
    return {
      ...original,
      setup: async () => {},
      async getProvider(...args) {
        if (!activated && !await mayRestore() && !activated) return undefined;
        await activate();
        return deadline(original.getProvider(...args), 15_000, "Wallet connection services did not respond. Check your connection and try again.");
      },
      async isAuthorized() {
        if (!activated && !await mayRestore()) return false;
        try {
          await activate();
          return await deadline(original.isAuthorized(), 12_000, "Saved wallet session did not respond.");
        } catch {
          // Wagmi does not catch isAuthorized errors in its reconnect loop.
          // A failed session probe must not leave its global reconnect lock set.
          return false;
        }
      },
      async getChainId() {
        // RainbowKit explicitly preflights the selected wallet's chain before
        // connect(). Wagmi's cold reconnect probe only calls getProvider first.
        await activate();
        return deadline(original.getChainId(), 10_000, "Your wallet did not return its network. Unlock it and try again.");
      },
      async connect(parameters) {
        try {
          await activate();
          return await (parameters?.isReconnecting
            ? deadline(original.connect(parameters), 15_000, "Saved wallet reconnection did not respond.")
            : original.connect(parameters));
        } catch (error) {
          if (!parameters?.isReconnecting) reportConnectionFailure(error, original.name);
          throw error;
        }
      },
    };
  });
}
