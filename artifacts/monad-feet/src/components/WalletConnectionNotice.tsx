import { createPortal } from "react-dom";

export function WalletConnectionNotice({ message, dismiss }: { message: string; dismiss: () => void }) {
  if (typeof document === "undefined") return null;
  return createPortal(
    <div role="alert" data-testid="wallet-connection-error"
      className="fixed inset-x-4 bottom-4 mx-auto max-w-md rounded-xl border border-destructive/60 bg-background p-4 text-sm text-foreground shadow-xl"
      style={{ zIndex: 2147483647 }}>
      <p>{message}</p>
      <button type="button" className="mt-3 font-semibold underline underline-offset-4" onClick={dismiss}>Dismiss</button>
    </div>,
    document.body,
  );
}
