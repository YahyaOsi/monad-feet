// Interactive fixture entry. Mounts the REAL PostPublishShareModal (real Dialog/Button,
// real postShare.ts). Only UserContext, use-toast and the share-card GET are substituted.
import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { PostPublishShareModal } from "@/components/post/PostPublishShareModal";
import { FixtureToaster } from "./mocks/use-toast";

function FixtureHarness() {
  // Child effects (the modal's mf-post-published listener) run before this parent effect,
  // so setting the flag means the listener is attached and events can be dispatched safely.
  useEffect(() => {
    (window as unknown as { __mfFixtureReady?: boolean }).__mfFixtureReady = true;
  }, []);
  return (
    <>
      <PostPublishShareModal />
      <FixtureToaster />
    </>
  );
}

createRoot(document.getElementById("root")!).render(<FixtureHarness />);
