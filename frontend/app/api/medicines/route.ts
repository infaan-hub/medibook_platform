/**
 * /api/medicines - list medicines or create a medicine.
 */
import { handler, ok, created, readJson } from "@/lib/route";
import { requireAuth } from "@/lib/auth";
import * as svc from "@/services/medicines.service";

export const GET = handler(async (ctx) => {
  const user = await requireAuth(ctx.req);
  const qs = new URL(ctx.req.url).searchParams;
  const q = qs.get("q") || undefined;
  return ok(await svc.listMedicines(user, q));
});

export const POST = handler(async (ctx) => {
  const user = await requireAuth(ctx.req);
  const body = await readJson(ctx.req);
  return created(await svc.createMedicine(user, body), "Medicine created.");
});
