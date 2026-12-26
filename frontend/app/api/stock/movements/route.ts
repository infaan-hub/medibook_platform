/**
 * GET /api/stock/movements - movement ledger (IN/OUT/COUNT rows).
 */
import { handler, ok } from "@/lib/route";
import { requireAuth } from "@/lib/auth";
import * as svc from "@/services/medicines.service";

export const GET = handler(async (ctx) => {
  const user = await requireAuth(ctx.req);
  return ok(await svc.listMovements(user));
});
