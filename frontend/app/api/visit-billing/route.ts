import { handler, ok, badRequest, readJson } from "@/lib/route";
import { unauthorized } from "@/lib/errors";
import * as billing from "@/services/visit-billing.service";
import { setVisitInsurance } from "@/services/insurance.service";
import { prisma } from "@/lib/db";

function idOf(value: unknown) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) throw badRequest("Invalid bill ID.");
  return id;
}
export const GET = handler(async ({ req, user }) => {
  if (!user) throw unauthorized();
  const query = new URL(req.url).searchParams;
  if (query.get("scope") === "pharmacy-charges") return ok(await billing.listReceptionPharmacyCharges(user, query.get("category") || "all"));
  if (query.get("scope") === "mine") return ok(await billing.myVisitBills(user, query.has("id") ? idOf(query.get("id")) : undefined));
  if (query.get("scope") === "worklist") return ok(await billing.staffVisitWorklist(user));
  if (query.get("scope") === "checkins") return ok(await billing.listPendingCheckIns(user));
  if (query.get("scope") === "tariffs") {
    if (!["admin", "reception"].includes(user.role)) throw unauthorized();
    return ok(await prisma.visitTariff.findMany({ orderBy: { code: "asc" } }));
  }
  if (query.has("appointment_id")) return ok(await billing.listVisitBills(user, { appointmentId: idOf(query.get("appointment_id")) }));
  if (query.has("admission_id")) return ok(await billing.listVisitBills(user, { admissionId: idOf(query.get("admission_id")) }));
  return ok(query.has("id") ? await billing.visitBillDetail(user, idOf(query.get("id"))) : await billing.listVisitBills(user, { includeIpd: query.get("scope") === "all" }));
});
export const POST = handler(async ({ req, user }) => {
  if (!user) throw unauthorized();
  const body = await readJson(req) as any;
  if (body.action === "tariff") return ok(await billing.upsertVisitTariff(user, body));
  const id = idOf(body.id);
  if (body.action === "insurance") return ok(await setVisitInsurance(user, id, body));
  if (body.action === "handoff") return ok(await billing.handoffVisitBillToReception(user, id));
  if (body.action === "payment") return ok(await billing.recordVisitPayment(user, id, body));
  if (body.action === "price") return ok(await billing.priceVisitCharge(user, id, idOf(body.charge_id), body.unit_price));
  if (body.action === "charge") return ok(await billing.addManualVisitCharge(user, id, body));
  if (body.action === "void") return ok(await billing.voidVisitCharge(user, id, idOf(body.charge_id), body.reason));
  if (body.action === "close") return ok(await billing.closeVisitBill(user, id));
  if (body.action === "allocate") return ok(await billing.allocateHistoricalPayment(user, id, body));
  throw badRequest("Unknown billing action.");
});
