import { useEffect, useRef, useState } from "react";
import { Check, Copy, Download, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { PublishedSharePost } from "@/lib/postShare";
import { fontsReady } from "@/components/mint/mintShareCard";
import { copyPostShareImage, createPostShareImage } from "./postShareImage.ts";

type ImageState =
  | { kind: "loading" }
  | { kind: "ready"; blob: Blob; url: string }
  | { kind: "error" };

/** Remounted per member/post, so cached PNGs never cross account boundaries. */
export function PostShareImage({ post }: { post: PublishedSharePost }) {
  const [image, setImage] = useState<ImageState>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState(false);
  const imageVersion = useRef(0);
  useEffect(() => {
    imageVersion.current++;
    let cancelled = false;
    let url: string | undefined;
    setImage({ kind: "loading" });
    setNotice("");
    setCopied(false);
    void (async () => {
      try {
        await fontsReady();
        const blob = await createPostShareImage(post);
        if (cancelled) return;
        url = URL.createObjectURL(blob);
        setImage({ kind: "ready", blob, url });
      } catch {
        if (!cancelled) setImage({ kind: "error" });
      }
    })();
    return () => {
      imageVersion.current++;
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [post, attempt]);

  function copyImage() {
    if (image.kind !== "ready") return;
    const version = imageVersion.current;
    setCopied(false);
    copyPostShareImage(image.blob).then(() => {
      if (version !== imageVersion.current) return;
      setCopied(true);
      setNotice("Image copied. Paste it into your X post.");
    }, () => {
      if (version !== imageVersion.current) return;
      setNotice("Image copying was blocked or is unavailable. Use Download PNG and attach the image instead.");
    });
  }

  return (
    <div className="space-y-3">
      <figure className="overflow-hidden rounded-xl border bg-muted" aria-busy={image.kind === "loading"}>
        {image.kind === "ready" ? (
          <img src={image.url} width={1200} height={630} alt="Share image for your published post"
            onError={() => setImage({ kind: "error" })}
            data-testid="img-share-card" className="block h-auto w-full" />
        ) : (
          <div className="flex aspect-[1200/630] items-center justify-center p-4 text-center text-sm text-muted-foreground">
            {image.kind === "loading" ? <span role="status">Creating your image…</span> : (
              <div role="alert">
                <p>Could not create the image in this browser.</p>
                <Button className="post-share-control mt-2" variant="outline" onClick={() => setAttempt(n => n + 1)}>
                  <RefreshCw aria-hidden className="h-4 w-4" /> Try again
                </Button>
              </div>
            )}
          </div>
        )}
      </figure>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="group" aria-label="Save or copy your image">
        {image.kind === "ready" ? (
          <Button asChild className="post-share-control post-share-download" variant="outline">
            <a href={image.url} download={`mofeet-post-${post.id}.png`} data-testid="button-download-card"
              onClick={() => setNotice("Save the PNG, then attach it to your X post.")}>
              <Download aria-hidden className="h-4 w-4" /> Download PNG
            </a>
          </Button>
        ) : (
          <Button disabled className="post-share-control post-share-download" data-testid="button-download-card">
            <Download aria-hidden className="h-4 w-4" /> Download PNG
          </Button>
        )}
        <Button className="post-share-control" variant="outline" data-testid="button-copy-card-image"
          disabled={image.kind !== "ready"} onClick={copyImage}>
          {copied ? <Check aria-hidden className="h-4 w-4" /> : <Copy aria-hidden className="h-4 w-4" />}
          {copied ? "Image copied" : "Copy image"}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">Paste the copied image into X, or attach the downloaded PNG. X cannot attach it automatically.</p>
      <p className="text-xs" role="status" aria-live="polite" data-testid="text-post-image-notice">{notice}</p>
    </div>
  );
}
