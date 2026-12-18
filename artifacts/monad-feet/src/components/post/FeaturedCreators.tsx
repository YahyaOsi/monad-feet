import { Link } from "wouter";
import { useListFeaturedCreators } from "@workspace/api-client-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { publicProfilePath } from "../../../../../lib/db/src/publicProfilePath.ts";

export function FeaturedCreators() {
  const { data, isPending, isError, refetch } = useListFeaturedCreators({ request: { credentials: "omit" } });
  return <section aria-labelledby="featured-creators" className="space-y-3">
    <h2 id="featured-creators" className="text-lg font-semibold">Featured Creators</h2>
    {isPending ? <p role="status" className="text-sm text-muted-foreground">Loading creators…</p> :
      isError ? <button onClick={() => void refetch()} className="text-sm underline">Couldn’t load creators. Retry</button> :
      !data?.length ? <p className="text-sm text-muted-foreground">No creators with published exclusive drops yet.</p> :
      <div className="grid gap-2 sm:grid-cols-2">
        {data.map(creator => <Link key={creator.id} href={publicProfilePath(creator.id)}
          className="flex gap-3 rounded-xl border border-border p-3 hover:bg-muted/50">
          <Avatar><AvatarImage src={creator.avatarUrl ?? undefined} />
            <AvatarFallback>{(creator.name || creator.username || "MF").slice(0, 2).toUpperCase()}</AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{creator.name || creator.username || "MoFeet creator"}</p>
            {creator.username && <p className="truncate text-xs text-muted-foreground">@{creator.username}</p>}
            <p className="text-xs text-muted-foreground">{creator.activeSubscriberCount} active {creator.activeSubscriberCount === 1 ? "subscriber" : "subscribers"}</p>
            {creator.subscriptionDescription && <p className="line-clamp-2 break-words text-xs mt-1">{creator.subscriptionDescription}</p>}
          </div>
        </Link>)}
      </div>}
  </section>;
}
