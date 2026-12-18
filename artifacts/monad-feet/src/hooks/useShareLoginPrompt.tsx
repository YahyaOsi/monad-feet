import { useLocation } from "wouter";
import { useUser } from "@/context/UserContext";
import { appLoginPath, shareReturnWithIntent, type ShareIntent } from "@/lib/shareNavigation";

/** Shared pages remain readable; interactions use the dedicated app entrance. */
export function useShareLoginPrompt() {
  const [location] = useLocation();
  const { user } = useUser();
  return {
    promptLogin: (intent?: ShareIntent, replyId?: number) => {
      if (!user) {
        // A fresh document releases any share-page modal/focus locks and stale
        // connector UI. Keep only the validated, same-site share destination.
        const base = import.meta.env.BASE_URL.replace(/\/$/, "");
        window.location.assign(`${base}${appLoginPath(shareReturnWithIntent(location, window.location.search, intent, replyId))}`);
      }
    },
    dialog: null,
  };
}
