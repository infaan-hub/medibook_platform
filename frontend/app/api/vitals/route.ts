/** GET/POST /api/vitals/ - vitals readings (doctor/nurse). */
import { handler, ok, created, readJson } from "@/lib/route";
import { requireAuth } from "@/lib/auth";
import { forbidden } from "@/lib/errors";
import * as vitals from "@/services/vital.service";

export const GET = handler(async (ctx) => {
  const user = await requireAuth(ctx.req);
  if (!["doctor","nurse","admin","coordinator","reception"].includes(user.role)) throw forbidden();
  const url = new URL(ctx.req.url);
  const patient = url.searchParams.get("patient") ?? undefined;
  const ipdAdmission = url.searchParams.get("ipd_admission") ?? undefined;
  const result = await vitals.listVitals(user, patient, ipdAdmission);
  return ok(result.data, result.message);
});

export const POST = handler(async (ctx) => {
  const user = await requireAuth(ctx.req);
  if (!["doctor","nurse"].includes(user.role)) throw forbidden("Only doctors or nurses can record vitals.");
  const body = await readJson(ctx.req);
  const result = await vitals.createVital(user, body);
  return created(result.data, result.message);
});
