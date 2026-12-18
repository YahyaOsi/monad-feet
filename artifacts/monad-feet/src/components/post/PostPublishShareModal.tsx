import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, CircleCheck, Copy, ExternalLink, Lock } from "lucide-react";
import { SiX } from "react-icons/si";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { useUser } from "@/context/UserContext";
import { POST_PUBLISHED_EVENT, postShareAssets, type PublishedSharePost } from "@/lib/postShare";
import "./postShareControls.css";
import { PostShareImage } from "./PostShareImage.tsx";

type CopyKey = "text";

async function writeClipboard(value: string) {
  if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
  await navigator.clipboard.writeText(value);
}

export function PostPublishShareModal() {
  const { user } = useUser();
  const { toast } = useToast();
  const userId = user?.id ?? null;
  const userIdRef = useRef<number | null>(userId);
  userIdRef.current = userId;

  const [queue, setQueue] = useState<PublishedSharePost[]>([]);
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState<CopyKey | null>(null);
  const [copyFailed, setCopyFailed] = useState(false);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const copiedTimer = useRef<number | undefined>(undefined);
  const seen = useRef(new Set<number>());

  // Clear on logout or account switch.
  useEffect(() => { setQueue([]); setOpen(false); seen.current.clear(); }, [userId]);

  useEffect(() => {
    const onPublished = (event: Event) => {
      const detail = (event as CustomEvent<PublishedSharePost>).detail;
      if (!detail?.publicationConfirmed || userIdRef.current == null || detail.authorId !== userIdRef.current ||
        seen.current.has(detail.id)) return;
      seen.current.add(detail.id);
      setQueue(q => (q.some(p => p.id === detail.id) ? q : [...q, detail]));
      setOpen(true);
    };
    window.addEventListener(POST_PUBLISHED_EVENT, onPublished);
    return () => window.removeEventListener(POST_PUBLISHED_EVENT, onPublished);
  }, []);

  const post = queue[0];
  const assets = useMemo(() => (post ? postShareAssets(post) : null), [post]);

  useEffect(() => {
    setCopied(null); setCopyFailed(false);
  }, [post?.id]);

  useEffect(() => () => window.clearTimeout(copiedTimer.current), []);

  const dismiss = useCallback(() => {
    if (queue.length > 1) setQueue(q => q.slice(1));
    else { setOpen(false); setQueue([]); }
  }, [queue.length]);

  const copy = async (key: CopyKey, value: string, label: string) => {
    try {
      await writeClipboard(value);
      setCopied(key);
      setCopyFailed(false);
      window.clearTimeout(copiedTimer.current);
      copiedTimer.current = window.setTimeout(() => setCopied(null), 2000);
      toast({ title: `${label} copied` });
    } catch {
      setCopyFailed(true);
      requestAnimationFrame(() => { textRef.current?.focus(); textRef.current?.select(); });
      toast({ title: "Copy failed", description: "Your browser blocked the clipboard. The text is selected below, copy it manually.", variant: "destructive" });
    }
  };

  if (!post || !assets || post.authorId !== userId) return null;
  const remaining = queue.length - 1;

  return (
    <Dialog open={open} onOpenChange={o => { if (!o) dismiss(); }}>
      <DialogContent data-testid="modal-post-share" className="post-share-dialog max-h-[92dvh] w-[calc(100vw-1.5rem)] max-w-xl overflow-y-auto gap-0 p-0 sm:rounded-2xl">
        <div className="relative overflow-hidden border-b bg-gradient-to-br from-primary/15 via-background to-accent/60 px-6 pb-5 pt-6">
          <div aria-hidden className="pointer-events-none absolute -right-10 -top-12 h-40 w-40 rounded-full bg-primary/20 blur-3xl" />
          <DialogHeader className="relative space-y-2 text-left">
            <div className="mf-rise flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-primary">
              <CircleCheck className="h-4 w-4" aria-hidden /> <span data-testid="status-post-published">Published</span>
              {post.isPaid && <span className="ml-1 inline-flex items-center gap-1 rounded-full bg-accent px-2 py-0.5 text-[10px] text-accent-foreground"><Lock className="h-3 w-3" aria-hidden />Exclusive</span>}
            </div>
            <DialogTitle className="mf-rise text-2xl font-bold tracking-tight" style={{ animationDelay: "60ms" }}>Your post is live. Share to X.</DialogTitle>
            <DialogDescription className="mf-rise" style={{ animationDelay: "120ms" }}>
              {post.isPaid ? "Only your public teaser is shared. Exclusive content stays locked for subscribers." : "Share it with your followers while it is fresh."}
              {remaining > 0 && <span className="ml-1 font-medium text-foreground">{remaining} more published post{remaining > 1 ? "s" : ""} waiting.</span>}
            </DialogDescription>
          </DialogHeader>
        </div>

        <div className="space-y-5 px-6 py-5">
          <PostShareImage key={`${userId}:${post.id}`} post={post} />
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label htmlFor="share-text" className="text-sm font-semibold">Post copy</label>
              <Button className="post-share-control" size="sm" variant="ghost" data-testid="button-copy-share-text" onClick={() => copy("text", assets.copy, "Post copy")}>
                {copied === "text" ? <Check className="mr-1.5 h-4 w-4" /> : <Copy className="mr-1.5 h-4 w-4" />}{copied === "text" ? "Copied" : "Copy text"}
              </Button>
            </div>
            <Textarea id="share-text" ref={textRef} readOnly value={assets.copy} rows={4} data-testid="input-share-text"
              onFocus={e => e.currentTarget.select()} className="resize-none font-mono text-xs leading-relaxed" aria-describedby={copyFailed ? "share-copy-fallback" : undefined} />
            {copyFailed && <p id="share-copy-fallback" role="alert" className="text-xs text-destructive">Clipboard access was blocked. Touch and hold the selected text to copy it, or press Ctrl+C / Cmd+C.</p>}
          </div>
        </div>

        <DialogFooter className="gap-2 border-t bg-muted/40 px-6 py-4 sm:justify-between">
          <Button className="post-share-control" variant="ghost" data-testid="button-dismiss-share" onClick={dismiss}>{remaining > 0 ? "Next post" : "Not now"}</Button>
          <Button asChild data-testid="link-share-x" className="post-share-control post-share-x">
            <a href={assets.intentUrl} target="_blank" rel="noopener noreferrer">
              <SiX className="mr-2 h-3.5 w-3.5" aria-hidden />Open in X<ExternalLink className="ml-2 h-3.5 w-3.5 opacity-70" aria-hidden />
              <span className="sr-only">(opens in a new tab, nothing posts until you confirm on X)</span>
            </a>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
