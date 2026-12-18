import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getGetPostQueryKey, getListPostsQueryKey, type Post } from "@workspace/api-client-react";

/** A previously entitled response does not keep its media visible past expiry. */
export function usePostLocked(post: Post | undefined, viewerId: number | undefined) {
  const queryClient = useQueryClient();
  const [, update] = useState(0);
  const deadline = Date.parse(post?.accessExpiresAt ?? "");
  const subscriber = !!post?.isPaid && viewerId !== undefined && viewerId !== post.authorId && post.isSubscribedToAuthor;
  useEffect(() => {
    if (!subscriber || !post || !Number.isFinite(deadline) || deadline <= Date.now()) return;
    let timer: number;
    const check = () => {
      const remaining = deadline - Date.now();
      if (remaining > 0) {
        timer = window.setTimeout(check, Math.min(remaining + 5, 2_000_000_000));
        return;
      }
      update(n => n + 1);
      void queryClient.invalidateQueries({ queryKey: getGetPostQueryKey(post.id) });
      void queryClient.invalidateQueries({ queryKey: getListPostsQueryKey() });
    };
    check();
    return () => clearTimeout(timer);
  }, [deadline, post?.id, subscriber, queryClient]);
  if (!post?.isPaid) return false;
  if (viewerId === post.authorId && post.isSubscribedToAuthor) return false;
  return !subscriber || !(deadline > Date.now());
}
