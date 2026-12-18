import { useEffect } from "react";
import { getGetMintChecklistQueryKey, useGetMintChecklist, type MintChecklist } from "@workspace/api-client-react";
import { useUser } from "@/context/UserContext";
import { trackProductEvent } from "@/lib/analytics";

// One completion event per page session, no matter how many cards render.
let completionTracked = false;

export type MintChecklistState =
  | { kind: "guest" }
  | { kind: "loading" }
  | { kind: "error"; retry: () => void; retrying: boolean }
  | { kind: "ready"; data: MintChecklist };

/** Private checklist, only queried for a verified member session that matches the profile wallet. */
export function useMintChecklist(): MintChecklistState {
  const { user, session } = useUser();
  const wallet = user?.walletAddress.toLowerCase();
  const verified = !!wallet && session.phase === "verified" && session.address?.toLowerCase() === wallet;
  const query = useGetMintChecklist({
    query: {
      queryKey: [...getGetMintChecklistQueryKey(), wallet ?? "guest"],
      enabled: verified,
      refetchInterval: 15_000,
      refetchOnWindowFocus: "always",
      staleTime: 0,
    },
    request: { credentials: "include" },
  });
  const ok = verified && !query.isError && !!query.data;
  const eligible = ok && query.data!.eligible;

  useEffect(() => {
    if (!eligible || completionTracked) return;
    completionTracked = true;
    trackProductEvent("mint_checklist_completed");
    trackProductEvent("feature_engaged", { feature_name: "mint_checklist" });
  }, [eligible]);

  if (!verified) return { kind: "guest" };
  if (query.isError) return { kind: "error", retry: () => void query.refetch(), retrying: query.isFetching };
  if (!query.data) return { kind: "loading" };
  return { kind: "ready", data: query.data };
}
