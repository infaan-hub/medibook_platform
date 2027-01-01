/**
 * GET/POST/DELETE /api/patients/insurance
 *
 * Patient insurance profiles (source of truth for visit insurance snapshots).
 * - GET  list own profiles (patients) or a patient's profiles (staff via patient_id)
 * - POST create/update a profile (JSON or multipart with insurance evidence)
 * - DELETE remove a profile (?id=)
 */
import { badRequest, handler, ok, created, intParam } from "@/lib/route";
import { unauthorized } from "@/lib/errors";
import * as insurance from "@/services/insurance.service";

const EVIDENCE_FIELDS = ["card_front", "card_back", "auth_letter"] as const;

async function parseBody(req: Request): Promise<{
  fields: Record<string, unknown>;
  files: { card_front?: File | null; card_back?: File | null; auth_letter?: File | null };
}> {
  const contentType = req.headers.get("content-type") ?? "";
  if (contentType.includes("multipart/form-data")) {
    const form = await req.formData();
    const fields: Record<string, unknown> = {};
    const files: { card_front?: File | null; card_back?: File | null; auth_letter?: File | null } = {};
    for (const [key, value] of form.entries()) {
      if (value instanceof File) {
        if ((EVIDENCE_FIELDS as readonly string[]).includes(key)) files[key as (typeof EVIDENCE_FIELDS)[number]] = value;
        continue;
      }
      fields[key] = value;
    }
    return { fields, files };
  }
  const raw = await req.json().catch(() => {
    throw badRequest("Malformed JSON body.");
  });
  return { fields: raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {}, files: {} };
}

export const GET = handler(async ({ req, user }) => {
  if (!user) throw unauthorized();
  const actor = user;
  const qs = new URL(req.url).searchParams;
  const patientId = intParam(qs.get("patient_id") ?? qs.get("patient"));
  const all = ["1", "true", "yes"].includes((qs.get("all") ?? qs.get("scope") ?? "").toLowerCase()) || qs.get("scope") === "all";
  if (qs.has("patient_id") || qs.has("patient")) {
    if (actor.role === "patient" && patientId !== actor.id) {
      return ok(await insurance.listPatientInsurance(actor, { patientId: actor.id }));
    }
    return ok(await insurance.listPatientInsurance(actor, { patientId }));
  }
  if (all) {
    return ok(await insurance.listPatientInsurance(actor, { all: true }));
  }
  return ok(await insurance.listPatientInsurance(actor));
});

export const POST = handler(async ({ req, user }) => {
  if (!user) throw unauthorized();
  const actor = user;
  const { fields, files } = await parseBody(req);
  const idRaw = fields.id ?? fields.profile_id;
  const id = idRaw == null || idRaw === "" ? null : Number(idRaw);
  if (id != null && (!Number.isSafeInteger(id) || id <= 0)) throw badRequest("Invalid insurance profile ID.");
  const saved = await insurance.savePatientInsurance(actor, { id, fields, files });
  return id ? ok(saved) : created(saved, "Insurance profile saved.");
});

export const DELETE = handler(async ({ req, user }) => {
  if (!user) throw unauthorized();
  const actor = user;
  const qs = new URL(req.url).searchParams;
  let id = intParam(qs.get("id"));
  if (id == null) {
    const raw = await req.json().catch(() => ({}));
    id = intParam(String((raw as any)?.id ?? ""));
  }
  if (id == null) throw badRequest("Missing insurance profile id.");
  return ok(await insurance.deletePatientInsurance(actor, id));
});
