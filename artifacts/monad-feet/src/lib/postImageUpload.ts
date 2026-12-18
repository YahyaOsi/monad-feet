const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");
const uploaded = new WeakMap<File, { wallet: string; url: string }>();

// Reuse successful uploads when preparing the same post is interrupted.
export async function uploadPostImage(file: File, wallet: string): Promise<string> {
  const owner = wallet.toLowerCase();
  const saved = uploaded.get(file);
  if (saved?.wallet === owner) return saved.url;
  let response: Response;
  try {
    response = await fetch(`${BASE}/api/storage/uploads`, {
      method: "PUT",
      credentials: "same-origin",
      signal: AbortSignal.timeout(45_000),
      headers: { "Content-Type": file.type, "X-Upload-Name": encodeURIComponent(file.name), "x-wallet-address": owner },
      body: file,
    });
  } catch {
    throw new Error("The image upload was interrupted. Your caption and image are still in the composer. Tap Publish to retry the upload.");
  }
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.error ?? "Couldn’t upload the image. Retry from the composer.");
  if (typeof body?.objectPath !== "string" || !/^\/objects\/uploads\/[a-f0-9-]{36}$/.test(body.objectPath)) {
    throw new Error("The image upload didn’t return a valid result. Retry from the composer.");
  }
  const url = `${BASE}/api/storage${body.objectPath}`;
  uploaded.set(file, { wallet: owner, url });
  return url;
}
