/** GET/POST /api/vitals/ - vitals readings (doctor only, phase 2). */
import { handler, ok, created, readJson } from "@/lib/route";
import { requireDoctor } from "@/lib/auth";
import * as vitals from "@/services/vital.service";

export const GET = handler(async (ctx) => {
  const user = await requireDoctor(ctx.req);
  const url = new URL(ctx.req.url);
  const patient = url.searchParams.get("patient") ?? undefined;
  const ipdAdmission = url.searchParams.get("ipd_admission") ?? undefined;
  const result = await vitals.listVitals(user, patient, ipdAdmission);
  return ok(result.data, result.message);
});

export const POST = handler(async (ctx) => {
  const user = await requireDoctor(ctx.req);
  const body = await readJson(ctx.req);
  const result = await vitals.createVital(user, body);
  return created(result.data, result.message);
});
