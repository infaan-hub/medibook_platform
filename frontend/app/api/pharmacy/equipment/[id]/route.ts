import { handler, ok, notFound, intParam } from "@/lib/route";
import { requireAuth } from "@/lib/auth";
import * as svc from "@/services/equipment.service";

export const GET = handler(async (ctx) => {
  const user = await requireAuth(ctx.req);
  const id = intParam(ctx.params.id);
  if (id === null) throw notFound();
  return ok(await svc.getEquipment(user as any, id));
});

export const PATCH = handler(async (ctx) => {
  const user = await requireAuth(ctx.req);
  const id = intParam(ctx.params.id);
  if (id === null) throw notFound();
  const body = await ctx.req.json().catch(() => ({}));
  return ok(await svc.updateEquipment(user as any, id, body));
});

export const DELETE = handler(async (ctx) => {
  const user = await requireAuth(ctx.req);
  const id = intParam(ctx.params.id);
  if (id === null) throw notFound();
  return ok(await svc.deleteEquipment(user as any, id));
});
