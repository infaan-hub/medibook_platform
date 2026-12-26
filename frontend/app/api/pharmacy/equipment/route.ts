import { handler, ok } from "@/lib/route";
import { requireAuth } from "@/lib/auth";
import * as svc from "@/services/equipment.service";

export const GET = handler(async (ctx) => {
  const user = await requireAuth(ctx.req);
  return ok(await svc.listEquipment(user as any));
});

export const POST = handler(async (ctx) => {
  const user = await requireAuth(ctx.req);
  const body = await ctx.req.json().catch(() => ({}));
  return ok(await svc.createEquipment(user as any, body));
});
