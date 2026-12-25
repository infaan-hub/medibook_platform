/** GET/POST /api/lab-orders/ - doctors and laboratory staff read; only doctors order. */
import { handler, ok, created, readJson } from "@/lib/route";
import { requireAuth, requireDoctor } from "@/lib/auth";
import * as labs from "@/services/lab-order.service";

export const GET = handler(async (ctx) => {
  const user = await requireAuth(ctx.req);
  const url = new URL(ctx.req.url);
  const patient = url.searchParams.get("patient") ?? undefined;
  const ipdAdmission = url.searchParams.get("ipd_admission") ?? undefined;
  const result = await labs.listLabOrders(user, patient, ipdAdmission);
  return ok(result.data, result.message);
});

export const POST = handler(async (ctx) => {
  const user = await requireDoctor(ctx.req);
  const body = await readJson(ctx.req);
  const result = await labs.createLabOrder(user, body);
  return created(result.data, result.message);
});
