import { handler, ok, created, badRequest, intParam, readJson } from "@/lib/route";
import { unauthorized, forbidden } from "@/lib/errors";
import type { AuthUser } from "@/lib/auth";
import * as ipd from "@/services/ipd.service";

function assertAuth(user: AuthUser | null): asserts user is AuthUser { if (!user) throw unauthorized(); }

export const GET = handler(async ({ req, user }) => {
  assertAuth(user);
  const qs = new URL(req.url).searchParams;
  const admissionId = qs.get("admission_id") ? intParam(qs.get("admission_id") ?? "") : null;
  return ok(await ipd.listNursingNotes(user, admissionId ?? undefined));
});

export const POST = handler(async ({ req, user }) => {
  assertAuth(user);
  const body = ((await readJson(req)) as any) ?? {};
  const admissionId = intParam(String(body?.admission_id ?? ""));
  if (admissionId === null) throw badRequest("admission_id is required.");
  return created(await ipd.createNursingNote(user, admissionId, body), "Nursing note added.");
});
