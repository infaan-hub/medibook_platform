import { prisma } from "@/lib/db";
import { badRequest, forbidden, notFound } from "@/lib/errors";
import type { AuthUser } from "@/lib/auth";
import { linkPharmacyCharge, resolveVisitContext } from "./visit-billing.service";
import { notify } from "@/lib/notify";

const PHARM_ROLES = ["pharmacist", "admin"]; // pharmacist and admin can manage pharmacy stock/prices/billing actions
const VIEW_ROLES = ["pharmacist","admin","coordinator","doctor","nurse","reception"]; // lab tech not part of pharmacy medicine workflow
function assertPharmacy(actor: AuthUser) { if (!PHARM_ROLES.includes(actor.role)) throw forbidden("Only pharmacy staff or admin can perform this action."); }
function assertView(actor: AuthUser) { if (!VIEW_ROLES.includes(actor.role)) throw forbidden(); }
const n = (v:any) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
const i = (v:any) => { const x = parseInt(String(v),10); return Number.isFinite(x) ? x : 0; };
const s = (v:any, max=500) => v == null ? null : String(v).trim().slice(0,max) || null;

async function audit(actor: AuthUser, action: string, entity_type: string, entity_id?: number|null, details?: any) {
  await prisma.pharmacyAuditLog.create({ data: { actor_id: actor.id, action, entity_type, entity_id: entity_id ?? null, details: details ? JSON.stringify(details).slice(0,4000) : null } }).catch(()=>{});
}

export async function dashboard(actor: AuthUser) {
  assertView(actor);
  const today = new Date(); today.setHours(0,0,0,0);
  const tomorrow = new Date(today); tomorrow.setDate(tomorrow.getDate()+1);
  const in30 = new Date(today); in30.setDate(in30.getDate()+30);
  const [medicines, lowStock, expired, expiringSoon, dispensesToday, pendingBills, revenue] = await Promise.all([
    prisma.medicine.count({ where: { is_active: true } }),
    prisma.$queryRawUnsafe<any[]>("SELECT COUNT(*)::int as count FROM pharmacy_medicine m WHERE m.is_active=true AND COALESCE((SELECT SUM(b.quantity) FROM pharmacy_batch b WHERE b.medicine_id=m.id),0) <= m.reorder_level"),
    prisma.pharmacyBatch.count({ where: { quantity: { gt: 0 }, expiry_date: { lt: today } } }),
    prisma.pharmacyBatch.count({ where: { quantity: { gt: 0 }, expiry_date: { gte: today, lte: in30 } } }),
    prisma.pharmacyDispense.count({ where: { dispensed_at: { gte: today, lt: tomorrow } } }),
    prisma.pharmacyBill.count({ where: { status: { in: ["unpaid","partial"] } } }),
    prisma.pharmacyBill.aggregate({ _sum: { paid_amount: true }, where: { updated_at: { gte: today } } }),
  ]);
  return { medicines, low_stock: Number(lowStock?.[0]?.count ?? 0), expired_batches: expired, expiring_soon: expiringSoon, dispenses_today: dispensesToday, pending_bills: pendingBills, revenue_today: Number(revenue._sum.paid_amount ?? 0) };
}

export async function listMedicines(actor: AuthUser, q?: string) {
  assertView(actor);
  const where:any = {};
  if (q && q.trim()) where.OR = [{ name: { contains: q.trim(), mode: "insensitive" } }, { generic_name: { contains: q.trim(), mode: "insensitive" } }, { category: { contains: q.trim(), mode: "insensitive" } }];
  const rows = await prisma.medicine.findMany({ where, include: { batches: true }, orderBy: { name: "asc" }, take: 300 });
  return rows.map((m:any) => ({ ...m, stock: m.batches.reduce((sum:number,b:any)=>sum + (b.quantity||0),0) }));
}

export async function saveMedicine(actor: AuthUser, body: any) {
  assertPharmacy(actor);
  const data:any = {
    name: String(body?.name ?? "").trim(),
    generic_name: s(body?.generic_name,200), category: s(body?.category,120), form: s(body?.form,80), strength: s(body?.strength,80),
    unit: s(body?.unit,40), manufacturer: s(body?.manufacturer,200), reorder_level: Math.max(0, i(body?.reorder_level)), selling_price: Math.max(0, n(body?.selling_price)),
    is_active: body?.is_active === false ? false : true,
    unit_of_measure: s(body?.unit_of_measure,40),
    requires_prescription: !!body?.requires_prescription,
    description: s(body?.description, 2000),
    barcode: s(body?.barcode, 12),
  };
  if (body?.total_packages !== undefined && body?.total_packages !== "") data.total_packages = Math.max(0, i(body.total_packages));
  if (body?.package_size !== undefined && body?.package_size !== "") data.package_size = Math.max(0, i(body.package_size));
  if (!data.name) throw badRequest("Medicine name is required.");
  let row;
  if (body?.id) row = await prisma.medicine.update({ where: { id: Number(body.id) }, data });
  else row = await prisma.medicine.create({ data });
  await audit(actor, body?.id ? "medicine.updated" : "medicine.created", "medicine", row.id, { name: row.name });
  return row;
}

export async function listInventory(actor: AuthUser) {
  assertView(actor);
  const rows = await prisma.pharmacyBatch.findMany({ include: { medicine: true }, orderBy: [{ expiry_date: "asc" }] , take: 500 });
  return rows;
}

export async function saveBatch(actor: AuthUser, body: any) {
  assertPharmacy(actor);
  const medicineId = Number(body?.medicine_id);
  const med = await prisma.medicine.findUnique({ where: { id: medicineId } });
  if (!med) throw notFound("Medicine not found.");
  const batchNumber = String(body?.batch_number ?? "").trim();
  if (!batchNumber) throw badRequest("Batch number is required.");
  const expiry = new Date(String(body?.expiry_date ?? ""));
  if (Number.isNaN(expiry.getTime())) throw badRequest("Valid expiry date is required.");
  const qty = Math.max(0, i(body?.quantity));
  const data:any = { medicine_id: medicineId, batch_number: batchNumber.slice(0,80), expiry_date: expiry, quantity: qty, received_qty: Math.max(0, i(body?.received_qty ?? qty)), location: s(body?.location,120), supplier: s(body?.supplier,200), purchase_price: Math.max(0, n(body?.purchase_price)) };
  const row = body?.id ? await prisma.pharmacyBatch.update({ where: { id: Number(body.id) }, data }) : await prisma.pharmacyBatch.create({ data });
  await audit(actor, body?.id ? "batch.updated" : "batch.created", "batch", row.id, { medicine: med.name, batch_number: row.batch_number, quantity: row.quantity });
  return row;
}

export async function listPrescriptions(actor: AuthUser) {
  assertView(actor);
  const rows = await prisma.prescription.findMany({
    include: { items: true, patient: { select: { id:true, first_name:true, last_name:true, username:true } }, doctor: { include: { user: { select: { first_name:true, last_name:true } } } } },
    orderBy: { created_at: "desc" }, take: 200,
  });
  const medIds = Array.from(new Set(rows.flatMap((p:any) => (p.items||[]).map((it:any)=>it.medicine_id)).filter(Boolean)));
  const meds = medIds.length ? await prisma.medicine.findMany({ where: { id: { in: medIds as number[] } }, select: { id:true, name:true, strength:true, unit:true, unit_of_measure:true, quantity:true, package_size:true } }) : [];
  const medById = new Map(meds.map((m:any)=>[m.id,m]));
  return rows.map((p:any) => ({
    id: p.id, patient_id: p.patient_id, patient_name: ((p.patient?.first_name || "") + " " + (p.patient?.last_name || "")).trim() || p.patient?.username || ("Patient #" + p.patient_id),
    doctor_name: p.doctor?.user ? ("Dr. " + (p.doctor.user.first_name || "") + " " + (p.doctor.user.last_name || "")).trim() : null,
    status: (p as any).status, notes: p.notes, created_at: p.created_at,
    items: (p.items||[]).map((it:any) => ({ ...it, medicine: it.medicine_id ? medById.get(it.medicine_id) || null : null })),
  }));
}

export async function createDispense(actor: AuthUser, body: any) {
  assertPharmacy(actor);
  const type = String(body?.type ?? "OPD").toUpperCase() === "IPD" ? "IPD" : "OPD";
  const patientId = body?.patient_id ? Number(body.patient_id) : null;
  const items = Array.isArray(body?.items) ? body.items : [];
  if (items.length === 0) throw badRequest("At least one medicine item is required.");
  const created = await prisma.$transaction(async (tx) => {
    if (!patientId) throw badRequest("Select a patient and visit for this dispense.");
    const context = await resolveVisitContext(tx, patientId, { appointmentId: Number(body?.appointment_id) || null, admissionId: Number(body?.admission_id) || null });
    if (type === "IPD" && !context.admissionId) throw badRequest("Select the patient's admission for an IPD dispense.");
    let total = 0;
    const prepared:any[] = [];
    for (const item of items) {
      const medicineId = Number(item?.medicine_id);
      const qty = Math.max(1, i(item?.quantity));
      const med = await tx.medicine.findUnique({ where: { id: medicineId } });
      if (!med) throw badRequest("Medicine not found.");
      const batch = item?.batch_id ? await tx.pharmacyBatch.findUnique({ where: { id: Number(item.batch_id) } }) : await tx.pharmacyBatch.findFirst({ where: { medicine_id: medicineId, quantity: { gte: qty } }, orderBy: { expiry_date: "asc" } });
      if (!batch || batch.medicine_id !== medicineId) throw badRequest("No batch found for " + med.name + ".");
      if (batch.quantity < qty) throw badRequest("Insufficient stock for " + med.name + " (batch " + batch.batch_number + ").");
      const unitPrice = n(item?.unit_price ?? med.selling_price);
      const lineTotal = unitPrice * qty;
      total += lineTotal;
      prepared.push({ medicine_id: medicineId, batch_id: batch.id, quantity: qty, unit_price: unitPrice, total_price: lineTotal });
      await tx.pharmacyBatch.update({ where: { id: batch.id }, data: { quantity: { decrement: qty } } });
      const nextUnits = Math.max(0, (med.quantity || 0) - qty);
      const nextPackages = med.package_size && med.package_size > 0 ? Math.floor(nextUnits / med.package_size) : (med.total_packages ?? null);
      await tx.medicine.update({ where: { id: medicineId }, data: { quantity: { decrement: qty }, ...(nextPackages !== null ? { total_packages: nextPackages } : {}) } as any });
      await tx.stockMovement.create({ data: { medicine_id: medicineId, type: "OUT", quantity: qty, notes: "Pharmacy dispense" } as any });
    }
    const dispense = await tx.pharmacyDispense.create({ data: {
      type: context.admissionId ? "IPD" : "OPD", status: "dispensed", patient_id: patientId, admission_id: context.admissionId ?? null,
      appointment_id: context.appointmentId ?? null, prescription_id: body?.prescription_id ? Number(body.prescription_id) : null,
      dispensed_by: actor.id, notes: s(body?.notes,1000), items: { create: prepared },
    }, include: { items: { include: { medicine: true } } } });
    const bill = await tx.pharmacyBill.create({ data: { dispense_id: dispense.id, patient_id: patientId, total_amount: total, paid_amount: 0, status: "unpaid" } });
    if (!patientId) throw badRequest("Select a patient and visit for this dispense.");
    await linkPharmacyCharge(tx, patientId, context, bill.id, "Medicine dispense", total);
    return { dispense, bill };
  });
  await audit(actor, "dispense.created", "dispense", created.dispense.id, { type, total: created.bill.total_amount });
  try {
    if (patientId) {
      const p = await prisma.user.findUnique({ where: { id: patientId as number }, select: { first_name: true, last_name: true } });
      const pName = [p?.first_name, p?.last_name].filter(Boolean).join(" ").trim() || `Patient #${patientId}`;
      await notify(patientId as number, "system", `Your medicine has been dispensed. Bill #${created.bill.id} (TSh ${Number(created.bill.total_amount || 0).toLocaleString()}) was created.`, null, "Medicine dispensed").catch(() => undefined);
      if (created.dispense.prescription_id) {
        const presc = await prisma.prescription.findUnique({ where: { id: Number(created.dispense.prescription_id) }, select: { doctor: { select: { user_id: true } } } });
        const docUserId = (presc as any)?.doctor?.user_id;
        if (docUserId) await notify(Number(docUserId), "system", `Prescription dispensed for ${pName} (bill #${created.bill.id}).`, null, "Prescription dispensed").catch(() => undefined);
      }
    }
  } catch { /* notification failure must not block */ }
  return created;
}

export async function listDispenses(actor: AuthUser, type?: string) {
  assertView(actor);
  const where:any = {};
  if (type) where.type = type.toUpperCase();
  return prisma.pharmacyDispense.findMany({ where, include: { items: { include: { medicine: true } }, patient: { select: { id:true, first_name:true, last_name:true, username:true } }, bill: true }, orderBy: { dispensed_at: "desc" }, take: 200 });
}

export async function listBills(actor: AuthUser) {
  assertView(actor);
  const bills = await prisma.pharmacyBill.findMany({ include: { dispense: { include: { patient: { select: { id:true, first_name:true, last_name:true, username:true } } } } }, orderBy: { created_at: "desc" }, take: 200 });
  const charges = await prisma.visitCharge.findMany({ where: { source_key: { in: bills.map(b => `pharmacy_bill:${b.id}`) } }, select: { source_key: true, account_id: true } });
  const accounts = new Map(charges.map(c => [c.source_key, c.account_id]));
  return bills.map(b => ({ ...b, visit_account_id: accounts.get(`pharmacy_bill:${b.id}`) ?? null }));
}

export async function getBillDetail(actor: AuthUser, id: number) {
  assertView(actor);
  let bill:any = await prisma.pharmacyBill.findUnique({
    where: { id },
    include: {
      dispense: { include: { patient: { select: { id:true, first_name:true, last_name:true, username:true } }, items: { include: { medicine: true } } } },
    },
  });
  if (!bill) {
    // fallback: treat id as patient_id for equipment-only/unbilled view
    const patient = await prisma.user.findUnique({ where: { id }, select: { id:true, first_name:true, last_name:true, username:true } as any });
    if (!patient) throw notFound("Bill not found.");
    bill = { id: 0, patient_id: id, total_amount: 0, paid_amount: 0, status: "unpaid", created_at: new Date(), dispense: { patient, items: [] }, synthetic: true };
  }
  const visitCharge = bill.id ? await prisma.visitCharge.findUnique({ where: { source_key: `pharmacy_bill:${bill.id}` } }) : null;
  const patientId = (bill as any).patient_id ?? (bill as any).dispense?.patient_id ?? null;
  // all bills for this patient (total prescriptions/dispenses billed)
  const patientBills = patientId ? await prisma.pharmacyBill.findMany({ where: { patient_id: patientId }, include: { dispense: { include: { items: { include: { medicine: true } } } } }, orderBy: { created_at: "desc" } }) : [bill];
  const billIds = patientBills.map((b:any) => b.id).filter((id:number) => id > 0);
  const procedureEvents = billIds.length ? await prisma.pharmacyAuditLog.findMany({ where: { entity_type: "bill", entity_id: { in: billIds }, action: { in: ["equipment.billed", "equipment.request_confirmed"] } }, select: { entity_id: true } }) : [];
  const procedureBillIds = new Set(procedureEvents.map((event) => event.entity_id));
  const procedureBills = patientBills.filter((b:any) => procedureBillIds.has(b.id) || b.dispense?.notes === "Equipment procedures bill");
  const medicineItems = patientBills.flatMap((b:any) => (b.dispense?.items || []).map((it:any) => ({ ...it, bill_id: b.id, bill_status: b.status, bill_is_ipd: b.dispense?.type === "IPD" || b.dispense?.admission_id != null, created_at: b.created_at })));
  const equipmentUsagesRaw = patientId ? await prisma.mediEquipmentUsage.findMany({ where: { patient_id: patientId }, include: { equipment: true, bill: { include: { dispense: true } } }, orderBy: { created_at: "desc" }, take: 200 }) : [];
  const nurseIds = Array.from(new Set((equipmentUsagesRaw as any[]).map(r=>r.used_by).filter((v:any)=>Number.isFinite(Number(v)) && Number(v)>0)));
  const nurseUsers = nurseIds.length ? await prisma.user.findMany({ where: { id: { in: nurseIds as any } }, select: { id:true, first_name:true, last_name:true, username:true } as any }) : [];
  const nmap = new Map((nurseUsers as any[]).map((u:any)=>[u.id, (((u.first_name||"")+" "+(u.last_name||"")).trim() || u.username || ("User #"+u.id))]));
  const equipmentUsages = (equipmentUsagesRaw as any[]).map((r:any)=>({ ...r, nurse_name: r.used_by ? (nmap.get(r.used_by) || ("User #"+r.used_by)) : null }));
  const medTotal = medicineItems.reduce((a:number, it:any)=>a + Number(it.total_price || 0), 0);
  const eqTotal = (equipmentUsages as any[]).reduce((a:number, u:any)=>a + Number(u.total_price || 0), 0);
  const billedTotal = patientBills.reduce((a:number,b:any)=>a + Number(b.total_amount||0),0);
  const paidTotal = patientBills.reduce((a:number,b:any)=>a + Number(b.paid_amount||0),0);
  return { ...bill, visit_account_id: visitCharge?.account_id ?? null, patient_bills: patientBills, procedure_bills: procedureBills, medicine_items: medicineItems, equipment_usages: equipmentUsages, totals: { medicine: medTotal, equipment: eqTotal, grand: medTotal + eqTotal, billed: billedTotal, paid: paidTotal, balance: Math.max(0, billedTotal - paidTotal) } };
}

export async function payBill(actor: AuthUser, body: any) {
  const role = String((actor as any)?.role || "");
  if (!["pharmacist","admin","reception"].includes(role)) throw badRequest("Not allowed.");
  const id = Number(body?.id);
  const row = await prisma.$transaction(async (tx) => {
  await tx.$queryRaw`SELECT id FROM pharmacy_bill WHERE id = ${id} FOR UPDATE`;
  const linked = await tx.visitCharge.findUnique({ where: { source_key: `pharmacy_bill:${id}` } });
  if (linked) throw badRequest("Record payment on the linked visit bill.");
  const bill = await tx.pharmacyBill.findUnique({ where: { id }, include: { dispense: { include: { items: true } }, equipment_usages: true } });
  if (!bill) throw notFound("Bill not found.");
  // allow explicit status set (reception approval) or amount payment
  let status = String(body?.status || "").toLowerCase();
  const isIpd = String(bill?.dispense?.type || "").toUpperCase() === "IPD" || !!bill?.dispense?.admission_id;
  let paid = Number(bill.paid_amount || 0);
  if (status === "paid") { paid = Number(bill.total_amount || 0); }
  else if (status === "unpaid") { paid = 0; }
  else {
    const amount = Math.max(0, n(body?.amount));
    paid = Math.min(Number(bill.total_amount || 0), paid + amount);
    status = paid <= 0 ? "unpaid" : paid >= Number(bill.total_amount || 0) ? "paid" : "partial";
  }
  if (status === "paid" && role === "pharmacist" && isIpd) {
    throw badRequest("Pharmacist cannot approve paid for IPD patients.");
  }
  let remaining = paid;
  const lines = [
    ...bill.dispense.items.map((line) => ({ kind: "medicine", ...line })),
    ...bill.equipment_usages.map((line) => ({ kind: "equipment", ...line })),
  ];
  // Preserve existing line allocations when adding a payment.
  const allocated = lines.reduce((sum, line) => sum + line.paid_amount, 0);
  remaining = Math.max(0, paid - allocated);
  for (const line of lines) {
    const amount = status === "paid" ? line.total_price : status === "unpaid" ? 0 : Math.min(line.total_price, line.paid_amount + remaining);
    remaining = Math.max(0, remaining - Math.max(0, amount - line.paid_amount));
    if (line.kind === "medicine") await tx.pharmacyDispenseItem.update({ where: { id: line.id }, data: { paid_amount: amount } });
    else await tx.mediEquipmentUsage.update({ where: { id: line.id }, data: { paid_amount: amount } });
  }
  return tx.pharmacyBill.update({ where: { id }, data: { paid_amount: paid, status, payment_method: s(body?.payment_method,40), paid_at: status === "paid" ? new Date() : null } });
  });
  await audit(actor, "bill.payment", "bill", id, { paid_amount: row.paid_amount, status: row.status });
  try {
    if (row?.patient_id) {
      const status = String(row.status || "");
      const msg = status === "paid"
        ? `Your pharmacy bill #${row.id} has been fully paid (TSh ${Number(row.paid_amount || 0).toLocaleString()}).`
        : status === "partial"
        ? `Payment received for pharmacy bill #${row.id}. Paid: TSh ${Number(row.paid_amount || 0).toLocaleString()}, balance remaining.`
        : `Pharmacy bill #${row.id} payment status updated: ${status}.`;
      await notify(Number(row.patient_id), "system", msg, null, "Pharmacy bill update").catch(() => undefined);
    }
  } catch { /* notification failure must not block */ }
  return row;
}

export async function expiryReport(actor: AuthUser) {
  assertView(actor);
  const today = new Date(); today.setHours(0,0,0,0);
  const in30 = new Date(today); in30.setDate(in30.getDate()+30);
  const [expired, expiringSoon] = await Promise.all([
    prisma.pharmacyBatch.findMany({ where: { quantity: { gt: 0 }, expiry_date: { lt: today } }, include: { medicine: true }, orderBy: { expiry_date: "asc" } }),
    prisma.pharmacyBatch.findMany({ where: { quantity: { gt: 0 }, expiry_date: { gte: today, lte: in30 } }, include: { medicine: true }, orderBy: { expiry_date: "asc" } }),
  ]);
  return { expired, expiring_soon: expiringSoon };
}

export async function reports(actor: AuthUser) {
  assertView(actor);
  const [stock, dispensed, billing] = await Promise.all([
    prisma.medicine.findMany({ include: { batches: true }, orderBy: { name: "asc" } }),
    prisma.pharmacyDispenseItem.groupBy({ by: ["medicine_id"], _sum: { quantity: true, total_price: true } }),
    prisma.pharmacyBill.aggregate({ _sum: { total_amount: true, paid_amount: true }, _count: true }),
  ]);
  return {
    stock: stock.map((m:any)=>({ id:m.id, name:m.name, category:m.category, stock:m.batches.reduce((a:number,b:any)=>a+(b.quantity||0),0), reorder_level:m.reorder_level })),
    dispensed,
    billing,
  };
}

export async function auditLogs(actor: AuthUser) {
  assertView(actor);
  return prisma.pharmacyAuditLog.findMany({ orderBy: { created_at: "desc" }, take: 200 });
}


export async function approveBillLine(actor: AuthUser, body: any) {
  if (!["pharmacist", "admin", "reception"].includes(actor.role)) throw badRequest("Not allowed.");
  const lineId = Number(body?.line_id);
  const kind = body?.kind;
  if (!Number.isSafeInteger(lineId) || lineId <= 0 || !["medicine", "equipment"].includes(kind)) throw badRequest("Invalid charge.");
  const result = await prisma.$transaction(async (tx) => {
    const reference = kind === "medicine"
      ? await tx.pharmacyDispenseItem.findUnique({ where: { id: lineId }, include: { dispense: { include: { bill: true } } } })
      : await tx.mediEquipmentUsage.findUnique({ where: { id: lineId } });
    let billId = reference && (kind === "medicine" ? (reference as any).dispense?.bill?.id : (reference as any).bill_id);
    if (!billId) throw notFound("This charge has no linked bill.");
    const visitCharge = await tx.visitCharge.findUnique({ where: { source_key: `pharmacy_bill:${billId}` } });
    if (visitCharge) throw badRequest("Record payment on the linked visit bill.");
    await tx.$queryRaw`SELECT id FROM pharmacy_bill WHERE id = ${billId} FOR UPDATE`;
    const bill = await tx.pharmacyBill.findUnique({ where: { id: billId }, include: { dispense: true } });
    if (!bill) throw notFound("Bill not found.");
    if (actor.role === "pharmacist" && (bill.dispense.type.toUpperCase() === "IPD" || bill.dispense.admission_id != null)) throw badRequest("Pharmacist cannot approve paid for IPD patients.");
    const line = kind === "medicine" ? await tx.pharmacyDispenseItem.findUnique({ where: { id: lineId } }) : await tx.mediEquipmentUsage.findUnique({ where: { id: lineId } });
    if (!line) throw notFound("Charge not found.");
    const delta = Math.max(0, line.total_price - line.paid_amount);
    if (kind === "medicine") await tx.pharmacyDispenseItem.update({ where: { id: lineId }, data: { paid_amount: line.total_price } });
    else await tx.mediEquipmentUsage.update({ where: { id: lineId }, data: { paid_amount: line.total_price } });
    const paid = Math.min(bill.total_amount, Math.round((bill.paid_amount + delta) * 100) / 100);
    const status = paid >= bill.total_amount ? "paid" : paid > 0 ? "partial" : "unpaid";
    return tx.pharmacyBill.update({ where: { id: billId }, data: { paid_amount: paid, status, paid_at: status === "paid" ? new Date() : null } });
  });
  await audit(actor, "bill.line_paid", "bill", result.id, { kind, line_id: lineId, status: result.status });
  try {
    if ((result as any)?.patient_id) {
      const status = String((result as any).status || "");
      const msg = status === "paid"
        ? `Your pharmacy bill #${result.id} is fully paid.`
        : status === "partial"
        ? `A payment was recorded for pharmacy bill #${result.id}. Balance remains.`
        : `Pharmacy bill #${result.id} was updated.`;
      await notify(Number((result as any).patient_id), "system", msg, null, "Pharmacy bill update").catch(() => undefined);
    }
  } catch { /* notification failure must not block */ }
  return result;
}

export async function billEquipmentUsages(actor: AuthUser, body: any) {
  const role = String((actor as any)?.role || "");
  if (!["pharmacist","admin","coordinator","reception"].includes(role)) throw badRequest("Not allowed.");
  const patientId = Math.floor(n(body?.patient_id));
  if (!Number.isFinite(patientId) || patientId <= 0) throw badRequest("patient_id is required.");
  const usageIds = Array.isArray(body?.usage_ids) ? body.usage_ids.map((x:any)=>Math.floor(Number(x))).filter((x:number)=>x>0) : [];
  const where:any = { patient_id: patientId };
  if (usageIds.length) where.id = { in: usageIds };
  const usages:any[] = await prisma.mediEquipmentUsage.findMany({ where, include: { equipment: true } } as any);
  if (!usages.length) throw badRequest("No equipment procedures found to bill.");
  const total = usages.reduce((a:number,u:any)=>a + Number(u.total_price || 0), 0);
  const bill = await prisma.$transaction(async (tx) => {
    const visit = await resolveVisitContext(tx, patientId, { appointmentId: Number(body?.appointment_id) || null, admissionId: Number(body?.admission_id) || null });
    const dispense = await tx.pharmacyDispense.create({ data: { type: visit.admissionId ? 'IPD' : 'OPD', status: 'dispensed', patient_id: patientId, appointment_id: visit.appointmentId ?? null, admission_id: visit.admissionId ?? null, dispensed_by: (actor as any).id ?? 0, notes: 'Equipment procedures bill' } });
    const created = await tx.pharmacyBill.create({ data: { dispense_id: dispense.id, patient_id: patientId, total_amount: total, paid_amount: 0, status: total > 0 ? 'unpaid' : 'paid' } });
    const linked = await tx.mediEquipmentUsage.updateMany({ where: { id: { in: usages.map((u:any) => u.id) }, bill_id: null }, data: { bill_id: created.id } });
    if (linked.count !== usages.length) throw badRequest("Some procedures have already been billed.");
    await linkPharmacyCharge(tx, patientId, visit, created.id, "Medical procedures", total, "procedure");
    return created;
  });
  await audit(actor, 'equipment.billed', 'bill', bill.id, { patient_id: patientId, total, usage_count: usages.length });
  return { bill, total, usage_count: usages.length };
}

export async function confirmEquipmentRequest(actor: AuthUser, body: any) {
  const role = String((actor as any)?.role || "");
  if (!["pharmacist","admin","nurse","doctor"].includes(role)) throw badRequest("Not allowed.");
  const patientId = Math.floor(n(body?.patient_id));
  if (!Number.isFinite(patientId) || patientId <= 0) throw badRequest("patient_id is required.");
  const items = Array.isArray(body?.items) ? body.items : [];
  const context = s(body?.context, 60) || "procedure";
  const notes = s(body?.notes, 500);
  const admissionId = body?.admission_id ? Math.floor(n(body.admission_id)) : null;
  const type = admissionId ? "IPD" : (String(body?.type || "OPD").toUpperCase() === "IPD" ? "IPD" : "OPD");
  const normalized = items.map((it:any)=>({ equipment_id: Math.floor(n(it?.equipment_id)), quantity: Math.max(0, Math.floor(n(it?.quantity))) })).filter((it:any)=>it.equipment_id>0 && it.quantity>0);
  if (normalized.length === 0) throw badRequest("Select at least one equipment item.");
  const result = await prisma.$transaction(async (tx) => {
    const visit = await resolveVisitContext(tx, patientId, { appointmentId: Number(body?.appointment_id) || null, admissionId });
    if (type === "IPD" && !visit.admissionId) throw badRequest("Select the patient's admission for an IPD procedure.");
    let total = 0;
    const usages:any[] = [];
    for (const it of normalized) {
      const eq: any = await tx.mediEquipment.findUnique({ where: { id: it.equipment_id } });
      if (!eq) throw notFound("Equipment not found.");
      if (Number(eq.stock || 0) < it.quantity) throw badRequest(`Insufficient stock for ${eq.name}.`);
      const unitPrice = Number(eq.price || 0);
      const lineTotal = unitPrice * it.quantity;
      total += lineTotal;
      const updated = await tx.mediEquipment.update({ where: { id: it.equipment_id }, data: { stock: { decrement: it.quantity } } });
      const usage = await tx.mediEquipmentUsage.create({ data: { equipment_id: it.equipment_id, quantity: it.quantity, unit_price: unitPrice, total_price: lineTotal, used_by: (actor as any).id ?? null, patient_id: patientId, context, notes, finalized_at: new Date(), finalized_by: (actor as any).id ?? null } as any });
      usages.push({ usage, equipment: updated });
    }
    const dispense = await tx.pharmacyDispense.create({ data: { type: visit.admissionId ? "IPD" : "OPD", status: "dispensed", patient_id: patientId, appointment_id: visit.appointmentId ?? null, admission_id: visit.admissionId ?? null, dispensed_by: (actor as any).id ?? 0, notes: notes || `Equipment request (${context})` } });
    const bill = await tx.pharmacyBill.create({ data: { dispense_id: dispense.id, patient_id: patientId, total_amount: total, paid_amount: 0, status: total > 0 ? "unpaid" : "paid" } });
    await linkPharmacyCharge(tx, patientId, visit, bill.id, "Medical procedures", total, "procedure");
    await tx.mediEquipmentUsage.updateMany({ where: { id: { in: usages.map((entry:any) => entry.usage.id) } }, data: { bill_id: bill.id } });
    return { bill, usages, total };
  });
  await audit(actor, "equipment.request_confirmed", "bill", (result as any).bill?.id, { patient_id: patientId, total: (result as any).total, items: normalized.length });
  return result;
}

export async function confirmPrescriptionItem(actor: AuthUser, body: any) {
  const role = String((actor as any)?.role || "");
  if (!["pharmacist","admin","nurse"].includes(role)) throw badRequest("Not allowed.");
  const itemId = Number(body?.prescription_item_id ?? body?.item_id);
  if (!Number.isFinite(itemId) || itemId <= 0) throw badRequest("Prescription item is required.");
  const item = await prisma.prescriptionItem.findUnique({ where: { id: itemId }, include: { prescription: true } }) as any;
  if (!item) throw notFound("Prescription item not found.");
  const medId = item.medicine_id ? Number(item.medicine_id) : (body?.medicine_id ? Number(body.medicine_id) : null);
  if (!medId) throw badRequest("No medicine linked to this prescription item.");
  const med = await prisma.medicine.findUnique({ where: { id: medId } });
  if (!med) throw notFound("Medicine not found.");
  const requested = Math.max(1, i(body?.quantity ?? item.quantity ?? 1));
  const mode = String(body?.dosage_mode ?? item.dosage_mode ?? "units").toLowerCase();
  const unit = String((med as any).unit_of_measure || (med as any).unit || "").toLowerCase();
  const packagedTypes = ["each", "tablet", "capsule", "strip"];
  const isPackaged = packagedTypes.includes(unit);
  // package => convert packages to base units (only for packaged types).
  // A package-mode item whose medicine has no package size is treated as base units.
  let qtyUnits = requested;
  if (mode === "package" && isPackaged && med.package_size && med.package_size > 0) {
    qtyUnits = requested * med.package_size;
  }
  const patientId = item.prescription?.patient_id ?? null;
  const result = await prisma.$transaction(async (tx) => {
    if (!patientId) throw badRequest("Prescription has no patient.");
    const context = await resolveVisitContext(tx, patientId, { appointmentId: item.prescription?.appointment_id ?? null, admissionId: Number(body?.admission_id) || null });
    if ((med.quantity || 0) < qtyUnits) throw badRequest("Insufficient stock for " + med.name + ". Available: " + (med.quantity || 0) + " units.");
    // decrement medicine stock and a matching batch (FEFO)
    const batch = await tx.pharmacyBatch.findFirst({ where: { medicine_id: medId, quantity: { gte: qtyUnits } }, orderBy: { expiry_date: "asc" } });
    if (!batch) throw badRequest("No batch with enough stock for " + med.name + ".");
    const nextUnits = Math.max(0, (med.quantity || 0) - qtyUnits);
    const nextPackages = med.package_size && med.package_size > 0 ? Math.floor(nextUnits / med.package_size) : (med.total_packages ?? null);
    const unitPrice = Math.max(0, n((med as any).selling_price));
    const lineTotal = unitPrice * qtyUnits;
    await tx.pharmacyBatch.update({ where: { id: batch.id }, data: { quantity: { decrement: qtyUnits } } });
    await tx.medicine.update({ where: { id: medId }, data: { quantity: { decrement: qtyUnits }, ...(nextPackages !== null ? { total_packages: nextPackages } : {}) } as any });
    await tx.stockMovement.create({ data: { medicine_id: medId, type: "OUT", quantity: qtyUnits, notes: "Prescription dispense (item #" + itemId + ", " + requested + " " + mode + ")" } as any });
    await tx.prescriptionItem.update({ where: { id: itemId }, data: { dispensed_qty: { increment: qtyUnits }, dispensed_at: new Date() } as any });
    const dispense = await tx.pharmacyDispense.create({ data: {
      type: context.admissionId ? "IPD" : "OPD", status: "dispensed", patient_id: patientId, appointment_id: context.appointmentId ?? null, admission_id: context.admissionId ?? null, prescription_id: item.prescription_id ?? null,
      dispensed_by: actor.id, notes: "Confirmed prescription item #" + itemId,
      items: { create: [{ medicine_id: medId, batch_id: batch.id, quantity: qtyUnits, unit_price: unitPrice, total_price: lineTotal }] },
    } as any });
    const bill = await tx.pharmacyBill.create({ data: { dispense_id: dispense.id, patient_id: patientId, total_amount: lineTotal, paid_amount: 0, status: "unpaid" } as any });
    if (!patientId) throw badRequest("Prescription has no patient.");
    await linkPharmacyCharge(tx, patientId, context, bill.id, med.name, lineTotal);
    return { dispense, bill };
  });
  await audit(actor, "prescription.dispensed", "prescription_item", itemId, { medicine: med.name, quantity: qtyUnits, mode, requested, bill_id: (result as any)?.bill?.id });
  return { ok: true, medicine_id: medId, quantity: qtyUnits, mode, requested, bill: (result as any).bill };
}


export async function listEquipmentUsages(actor: AuthUser, opts: { patient_id?: number; used_by?: number } = {}) {
  assertView(actor);
  const where:any = {};
  if (opts.patient_id) where.patient_id = Math.floor(Number(opts.patient_id));
  if (opts.used_by) where.used_by = Math.floor(Number(opts.used_by));
  let rows:any[] = [];
  try {
    rows = await prisma.mediEquipmentUsage.findMany({ where, include: { equipment: true, bill: { include: { dispense: true } } }, orderBy: { created_at: "desc" }, take: 200 } as any);
  } catch (e: any) {
    // finalized_at/finalized_by columns may not exist yet if migration not applied
    const base = await prisma.mediEquipmentUsage.findMany({ where, include: { equipment: true, bill: { include: { dispense: true } } }, orderBy: { created_at: "desc" }, take: 200 } as any).catch(() => null);
    if (base) rows = base;
    else {
      // last resort: raw query without finalized columns
      const conds: string[] = [];
      const vals: any[] = [];
      if (opts.patient_id) { vals.push(Math.floor(Number(opts.patient_id))); conds.push(`"patient_id" = $${vals.length}`); }
      if (opts.used_by) { vals.push(Math.floor(Number(opts.used_by))); conds.push(`"used_by" = $${vals.length}`); }
      const whereSql = conds.length ? `WHERE ${conds.join(" AND ")}` : "";
      rows = await prisma.$queryRawUnsafe(`SELECT * FROM "medi_equipment_usage" ${whereSql} ORDER BY "created_at" DESC LIMIT 200`, ...vals) as any[];
      const eqIds = Array.from(new Set(rows.map((r:any)=>r.equipment_id).filter(Boolean)));
      const eqs = eqIds.length ? await prisma.mediEquipment.findMany({ where: { id: { in: eqIds as any } } as any }) : [];
      const eqMap = new Map((eqs as any[]).map((e:any)=>[e.id,e]));
      rows = rows.map((r:any)=>({ ...r, equipment: eqMap.get(r.equipment_id) || null, bill: null, finalized_at: null, finalized_by: null }));
    }
  }
  const cutoff = Date.now() - 2 * 24 * 60 * 60 * 1000;
  const visible = rows.filter((r:any) => !r.finalized_at || new Date(r.finalized_at).getTime() >= cutoff);
  const ids = Array.from(new Set(visible.map(r=>r.used_by).filter((v:any)=>Number.isFinite(Number(v)) && Number(v)>0)));
  const patientIds = Array.from(new Set(visible.map(r=>r.patient_id).filter((v:any)=>Number.isFinite(Number(v)) && Number(v)>0)));
  const [users, patients] = await Promise.all([
    ids.length ? prisma.user.findMany({ where: { id: { in: ids as any } }, select: { id:true, first_name:true, last_name:true, username:true, role:true } as any }) : Promise.resolve([]),
    patientIds.length ? prisma.user.findMany({ where: { id: { in: patientIds as any } }, select: { id:true, first_name:true, last_name:true, username:true } as any }) : Promise.resolve([]),
  ]);
  const um = new Map((users as any[]).map((u:any)=>[u.id, (((u.first_name||"")+" "+(u.last_name||"")).trim() || u.username || ("User #"+u.id))]));
  const pm = new Map((patients as any[]).map((u:any)=>[u.id, (((u.first_name||"")+" "+(u.last_name||"")).trim() || u.username || ("Patient #"+u.id))]));
  return visible.map((r:any)=>({ ...r, nurse_name: r.used_by ? (um.get(r.used_by) || ("User #"+r.used_by)) : null, patient_name: r.patient_id ? (pm.get(r.patient_id) || ("Patient #"+r.patient_id)) : null }));
}

export async function finalizeEquipmentUsage(actor: AuthUser, body: any) {
  if (actor.role !== "nurse" && actor.role !== "admin") throw forbidden("Only nurses can finalize procedures.");
  const id = Math.floor(Number(body?.id ?? 0));
  if (!id) throw badRequest("Invalid equipment usage.");
  try {
    const existing: any = await prisma.mediEquipmentUsage.findUnique({ where: { id } as any });
    if (!existing) throw notFound("Procedure not found.");
    if ((existing as any).finalized_at) return prisma.mediEquipmentUsage.findUnique({ where: { id } as any, include: { equipment: true } as any });
    return await prisma.mediEquipmentUsage.update({
      where: { id } as any,
      data: { finalized_at: new Date(), finalized_by: actor.id } as any,
      include: { equipment: true } as any,
    });
  } catch (e: any) {
    if (e?.code === "P2022" || String(e?.message || "").includes("finalized_at")) {
      throw badRequest("Finalize is not available yet (database migration pending). Please apply the latest migration.");
    }
    throw e;
  }
}
