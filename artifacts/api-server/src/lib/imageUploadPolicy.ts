export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const rasterImageTypes = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif"]);

export function isManagedImage(contentType: unknown, size: unknown): contentType is string {
  return typeof contentType === "string" && rasterImageTypes.has(contentType) &&
    typeof size === "number" && Number.isSafeInteger(size) && size > 0 && size <= MAX_IMAGE_BYTES;
}

export function imageHeaderMatches(contentType: string, bytes: Buffer): boolean {
  switch (contentType) {
    case "image/png":
      return bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    case "image/jpeg":
      return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    case "image/gif":
      return bytes.length >= 6 && ["GIF87a", "GIF89a"].includes(bytes.toString("ascii", 0, 6));
    case "image/webp":
      return bytes.length >= 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
    case "image/avif":
      return bytes.length >= 12 && bytes.toString("ascii", 4, 8) === "ftyp" &&
        ["avif", "avis"].includes(bytes.toString("ascii", 8, 12));
    default:
      return false;
  }
}

export function parseImageUpload(body: unknown): { name: string; size: number; contentType: string } | null {
  if (!body || typeof body !== "object") return null;
  const { name, size, contentType } = body as Record<string, unknown>;
  if (typeof name !== "string" || !name.trim() || name.length > 255 || /[\x00-\x1f\x7f]/.test(name) ||
      typeof size !== "number" || !isManagedImage(contentType, size)) return null;
  return { name, size, contentType };
}
