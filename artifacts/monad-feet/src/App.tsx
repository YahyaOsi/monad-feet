import { Suspense, lazy, useEffect } from "react";
import { Switch, Route, Router as WouterRouter, Redirect, useLocation, useParams } from "wouter";
import { PostPublishShareModal } from "@/components/post/PostPublishShareModal";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Web3Provider } from "@/context/Web3Context";
import { ThemeProvider } from "@/context/ThemeContext";
import { useUser } from "@/context/UserContext";
import { useAccount } from "wagmi";
import { MonadLoading } from "@/components/MonadLoading";
import { RouteFallback } from "@/components/LoadingStates";
import { AppLayout } from "@/components/layout/AppLayout";
import { AnalyticsConsentBanner, AnalyticsPageTracker } from "@/components/AnalyticsPreferences";
import { useRouteMetadata } from "@/hooks/usePageMetadata";
import { isPublicShare, normalizeSeoPath } from "@/lib/seo";

import NotFound from "@/pages/not-found";
import Landing from "@/pages/landing";
import AppEntry from "@/pages/app-entry";
import Creators from "@/pages/creators";
import ChogAccess from "@/pages/chog-access";
import Docs from "@/pages/docs";
import Roadmap from "@/pages/roadmap";
const Onboarding = lazy(() => import("@/pages/onboarding"));
const Feed = lazy(() => import("@/pages/feed"));
const PrivateFeed = lazy(() => import("@/pages/private-feed"));
const Wallet = lazy(() => import("@/pages/wallet"));
const Leaderboard = lazy(() => import("@/pages/leaderboard"));
const Profile = lazy(() => import("@/pages/profile"));
const Settings = lazy(() => import("@/pages/settings"));
const Notifications = lazy(() => import("@/pages/notifications"));
const ChainPage = lazy(() => import("@/pages/chain"));
const Discover = lazy(() => import("@/pages/discover"));
const PostDetail = lazy(() => import("@/pages/post-detail"));
const Trending = lazy(() => import("@/pages/trending"));
const SearchPage = lazy(() => import("@/pages/search"));
const MessagesPage = lazy(() => import("@/pages/messages"));
const DailyGame = lazy(() => import("@/pages/daily"));
const MintChecklistPage = lazy(() => import("@/pages/mint"));
import { useShareLoginPrompt } from "@/hooks/useShareLoginPrompt";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      refetchOnWindowFocus: false,
    },
  },
});

function MemberSessionBoundary({ children }: { children: React.ReactNode }) {
  const { address, status } = useAccount();
  const { session, profileError } = useUser();
  if (status === "connecting" || status === "reconnecting" ||
    (status === "connected" && (session.address?.toLowerCase() !== address?.toLowerCase()
      || session.phase === "checking" || session.phase === "signing"))) {
    return <MonadLoading signing={session.phase === "signing"} />;
  }
  if (status !== "connected" || !address || session.phase !== "verified" || profileError) {
    return <Redirect to="/app" />;
  }
  return <>{children}</>;
}

function ProtectedRoute({
  component: Component,
  ...rest
}: {
  component: React.ComponentType<Record<string, unknown>>;
  [key: string]: unknown;
}) {
  const { user, isLoading } = useUser();
  if (isLoading)
    return (
      <RouteFallback />
    );
  if (!user) return <Redirect to="/app" />;
  return <Component {...rest} />;
}

function PublicPostRoute() {
  const params = useParams();
  const { user } = useUser();
  const loginPrompt = useShareLoginPrompt();
  return (
    <>
      <PostDetail
        key={`${params.postId ?? ""}:${user ? `${user.id}:${user.walletAddress.toLowerCase()}` : "guest"}`}
        promptLogin={loginPrompt.promptLogin}
      />
      {loginPrompt.dialog}
    </>
  );
}

function PublicProfileRoute() {
  const params = useParams();
  const { user } = useUser();
  const loginPrompt = useShareLoginPrompt();
  return (
    <>
      <Profile
        key={`${params.userId ?? ""}:${user ? `${user.id}:${user.walletAddress.toLowerCase()}` : "guest"}`}
        promptLogin={loginPrompt.promptLogin}
      />
      {loginPrompt.dialog}
    </>
  );
}

function PublicFeedRoute() {
  const { user } = useUser();
  const { promptLogin } = useShareLoginPrompt();
  return <Feed key={user ? `${user.id}:${user.walletAddress.toLowerCase()}` : "guest"} promptLogin={promptLogin} />;
}

function Router() {
  const [location] = useLocation();
  const routePath = location.split(/[?#]/, 1)[0];
  useRouteMetadata(location);
  useEffect(() => {
    if (typeof window !== "undefined" && !window.location.hash) {
      window.scrollTo({ top: 0, left: 0, behavior: "auto" });
    }
  }, [routePath]);
  const path = normalizeSeoPath(location);
  const publicShareRoute = isPublicShare(path) || /^\/(?:post|profile)\/[^/]+$/.test(path);
  const publicInformationRoute = ["/", "/app", "/docs", "/roadmap", "/creators", "/chog"].includes(path);
  const pages = (
    <Suspense fallback={<RouteFallback />}>
      <Switch>
        <Route path="/" component={Landing} />
        <Route path="/app" component={AppEntry} />
        <Route path="/creators" component={Creators} />
        <Route path="/chog" component={ChogAccess} />
        <Route path="/docs" component={Docs} />
        <Route path="/roadmap" component={Roadmap} />
        <Route path="/mint" component={() => <ProtectedRoute component={MintChecklistPage} />} />
        <Route path="/onboarding" component={Onboarding} />
        <Route path="/feed" component={PublicFeedRoute} />
        <Route path="/discover" component={() => <ProtectedRoute component={Discover} />} />
        <Route path="/trending" component={() => <ProtectedRoute component={Trending} />} />
        <Route path="/post/:postId" component={PublicPostRoute} />
        <Route path="/private" component={() => <ProtectedRoute component={PrivateFeed} />} />
        <Route path="/wallet" component={() => <ProtectedRoute component={Wallet} />} />
        <Route path="/daily" component={() => <ProtectedRoute component={DailyGame} />} />
        <Route path="/leaderboard" component={() => <ProtectedRoute component={Leaderboard} />} />
        <Route path="/profile/:userId" component={PublicProfileRoute} />
        <Route path="/settings" component={() => <ProtectedRoute component={Settings} />} />
        <Route path="/notifications" component={() => <ProtectedRoute component={Notifications} />} />
        <Route path="/chain" component={() => <ProtectedRoute component={ChainPage} />} />
        <Route path="/search" component={() => <ProtectedRoute component={SearchPage} />} />
        <Route path="/messages" component={() => <ProtectedRoute component={MessagesPage} />} />
        <Route path="/:creator/:postId" component={PublicPostRoute} />
        <Route component={NotFound} />
      </Switch>
    </Suspense>
  );
  const app = publicInformationRoute ? pages : <AppLayout>{pages}</AppLayout>;
  return publicShareRoute || publicInformationRoute
    ? app
    : <MemberSessionBoundary>{app}</MemberSessionBoundary>;
}

function App() {
  return (
    <ThemeProvider>
    <QueryClientProvider client={queryClient}>
      <Web3Provider queryClient={queryClient}>
          <TooltipProvider>
            <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
              <AnalyticsPageTracker />
              <Router />
              <PostPublishShareModal />
              <AnalyticsConsentBanner />
            </WouterRouter>
            <Toaster />
          </TooltipProvider>
      </Web3Provider>
    </QueryClientProvider>
    </ThemeProvider>
  );
}

export default App;
