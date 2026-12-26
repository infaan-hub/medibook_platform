/**
 * GET /api/medicines/categories - list medicine categories.
 */
import { handler, ok } from "@/lib/route";
import { requireAuth } from "@/lib/auth";
import * as svc from "@/services/medicines.service";

export const GET = handler(async (ctx) => {
  const user = await requireAuth(ctx.req);
  return ok(await svc.listCategories(user));
});

export const POST = handler(async (ctx) => {
  const user = await requireAuth(ctx.req);
  const body = await ctx.req.json().catch(() => ({}));
  const result = await svc.createCategory(user as any, body);
  return ok(result);
});
