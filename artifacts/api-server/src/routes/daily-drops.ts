import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, usersTable, rewardClaimsTable, dailyDropCompletionsTable } from "@workspace/db";
import { CompleteDailyDropBody } from "@workspace/api-zod";
import { viewerId } from "../lib/contentPrivacy";
import { dailyDrop, dropStatus } from "../lib/dailyDrops";
import { dayKey } from "../lib/shieldRules";

const router: IRouter = Router();
router.get("/public/daily-drop", async (_req, res) => { res.json(await dailyDrop()); });
router.get("/daily-drop/status", async (req, res) => {
  const userId = await viewerId(req);
  if (!userId) { res.status(401).json({ error: "Sign in to see your progress" }); return; }
  res.json(await db.transaction(async tx => {
    await tx.select({ id: usersTable.id }).from(usersTable).where(eq(usersTable.id, userId)).for("update");
    return dropStatus(tx, userId, dayKey(new Date()));
  }));
});
router.post("/daily-drop/complete", async (req, res) => {
  const userId = await viewerId(req);
  if (!userId) { res.status(401).json({ error: "Sign in to complete a Drop" }); return; }
  const parsed = CompleteDailyDropBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Choose a Daily Drop" }); return; }
  const result = await db.transaction(async tx => {
    await tx.select({ id: usersTable.id }).from(usersTable).where(eq(usersTable.id, userId)).for("update");
    const now = new Date();
    const today = dayKey(now);
    if (parsed.data.dayKey !== today) return null;
    const status = await dropStatus(tx, userId, today);
    if (status.completed) return status;
    const drop = await dailyDrop(now, tx);
    const selected = drop.items.find(item => item.postId === parsed.data.postId);
    if (!selected) return null;
    await tx.insert(rewardClaimsTable).values({
      userId, task: "daily_drop", dayKey: today, points: 0, invites: 0,
    }).onConflictDoNothing();
    await tx.insert(dailyDropCompletionsTable).values({
      userId, dayKey: today, postId: selected.postId, creatorId: selected.creatorId,
    });
    return { ...status, completed: true };
  });
  if (!result) { res.status(409).json({ error: "The Daily Drop changed. Refresh and choose a current Drop." }); return; }
  res.json(result);
});
export default router;
