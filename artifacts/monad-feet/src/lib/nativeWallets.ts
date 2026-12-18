import type { EIP1193Provider } from "viem";

export type NativeWalletId = "io.metamask" | "io.rabby" | "com.okex.wallet";
type Provider = EIP1193Provider & Record<string, unknown>;
type WalletWindow = { ethereum?: Provider; okxwallet?: Provider; rabby?: Provider };
const announced = new Map<NativeWalletId, EIP1193Provider>();
const supported = new Set(["io.metamask", "io.rabby", "com.okex.wallet"]);

const isProvider = (value: unknown): value is Provider =>
  !!value && typeof value === "object" && "request" in value && typeof value.request === "function";

// Listen without enabling Wagmi's automatic extra wallet cards. Requesting
// announcements is read-only and never asks a wallet to connect.
if (typeof window !== "undefined") {
  window.addEventListener("eip6963:announceProvider", event => {
    const detail = (event as CustomEvent).detail;
    if (supported.has(detail?.info?.rdns) && isProvider(detail?.provider)) {
      announced.set(detail.info.rdns, detail.provider);
    }
  });
  window.dispatchEvent(new Event("eip6963:requestProvider"));
}

export function findNativeWallet(
  id: NativeWalletId,
  scope: WalletWindow | undefined = typeof window === "undefined" ? undefined : window as unknown as WalletWindow,
  discovered: ReadonlyMap<NativeWalletId, EIP1193Provider> = announced,
): EIP1193Provider | undefined {
  // Never substitute the default provider for a different selected wallet.
  const announcement = discovered.get(id);
  if (announcement) return announcement;
  if (!scope) return;
  if (id === "com.okex.wallet" && isProvider(scope.okxwallet)) return scope.okxwallet;
  if (id === "io.rabby" && isProvider(scope.rabby)) return scope.rabby;
  const root = scope.ethereum;
  const providers = [...(Array.isArray(root?.providers) ? root.providers : []), root].filter(isProvider);
  return providers.find(provider => {
    if (id === "io.rabby") return provider.isRabby === true;
    if (id === "com.okex.wallet") return provider.isOkxWallet === true || provider.isOKExWallet === true;
    // Other wallets often advertise isMetaMask for compatibility.
    return provider.isMetaMask === true &&
      !["isRabby", "isOkxWallet", "isOKExWallet", "isCoinbaseWallet", "isBraveWallet",
        "isPhantom", "isTrust", "isTrustWallet", "isBackpack", "isRainbow", "isTokenPocket",
        "isBinance", "isExodus", "isZerion", "isFrame", "isSafePal", "isTally",
        "isAvalanche", "isBitKeep", "isMathWallet", "isOneInchIOSWallet", "isOneInchAndroidWallet",
        "isApexWallet", "isBifrost", "isBitski", "isBlockWallet", "isDawn", "isEnkrypt",
        "isFrontier", "isGamestop", "isHyperPay", "isImToken", "isKuCoinWallet", "isNestWallet",
        "isOpera", "isZilPay", "isPortal", "isxPortal", "isStatus", "isTalisman", "isTokenary",
        "isCTRL", "isZeal", "isCoin98", "isMEWwallet", "isSafeheron", "isWigwam", "__seif"]
        .some(flag => provider[flag] === true);
  });
}
