/**
 * GET /api/stock - stock list (search, low_only = quantity <= 10).
 */
import { handler, ok } from "@/lib/route";
import { requireAuth } from "@/lib/auth";
import * as svc from "@/services/medicines.service";

export const GET = handler(async (ctx) => {
  const user = await requireAuth(ctx.req);
  const qs = new URL(ctx.req.url).searchParams;
  const q = qs.get("q") || undefined;
  const lowOnly = qs.get("low_only") === "true" || qs.get("low_only") === "1";
  return ok(await svc.listStock(user, q, lowOnly || undefined));
});
