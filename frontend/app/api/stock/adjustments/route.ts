/**
 * POST /api/stock/adjustments - manual stock adjustment.
 * reason: COUNT | DAMAGED | LOST | EXPIRED | ADJUSTMENT_IN | ADJUSTMENT_OUT
 */
import { handler, ok, readJson, badRequest } from "@/lib/route";
import { requireAuth } from "@/lib/auth";
import * as svc from "@/services/medicines.service";

export const POST = handler(async (ctx) => {
  const user = await requireAuth(ctx.req);
  const body: any = await readJson(ctx.req);
  if (typeof body?.reason !== "string" || !["COUNT", "DAMAGED", "LOST", "EXPIRED", "ADJUSTMENT_IN", "ADJUSTMENT_OUT"].includes(body.reason)) {
    throw badRequest("reason must be one of COUNT, DAMAGED, LOST, EXPIRED, ADJUSTMENT_IN, ADJUSTMENT_OUT.");
  }
  const result = await svc.adjustStock(user, body);
  return ok(result);
});
