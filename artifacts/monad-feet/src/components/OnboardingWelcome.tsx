import { useRef, useState, type ChangeEvent } from "react";
import { Link } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { type User, getGetUserQueryKey, useUpdateMe } from "@workspace/api-client-react";
import { useUpload } from "@workspace/object-storage-web";
import { walletMeQueryKey } from "@/context/UserContext";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");
const avatarTypes = ["image/png", "image/jpeg", "image/webp", "image/gif", "image/avif"];

export function OnboardingWelcome({ user, continueTo }: { user: User; continueTo: string }) {
  const input = useRef<HTMLInputElement>(null);
  const saving = useRef(false);
  const [error, setError] = useState("");
  const [avatar, setAvatar] = useState(user.avatarUrl);
  const client = useQueryClient();
  const update = useUpdateMe();
  const { uploadFile, isUploading } = useUpload({ basePath: `${BASE}/api/storage` });
  const busy = update.isPending || isUploading;
  const displayName = user.name || user.username || "Member";

  async function changeAvatar(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file || saving.current) return;
    if (!avatarTypes.includes(file.type) || !file.size || file.size > 5 * 1024 * 1024) {
      setError("Choose a PNG, JPEG, WebP, GIF or AVIF image up to 5 MB.");
      return;
    }
    saving.current = true;
    setError("");
    try {
      const object = await uploadFile(file);
      if (!object) throw new Error("Upload failed");
      const updated = await update.mutateAsync({ data: {
        walletAddress: user.walletAddress, avatarUrl: `${BASE}/api/storage${object.objectPath}`,
      } });
      setAvatar(updated.avatarUrl);
      void client.invalidateQueries({ queryKey: walletMeQueryKey(user.walletAddress) });
      void client.invalidateQueries({ queryKey: getGetUserQueryKey(user.id) });
    } catch {
      setError("Could not save your avatar. Try again or continue without it.");
    } finally {
      saving.current = false;
    }
  }

  return (
    <div className="mx-auto max-w-lg px-4 py-10">
      <Card>
        <CardHeader>
          <CardTitle>You’re in, {displayName}.</CardTitle>
          <CardDescription>Your MoFeet profile is ready. You can add an avatar and check in whenever you like.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="flex items-center gap-4">
            <Avatar><AvatarImage src={avatar ?? undefined} alt="Your avatar" /><AvatarFallback>{displayName.slice(0, 2).toUpperCase()}</AvatarFallback></Avatar>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">@{user.username}</p>
              <Button type="button" size="sm" variant="outline" onClick={() => input.current?.click()} disabled={busy}>
                {busy ? "Saving avatar…" : avatar ? "Change avatar" : "Add an avatar"}
              </Button>
              <input ref={input} type="file" accept={avatarTypes.join(",")} className="hidden" onChange={changeAvatar} aria-label="Choose avatar image" />
            </div>
          </div>
          {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
          <div className="space-y-3 border-t pt-5">
            <p className="text-sm text-muted-foreground">Ready to check in for the first time? You’ll review the transaction and network gas in your wallet.</p>
            <div className="flex flex-wrap gap-3">
              <Button asChild><Link href="/daily#daily-checkin">Go to your first check in</Link></Button>
              <Button asChild variant="outline"><Link href={continueTo}>{continueTo === "/feed" ? "Continue to feed" : "Back to what you were viewing"}</Link></Button>
            </div>
            <p className="text-sm text-muted-foreground">The mint checklist isn’t open yet. <Link href="/roadmap" className="text-primary underline underline-offset-4">See the roadmap</Link>.</p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
