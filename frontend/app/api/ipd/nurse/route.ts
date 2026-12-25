import { handler, ok, created, badRequest, intParam, readJson } from "@/lib/route";
import { unauthorized, forbidden } from "@/lib/errors";
import type { AuthUser } from "@/lib/auth";
import * as ipd from "@/services/ipd.service";

function assertAuth(user: AuthUser | null): asserts user is AuthUser { if (!user) throw unauthorized(); }

export const GET = handler(async ({ req, user }) => {
  assertAuth(user);
  const qs = new URL(req.url).searchParams;
  const scope = (qs.get("scope") || "").toLowerCase();
  const admissionId = qs.get("admission_id") ? intParam(qs.get("admission_id") as string) : null;
  if (scope === "mar") {
    if (admissionId === null) throw badRequest("admission_id is required.");
    return ok(await ipd.listMarEntries(user, admissionId));
  }
  if (scope === "tasks") {
    return ok(await ipd.listNurseTasks(user, admissionId ?? undefined));
  }
  if (scope === "assessments") {
    if (admissionId === null) throw badRequest("admission_id is required.");
    return ok(await ipd.listAssessments(user, admissionId));
  }
  throw badRequest("Unknown scope.");
});

export const POST = handler(async ({ req, user }) => {
  assertAuth(user);
  const body = ((await readJson(req)) as any) ?? {};
  const action = String(body?.action ?? "").toLowerCase();
  if (action === "create_mar") return created(await ipd.createMarEntry(user, body));
  if (action === "update_mar") { const id = Number(body?.id); if (!id) throw badRequest("id required"); return ok(await ipd.updateMarStatus(user, id, body)); }
  if (action === "create_task") return created(await ipd.createNurseTask(user, body));
  if (action === "update_task") { const id = Number(body?.id); if (!id) throw badRequest("id required"); return ok(await ipd.updateNurseTask(user, id, body)); }
  if (action === "create_assessment") return created(await ipd.createAssessment(user, body));
  if (action === "collect_sample") { const id = Number(body?.lab_order_id ?? body?.id); if (!id) throw badRequest("lab_order_id required"); return ok(await ipd.markLabSampleCollected(user, id, String(body?.status ?? "collected"))); }
  throw badRequest("Unknown action.");
});
