/** Network deadlines are separate from wallet signature approval time. */
export async function sessionRequest<T>(url: string, init?: RequestInit, timeoutMs = 15_000): Promise<T> {
  const controller = new AbortController();
  let timedOut = false;
  const abort = () => controller.abort(init?.signal?.reason);
  if (init?.signal?.aborted) abort();
  else init?.signal?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
  try {
    const response = await fetch(url, {
      ...init, signal: controller.signal,
      credentials: "include",
      headers: { "Content-Type": "application/json", ...init?.headers },
    });
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      throw Object.assign(new Error(typeof body?.error === "string" ? body.error : `HTTP ${response.status}`),
        { status: response.status });
    }
    return response.status === 204 ? undefined as T : await response.json() as T;
  } catch (error) {
    if (timedOut && !init?.signal?.aborted) {
      throw new Error("The server took too long to respond. Check your connection and retry.");
    }
    throw error;
  } finally {
    clearTimeout(timer);
    init?.signal?.removeEventListener("abort", abort);
  }
}

export function rememberWallet(address?: string) {
  // Browser storage is optional; server verification is still mandatory.
  try {
    if (address) localStorage.setItem("mf_wallet_address", address);
    else localStorage.removeItem("mf_wallet_address");
  } catch { /* Restricted browser storage must not block wallet sign-in. */ }
}
