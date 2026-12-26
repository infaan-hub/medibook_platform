/**
 * POST /api/medicines/{id}/stock - add stock to an existing medicine.
 * Piece-based units (each/tablet/capsule) use total_packages + package_size;
 * other units use a direct quantity.
 */
import { handler, ok, notFound, intParam, readJson } from "@/lib/route";
import { requireAuth } from "@/lib/auth";
import * as svc from "@/services/medicines.service";

export const POST = handler(async (ctx) => {
  const user = await requireAuth(ctx.req);
  const id = intParam(ctx.params.id);
  if (id === null) throw notFound();
  const body = await readJson(ctx.req);
  const result = await svc.addStock(user, id, body);
  return ok(result);
});
