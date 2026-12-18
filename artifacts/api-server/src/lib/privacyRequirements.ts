/** Collect exactly the resources the existing response sanitizer inspects. */
export function privacyRequirements(body: unknown) {
  const postIds = new Set<number>();
  const mediaUrls = new Set<string>();
  let privateHistory = false, overflow = false;
  function visit(value: unknown) {
    if (!value || typeof value !== "object" || value instanceof Date) return;
    if (Array.isArray(value)) { value.forEach(visit); return; }
    const row = value as Record<string, unknown>;
    if (typeof row.authorId === "number" && typeof row.id === "number" && !("postId" in row)) {
      if (postIds.has(row.id)) { /* deduplicated */ }
      else if (postIds.size < 500) postIds.add(row.id); else overflow = true;
    }
    if (row.resourceType === "post" && typeof row.resourceId === "number") {
      if (postIds.has(row.resourceId)) { /* deduplicated */ }
      else if (postIds.size < 500) postIds.add(row.resourceId); else overflow = true;
    }
    if (row.source === "private" && typeof row.creatorId === "number") privateHistory = true;
    for (const [key, val] of Object.entries(row)) {
      if (/url$/i.test(key) && typeof val === "string") {
        if (val.length > 4_096) overflow = true;
        else if (mediaUrls.has(val)) { /* deduplicated */ }
        else if (mediaUrls.size < 200) mediaUrls.add(val); else overflow = true;
      }
      else visit(val);
    }
  }
  visit(body);
  return {
    postIds: [...postIds], mediaUrls: [...mediaUrls], media: mediaUrls.size > 0,
    privateHistory, overflow, needed: overflow || mediaUrls.size > 0 || privateHistory || postIds.size > 0,
  };
}
