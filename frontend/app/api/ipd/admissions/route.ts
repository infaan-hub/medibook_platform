import { handler, ok, created, badRequest, intParam, readJson } from "@/lib/route";
import { unauthorized, forbidden } from "@/lib/errors";
import type { AuthUser } from "@/lib/auth";
import * as ipd from "@/services/ipd.service";
import * as ipdAppointment from "@/services/ipd-appointment.service";

export const maxDuration = 120;

function assertAuth(user: AuthUser | null): asserts user is AuthUser {
  if (!user) throw unauthorized();
}

function parseId(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const id = intParam(String(value));
  return id !== null && id > 0 ? id : null;
}

export const GET = handler(async ({ req, user }) => {
  assertAuth(user);
  if (!ipd.isIpdStaff(user)) throw forbidden("Only hospital staff can view IPD admissions.");

  const qs = new URL(req.url).searchParams;
  const idParam = qs.get("id");
  if (idParam !== null && idParam !== "") {
    const id = intParam(idParam);
    if (id === null) throw badRequest("Invalid admission id.");
    return ok(await ipd.getAdmission(user, id));
  }

  const scope = (qs.get("scope") ?? "").trim().toLowerCase();
  if (scope === "admissible" || scope === "eligible") {
    const q = qs.get("q") ?? qs.get("search") ?? "";
    const patientId = qs.get("patient_id") ? intParam(qs.get("patient_id") as string) : null;
    return ok(await ipd.listAdmissiblePatients(user, q, patientId ?? undefined));
  }
  if (scope === "discharge_requests") {
    return ok(await ipd.listDischargeRequests(user));
  }

  const status = qs.get("status") ?? undefined;
  const patient = qs.get("patient");
  const patientId = patient ? intParam(patient) : null;
  if (patient && patientId === null) throw badRequest("Invalid patient id.");
  const q = qs.get("q") ?? qs.get("search") ?? undefined;
  return ok(await ipd.listAdmissions(user, { status, patient_id: patientId ?? undefined, q }));
});

export const POST = handler(async ({ req, user }) => {
  assertAuth(user);
  const body = ((await readJson(req)) as any) ?? {};
  const queryAction = new URL(req.url).searchParams.get("action");
  const action = String(body?.action ?? queryAction ?? "create");

  if (action === "request_discharge") {
    if (!ipd.isIpdStaff(user)) throw forbidden("Only hospital staff can request discharge.");
    const id = parseId(body?.id ?? body?.admission_id);
    if (id === null) throw badRequest("Missing admission id.");
    return ok(await ipd.requestDischarge(user, id, body?.note), "Discharge request submitted.");
  }
  if (action === "doctor_approve_discharge") {
    const id = parseId(body?.id ?? body?.admission_id);
    if (id === null) throw badRequest("Missing admission id.");
    return ok(await ipd.doctorApproveDischargeRequest(user, id, body?.note), "Discharge request approved by doctor.");
  }
  if (action === "doctor_reject_discharge") {
    const id = parseId(body?.id ?? body?.admission_id);
    if (id === null) throw badRequest("Missing admission id.");
    return ok(await ipd.doctorRejectDischargeRequest(user, id, body?.note), "Discharge request rejected by doctor.");
  }

  if (action === "request_admission") {
    return created(await ipd.requestEmergencyAdmission(user, body), "Emergency admission requested.");
  }

  if (!ipd.canManageIpd(user)) throw forbidden("Only reception, coordinators and administrators can manage IPD admissions.");

  if (action === "create" || action === "admit") {
    return created(await ipd.createAdmission(user, body), "Patient admitted to IPD.");
  }
  if (action === "register_admit" || action === "register") {
    return created(await ipd.registerAndAdmitPatient(req, user, body), "Patient registered and admitted to IPD.");
  }
  if (action === "update") {
    const id = parseId(body?.id ?? body?.admission_id);
    if (id === null) throw badRequest("Missing admission id.");
    return ok(await ipd.updateAdmission(user, id, body), "Admission updated.");
  }
  if (action === "discharge") {
    const id = parseId(body?.id ?? body?.admission_id);
    if (id === null) throw badRequest("Missing admission id.");
    return ok(await ipd.dischargeAdmission(user, id), "Patient discharged.");
  }
  if (action === "approve_discharge" || action === "approve_discharge_request") {
    const id = parseId(body?.id ?? body?.admission_id);
    if (id === null) throw badRequest("Missing admission id.");
    return ok(await ipd.approveDischargeRequest(user, id, body?.note), "Discharge request approved.");
  }
  if (action === "reject_discharge" || action === "reject_discharge_request") {
    const id = parseId(body?.id ?? body?.admission_id);
    if (id === null) throw badRequest("Missing admission id.");
    return ok(await ipd.rejectDischargeRequest(user, id, body?.note), "Discharge request rejected.");
  }
  if (action === "discharge") {
    const id = parseId(body?.id ?? body?.admission_id);
    if (id === null) throw badRequest("Missing admission id.");
    return ok(await ipd.dischargeAdmission(user, id), "Patient discharged.");
  }

  if (action === "ipd_appointment") {
    const id = parseId(body?.id ?? body?.admission_id);
    if (id === null) throw badRequest("Missing admission id.");
    return created(await ipdAppointment.createIpdAppointment(user, id, body), "IPD appointment created.");
  }
  if (action === "ipd_emergency") {
    const id = parseId(body?.id ?? body?.admission_id);
    if (id === null) throw badRequest("Missing admission id.");
    return created(await ipdAppointment.createIpdEmergency(user, id, body), "IPD emergency created.");
  }

  throw badRequest("Unknown action.");
});
