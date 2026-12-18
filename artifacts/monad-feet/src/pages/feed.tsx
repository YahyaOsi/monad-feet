import { useState, useRef, useCallback, useEffect } from "react";
import { createPortal } from "react-dom";
import { useLocation, useSearch } from "wouter";
import { useUser } from "@/context/UserContext";
import { useListPosts } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PostCard } from "@/components/post/PostCard";
import {
  Plus, ImageIcon, X, Loader2,
  Link2, CheckCircle2, ArrowUp, Crown, Lock
} from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { getListPostsQueryKey, getGetFeedSummaryQueryKey, getGetMintChecklistQueryKey } from "@workspace/api-client-react";
import { useContractActions } from "@/lib/useContractActions";
import { useActivityFeed } from "@/hooks/usePresence";
import { usePageMetadata } from "@/hooks/usePageMetadata";
import type { Post } from "@workspace/api-client-react";
import { publicationStageLabel, usePostPublication } from "@/hooks/usePostPublication";
import { uploadPostImage } from "@/lib/postImageUpload";
import { PublicationRecovery } from "@/components/post/PublicationRecovery";
import { SavedPublications } from "@/components/post/SavedPublications";
import { FeaturedCreators } from "@/components/post/FeaturedCreators";
import { MintStatusCard } from "@/components/mint/MintStatusCard";
import { readShareIntent, withoutShareIntent, type ShareIntent } from "@/lib/shareNavigation";
import { FeedSkeleton } from "@/components/LoadingStates";

type PostStep = "idle" | "uploading" | "saving" | "signing" | "done" | "error";
type FeedView = "exclusive" | "latest" | "subscribed";

export default function Feed({ promptLogin }: { promptLogin: (intent?: ShareIntent) => void }) {
  usePageMetadata("Discover creators and exclusive drops | MoFeet",
    "Browse MoFeet creator profiles, public posts, and previews of subscribers-only drops.");
  const { user } = useUser();
  const [location, navigate] = useLocation();
  const search = useSearch();
  const queryClient = useQueryClient();
  const requestedView = new URLSearchParams(search).get("view");
  const view: FeedView = requestedView === "exclusive" || requestedView === "subscribed" ? requestedView : "latest";
  const [pagination, setPagination] = useState<{ view: FeedView; cursors: number[] }>({ view, cursors: [] });
  const cursors = pagination.view === view ? pagination.cursors : [];
  const feedParams = { ...(view !== "latest" ? { view } : {}), ...(cursors.length ? { cursor: cursors.at(-1) } : {}) };
  const viewerScope = user ? `${user.id}:${user.walletAddress.toLowerCase()}` : "guest";
  const { data: feedPage, isLoading: feedLoading, isError: feedError, refetch } = useListPosts(feedParams, {
    query: { queryKey: [...getListPostsQueryKey(feedParams), viewerScope], enabled: view !== "subscribed" || !!user,
      refetchInterval: user ? 15_000 : false },
    request: { credentials: user ? "include" : "omit" },
  });
  const { contractDeployed } = useContractActions();
  const publication = usePostPublication();
  const postingLock = useRef(false);

  const [isComposeOpen, setIsComposeOpen] = useState(false);
  const [content, setContent] = useState("");
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [postStep, setPostStep] = useState<PostStep>("idle");
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [recoveryHash, setRecoveryHash] = useState("");
  const [isExclusive, setIsExclusive] = useState(false);
  const [teaserText, setTeaserText] = useState("");
  const [teaserFile, setTeaserFile] = useState<File | null>(null);
  const [top, setTop] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const feedTopRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (user && readShareIntent(location, search)?.intent === "compose") {
      setIsExclusive(new URLSearchParams(search).get("visibility") === "exclusive");
      setIsComposeOpen(true);
      navigate(withoutShareIntent(location, search), { replace: true });
    }
  }, [user, location, search, navigate]);

  // Activity feed hook, live like updates, pending new posts, anchor updates
  const { pendingCount, flushPending, likeUpdates, anchorUpdates } = useActivityFeed(user?.id);

  const handleFlushPending = useCallback(() => {
    // Re-fetch the viewer-specific server projection; websocket payloads cannot
    // establish authorization to display a paid post's content or image.
    flushPending();
    queryClient.invalidateQueries({ queryKey: getListPostsQueryKey() });
    feedTopRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [flushPending, queryClient]);

  const serverPosts = feedPage?.posts ?? [];
  // Apply live like-count and anchor overrides
  const enrichedPosts: Post[] = serverPosts.map((p) => ({
    ...p,
    likeCount: likeUpdates.has(p.id) ? (likeUpdates.get(p.id) ?? p.likeCount) : p.likeCount,
    onChainTxHash: anchorUpdates.has(p.id) ? (anchorUpdates.get(p.id) ?? p.onChainTxHash) : p.onChainTxHash,
  }));
  const visiblePosts = view === "latest" && top ? [...enrichedPosts].sort((a, b) =>
    (b.likeCount ?? 0) - (a.likeCount ?? 0) || Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id - a.id) : enrichedPosts;

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) { setUploadError("Please select an image file."); return; }
    setUploadError(null);
    setImageFile(file);
    const reader = new FileReader();
    reader.onload = () => setImagePreview(reader.result as string);
    reader.readAsDataURL(file);
  };

  const clearImage = () => {
    setImageFile(null);
    setImagePreview(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleCreatePost = async () => {
    if ((!imageFile && !content.trim() && !publication.draft) || !user || postingLock.current) return;
    postingLock.current = true;
    setUploadError(null);
    try {
      if (publication.draft) {
        setPostStep("signing");
        await publication.publish(undefined, recoveryHash);
      } else {
        if (imageFile || (isExclusive && teaserFile)) setPostStep("uploading");
        const [imageUrl, teaserImageUrl] = await Promise.all([
          imageFile ? uploadPostImage(imageFile, user.walletAddress) : "",
          isExclusive && teaserFile ? uploadPostImage(teaserFile, user.walletAddress) : undefined,
        ]);
        setPostStep("signing");
        await publication.publish({ content: content.trim(), imageUrl, isPaid: isExclusive,
          teaserText: isExclusive ? teaserText.trim() : undefined, teaserImageUrl });
      }

      setPostStep("done");
      setIsComposeOpen(false);
      setContent("");
      setTeaserText("");
      setTeaserFile(null);
      setIsExclusive(false);
      setRecoveryHash("");
      clearImage();
      queryClient.invalidateQueries({ queryKey: getListPostsQueryKey() });
      queryClient.invalidateQueries({ queryKey: getGetFeedSummaryQueryKey() });
      queryClient.invalidateQueries({ queryKey: getGetMintChecklistQueryKey() });
      setTimeout(() => setPostStep("idle"), 3000);
    } catch (e) {
      setUploadError(e instanceof Error ? e.message : "Failed to post. Please try again.");
      setPostStep("error");
    } finally { postingLock.current = false; }
  };

  const handleOpenChange = (open: boolean) => {
    setIsComposeOpen(open);
    if (!open && !postingLock.current && !publication.busy) {
      clearImage(); setContent(""); setUploadError(null); setRecoveryHash(""); setPostStep("idle"); setIsExclusive(false);
      setTeaserText(""); setTeaserFile(null);
    }
  };

  const isPosting = publication.busy || postStep === "uploading" || postStep === "saving" || postStep === "signing";
  const displayedExclusive = publication.draft?.isPaid ?? isExclusive;

  const postButtonLabel = () => {
    if (postStep === "uploading") return "Uploading image...";
    if (postStep === "saving") return "Saving post...";
    if (postStep === "signing" || publication.busy) return publicationStageLabel[publication.stage];
    return publication.draft && (publication.draft.hash || !["prepared", "reverted"].includes(publication.draft.submissionState ?? ""))
      ? "Check transaction" : "Publish on Monad";
  };

  return (
    <div className="space-y-6 pb-20">
      <div ref={feedTopRef} className="flex items-center justify-between">
        <h1 className="text-3xl font-bold tracking-tight">Discover</h1>
        <div className="flex items-center gap-2">
          {!user && <Button variant="outline" size="sm" onClick={() => promptLogin("compose")} aria-label="Create a post">
            <Plus className="mr-1 h-4 w-4" /> Create
          </Button>}
          {postStep === "done" && (
            <div className="flex items-center gap-1.5 text-xs text-green-600 font-medium">
              <CheckCircle2 className="h-3.5 w-3.5" /> Posted{contractDeployed ? " & anchored on Monad" : ""}
            </div>
          )}
        </div>
      </div>

      {user && publication.draft && <Card><CardContent className="p-4 space-y-2">
        <p className="text-sm">You have a pending publication. Resume it using its original transaction.</p>
        <Button size="sm" onClick={() => setIsComposeOpen(true)}>Resume pending post</Button>
      </CardContent></Card>}

      {user && <MintStatusCard />}

      <div className="flex flex-wrap items-center gap-2 border-b border-border pb-2" aria-label="Discovery views">
        {([["exclusive", "Exclusive Drops"], ["latest", "Latest"], ["subscribed", "Subscribed"]] as const)
          .map(([id, label]) => <Button key={id} size="sm" aria-pressed={view === id}
            variant={view === id ? "default" : "ghost"}
            onClick={() => { setPagination({ view: id, cursors: [] }); navigate(id === "latest" ? "/feed" : `/feed?view=${id}`); }}>
            {label}
          </Button>)}
      </div>

      <SavedPublications />
      {view === "exclusive" && <FeaturedCreators />}
      {view === "subscribed" && <p className="text-sm text-muted-foreground">Posts from creators you actively subscribe to.</p>}
      {view === "latest" && <Button variant="outline" size="sm" aria-pressed={top} onClick={() => setTop(value => !value)}>
        {top ? "Top by recorded likes" : "Newest first"}
      </Button>}
      {view === "latest" && pendingCount > 0 && (
        <button
          onClick={handleFlushPending}
          className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-primary text-primary-foreground font-semibold text-sm shadow-lg hover:bg-primary/90 transition-all animate-in slide-in-from-top-2 duration-300"
        >
          <ArrowUp className="h-4 w-4" />
          {pendingCount} new {pendingCount === 1 ? "post" : "posts"}, tap to load
        </button>
      )}

      <div className="space-y-4">
        {view === "subscribed" && !user ? (
          <Card><CardContent className="space-y-3 p-6">
            <p>Sign in to see posts from your subscriptions.</p>
            <Button onClick={() => promptLogin()} size="sm">Sign in</Button>
          </CardContent></Card>
        ) : feedLoading ? (
          <FeedSkeleton onRetry={() => void refetch()} />
        ) : feedError ? (
          <p role="alert" className="text-sm">Posts couldn’t be loaded. <button className="underline" onClick={() => void refetch()}>Retry</button></p>
        ) : enrichedPosts.length === 0 ? (
          <div className="text-center py-16 text-muted-foreground">
            <ImageIcon className="h-12 w-12 mx-auto mb-3 opacity-30" />
            <p className="font-medium">{view === "subscribed" ? "No posts from active subscriptions yet." :
              view === "exclusive" ? "No exclusive drops yet." : "No posts yet."}</p>
            {view === "subscribed" && <Button variant="link" onClick={() => navigate("/feed")}>Explore exclusive drops</Button>}
          </div>
        ) : (
          visiblePosts.map((post) => <PostCard key={post.id} post={post} />)
        )}
        {(cursors.length > 0 || feedPage?.nextCursor) && <div className="flex gap-2 justify-center">
          {cursors.length > 0 && <Button variant="outline" onClick={() => setPagination({ view, cursors: cursors.slice(0, -1) })}>Newer posts</Button>}
          {feedPage?.nextCursor && <Button variant="outline" onClick={() => {
            setPagination({ view, cursors: [...cursors, feedPage.nextCursor!] });
            feedTopRef.current?.scrollIntoView();
          }}>Older posts</Button>}
        </div>}
      </div>

      {/* Compose dialog */}
      <Dialog open={isComposeOpen} onOpenChange={handleOpenChange}>
        {user && createPortal(<div className="fixed z-40 right-4 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] md:bottom-8 md:right-8">
          <Button
            size="icon"
             className="h-14 w-14 rounded-full shadow-lg shadow-primary/30 hover:scale-105 active:scale-95 transition-transform"
             aria-label="Create a post"
             title="Create a post"
             onClick={() => setIsComposeOpen(true)}
          >
            <Plus className="h-6 w-6" />
          </Button>
        </div>, document.body)}
        <DialogContent className="w-[calc(100%-2rem)] min-w-0 sm:max-w-lg max-h-[90dvh] overflow-y-auto [overflow-wrap:anywhere]">
          <DialogHeader>
            <DialogTitle>Create a Post</DialogTitle>
          </DialogHeader>
          <div className="min-w-0 space-y-4 pt-2">
            <PublicationRecovery draft={publication.draft} busy={isPosting}
              onDelete={async () => { await publication.deleteDraft(); setUploadError(null); setRecoveryHash(""); setPostStep("idle"); }}
              onStartNew={async () => { await publication.startNewPost(); setUploadError(null); setRecoveryHash(""); setPostStep("idle"); }}
              onError={setUploadError} transactionHash={recoveryHash} onTransactionHashChange={setRecoveryHash} />
            <div>
              {(publication.draft?.imageUrl || imagePreview) ? (
                <div className="relative rounded-xl overflow-hidden bg-muted aspect-video">
                  <img src={publication.draft?.imageUrl || imagePreview!} alt="Preview" className="w-full h-full object-cover" />
                  {!publication.draft && <button
                    onClick={clearImage}
                    className="absolute top-2 right-2 bg-black/60 text-white rounded-full p-1 hover:bg-black/80 transition-colors"
                  >
                    <X className="h-4 w-4" />
                  </button>}
                </div>
              ) : (
                <button
                  type="button"
                  disabled={isPosting || !!publication.draft}
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full rounded-xl border-2 border-dashed border-border hover:border-primary/50 bg-muted/30 hover:bg-primary/5 transition-colors aspect-video flex flex-col items-center justify-center gap-3 cursor-pointer"
                >
                  <div className="p-3 bg-primary/10 rounded-full">
                    <ImageIcon className="h-7 w-7 text-primary" />
                  </div>
                  <div className="text-center">
                    <p className="font-semibold text-sm">Add an image</p>
                     <p className="text-xs text-muted-foreground mt-0.5">Optional if you write a text post.</p>
                  </div>
                </button>
              )}
              <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={handleFileSelect} disabled={isPosting || !!publication.draft} />
            </div>

            <Textarea
              aria-label="Post text"
              placeholder="Write your post or add a caption"
              maxLength={10000}
              value={publication.draft?.content ?? content}
              disabled={isPosting || !!publication.draft}
              onChange={(e) => setContent(e.target.value)}
              className="min-h-[80px] resize-none"
            />

            {/* Exclusive post toggle */}
            <button
              type="button"
              disabled={isPosting || !!publication.draft}
              onClick={() => setIsExclusive((v) => !v)}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg border-2 transition-all text-sm font-medium ${
                displayedExclusive
                  ? "border-amber-400 bg-amber-50 text-amber-800"
                  : "border-border bg-muted/30 text-muted-foreground hover:border-primary/30 hover:bg-muted/50"
              }`}
            >
              <div className={`p-1.5 rounded-lg ${displayedExclusive ? "bg-amber-200 text-amber-700" : "bg-muted text-muted-foreground"}`}>
                {displayedExclusive ? <Lock className="h-4 w-4" /> : <Crown className="h-4 w-4" />}
              </div>
              <div className="flex-1 text-left">
                <p className="font-semibold leading-tight">{displayedExclusive ? "Exclusive post" : "Make exclusive"}</p>
                <p className="text-xs font-normal mt-0.5 opacity-75">
                  {displayedExclusive
                    ? "Only verified subscribers can see this post; others see a locked preview"
                    : "Anyone can see a public post. Turn on to restrict the full post to subscribers."}
                </p>
              </div>
              <div className={`h-5 w-9 rounded-full transition-all flex-shrink-0 ${displayedExclusive ? "bg-amber-500" : "bg-muted-foreground/30"}`}>
                <div className={`h-5 w-5 rounded-full bg-white shadow transition-transform ${displayedExclusive ? "translate-x-4" : "translate-x-0"}`} />
              </div>
            </button>
            {displayedExclusive && !publication.draft && <fieldset disabled={isPosting} className="space-y-2 rounded-xl border p-3">
              <legend className="px-1 text-sm font-semibold">Public teaser (optional)</legend>
              <p className="text-xs text-muted-foreground">Anyone can see these separately supplied fields, including in link previews. Leave them blank for a locked placeholder.</p>
              <Textarea aria-label="Public teaser text" placeholder="What can subscribers look forward to?" maxLength={280}
                value={teaserText} onChange={e => setTeaserText(e.target.value)} />
              <label className="block space-y-1 text-sm">Separate public image
                <input className="block max-w-full text-xs" type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/avif"
                  onChange={e => setTeaserFile(e.target.files?.[0] ?? null)} />
              </label>
            </fieldset>}

            {contractDeployed && (
              <div className="flex items-center gap-2 text-xs text-muted-foreground bg-muted/50 rounded-lg px-3 py-2">
                <Link2 className="h-3.5 w-3.5 text-primary flex-shrink-0" />
                Approving the wallet transaction records your authorship, post ID and content commitment on Monad Mainnet. Network gas is required. The app stores images and captions separately from the blockchain. Rejection or failure leaves the draft unpublished. A published post cannot be deleted by anyone.
              </div>
            )}

            {postStep === "signing" && (
              <div className="flex items-center gap-2 text-xs text-violet-700 bg-violet-50 rounded-lg px-3 py-2">
                <Loader2 className="h-3.5 w-3.5 animate-spin flex-shrink-0" />
                {publication.stage === "wallet"
                  ? "Open your connected wallet and check for the approval request. Closing this window won’t cancel it."
                  : "You can close this window and resume later. If a transaction was sent, recovery won’t request another signature."}
              </div>
            )}

            {uploadError && <p role="alert" data-testid="status-post-error" className="min-w-0 break-words text-sm text-destructive">{uploadError}</p>}

            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => handleOpenChange(false)}>{isPosting ? "Close" : "Cancel"}</Button>
              <Button onClick={handleCreatePost} disabled={(!imageFile && !content.trim() && !publication.draft) || isPosting || !contractDeployed}>
                {isPosting
                  ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" />{postButtonLabel()}</>
                  : postButtonLabel()}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
