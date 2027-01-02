import { prisma } from "@/lib/db";
import { badRequest, conflict, forbidden, notFound } from "@/lib/errors";
import type { AuthUser } from "@/lib/auth";
import { notify } from "@/lib/notify";
import {
  normalizeInsuranceStatus,
  normalizePayerType,
  summarizeBill,
  splitChargesInsurance,
} from "@/lib/visit-billing-math";
import { allocatedByCharge, planAllocations, type Allocation } from "@/lib/visit-charge-payments";
import { applyDefaultInsuranceToAccount, claimStatusLabel, syncInsuranceAmountsTx } from "./insurance.service";

type Tx = any;
type Context = { appointmentId?: number | null; admissionId?: number | null };
// View: billing desk + clinical staff may see billing context; patients use myVisitBills().
const billingRoles = ["reception", "admin", "coordinator", "pharmacist", "doctor", "nurse", "lab_technician"];
// Cashier actions (confirm payment / finalize / price / allocate / review): reception + admin only.
const cashierRoles = ["reception", "admin"];
const validId = (id: unknown) => Number.isSafeInteger(Number(id)) && Number(id) > 0 ? Number(id) : null;
const money = (value: unknown) => {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 0 || n > 2_000_000_000) throw badRequest("Enter a valid whole TSh amount.");
  return n;
};

const ledgerIncludes = {
  charges: { orderBy: { id: "asc" as const } },
  payments: { orderBy: { id: "asc" as const }, include: { allocations: true } },
  insurance_claim: true,
};

function ledgerView(account: any) {
  const allocations: Allocation[] = account.payments.flatMap((p: any) => p.allocations || []);
  const paid = allocatedByCharge(allocations);
  const allocated = allocations.reduce((sum, a) => sum + a.amount, 0);
  const summary = summarizeBill(account);
  const splits = splitChargesInsurance(account.charges, summary.payer_type, summary.copay_percent);
  return {
    ...account, ...summary,
    unallocated: account.payments.reduce((sum: number, p: any) => sum + p.amount, 0) - allocated,
    charges: account.charges.map((c: any, i: number) => {
      const gross = c.unit_price == null ? null : c.quantity * c.unit_price;
      const adjustment = gross == null ? 0 : Math.min(gross, Math.max(0, Number(c.adjustment_amount || 0)));
      const total = gross == null ? null : Math.max(0, gross - adjustment);
      const amount = paid.get(c.id) || 0;
      const split = splits[i];
      return { ...c, total: gross, net_total: total, paid: amount, balance: total == null ? null : Math.max(0, total - amount),
        adjustment_amount: adjustment,
        insurance_covered: split.covered,
        patient_due: split.patient_due,
        coverage: split.coverage,
        patient_paid: Math.min(amount, split.patient_due),
        patient_balance: Math.max(0, split.patient_due - Math.min(amount, split.patient_due)),
        delivery_status: c.unit_price == null ? "pricing_pending" : "recorded" };
    }),
  };
}

async function refreshOpenBedAccounts(rows: Array<{ id: number; kind: string; status: string }>) {
  const ids = rows.filter(r => r.kind === "IPD" && r.status === "open").map(r => r.id);
  if (!ids.length) return false;
  for (let i = 0; i < ids.length; i += 4) {
    await Promise.all(ids.slice(i, i + 4).map(id => syncBedCharges(id)));
  }
  return true;
}

/** Compare the encounter ledger with the recorded clinical sources. */
async function clinicalReconciliation(account: any) {
  const encounter = account.admission_id ? { ipd_admission_id: account.admission_id } : { appointment_id: account.appointment_id };
  const dispenseEncounter = account.admission_id ? { admission_id: account.admission_id } : { appointment_id: account.appointment_id };
  const [labs, dispenses] = await Promise.all([
    prisma.labOrder.findMany({ where: { ...encounter, patient_id: account.patient_id }, select: { id: true, status: true, test_name: true } }),
    prisma.pharmacyDispense.findMany({ where: { ...dispenseEncounter, patient_id: account.patient_id }, select: {
      id: true, status: true, bill: { select: { id: true, total_amount: true, equipment_usages: { select: { quantity: true, total_price: true, equipment: { select: { name: true } } } } } },
      items: { select: { quantity: true, total_price: true, medicine: { select: { name: true } } } },
    } }),
  ]);
  const view = ledgerView(account);
  const keys = new Set(account.charges.map((c: any) => c.source_key));
  const labById = new Map(labs.map((l: any) => [l.id, l]));
  const billIds = account.charges.filter((c: any) => /^pharmacy_bill:\d+$/.test(c.source_key))
    .map((c: any) => Number(c.source_key.split(":")[1]));
  const linkedBills = billIds.length ? await prisma.pharmacyBill.findMany({
    where: { id: { in: billIds }, OR: [{ patient_id: account.patient_id }, { patient_id: null, dispense: { patient_id: account.patient_id } }] },
    select: { id: true, total_amount: true, dispense: { select: { status: true, items: { select: { quantity: true, total_price: true, medicine: { select: { name: true } } } } } },
      equipment_usages: { select: { quantity: true, total_price: true, equipment: { select: { name: true } } } } },
  }) : [];
  const billById = new Map(linkedBills.map((b: any) => [b.id, b]));
  const issues: string[] = [];
  for (const l of labs) if (l.status !== "cancelled" && !keys.has(`lab_order:${l.id}`)) issues.push(`Lab order #${l.id} has no charge.`);
  for (const d of dispenses) {
    if (d.status === "dispensed" && (!d.bill || !keys.has(`pharmacy_bill:${d.bill.id}`))) issues.push(`Dispense #${d.id} has no linked charge.`);
  }
  view.charges = view.charges.map((c: any) => {
    let delivery_status = "recorded";
    let items: any[] = [];
    if (c.source_key.startsWith("lab_order:")) {
      const lab: any = labById.get(Number(c.source_key.split(":")[1]));
      delivery_status = lab?.status || "source_missing";
      if (!lab || (lab.status === "cancelled" && c.total !== 0)) issues.push(`Charge #${c.id} needs lab review.`);
    } else if (c.source_key.startsWith("pharmacy_bill:")) {
      const bill: any = billById.get(Number(c.source_key.split(":")[1]));
      delivery_status = bill?.dispense?.status || "source_missing";
      if (!bill || Math.round(bill.total_amount) !== c.total) issues.push(`Charge #${c.id} differs from its pharmacy bill.`);
      if (bill) items = [
        ...bill.dispense.items.map((i: any) => ({ name: i.medicine.name, quantity: i.quantity, total: i.total_price })),
        ...bill.equipment_usages.map((i: any) => ({ name: i.equipment.name, quantity: i.quantity, total: i.total_price })),
      ];
    } else if (c.unit_price == null) delivery_status = "pricing_pending";
    return { ...c, delivery_status, items };
  });
  if (view.unallocated) issues.push("Historical receipts have unallocated amounts.");
  return { ...view, reconciliation: { issues, checked_at: new Date().toISOString() } };
}

/** Called inside the clinical write transaction. Unique references make retries safe. */
export async function ensureVisitAccount(tx: Tx, context: Context) {
  let appointmentId = validId(context.appointmentId);
  let admissionId = validId(context.admissionId);
  if (!!appointmentId === !!admissionId) throw badRequest("Select one appointment or admission.");
  // An appointment linked to an IPD admission bills to the admission's
  // visit account (the IPD kind); the standalone appointment rules apply
  // only to appointments without an admission link.
  if (appointmentId) {
    const linked = await tx.appointment.findUnique({
      where: { id: appointmentId },
      select: { ipd_admission_id: true },
    });
    if (linked?.ipd_admission_id) {
      admissionId = linked.ipd_admission_id;
      appointmentId = null;
    }
  }
  if (admissionId) {
    const admission = await tx.ipdAdmission.findUnique({ where: { id: admissionId } });
    if (!admission || admission.status !== "admitted") throw conflict("Admission is not active.");
    const account = await tx.visitAccount.upsert({ where: { admission_id: admissionId }, update: {}, create: { patient_id: admission.patient_id, kind: "IPD", admission_id: admissionId } });
    await applyDefaultInsuranceToAccount(tx, account.id);
    return account;
  }
  const appointment = await tx.appointment.findUnique({ where: { id: appointmentId } });
  if (!appointment || appointment.deleted_at || ["cancelled", "rejected", "expired"].includes(appointment.status)) throw conflict("Appointment is unavailable.");
  const account = await tx.visitAccount.upsert({ where: { appointment_id: appointmentId }, update: {}, create: { patient_id: appointment.patient_id, kind: appointment.appointment_type === "WALK_IN" ? "WALK_IN" : "OPD", appointment_id: appointmentId } });
  await applyDefaultInsuranceToAccount(tx, account.id);
  return account;
}

/** Null price means pricing is pending and prevents settlement. */
export async function addVisitCharge(tx: Tx, context: Context, input: {
  source: string; category: string; label: string; quantity?: number; price?: number | null; tariff?: string;
}) {
  const account = await ensureVisitAccount(tx, context);
  await tx.$queryRaw`SELECT id FROM visit_account WHERE id = ${account.id} FOR UPDATE`;
  const current = await tx.visitAccount.findUnique({ where: { id: account.id } });
  const existing = await tx.visitCharge.findUnique({ where: { source_key: input.source } });
  if (existing) {
    if (existing.account_id !== account.id) throw conflict("Charge belongs to another visit.");
    // Source keys make charge writes idempotent. A retry may refresh its
    // details while the charge is still unpaid; never rewrite a charge that
    // already has a receipt allocation.
    const allocated = await tx.visitPaymentAllocation.findFirst({ where: { charge_id: existing.id }, select: { payment_id: true } });
    if (!allocated && current?.status === "open") {
      const tariff = input.tariff ? await tx.visitTariff.findUnique({ where: { code: input.tariff } }) : null;
      const price = input.price ?? (tariff?.active ? tariff.unit_price : existing.unit_price);
      const nextPrice = price == null ? null : money(price);
      const next = {
        category: input.category,
        label: input.label.slice(0, 200),
        quantity: input.quantity ?? 1,
        unit_price: nextPrice,
      };
      if (existing.category !== next.category || existing.label !== next.label || existing.quantity !== next.quantity || existing.unit_price !== next.unit_price) {
        return tx.visitCharge.update({ where: { id: existing.id }, data: next });
      }
    }
    return existing;
  }
  if (current?.status !== "open") throw conflict("This visit bill is closed.");
  const tariff = input.tariff ? await tx.visitTariff.findUnique({ where: { code: input.tariff } }) : null;
  const price = input.price ?? (tariff?.active ? tariff.unit_price : null);
  const created = await tx.visitCharge.create({ data: { account_id: account.id, source_key: input.source, category: input.category, label: input.label.slice(0, 200), quantity: input.quantity ?? 1, unit_price: price == null ? null : money(price) } });
  if (current?.payer_type && current.payer_type !== "cash") {
    await syncInsuranceAmountsTx(tx, account.id);
  }
  return created;
}

export async function openAppointmentBill(tx: Tx, appointmentId: number) {
  const appt = await tx.appointment.findUnique({ where: { id: appointmentId }, include: { doctor: true } });
  // An appointment linked to an IPD admission bills to the admission's
  // visit account (IPD kind) - never to a second OPD/WALK_IN account.
  const admissionId = (appt as any)?.ipd_admission_id ?? null;
  const context: Context = admissionId ? { admissionId } : { appointmentId };
  const doctorFee = Number((appt as any)?.doctor?.appointment_fee ?? (appt as any)?.doctor?.consultation_fee ?? 0);
  const price = doctorFee > 0 ? Math.round(doctorFee) : undefined;
  const doctorName = (appt as any)?.doctor ? `Consultation` : "Consultation";
  const existing = await tx.visitCharge.findUnique({ where: { source_key: `consultation:${appointmentId}` } });
  if (existing) {
    if (price != null) {
      const account = await tx.visitAccount.findUnique({ where: { id: existing.account_id }, include: { payments: { include: { allocations: true } } } });
      const alloc = (account?.payments || []).flatMap((p: any) => p.allocations || []).some((a: any) => a.charge_id === existing.id);
      if (account?.status === "open" && !alloc && existing.unit_price !== price) {
        await tx.visitCharge.update({ where: { id: existing.id }, data: { unit_price: price, label: doctorName } });
        if (account.payer_type && account.payer_type !== "cash") await syncInsuranceAmountsTx(tx, account.id);
      }
    }
    return existing;
  }
  return addVisitCharge(tx, context, { source: `consultation:${appointmentId}`, category: "consultation", label: doctorName, ...(price != null ? { price } : { tariff: "consultation" }) });
}

export async function syncConsultationCharge(id: number) {
  const account = await prisma.visitAccount.findUnique({ where: { id } });
  if (!account || account.status !== "open") return;
  // Standalone accounts sync their own appointment; admission accounts
  // carry the consultation charges of every appointment linked to the
  // admission (inpatient appointments / emergencies).
  let appointmentIds: number[] = [];
  if (account.appointment_id) appointmentIds.push(account.appointment_id);
  if (account.admission_id) {
    const linked = await prisma.appointment.findMany({ where: { ipd_admission_id: account.admission_id }, select: { id: true } });
    for (const row of linked) if (!appointmentIds.includes(row.id)) appointmentIds.push(row.id);
  }
  for (const apptId of appointmentIds) {
    const appt = await prisma.appointment.findUnique({ where: { id: apptId }, include: { doctor: true } });
    if (!appt) continue;
    const doctorFee = Number((appt as any)?.doctor?.appointment_fee ?? (appt as any)?.doctor?.consultation_fee ?? 0);
    if (!(doctorFee > 0)) continue;
    const price = Math.round(doctorFee);
    const charge = await prisma.visitCharge.findUnique({ where: { source_key: `consultation:${apptId}` } });
    if (!charge || charge.account_id !== account.id) continue;
    const alloc = await prisma.visitPaymentAllocation.findFirst({ where: { charge_id: charge.id } });
    if (alloc) continue;
    if (charge.unit_price === price) continue;
    await prisma.visitCharge.update({ where: { id: charge.id }, data: { unit_price: price } });
  }
}

/** Resolve only an unambiguous active encounter; never guess between visits. */
export async function resolveVisitContext(tx: Tx, patientId: number, context: Context = {}) {
  if (context.appointmentId && context.admissionId) throw badRequest("Choose an appointment or admission.");
  if (context.admissionId) {
    const admission = await tx.ipdAdmission.findUnique({ where: { id: context.admissionId } });
    if (!admission || admission.patient_id !== patientId || admission.status !== "admitted") throw badRequest("Select this patient's active admission.");
    return context;
  }
  if (context.appointmentId) {
    const appointment = await tx.appointment.findUnique({ where: { id: context.appointmentId } });
    if (!appointment || appointment.patient_id !== patientId || appointment.deleted_at || ["cancelled", "rejected", "expired"].includes(appointment.status)) throw badRequest("Select this patient's appointment.");
    if (appointment.ipd_admission_id) {
      // An appointment linked to an IPD admission bills to the admission's
      // visit account; treat the admission as the encounter.
      const admission = await tx.ipdAdmission.findUnique({ where: { id: appointment.ipd_admission_id } });
      if (!admission || admission.patient_id !== patientId || admission.status !== "admitted") throw badRequest("Select this patient's active admission.");
      return { admissionId: admission.id };
    }
    return context;
  }
  const admissions = await tx.ipdAdmission.findMany({ where: { patient_id: patientId, status: "admitted" }, take: 2 });
  // Admission-linked appointments are part of the admission's visit and do
  // not count as separate encounters (otherwise an admitted patient with an
  // inpatient appointment would look ambiguous).
  const appointments = await tx.appointment.findMany({ where: { patient_id: patientId, checked_in_at: { not: null }, status: { in: ["accepted", "in_progress"] }, deleted_at: null, ipd_admission_id: null }, take: 2 });
  if (admissions.length + appointments.length === 1) {
    return admissions.length ? { admissionId: admissions[0].id } : { appointmentId: appointments[0].id };
  }
  if (admissions.length + appointments.length > 1) {
    throw badRequest("Select the patient's appointment or admission for billing.");
  }
  const openAccounts = await tx.visitAccount.findMany({ where: { patient_id: patientId, status: "open" }, orderBy: { id: "desc" }, take: 2 });
  if (openAccounts.length === 1) {
    const a = openAccounts[0];
    if (a.admission_id) return { admissionId: a.admission_id };
    if (a.appointment_id) return { appointmentId: a.appointment_id };
  }
  throw badRequest("No active visit bill found for this patient. Check in/admit the patient first.");
}

export async function linkPharmacyCharge(tx: Tx, patientId: number, context: Context, billId: number, label: string, amount: number, category = "medicine") {
  const resolved = await resolveVisitContext(tx, patientId, context);
  return addVisitCharge(tx, resolved, { source: `pharmacy_bill:${billId}`, category, label, price: Math.round(amount) });
}

export const labTariffCode = (name: string) => "lab:" + name.toLowerCase().trim().replace(/[^a-z0-9]+/g, "_").slice(0, 76);

const VITAL_TARIFF_TESTS: Array<[string, string]> = [
  ["systolic_bp", "Systolic (mmHg)"],
  ["diastolic_bp", "Diastolic (mmHg)"],
  ["pulse_bpm", "Pulse (bpm)"],
  ["temperature_c", "Temperature (°C)"],
  ["spo2_percent", "SpO₂ (%)"],
  ["glucose_mg_dl", "Glucose (mg/dL)"],
  ["weight_kg", "Weight (kg)"],
  ["height_cm", "Height (cm)"],
];

const VITAL_PRICE_FIELDS = [
  "systolic_bp", "diastolic_bp", "pulse_bpm", "temperature_c",
  "spo2_percent", "glucose_mg_dl", "weight_kg", "height_cm",
] as const;

const vitalPriceSelect = Object.fromEntries(VITAL_PRICE_FIELDS.map((field) => [field, true]));

const activeVitalTariffPrice = async (client: Tx, code: string): Promise<number | null> => {
  const tariff = await client.visitTariff.findUnique({ where: { code } });
  if (!tariff?.active) return null;
  return Math.max(0, Math.round(Number(tariff.unit_price || 0)));
};

/**
 * Price a recorded vital reading from Admin -> Charges & Fees -> Test & vital
 * fees (`lab:<normalized measurement>`). Every recorded measurement must have
 * an active tariff; otherwise the charge stays pending for missing admin fees.
 */
export async function resolveVitalChargePrice(client: Tx, vital: Record<string, any> | null | undefined): Promise<number | null> {
  if (!vital) return null;
  const recorded = VITAL_TARIFF_TESTS.filter(([field]) =>
    vital[field] !== null && vital[field] !== undefined && vital[field] !== ""
  );
  if (!recorded.length) return activeVitalTariffPrice(client, "vital");
  let total = 0;
  let matched = 0;
  for (const [, testName] of recorded) {
    const price = await activeVitalTariffPrice(client, labTariffCode(testName));
    if (price !== null) {
      total += price;
      matched += 1;
    }
  }
  if (matched === recorded.length) return total;
  if (matched === 0) return activeVitalTariffPrice(client, "vital");
  return null;
}

export async function cancelLabCharge(tx: Tx, labId: number) {
  const charge = await tx.visitCharge.findUnique({ where: { source_key: `lab_order:${labId}` } });
  if (!charge) return;
  const account = await lockAccount(tx, charge.account_id, { allowClosed: true });
  const paid = (account.payments || []).reduce((n: number, p: any) => n + (p.allocations || []).reduce((a: number, x: any) => a + (x.charge_id === charge.id ? x.amount : 0), 0), 0);
  if (paid > 0) throw conflict("This lab charge already has payments. Resolve the payment before cancelling.");
  if (account.status === "closed") throw conflict("This visit bill is closed.");
  const updated = await tx.visitCharge.update({ where: { id: charge.id }, data: { unit_price: 0, label: ("Cancelled: " + charge.label).slice(0, 200) } });
  if (account.payer_type && account.payer_type !== "cash") await syncInsuranceAmountsTx(tx, account.id);
  return updated;
}

export async function restoreLabCharge(tx: Tx, labId: number, label: string) {
  const charge = await tx.visitCharge.findUnique({ where: { source_key: `lab_order:${labId}` } });
  if (!charge) return;
  const account = await tx.visitAccount.findUnique({ where: { id: charge.account_id } });
  if (!account || account.status !== "open") return;
  const alloc = await tx.visitPaymentAllocation.findFirst({ where: { charge_id: charge.id } });
  if (alloc) return;
  const cleaned = String(charge.label || label).replace(/^Cancelled:\s*/i, "").slice(0, 200) || label.slice(0, 200);
  const tariff = await tx.visitTariff.findUnique({ where: { code: labTariffCode(label) } });
  const price = tariff?.active ? tariff.unit_price : null;
  const updated = await tx.visitCharge.update({ where: { id: charge.id }, data: { label: cleaned, unit_price: price } });
  if (account.payer_type && account.payer_type !== "cash") await syncInsuranceAmountsTx(tx, account.id);
  return updated;
}

/**
 * Price existing pending lab charges once a matching `lab:<normalized>` tariff
 * exists (for example after the admin creates the tariff). Safe to rerun.
 */
export async function syncPendingLabChargePrices(accountId?: number) {
  const where: any = { unit_price: null, source_key: { startsWith: "lab_order:" } };
  if (accountId) where.account_id = accountId;
  const charges = await prisma.visitCharge.findMany({ where });
  const touchedAccounts = new Set<number>();
  for (const charge of charges) {
    const labId = Number(charge.source_key.split(":")[1]);
    if (!Number.isSafeInteger(labId) || labId <= 0) continue;
    const lab = await prisma.labOrder.findUnique({ where: { id: labId }, select: { test_name: true, status: true } });
    if (!lab || lab.status === "cancelled") continue;
    const code = labTariffCode(lab.test_name);
    const tariff = await prisma.visitTariff.findUnique({ where: { code } });
    if (!tariff || !tariff.active) continue;
    // Never re-price a charge that already has a payment allocation.
    const allocated = await prisma.visitPaymentAllocation.findFirst({ where: { charge_id: charge.id } });
    if (allocated) continue;
    await prisma.visitCharge.update({ where: { id: charge.id }, data: { unit_price: tariff.unit_price } });
    touchedAccounts.add(charge.account_id);
  }
  if (touchedAccounts.size && typeof (prisma as any).visitAccount?.findUnique === "function") {
    for (const id of touchedAccounts) {
      const acct = await (prisma as any).visitAccount.findUnique({ where: { id }, select: { payer_type: true } }).catch(() => null);
      if (acct && acct.payer_type && acct.payer_type !== "cash") {
        await syncInsuranceAmountsTx(prisma as any, id).catch(() => null);
      }
    }
  }
}

export async function syncPendingTariffPrices(accountId?: number) {
  const where: any = { unit_price: null };
  if (accountId) where.account_id = accountId;
  const charges = await prisma.visitCharge.findMany({ where });
  const touchedAccounts = new Set<number>();
  for (const charge of charges) {
    let price: number | null = null;
    const source = String(charge.source_key || "");
    if (source.startsWith("vital:")) {
      const vitalId = Number(source.split(":")[1]);
      if (!Number.isSafeInteger(vitalId) || vitalId <= 0) continue;
      const vital = await prisma.vital.findUnique({ where: { id: vitalId }, select: vitalPriceSelect }).catch(() => null);
      price = await resolveVitalChargePrice(prisma, vital);
      if (price === null) continue;
    } else {
      let code: string | null = null;
      if (source.startsWith("consultation:")) code = "consultation";
      else if (source.startsWith("bed:")) code = "bed_day";
      else if (source.startsWith("lab_order:")) continue; // handled by syncPendingLabChargePrices
      else if (charge.category === "vital") code = "vital";
      else if (charge.category === "consultation") code = "consultation";
      else if (charge.category === "bed") code = "bed_day";
      if (!code) continue;
      price = await activeVitalTariffPrice(prisma, code);
      if (price === null) continue;
    }
    const allocated = await prisma.visitPaymentAllocation.findFirst({ where: { charge_id: charge.id } });
    if (allocated) continue;
    await prisma.visitCharge.update({ where: { id: charge.id }, data: { unit_price: price } });
    touchedAccounts.add(charge.account_id);
  }
  if (touchedAccounts.size && typeof (prisma as any).visitAccount?.findUnique === "function") {
    for (const id of touchedAccounts) {
      const acct = await (prisma as any).visitAccount.findUnique({ where: { id }, select: { payer_type: true } }).catch(() => null);
      if (acct && acct.payer_type && acct.payer_type !== "cash") {
        await syncInsuranceAmountsTx(prisma as any, id).catch(() => null);
      }
    }
  }
}

export async function visitBillDetail(actor: AuthUser, id: number) {
  if (!billingRoles.includes(actor.role)) throw forbidden();
  await syncBedCharges(id);
  await syncVitalCharges(id);
  await syncLabCharges(id);
  await syncConsultationCharge(id);
  await syncPendingLabChargePrices(id);
  await syncPendingTariffPrices(id);
  const account = await prisma.visitAccount.findUnique({ where: { id }, include: ledgerIncludes });
  if (!account) throw notFound("Visit bill not found.");
  const patient = await prisma.user.findUnique({ where: { id: account.patient_id }, select: { id: true, first_name: true, last_name: true, username: true, email: true, phone: true } });
  let appointment: any = null;
  let admission: any = null;
  let doctor_name: string | null = null;
  try {
    if (account.appointment_id) {
      appointment = await prisma.appointment.findUnique({
        where: { id: account.appointment_id },
        select: { id: true, appointment_type: true, status: true, doctor_id: true },
      });
      if (appointment?.doctor_id) {
        const doc = await prisma.doctor.findUnique({ where: { id: appointment.doctor_id }, select: { user: { select: { first_name: true, last_name: true } } } });
        doctor_name = [doc?.user?.first_name, doc?.user?.last_name].filter(Boolean).join(" ") || null;
      }
    }
    if (account.admission_id) {
      admission = await prisma.ipdAdmission.findUnique({ where: { id: account.admission_id }, select: { id: true, admission_number: true, status: true } });
    }
  } catch {
    // enrichment is optional
  }
  let report: any;
  try { report = await clinicalReconciliation(account); } catch { report = { ...account, ...summarizeBill(account), charges: account.charges || [], payments: account.payments || [] }; }
  if (account.payer_type && account.payer_type !== "cash") {
    await syncInsuranceAmountsTx(prisma as any, id).catch(() => null);
  }
  return { ...report, patient, appointment, admission, doctor_name };
}

export async function listVisitBills(actor: AuthUser, opts?: { includeIpd?: boolean; appointmentId?: number; admissionId?: number }) {
  if (!billingRoles.includes(actor.role)) throw forbidden();
  const where: any = opts?.appointmentId ? { appointment_id: opts.appointmentId }
    : opts?.admissionId ? { admission_id: opts.admissionId }
    : opts?.includeIpd ? {}
    : { kind: { not: "IPD" as const }, admission_id: null };
  let rows = await prisma.visitAccount.findMany({ where, include: { charges: true, payments: true, insurance_claim: true }, orderBy: { id: "desc" }, take: 200 });
  // Only refresh bed charges for IPD-inclusive views; OPD list doesn't need IPD bed sync.
  if (opts?.includeIpd && await refreshOpenBedAccounts(rows)) {
    rows = await prisma.visitAccount.findMany({ where, include: { charges: true, payments: true, insurance_claim: true }, orderBy: { id: "desc" }, take: 200 });
  }
  const patients = await prisma.user.findMany({
    where: { id: { in: [...new Set(rows.map(r => r.patient_id))] } },
    select: { id: true, first_name: true, last_name: true, username: true },
  });
  const names = new Map(patients.map(p => [p.id, [p.first_name, p.last_name].filter(Boolean).join(" ") || p.username || "Patient"]));
  return rows.map(row => {
    const totals = summarizeBill(row);
    return {
      id: row.id,
      patient_id: row.patient_id,
      patient_name: names.get(row.patient_id) || "Patient",
      kind: row.kind,
      appointment_id: row.appointment_id,
      admission_id: row.admission_id,
      status: row.status,
      review_required: row.review_required,
      ...totals,
    };
  });
}

/** Pharmacy and procedure charges grouped by their actual visit. */
export async function listReceptionPharmacyCharges(actor: AuthUser, category: string) {
  if (!billingRoles.includes(actor.role)) throw forbidden();
  if (!["all", "medicine", "procedure"].includes(category)) throw badRequest("Invalid charge category.");
  const categories = category === "all" ? ["medicine", "procedure"] : [category];
  const accounts = await prisma.visitAccount.findMany({
    where: { charges: { some: { category: { in: categories } } } },
    select: {
      id: true, patient_id: true, kind: true, appointment_id: true, admission_id: true,
      status: true, review_required: true,
      payer_type: true, insurance_copay_percent: true, insurance_status: true,
      charges: { orderBy: { id: "asc" }, select: { id: true, source_key: true, category: true, label: true, quantity: true, unit_price: true } },
      payments: { select: { amount: true, allocations: { select: { amount: true, charge_id: true } } } },
    },
    orderBy: { id: "desc" }, take: 200,
  });
  const patients = await prisma.user.findMany({
    where: { id: { in: [...new Set(accounts.map(a => a.patient_id))] } },
    select: { id: true, first_name: true, last_name: true, username: true },
  });
  const names = new Map(patients.map(p => [p.id, [p.first_name, p.last_name].filter(Boolean).join(" ") || p.username]));
  const pharmacyBillIds = accounts.flatMap(a => (a.charges || [])
    .filter((c: any) => categories.includes(c.category) && typeof c.source_key === "string" && /^pharmacy_bill:\d+$/.test(c.source_key))
    .map((c: any) => Number(c.source_key.split(":")[1])));
  const pharmacyBills = pharmacyBillIds.length ? await prisma.pharmacyBill.findMany({
    where: { id: { in: pharmacyBillIds } },
    select: {
      id: true,
      dispense: { select: { items: { select: { quantity: true, total_price: true, medicine: { select: { name: true } } } } } },
      equipment_usages: { select: { quantity: true, total_price: true, equipment: { select: { name: true } } } },
    },
  }) : [];
  const billsById = new Map(pharmacyBills.map(b => [b.id, b]));
  const rows = accounts.flatMap(account => {
    const allocations = allocatedByCharge(account.payments.flatMap((p: any) => p.allocations || []));
    const splits = splitChargesInsurance(account.charges || [], (account as any).payer_type, (account as any).insurance_copay_percent);
    return (account.charges || []).map((c: any, index: number) => ({ c, split: splits[index] })).filter(({ c }: any) => categories.includes(c.category)).map(({ c, split }: any) => {
      const total = c.unit_price === null || c.unit_price === undefined ? null : c.quantity * c.unit_price;
      const paid = allocations.get(c.id) || 0;
      const patientBalance = total === null ? null : Math.max(0, split.patient_due - Math.min(paid, split.patient_due));
      const src = typeof c.source_key === "string" ? c.source_key : "";
      const bill = src.startsWith("pharmacy_bill:") ? billsById.get(Number(src.split(":")[1])) : null;
      return {
        id: c.id, legacy_bill_id: null as number | null, account_id: account.id, patient_id: account.patient_id,
        patient_name: names.get(account.patient_id) || "Patient", kind: account.kind,
        appointment_id: account.appointment_id, admission_id: account.admission_id,
        category: c.category, label: c.label, quantity: c.quantity, total, paid,
        items: bill ? (c.category === "procedure"
          ? (bill.equipment_usages || []).map((u: any) => ({ name: u?.equipment?.name || "Procedure", quantity: u?.quantity ?? 0, total: u?.total_price ?? 0 }))
          : ((bill.dispense?.items || []) as any[]).map((i: any) => ({ name: i?.medicine?.name || "Medicine", quantity: i?.quantity ?? 0, total: i?.total_price ?? 0 }))) : [],
        balance: patientBalance,
        covered_amount: split.covered,
        patient_due_amount: split.patient_due,
        coverage: split.coverage,
        status: total === null ? "pricing_pending" : patientBalance !== null && patientBalance <= 0 ? "paid" : paid > 0 ? "partial" : "unpaid",
        can_pay: account.status === "open" && (patientBalance === null || patientBalance > 0),
      };
    });
  });
  // Older pharmacy bills may predate visit accounts. Keep them visible.
  const legacy = await prisma.pharmacyBill.findMany({
    select: {
      id: true, patient_id: true, total_amount: true, paid_amount: true, status: true,
      dispense: { select: {
        patient_id: true, appointment_id: true, admission_id: true,
        patient: { select: { first_name: true, last_name: true, username: true } },
        items: { select: { quantity: true, total_price: true, medicine: { select: { name: true } } } },
      } },
      equipment_usages: { select: { quantity: true, total_price: true, equipment: { select: { name: true } } } },
    },
    orderBy: { id: "desc" }, take: 200,
  });
  const linked = legacy.length ? await prisma.visitCharge.findMany({
    where: { source_key: { in: legacy.map(b => `pharmacy_bill:${b.id}`) } }, select: { source_key: true },
  }) : [];
  const linkedKeys = new Set(linked.map(c => c.source_key));
  const oldRows = legacy.filter((b: any) => !linkedKeys.has(`pharmacy_bill:${b.id}`))
    .filter((b: any) => {
      const items = b?.dispense?.items || [];
      const usages = b?.equipment_usages || [];
      return category === "all" || (category === "medicine" ? items.length > 0 : usages.length > 0);
    })
    .map((b: any) => {
      const patient = b?.dispense?.patient;
      const items = b?.dispense?.items || [];
      const usages = b?.equipment_usages || [];
      return {
        id: -b.id, legacy_bill_id: b.id, account_id: 0, patient_id: b.patient_id ?? b?.dispense?.patient_id ?? 0,
        patient_name: patient ? ([patient.first_name, patient.last_name].filter(Boolean).join(" ") || patient.username) : "Patient",
        kind: b?.dispense?.admission_id ? "IPD" : "OPD", appointment_id: b?.dispense?.appointment_id ?? null, admission_id: b?.dispense?.admission_id ?? null,
        category: category === "procedure" ? "procedure" : "medicine", label: `Legacy bill #${b.id}`, quantity: 1,
        total: b.total_amount, paid: b.paid_amount, balance: Math.max(0, Number(b.total_amount || 0) - Number(b.paid_amount || 0)),
        status: b.status, can_pay: b.status !== "paid",
        items: [
          ...items.filter(() => category !== "procedure").map((i: any) => ({ name: i?.medicine?.name || "Medicine", quantity: i?.quantity ?? 0, total: i?.total_price ?? 0 })),
          ...usages.filter(() => category !== "medicine").map((i: any) => ({ name: i?.equipment?.name || "Procedure", quantity: i?.quantity ?? 0, total: i?.total_price ?? 0 })),
        ],
      };
    });
  return [...rows, ...oldRows];
}

function patientClaimView(claim: any, accountId: number) {
  if (!claim) return null;
  return {
    claim_no: claim.claim_no || `IC-${String(accountId).padStart(6, "0")}`,
    status: claim.status || "pending",
    status_label: claimStatusLabel(claim.status),
    reference: claim.reference || "",
    amount_claimed: Number(claim.amount_claimed || 0),
    amount_approved: Number(claim.amount_approved || 0),
    submitted_at: claim.submitted_at ?? null,
    paid_at: claim.paid_at ?? null,
  };
}

function patientInsuranceView(account: any, totals: ReturnType<typeof summarizeBill>) {
  const payer = normalizePayerType(account.payer_type);
  return {
    payer_type: payer,
    status: normalizeInsuranceStatus(account.insurance_status, payer),
    provider: account.insurance_provider || "",
    scheme: account.insurance_scheme || "",
    member_no: account.insurance_member_no || "",
    policy_no: account.insurance_policy_no || "",
    relationship: account.insurance_relationship || "self",
    employer: account.insurance_employer || "",
    valid_from: account.insurance_valid_from ?? null,
    valid_to: account.insurance_valid_to ?? null,
    auth_no: account.insurance_auth_no || "",
    notes: account.insurance_notes || "",
    copay_percent: totals.copay_percent,
    copay_amount: totals.copay_amount,
    covered_amount: totals.covered_amount,
    patient_due_amount: totals.patient_due_amount,
    patient_balance: totals.balance,
  };
}

/** Patient-facing bill history, including receipts for the signed-in patient. */
export async function myVisitBills(actor: AuthUser, id?: number) {
  if (actor.role !== "patient") throw forbidden();
  if (id) {
    const include = { ...ledgerIncludes, insurance_claim: true };
    const account = await prisma.visitAccount.findFirst({ where: { id, patient_id: actor.id }, include });
    if (!account) throw notFound("Visit bill not found.");
    await syncBedCharges(id);
    await syncVitalCharges(id);
    await syncLabCharges(id);
    await syncPendingLabChargePrices(id);
    await syncPendingTariffPrices(id);
    const refreshed = await prisma.visitAccount.findFirst({ where: { id, patient_id: actor.id }, include });
    if (!refreshed) throw notFound("Visit bill not found.");
    const totals = summarizeBill(refreshed);
    const detail = await clinicalReconciliation(refreshed);
    return {
      ...detail,
      insurance: patientInsuranceView(refreshed, totals),
      claim: patientClaimView((refreshed as any).insurance_claim, refreshed.id),
    };
  }
  let rows = await prisma.visitAccount.findMany({
    where: { patient_id: actor.id },
    include: { charges: true, payments: true, insurance_claim: true },
    orderBy: { id: "desc" },
    take: 200,
  });
  if (await refreshOpenBedAccounts(rows)) {
    rows = await prisma.visitAccount.findMany({
      where: { patient_id: actor.id },
      include: { charges: true, payments: true, insurance_claim: true },
      orderBy: { id: "desc" },
      take: 200,
    });
  }
  return rows.map((a: any) => {
    const totals = summarizeBill(a);
    return {
      id: a.id,
      kind: a.kind,
      appointment_id: a.appointment_id,
      admission_id: a.admission_id,
      status: a.status,
      ...totals,
      insurance: patientInsuranceView(a, totals),
      claim: patientClaimView(a.insurance_claim, a.id),
    };
  });
}

/** Encounter worklists for staff. Clinical views return workflow status only. */
export async function staffVisitWorklist(actor: AuthUser) {
  if (!["doctor", "nurse", "lab_technician", ...billingRoles].includes(actor.role)) throw forbidden();
  let where: any = { status: "open" };
  let tasks: Array<{ id: number; appointment_id: number | null; admission_id: number | null }> = [];
  if (actor.role === "doctor") {
    const doctor = await prisma.doctor.findUnique({ where: { user_id: actor.id }, select: { id: true } });
    if (!doctor) return [];
    const [appointments, admissions] = await Promise.all([
      prisma.appointment.findMany({ where: { doctor_id: doctor.id, deleted_at: null }, select: { id: true } }),
      prisma.ipdAdmission.findMany({ where: { referring_doctor_id: doctor.id, status: "admitted" }, select: { id: true } }),
    ]);
    where.OR = [{ appointment_id: { in: appointments.map(a => a.id) } }, { admission_id: { in: admissions.map(a => a.id) } }];
  } else if (actor.role === "lab_technician") {
    const orders = await prisma.labOrder.findMany({
      where: { status: { in: ["ordered", "in_progress"] } },
      select: { id: true, appointment_id: true, ipd_admission_id: true },
    });
    tasks = orders.map(o => ({ id: o.id, appointment_id: o.appointment_id, admission_id: o.ipd_admission_id }));
    where.OR = [
      { appointment_id: { in: orders.flatMap(o => o.appointment_id ? [o.appointment_id] : []) } },
      { admission_id: { in: orders.flatMap(o => o.ipd_admission_id ? [o.ipd_admission_id] : []) } },
    ];
  } else if (actor.role === "pharmacist") {
    const prescriptions = await prisma.prescription.findMany({
      where: { appointment_id: { not: null } },
      select: { id: true, appointment_id: true, items: { select: { quantity: true, dispensed_qty: true } } },
    });
    const pending = prescriptions.filter(p => p.items.some(i => (i.quantity ?? 0) > i.dispensed_qty));
    tasks = pending.map(p => ({ id: p.id, appointment_id: p.appointment_id, admission_id: null }));
    where.appointment_id = { in: pending.flatMap(p => p.appointment_id ? [p.appointment_id] : []) };
  }
  const accounts = await prisma.visitAccount.findMany({ where, include: { charges: true, payments: true }, orderBy: { id: "desc" }, take: 200 });
  const patients = await prisma.user.findMany({ where: { id: { in: [...new Set(accounts.map(a => a.patient_id))] } }, select: { id: true, first_name: true, last_name: true, username: true } });
  const names = new Map(patients.map(p => [p.id, [p.first_name, p.last_name].filter(Boolean).join(" ") || p.username]));
  return accounts.map(a => ({
    id: a.id, patient_id: a.patient_id, patient_name: names.get(a.patient_id) || "Patient",
    kind: a.kind, appointment_id: a.appointment_id, admission_id: a.admission_id, status: a.status,
    payment_status: summarizeBill(a).payment_status,
    ...(["lab_technician", "pharmacist"].includes(actor.role) ? {
      task_ids: tasks.filter(t => (a.appointment_id && t.appointment_id === a.appointment_id) || (a.admission_id && t.admission_id === a.admission_id)).map(t => t.id),
    } : {}),
    ...(billingRoles.includes(actor.role) ? { totals: summarizeBill(a) } : {}),
  }));
}

export async function listPendingCheckIns(actor: AuthUser) {
  if (!cashierRoles.includes(actor.role)) throw forbidden();
  return prisma.appointment.findMany({
    where: { consultation_started_at: { not: null }, status: { notIn: ["done", "cancelled", "rejected", "expired"] }, deleted_at: null },
    select: {
      id: true, start_time: true, appointment_date: true, appointment_type: true, status: true,
      consultation_started_at: true,
      patient: { select: { first_name: true, last_name: true, username: true } },
      doctor: { select: { user: { select: { first_name: true, last_name: true } } } },
    },
    orderBy: [{ appointment_date: "desc" }, { start_time: "asc" }], take: 200,
  });
}

async function lockAccount(tx: Tx, id: number, opts?: { allowClosed?: boolean }) {
  await tx.$queryRaw`SELECT id FROM visit_account WHERE id = ${id} FOR UPDATE`;
  const account = await tx.visitAccount.findUnique({ where: { id }, include: ledgerIncludes });
  if (!account) throw notFound("Visit bill not found.");
  if (account.status !== "open" && !opts?.allowClosed) throw conflict("This visit bill is closed.");
  return account;
}

function patientDueCap(account: any): ((charge: any) => number) | undefined {
  const summary = summarizeBill(account);
  if (summary.payer_type === "cash") return undefined;
  const charges: any[] = account.charges || [];
  const splits = splitChargesInsurance(charges, summary.payer_type, summary.copay_percent);
  const caps = new Map<any, number>();
  charges.forEach((charge: any, i: number) => {
    caps.set(charge.id, splits[i]?.patient_due ?? 0);
    // planAllocations may receive object copies; key on a stable signature too.
    caps.set(`${charge.id}:${charge.quantity}:${charge.unit_price}`, splits[i]?.patient_due ?? 0);
  });
  return (charge: any) => {
    if (charge.unit_price == null) return 0;
    if (caps.has(charge.id)) return caps.get(charge.id) as number;
    const key = `${charge.id}:${charge.quantity}:${charge.unit_price}`;
    if (caps.has(key)) return caps.get(key) as number;
    return 0;
  };
}

async function ensurePaymentAllocations(tx: Tx, account: any) {
  const charges = [...(account.charges || [])].sort((a: any, b: any) => a.id - b.id);
  const allocations: Allocation[] = (account.payments || []).flatMap((p: any) => p.allocations || []);
  const byCharge = allocatedByCharge(allocations);
  const capFor = patientDueCap(account);
  let changed = false;
  for (const payment of (account.payments || [])) {
    const used = (payment.allocations || []).reduce((n: number, a: any) => n + Number(a.amount || 0), 0);
    let remaining = Math.max(0, Number(payment.amount || 0) - used);
    if (remaining <= 0) continue;
    for (const charge of charges) {
      if (remaining <= 0) break;
      if (charge.unit_price == null) continue;
      const gross = Number(charge.quantity || 0) * Number(charge.unit_price || 0);
      const chargeTotal = capFor ? capFor(charge) : Math.max(0, gross - Math.min(gross, Number(charge.adjustment_amount || 0)));
      const already = byCharge.get(charge.id) || 0;
      const room = Math.max(0, chargeTotal - already);
      if (room <= 0) continue;
      const apply = Math.min(remaining, room);
      const existing = (payment.allocations || []).find((a: any) => a.charge_id === charge.id);
      if (existing) {
        await tx.visitPaymentAllocation.update({ where: { payment_id_charge_id: { payment_id: payment.id, charge_id: charge.id } }, data: { amount: Number(existing.amount || 0) + apply } });
        existing.amount = Number(existing.amount || 0) + apply;
      } else {
        const created = await tx.visitPaymentAllocation.create({ data: { payment_id: payment.id, charge_id: charge.id, amount: apply, note: "Auto-allocated" } });
        payment.allocations = [...(payment.allocations || []), created];
      }
      byCharge.set(charge.id, already + apply);
      remaining -= apply;
      changed = true;
    }
  }
  if (!changed) return account;
  return tx.visitAccount.findUnique({ where: { id: account.id }, include: ledgerIncludes });
}

export async function recordVisitPayment(actor: AuthUser, id: number, body: any) {
  if (!cashierRoles.includes(actor.role) && actor.role !== "doctor") throw forbidden("Reception, a doctor, or an administrator must record payments.");
  const amount = money(body?.amount);
  const rawKey = String(body?.request_key ?? "");
  const chargeId = body?.charge_id == null ? null : validId(body.charge_id);
  if (body?.charge_id != null && !chargeId) throw badRequest("Invalid charge.");
  if (rawKey.startsWith("charge_")) throw badRequest("Invalid payment reference.");
  const key = chargeId ? `charge_${chargeId}_${rawKey}` : rawKey;
  const method = String(body?.method ?? "");
  if (!amount || !/^[a-zA-Z0-9_-]{8,100}$/.test(key) || !["cash", "mobile_money", "card", "bank"].includes(method)) throw badRequest("Enter a payment amount, method and reference.");
  await syncBedCharges(id);
  return prisma.$transaction(async tx => {
    let account = await lockAccount(tx, id, { allowClosed: true });
    if (account.status === "closed") return account;
    // review_required no longer blocks billing actions.
    const prior = await tx.visitPayment.findUnique({ where: { request_key: key } });
    if (prior) {
      if (prior.account_id !== id || prior.amount !== amount || prior.method !== method) throw conflict("Payment reference already used.");
      return prior;
    }
    account = await ensurePaymentAllocations(tx, account) || account;
    const totals = summarizeBill(account);
    if (totals.balance <= 0) throw badRequest("This bill has no outstanding balance.");
    if (amount !== totals.balance) throw badRequest("Confirm the full outstanding balance payment.");
    const existing: Allocation[] = (account.payments || []).flatMap((p: any) => p.allocations || []);
    const plan = planAllocations(account.charges, existing, amount, chargeId, patientDueCap(account));
    if (plan.remaining) throw badRequest("Payment could not be fully allocated to priced charges.");
    return tx.visitPayment.create({ data: { account_id: id, request_key: key, amount, method, received_by: actor.id,
      allocations: { create: plan.allocations.map(a => ({ ...a, recorded_by: actor.id, note: "Auto-allocated" })) } } });
  });
}

export async function priceVisitCharge(actor: AuthUser, id: number, chargeId: number, value: unknown) {
  if (!cashierRoles.includes(actor.role)) throw forbidden();
  const price = money(value);
  return prisma.$transaction(async tx => {
    const account = await lockAccount(tx, id);
    const charge = await tx.visitCharge.findFirst({ where: { id: chargeId, account_id: id } });
    if (!charge) throw notFound("Charge not found.");
    if (charge.unit_price !== null) throw conflict("A priced charge cannot be overwritten.");
    const updated = await tx.visitCharge.update({ where: { id: chargeId }, data: { unit_price: price } });
    if (account?.payer_type && account.payer_type !== "cash") {
      await syncInsuranceAmountsTx(tx, id);
    }
    return updated;
  });
}

export async function handoffVisitBillToReception(actor: AuthUser, id: number) {
  if (!["doctor", "admin", "reception"].includes(actor.role)) throw forbidden();
  const account = await prisma.visitAccount.findUnique({ where: { id }, select: { id: true, patient_id: true, appointment_id: true, status: true } });
  if (!account) throw notFound("Visit bill not found.");
  const patient = await prisma.user.findUnique({ where: { id: account.patient_id }, select: { first_name: true, last_name: true, username: true } });
  const name = [patient?.first_name, patient?.last_name].filter(Boolean).join(" ").trim() || patient?.username || `Patient #${account.patient_id}`;
  const receptionUsers = await prisma.user.findMany({ where: { role: "reception" }, select: { id: true } });
  const message = `Appointment completed for ${name}. Please confirm payment for visit bill #${account.id}.`;
  await Promise.all(receptionUsers.map((u) => notify(u.id, "visit_billing", message, account.appointment_id ?? account.id)));
  return { ok: true, notified: receptionUsers.length, account_id: account.id };
}

export async function dischargeSummary(actor: AuthUser, id: number) {
  if (!["admin", "reception", "doctor", "nurse", "lab_technician"].includes(actor.role)) throw forbidden();
  await syncBedCharges(id);
  await syncVitalCharges(id);
  await syncLabCharges(id);
  await syncConsultationCharge(id);
  await syncPendingLabChargePrices(id);
  await syncPendingTariffPrices(id);
  const account = await prisma.visitAccount.findUnique({ where: { id }, include: ledgerIncludes });
  if (!account) throw notFound("Visit bill not found.");
  const patient = await prisma.user.findUnique({
    where: { id: account.patient_id },
    select: {
      id: true, first_name: true, last_name: true, username: true, email: true, phone: true,
      patient: { select: { gender: true, date_of_birth: true } },
    },
  });
  const appointment = account.appointment_id ? await prisma.appointment.findUnique({
    where: { id: account.appointment_id },
    include: { doctor: { include: { user: { select: { first_name: true, last_name: true, phone: true, email: true } } } } },
  }) : null;
  const admission = account.admission_id ? await prisma.ipdAdmission.findUnique({ where: { id: account.admission_id } }) : null;
  const apptId = account.appointment_id ?? undefined;
  const admId = account.admission_id ?? undefined;
  const patientId = account.patient_id;
  const [treatments, prescriptions, labOrders, vitals, healthRecords] = await Promise.all([
    prisma.medicalTreatment.findMany({
      where: apptId ? { appointment_id: apptId } : { patient_id: patientId },
      orderBy: { created_at: "desc" }, take: 100,
      include: { doctor: { include: { user: { select: { first_name: true, last_name: true } } } }, prescriptions: { include: { items: { orderBy: { sort_order: "asc" } } } } },
    }).catch(() => []),
    prisma.prescription.findMany({
      where: apptId ? { appointment_id: apptId } : { patient_id: patientId },
      orderBy: { created_at: "desc" }, take: 100,
      include: { doctor: { include: { user: { select: { first_name: true, last_name: true } } } }, items: { orderBy: { sort_order: "asc" } } },
    }).catch(() => []),
    prisma.labOrder.findMany({
      where: apptId ? { appointment_id: apptId } : admId ? { ipd_admission_id: admId } : { patient_id: patientId },
      orderBy: { ordered_at: "desc" }, take: 100,
    }).catch(() => []),
    prisma.vital.findMany({
      where: apptId ? { appointment_id: apptId } : admId ? { ipd_admission_id: admId } : { patient_id: patientId },
      orderBy: { recorded_at: "desc" }, take: 100,
    }).catch(() => []),
    prisma.healthRecord.findMany({
      where: apptId ? { appointment_id: apptId } : { patient_id: patientId },
      orderBy: { created_at: "desc" }, take: 100,
    }).catch(() => []),
  ]);
  let report: any;
  try { report = await clinicalReconciliation(account); } catch { report = { ...account, ...summarizeBill(account), charges: account.charges || [], payments: account.payments || [] }; }
  const doctorName = appointment?.doctor?.user ? [appointment.doctor.user.first_name, appointment.doctor.user.last_name].filter(Boolean).join(" ") : null;
  const summary = summarizeBill(account);
  let insurance: any;
  try {
    const rawEvidence = Array.isArray((account as any).insurance_evidence)
      ? ((account as any).insurance_evidence as any[])
      : [];
    const mediaIds = Array.isArray((account as any).insurance_media_ids)
      ? ((account as any).insurance_media_ids as any[]).map(Number)
      : [];
    const evidence = rawEvidence.map((e: any) => ({
      media_id: Number(e?.media_id ?? 0),
      kind: String(e?.kind ?? "evidence"),
      label: String(e?.label ?? "Insurance evidence"),
      filename: String(e?.filename ?? "evidence"),
      content_type: String(e?.content_type ?? "application/octet-stream"),
    }));
    const evidenceRef = evidence.length
      ? evidence.map((e: any) => `${e.label}: ${e.filename} (media #${e.media_id})`).join("; ")
      : mediaIds.length
        ? mediaIds.map((id: number) => `media #${id}`).join(", ")
        : "No evidence attached";
    let claim: any = null;
    if (typeof (prisma as any).insuranceClaim?.findUnique === "function") {
      const row = await (prisma as any).insuranceClaim.findUnique({ where: { account_id: account.id } }).catch(() => null);
      if (row) {
        claim = {
          id: row.id,
          claim_no: row.claim_no || "",
          status: row.status || "",
          reference: row.reference || "",
          amount_claimed: Number(row.amount_claimed || 0),
          amount_approved: Number(row.amount_approved || 0),
          submitted_at: row.submitted_at ?? null,
          paid_at: row.paid_at ?? null,
        };
      }
    }
    insurance = {
      payer_type: summary.payer_type,
      status: summary.insurance_status,
      provider: (account as any).insurance_provider || "",
      scheme: (account as any).insurance_scheme || "",
      member_no: (account as any).insurance_member_no || "",
      policy_no: (account as any).insurance_policy_no || "",
      relationship: (account as any).insurance_relationship || "self",
      employer: (account as any).insurance_employer || "",
      valid_from: (account as any).insurance_valid_from ?? null,
      valid_to: (account as any).insurance_valid_to ?? null,
      auth_no: (account as any).insurance_auth_no || "",
      copay_percent: summary.copay_percent,
      copay_amount: summary.copay_amount,
      covered_amount: summary.covered_amount,
      patient_due_amount: summary.patient_due_amount,
      patient_balance: summary.balance,
      paid: summary.paid,
      total: summary.total,
      notes: (account as any).insurance_notes || "",
      media_ids: mediaIds,
      evidence,
      evidence_reference: evidenceRef,
      claim,
    };
  } catch {
    insurance = {
      payer_type: summary.payer_type,
      status: summary.insurance_status,
      provider: (account as any).insurance_provider || "",
      scheme: (account as any).insurance_scheme || "",
      member_no: (account as any).insurance_member_no || "",
      policy_no: (account as any).insurance_policy_no || "",
      auth_no: (account as any).insurance_auth_no || "",
      copay_percent: summary.copay_percent,
      copay_amount: summary.copay_amount,
      covered_amount: summary.covered_amount,
      patient_due_amount: summary.patient_due_amount,
      patient_balance: summary.balance,
      evidence: [],
      evidence_reference: "No evidence attached",
      claim: null,
    };
  }
  return {
    generated_at: new Date().toISOString(),
    account: report,
    insurance,
    patient,
    appointment: appointment ? {
      id: appointment.id,
      appointment_type: appointment.appointment_type,
      status: appointment.status,
      appointment_date: appointment.appointment_date,
      start_time: appointment.start_time,
      end_time: appointment.end_time,
      reason: (appointment as any).reason,
      notes: (appointment as any).notes,
      checked_in_at: (appointment as any).checked_in_at ?? null,
      consultation_started_at: (appointment as any).consultation_started_at ?? null,
      doctor_name: doctorName,
      doctor: appointment.doctor?.user ? { first_name: appointment.doctor.user.first_name, last_name: appointment.doctor.user.last_name, phone: appointment.doctor.user.phone, email: appointment.doctor.user.email } : null,
    } : null,
    admission: admission ? {
      id: admission.id,
      admission_number: (admission as any).admission_number,
      status: admission.status,
      admission_date: (admission as any).admission_date,
      discharged_at: (admission as any).discharged_at,
      ward: (admission as any).ward,
      bed: (admission as any).bed,
      diagnosis: (admission as any).diagnosis,
    } : null,
    treatments,
    prescriptions,
    lab_orders: labOrders,
    vitals,
    health_records: healthRecords,
  };
}


export async function closeVisitBill(actor: AuthUser, id: number) {
  if (!cashierRoles.includes(actor.role) && actor.role !== "coordinator") throw forbidden();
  await syncBedCharges(id);
  await syncVitalCharges(id);
  await syncLabCharges(id);
  await syncPendingLabChargePrices(id);
  await syncPendingTariffPrices(id);
  const snapshot = await prisma.visitAccount.findUnique({ where: { id }, include: ledgerIncludes });
  if (!snapshot) throw notFound("Visit bill not found.");
  await clinicalReconciliation(snapshot);
  return prisma.$transaction(async tx => {
    let account = await lockAccount(tx, id, { allowClosed: true });
    if (account.status === "closed") return account;
    // review_required no longer blocks billing actions.
    account = await ensurePaymentAllocations(tx, account) || account;
    const totals = summarizeBill(account);
    const allocatedSum = (account.payments || []).flatMap((p: any) => p.allocations || []).reduce((n: number, a: any) => n + Number(a.amount || 0), 0);
    const paidSum = (account.payments || []).reduce((n: number, p: any) => n + Number(p.amount || 0), 0);
    if (allocatedSum < Math.min(paidSum, totals.total)) throw conflict("Allocate all receipts before closing.");
    if (totals.pending || totals.balance > 0) throw conflict("Price all charges and settle the balance before closing.");
    if (account.appointment_id) {
      const appointment = await tx.appointment.findUnique({ where: { id: account.appointment_id } });
      if (appointment && !["done", "cancelled", "rejected"].includes(appointment.status)) throw conflict("Complete the clinical visit before closing its bill.");
    }
    if (account.appointment_id || account.admission_id) {
      const lab = await tx.labOrder.findFirst({ where: {
        ...(account.admission_id ? { ipd_admission_id: account.admission_id } : { appointment_id: account.appointment_id }),
        status: { in: ["ordered", "in_progress"] },
      }, select: { id: true } });
      if (lab) throw conflict("Complete or cancel pending lab orders before closing the bill.");
    }
    if (account.appointment_id) {
      const prescriptions = await tx.prescription.findMany({
        where: { appointment_id: account.appointment_id },
        select: { items: { select: { quantity: true, dispensed_qty: true } } },
      });
      if (prescriptions.some((p: any) => p.items.some((i: any) => (i.quantity ?? 0) > i.dispensed_qty))) {
        throw conflict("Complete pending dispensing before closing the bill.");
      }
    }
    for (const charge of account.charges) {
      if (!charge.source_key.startsWith("pharmacy_bill:")) continue;
      const billId = Number(charge.source_key.split(":")[1]);
      const bill = await tx.pharmacyBill.findUnique({ where: { id: billId }, include: { dispense: { include: { items: true } }, equipment_usages: true } });
      if (!bill) continue;
      for (const line of bill.dispense.items) await tx.pharmacyDispenseItem.update({ where: { id: line.id }, data: { paid_amount: line.total_price } });
      for (const line of bill.equipment_usages) await tx.mediEquipmentUsage.update({ where: { id: line.id }, data: { paid_amount: line.total_price } });
      await tx.pharmacyBill.update({ where: { id: billId }, data: { status: "paid", paid_amount: bill.total_amount, paid_at: new Date() } });
    }
    return tx.visitAccount.update({ where: { id }, data: { status: "closed", closed_at: new Date() } });
  });
}

export async function reviewImportedBill(actor: AuthUser, id: number) {
  if (actor.role !== "admin") throw forbidden();
  const account = await prisma.visitAccount.findUnique({ where: { id } });
  if (!account) throw notFound("Visit bill not found.");
  return prisma.visitAccount.update({ where: { id }, data: { review_required: false, reconciled_at: new Date(), reconciled_by: actor.id } });
}

export async function allocateHistoricalPayment(actor: AuthUser, id: number, body: any) {
  if (!cashierRoles.includes(actor.role)) throw forbidden();
  const paymentId = validId(body?.payment_id), chargeId = validId(body?.charge_id);
  const amount = money(body?.amount);
  const note = String(body?.note ?? "").trim().slice(0, 200);
  if (!paymentId || !chargeId || !amount || !note) throw badRequest("Select a receipt and charge, and enter an amount and reason.");
  return prisma.$transaction(async tx => {
    const account = await lockAccount(tx, id);
    // allow allocation even if not flagged.
    const payment = account.payments.find((p: any) => p.id === paymentId);
    const charge = account.charges.find((c: any) => c.id === chargeId);
    if (!payment || !charge || charge.unit_price == null) throw badRequest("Select a priced charge and receipt from this bill.");
    const all: Allocation[] = account.payments.flatMap((p: any) => p.allocations || []);
    const used = (payment.allocations || []).reduce((n: number, a: any) => n + a.amount, 0);
    const chargeUsed = allocatedByCharge(all).get(chargeId) || 0;
    if (amount > payment.amount - used || amount > charge.quantity * charge.unit_price - chargeUsed) throw badRequest("Allocation exceeds the receipt or charge balance.");
    const prior = (payment.allocations || []).find((a: any) => a.charge_id === chargeId);
    if (prior) throw conflict("This receipt is already allocated to that charge.");
    return tx.visitPaymentAllocation.create({ data: { payment_id: paymentId, charge_id: chargeId, amount, recorded_by: actor.id, note } });
  });
}

export async function voidVisitCharge(actor: AuthUser, id: number, chargeId: number, reason: unknown) {
  if (actor.role !== "admin") throw forbidden();
  const note = String(reason ?? "").trim().slice(0, 120);
  if (!note) throw badRequest("Enter a reason for voiding the charge.");
  return prisma.$transaction(async tx => {
    const account = await lockAccount(tx, id);
    if (account.payments.length) throw conflict("Charges cannot be voided after payment.");
    const charge = await tx.visitCharge.findFirst({ where: { id: chargeId, account_id: id } });
    if (!charge) throw notFound("Charge not found.");
    if (charge.source_key.startsWith("pharmacy_bill:")) throw conflict("Reverse the pharmacy dispense before adjusting this charge.");
    if (charge.adjustment_amount > 0 || charge.label.startsWith("Voided:")) throw conflict("This charge has already been adjusted.");
    const adjustmentAmount = charge.unit_price == null ? 0 : charge.quantity * charge.unit_price;
    const updated = await tx.visitCharge.update({
      where: { id: chargeId },
      data: {
        ...(charge.unit_price == null ? { unit_price: 0 } : {}),
        adjustment_amount: adjustmentAmount,
        adjustment_reason: note,
        adjusted_by: actor.id,
        adjusted_at: new Date(),
        label: `Voided: ${note}`.slice(0, 200),
      },
    });
    if (account.payer_type && account.payer_type !== "cash") await syncInsuranceAmountsTx(tx, id);
    return updated;
  });
}

/** Charge one calendar day in Tanzania for each admitted day, including today. */
export async function syncBedCharges(id: number) {
  const account = await prisma.visitAccount.findUnique({ where: { id } });
  if (!account || account.kind !== "IPD" || account.status !== "open" || !account.admission_id) return;
  const admission = await prisma.ipdAdmission.findUnique({ where: { id: account.admission_id } });
  if (!admission || admission.status !== "admitted" || !admission.admission_date) return;
  const today = new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10);
  const start = new Date(admission.admission_date.toISOString().slice(0, 10) + "T00:00:00Z");
  const end = new Date(today + "T00:00:00Z");
  if ((end.getTime() - start.getTime()) / 86400000 > 3650) throw badRequest("Admission date is invalid for billing.");
  const existing = await prisma.visitCharge.findMany({ where: { account_id: id, category: "bed" }, select: { source_key: true } });
  const keys = new Set(existing.map((c: any) => c.source_key));
  const missing: string[] = [];
  for (let day = start.getTime(); day <= end.getTime(); day += 86400000) {
    const date = new Date(day).toISOString().slice(0, 10);
    if (!keys.has(`bed:${account.admission_id}:${date}`)) missing.push(date);
  }
  if (!missing.length) return;
  await prisma.$transaction(async tx => {
    for (const date of missing) {
      await addVisitCharge(tx, { admissionId: account.admission_id }, { source: `bed:${account.admission_id}:${date}`, category: "bed", label: `Bed charge ${date}`, tariff: "bed_day" });
    }
  });
}

export async function syncVitalCharges(id: number) {
  const account = await prisma.visitAccount.findUnique({ where: { id } });
  if (!account || account.status !== "open") return;
  if (!account.appointment_id && !account.admission_id) return;
  const where: any = account.admission_id
    ? { ipd_admission_id: account.admission_id, patient_id: account.patient_id }
    : { appointment_id: account.appointment_id, patient_id: account.patient_id };
  const vitals = await prisma.vital.findMany({ where, select: { id: true, ...vitalPriceSelect } }).catch(() => []);
  if (!vitals.length) return;
  const existing = await prisma.visitCharge.findMany({ where: { account_id: id, source_key: { in: vitals.map((v: any) => `vital:${v.id}`) } }, select: { source_key: true } });
  const keys = new Set(existing.map((c: any) => c.source_key));
  const missing = vitals.filter((v: any) => !keys.has(`vital:${v.id}`));
  if (!missing.length) return;
  await prisma.$transaction(async (tx) => {
    for (const v of missing) {
      const price = await resolveVitalChargePrice(tx, v);
      await addVisitCharge(tx, { appointmentId: account.appointment_id, admissionId: account.admission_id }, {
        source: `vital:${v.id}`,
        category: "vital",
        label: "Vital signs",
        ...(price !== null ? { price } : { tariff: "vital" }),
      });
    }
  });
}

export async function syncLabCharges(id: number) {
  const account = await prisma.visitAccount.findUnique({ where: { id } });
  if (!account || account.status !== "open") return;
  if (!account.appointment_id && !account.admission_id) return;
  const encounter = account.admission_id ? { ipd_admission_id: account.admission_id } : { appointment_id: account.appointment_id };
  const labs = await prisma.labOrder.findMany({ where: { ...encounter, patient_id: account.patient_id, status: { not: "cancelled" } }, select: { id: true, test_name: true } }).catch(() => []);
  if (!labs.length) return;
  const existing = await prisma.visitCharge.findMany({ where: { account_id: id, source_key: { in: labs.map((l: any) => `lab_order:${l.id}`) } }, select: { source_key: true } });
  const keys = new Set(existing.map((c: any) => c.source_key));
  const missing = labs.filter((l: any) => !keys.has(`lab_order:${l.id}`));
  if (!missing.length) return;
  await prisma.$transaction(async (tx) => {
    for (const l of missing) {
      await addVisitCharge(tx, { appointmentId: account.appointment_id, admissionId: account.admission_id }, {
        source: `lab_order:${l.id}`,
        category: "lab",
        label: l.test_name,
        tariff: labTariffCode(l.test_name),
      });
    }
  });
}

export async function addManualVisitCharge(actor: AuthUser, id: number, body: any) {
  if (!cashierRoles.includes(actor.role)) throw forbidden();
  const category = String(body?.category ?? "");
  const label = String(body?.label ?? "").trim().slice(0, 200);
  const key = String(body?.request_key ?? "");
  const quantity = Number(body?.quantity ?? 1);
  const tariff = String(body?.tariff ?? "").trim().toLowerCase();
  if (!["consultation", "lab", "procedure", "bed", "other", "medicine", "vital", "home_service", "rch", "psychological", "physiotherapy", "emergency"].includes(category) || !label || !/^[a-zA-Z0-9_-]{8,100}$/.test(key) || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 10000) throw badRequest("Enter a valid charge.");
  const rawPrice = body?.unit_price;
  const price = rawPrice === undefined || rawPrice === null || rawPrice === "" ? undefined : money(rawPrice);
  return prisma.$transaction(async tx => {
    const account = await lockAccount(tx, id);
    // review_required no longer blocks billing actions.
    return addVisitCharge(tx, { appointmentId: account.appointment_id, admissionId: account.admission_id }, { source: `manual:${key}`, category, label, quantity, ...(price !== undefined ? { price } : {}), ...(tariff ? { tariff } : {}) });
  });
}

export async function upsertVisitTariff(actor: AuthUser, body: any) {
  if (actor.role !== "admin") throw forbidden();
  const code = String(body?.code ?? "").trim().toLowerCase();
  const label = String(body?.label ?? "").trim().slice(0, 200);
  if (!/^[a-z0-9:_-]{1,80}$/.test(code) || !label) throw badRequest("Enter a tariff code and label.");
  const unit_price = money(body?.unit_price);
  const result = await prisma.visitTariff.upsert({ where: { code }, update: { label, unit_price, active: body?.active !== false }, create: { code, label, unit_price, active: body?.active !== false } });
  // A new or updated admin fee immediately prices matching pending charges,
  // including vitals priced from the per-measurement Test & vital fees.
  await syncPendingLabChargePrices();
  await syncPendingTariffPrices();
  return result;
}
