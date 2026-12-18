import { Lock } from "lucide-react";
import type { Post } from "@workspace/api-client-react";

export function ExclusiveTeaser({ post, children }: { post: Post; children: React.ReactNode }) {
  return <section className="overflow-hidden bg-muted/50" data-testid="status-locked-post">
    {post.teaserImageUrl && <img loading="lazy" src={post.teaserImageUrl} alt="Public teaser"
      className="w-full max-h-[360px] object-contain bg-muted" />}
    <div className="flex flex-col items-center justify-center gap-2 p-6 text-center">
      <Lock className="h-6 w-6 text-primary" aria-hidden />
      <p className="font-semibold">Exclusive content</p>
      {post.teaserText && <p className="max-w-lg whitespace-pre-wrap break-words text-sm">{post.teaserText}</p>}
      <p className="text-sm text-muted-foreground">Subscribe to unlock the full post.</p>
      {children}
    </div>
  </section>;
}
