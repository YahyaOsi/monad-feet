import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, usersTable } from "@workspace/db";
import { ensureConfiguredTeamBoostsActivated, getTeamBoostStatusForUser } from "../lib/teamBoosts";

const router: IRouter = Router();

router.get("/team-boost/me", async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  const wallet = String(req.headers["x-wallet-address"] ?? "").toLowerCase();
  if (!wallet) {
    res.status(401).json({ error: "Signed wallet session required" });
    return;
  }

  const [user] = await db
    .select({ id: usersTable.id })
    .from(usersTable)
    .where(eq(usersTable.walletAddress, wallet));

  if (!user) {
    res.status(404).json({ error: "User not found" });
    return;
  }

  await ensureConfiguredTeamBoostsActivated();
  const status = await getTeamBoostStatusForUser(user.id);
  if (!status) {
    res.json({ active: false });
    return;
  }

  res.json(status);
});

export default router;
