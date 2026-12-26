/**
 * GET /api/medicines/{id} - retrieve one medicine with batches.
 */
import { handler, ok, notFound, intParam } from "@/lib/route";
import { requireAuth } from "@/lib/auth";
import * as svc from "@/services/medicines.service";

export const GET = handler(async (ctx) => {
  const user = await requireAuth(ctx.req);
  const id = intParam(ctx.params.id);
  if (id === null) throw notFound();
  const result = await svc.getMedicine(user, id);
  return ok(result);
});
