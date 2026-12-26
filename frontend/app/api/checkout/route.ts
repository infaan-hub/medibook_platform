/**
 * POST /api/checkout - sell/checkout deduction (stock, batch FIFO, unit labels).
 * Body: { items: [{ medicine_id, quantity }], prescription_id?: number }
 */
import { handler, ok, readJson, badRequest } from "@/lib/route";
import { requireAuth } from "@/lib/auth";
import * as svc from "@/services/medicines.service";

export const POST = handler(async (ctx) => {
  const user = await requireAuth(ctx.req);
  const body: any = await readJson(ctx.req);
  if (!Array.isArray(body?.items) || body.items.length === 0) throw badRequest("At least one item is required.");
  const result = await svc.checkout(user, body);
  return ok(result);
});
