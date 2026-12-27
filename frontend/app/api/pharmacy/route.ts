import { handler, ok, created, badRequest, readJson } from "@/lib/route";
import { unauthorized } from "@/lib/errors";
import type { AuthUser } from "@/lib/auth";
import * as svc from "@/services/pharmacy.service";

function assertAuth(user: AuthUser | null): asserts user is AuthUser { if (!user) throw unauthorized(); }

export const GET = handler(async ({ req, user }) => {
  assertAuth(user);
  const qs = new URL(req.url).searchParams;
  const scope = (qs.get("scope") || "dashboard").toLowerCase();
  if (scope === "dashboard") return ok(await svc.dashboard(user));
  if (scope === "medicines") return ok(await svc.listMedicines(user, qs.get("q") || undefined));
  if (scope === "inventory") return ok(await svc.listInventory(user));
  if (scope === "prescriptions") return ok(await svc.listPrescriptions(user));
  if (scope === "dispenses") return ok(await svc.listDispenses(user, qs.get("type") || undefined));
  if (scope === "bills") return ok(await svc.listBills(user));
  if (scope === "bill") { const id = Number(qs.get("id")); if (!Number.isFinite(id)) throw badRequest("Invalid id."); return ok(await svc.getBillDetail(user, id)); }
  if (scope === "expiry") return ok(await svc.expiryReport(user));
  if (scope === "reports") return ok(await svc.reports(user));
  if (scope === "equipment_usages") return ok(await svc.listEquipmentUsages(user, { patient_id: Number(qs.get("patient_id") || 0) || undefined, used_by: Number(qs.get("used_by") || 0) || undefined }));
  if (scope === "audit") return ok(await svc.auditLogs(user));
  throw badRequest("Unknown scope.");
});

export const POST = handler(async ({ req, user }) => {
  assertAuth(user);
  const body = ((await readJson(req)) as any) ?? {};
  const action = String(body?.action || "").toLowerCase();
  if (action === "save_medicine") return ok(await svc.saveMedicine(user, body));
  if (action === "save_batch") return ok(await svc.saveBatch(user, body));
  if (action === "dispense") return created(await svc.createDispense(user, body), "Dispensed.");
  if (action === "pay_bill") return ok(await svc.payBill(user, body));
  if (action === "approve_bill_line") return ok(await svc.approveBillLine(user, body));
  if (action === "confirm_prescription_item") return ok(await svc.confirmPrescriptionItem(user, body));
  if (action === "confirm_equipment_request") return ok(await svc.confirmEquipmentRequest(user, body));
  if (action === "bill_equipment_usages") return ok(await svc.billEquipmentUsages(user, body));
  if (action === "finalize_equipment_usage") return ok(await svc.finalizeEquipmentUsage(user, body));
  throw badRequest("Unknown action.");
});
