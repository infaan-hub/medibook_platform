import { prisma } from "@/lib/db";
import { badRequest, forbidden, notFound } from "@/lib/errors";
import type { AuthUser } from "@/lib/auth";

// ---------------------------------------------------------------------------
// Medicines workflow (unit_of_measure driven type rules).
// Piece-based packaged: each/tablet/capsule (and strip).
// Non-packaged: bottle/ml/box/pack.
// ---------------------------------------------------------------------------

const MANAGE_ROLES = ["admin", "pharmacist"];
const PIECE_UNITS = ["each", "tablet", "capsule"];
const PACKAGED_UNITS = ["each", "tablet", "capsule", "strip"];
const NON_PACKAGED_UNITS = ["bottle", "ml", "box", "pack"];
const UNIT_CHOICES = [...PIECE_UNITS, "strip", ...NON_PACKAGED_UNITS];
const ADJUST_REASONS = ["COUNT", "DAMAGED", "LOST", "EXPIRED", "ADJUSTMENT_IN", "ADJUSTMENT_OUT"];

function assertManage(actor: AuthUser) {
  if (!MANAGE_ROLES.includes(actor.role)) throw forbidden("Only pharmacy staff can manage medicines.");
}

const toInt = (v: any): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const x = typeof v === "number" ? v : parseInt(String(v), 10);
  return Number.isInteger(x) ? x : null;
};
const toNum = (v: any): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const x = typeof v === "number" ? v : Number(v);
  return Number.isFinite(x) ? x : null;
};
const str = (v: any, max = 500): string | null => {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s ? s.slice(0, max) : null;
};
const round2 = (x: number) => Math.round((x + Number.EPSILON) * 100) / 100;
const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };

async function newBarcode(): Promise<string> {
  for (;;) {
    const barcode = String(Math.floor(100000000000 + Math.random() * 900000000000));
    const existing = await prisma.medicine.findUnique({ where: { barcode }, select: { id: true } });
    if (!existing) return barcode;
  }
}

/** One MedicineBarcode row per unit (12-digit barcode, unsold by default). */
async function generateUnitBarcodes(medicineId: number, count: number, batchId: number | null = null) {
  const data: any[] = [];
  for (let i = 0; i < count; i++) {
    data.push({ barcode: await newBarcode(), medicine_id: medicineId, batch_id: batchId, sold: false });
  }
  if (data.length > 0) await prisma.medicineBarcode.createMany({ data });
}

async function medicineStock(medicineId: number): Promise<number> {
  const batches = await prisma.pharmacyBatch.findMany({ where: { medicine_id: medicineId } });
  return batches.reduce((sum: number, b: any) => sum + (b.quantity || 0), 0);
}

/** Reconcile batch quantities so they sum to `newStock` (adjustments). */
async function applyBatchDelta(medicineId: number, current: number, newStock: number) {
  if (current === newStock) return;
  const batches = await prisma.pharmacyBatch.findMany({
    where: { medicine_id: medicineId },
    orderBy: [{ expiry_date: "asc" }, { created_at: "asc" }],
  });
  if (newStock > current) {
    const target = batches[0];
    if (!target) return;
    await prisma.pharmacyBatch.update({
      where: { id: target.id },
      data: { quantity: { increment: newStock - current } },
    });
    return;
  }
  let remaining = current - newStock;
  for (const b of batches) {
    if (remaining <= 0) break;
    const dec = Math.min(b.quantity, remaining);
    if (dec > 0) {
      await prisma.pharmacyBatch.update({ where: { id: b.id }, data: { quantity: { decrement: dec } } });
      remaining -= dec;
    }
  }
}

// ---------------------------------------------------------------------------
// Service functions
// ---------------------------------------------------------------------------

export async function listCategories(_actor: AuthUser) {
  return prisma.category.findMany({ orderBy: { name: "asc" } });
}

export async function createCategory(actor: AuthUser, body: any) {
  assertManage(actor);
  const name = str(body?.name, 120);
  if (!name) throw badRequest("Category name is required.");
  const exists = await prisma.category.findFirst({ where: { name: { equals: name, mode: "insensitive" } } });
  if (exists) throw badRequest("Category already exists.");
  return prisma.category.create({ data: { name } });
}

export async function listMedicines(actor: AuthUser, q?: string) {
  const where: any = {};
  if (q && q.trim()) {
    where.OR = [
      { name: { contains: q.trim(), mode: "insensitive" } },
      { generic_name: { contains: q.trim(), mode: "insensitive" } },
      { unit_of_measure: { contains: q.trim(), mode: "insensitive" } },
    ];
  }
  const rows = await prisma.medicine.findMany({ where, include: { batches: true, categoryRef: true }, orderBy: { name: "asc" }, take: 300 });
  return rows.map((m: any) => ({ ...m, stock: m.batches.reduce((s: number, b: any) => s + (b.quantity || 0), 0) }));
}

export async function getMedicine(_actor: AuthUser, id: number) {
  const med = await prisma.medicine.findUnique({
    where: { id },
    include: { batches: true, categoryRef: true },
  });
  if (!med) throw notFound("Medicine not found.");
  return { ...med, stock: med.batches.reduce((s: number, b: any) => s + (b.quantity || 0), 0) };
}

export async function createMedicine(actor: AuthUser, body: any) {
  assertManage(actor);
  const name = str(body?.name, 200);
  if (!name) throw badRequest("Medicine name is required.");
  const unit = str(body?.unit_of_measure, 40) || str(body?.unit, 40);
  if (!unit) throw badRequest("Unit of measure is required.");
  if (!UNIT_CHOICES.includes(unit)) throw badRequest("Invalid unit of measure.");
  const strength = str(body?.strength, 80);
  const generic_name = str(body?.generic_name, 200);
  const description = str(body?.description, 2000);
  const requires_prescription = body?.requires_prescription === true || body?.requires_prescription === "true";
  let category_id: number | null = null;
  if (body?.category_id !== null && body?.category_id !== undefined && String(body.category_id).trim() !== "") {
    const id = toInt(body.category_id);
    if (id === null) throw badRequest("Invalid category.");
    const cat = await prisma.category.findUnique({ where: { id } });
    if (!cat) throw badRequest("Category not found.");
    category_id = id;
  }
  let pricePerUnit: number | null = null;
  let total_packages: number | null = null;
  let package_size: number | null = null;
  let openingQty = 0;
  if (PACKAGED_UNITS.includes(unit)) {
    pricePerUnit = toNum(body?.price_per_unit ?? body?.selling_price);
    if (pricePerUnit === null || pricePerUnit < 0) throw badRequest("Selling price per unit must be a number >= 0.");
    total_packages = toInt(body?.total_packages);
    if (total_packages === null || total_packages < 0) throw badRequest("Total packages must be a whole number >= 0.");
    package_size = toInt(body?.package_size ?? body?.pieces_per_package);
    if (package_size === null || package_size < 1) throw badRequest("Pieces per package must be a whole number >= 1.");
    openingQty = total_packages * (package_size as number);
  } else {
    pricePerUnit = toNum(body?.price_per_unit ?? body?.selling_price);
    if (pricePerUnit === null || pricePerUnit < 0) throw badRequest("Selling price per unit must be a number >= 0.");
    const q = toInt(body?.quantity ?? body?.quantity_received);
    if (q === null || q < 0) throw badRequest("Quantity received must be a whole number >= 0.");
    openingQty = q;
  }
  let batch_number: string | null = null;
  let expiry_date: Date | null = null;
  if (openingQty > 0) {
    batch_number = str(body?.batch_no, 80);
    if (!batch_number) throw badRequest("Batch number is required when opening stock is greater than zero.");
    const exp = new Date(String(body?.expiry_date ?? ""));
    if (Number.isNaN(exp.getTime())) throw badRequest("Valid expiry date is required.");
    if (exp < startOfToday()) throw badRequest("Expiry date must not be in the past.");
    expiry_date = exp;
  }
  const categoryName = category_id !== null ? (await prisma.category.findUnique({ where: { id: category_id } }))?.name ?? null : null;
  const med = await prisma.medicine.create({
    data: {
      name,
      barcode: await newBarcode(),
      generic_name,
      category: categoryName,
      strength,
      unit,
      unit_of_measure: unit,
      requires_prescription,
      description,
      selling_price: pricePerUnit ?? 0,
      total_packages,
      package_size,
      quantity: openingQty,
      category_id,
      is_active: true,
    },
  });
  if (openingQty > 0) {
    const batch = await prisma.pharmacyBatch.create({
      data: { medicine_id: med.id, batch_number: batch_number as string, expiry_date: expiry_date as Date, quantity: openingQty, received_qty: openingQty },
    });
    await prisma.stockMovement.create({ data: { medicine_id: med.id, type: "IN", quantity: openingQty, notes: "Opening stock received" } });
    await generateUnitBarcodes(med.id, openingQty, batch.id);
  }
  const info: any = { opening_stock: openingQty };
  if (total_packages !== null && package_size !== null) {
    info.package_price = round2((pricePerUnit as number) * (package_size as number));
    const packageCost = toNum(body?.package_cost);
    info.cost_per_piece = packageCost !== null ? round2(packageCost / (package_size as number)) : round2((pricePerUnit as number) * 0.7);
  }
  return { ...med, ...info };
}

export async function addStock(actor: AuthUser, medicineId: number, body: any) {
  assertManage(actor);
  const med = await prisma.medicine.findUnique({ where: { id: medicineId } });
  if (!med) throw notFound("Medicine not found.");
  const unit = med.unit_of_measure || med.unit || "";
  let qty = 0;
  // Detail-page add-stock: piece-package inputs only for each/tablet/capsule. strip uses simple quantity.
  if (PIECE_UNITS.includes(unit)) {
    const total_packages = toInt(body?.total_packages);
    if (total_packages === null || total_packages < 0) throw badRequest("Total packages must be a whole number >= 0.");
    const pieces_per_package = toInt(body?.pieces_per_package ?? body?.package_size);
    if (pieces_per_package === null || pieces_per_package < 1) throw badRequest("Pieces per package must be a whole number >= 1.");
    qty = total_packages * (pieces_per_package as number);
  } else {
    const q = toInt(body?.quantity ?? body?.quantity_to_add ?? body?.add_stock);
    if (q === null || q < 0) throw badRequest("Quantity to add must be a whole number >= 0.");
    qty = q;
  }
  if (qty <= 0) throw badRequest("Quantity to submit must be greater than zero.");
  if (qty > 500000) throw badRequest("Quantity must not exceed 500000.");
  const batch_number = str(body?.batch_no, 80);
  if (!batch_number) throw badRequest("Batch number is required.");
  const exp = new Date(String(body?.expiry_date ?? ""));
  if (Number.isNaN(exp.getTime())) throw badRequest("Valid expiry date is required.");
  if (exp <= startOfToday()) throw badRequest("Expiry date must be in the future.");
  const batch = await prisma.pharmacyBatch.create({
    data: { medicine_id: med.id, batch_number, expiry_date: exp, quantity: qty, received_qty: qty },
  });
  await prisma.stockMovement.create({ data: { medicine_id: med.id, type: "IN", quantity: qty, notes: "Stock added (BATCH-" + batch_number + ")" } });
  await generateUnitBarcodes(med.id, qty, batch.id);
  await prisma.medicine.update({ where: { id: med.id }, data: { quantity: { increment: qty } } });
  return { medicine: med, batch, quantity: qty };
}

export async function listStock(actor: AuthUser, q?: string, lowOnly?: boolean) {
  const where: any = {};
  if (q && q.trim()) {
    where.OR = [
      { name: { contains: q.trim(), mode: "insensitive" } },
      { generic_name: { contains: q.trim(), mode: "insensitive" } },
      { unit_of_measure: { contains: q.trim(), mode: "insensitive" } },
    ];
  }
  const meds = await prisma.medicine.findMany({ where, include: { batches: true } });
  let rows = meds.map((m: any) => ({ ...m, stock: m.batches.reduce((s: number, b: any) => s + (b.quantity || 0), 0) }));
  if (lowOnly) rows = rows.filter((r: any) => (r.stock || 0) <= 10);
  return rows;
}

export async function listMovements(actor: AuthUser) {
  return prisma.stockMovement.findMany({
    include: { medicine: { select: { id: true, name: true } } },
    orderBy: { created_at: "desc" },
    take: 500,
  });
}

export async function adjustStock(actor: AuthUser, body: any) {
  assertManage(actor);
  const medicineId = toInt(body?.medicine_id);
  if (medicineId === null) throw badRequest("Medicine is required.");
  const reason = str(body?.reason, 40)?.toUpperCase();
  if (!ADJUST_REASONS.includes(reason as string)) throw badRequest("Invalid reason.");
  const qty = toInt(body?.quantity);
  if (qty === null || qty < 0 || qty > 500000) throw badRequest("Quantity must be a whole number between 0 and 500000.");
  const notes = str(body?.notes, 400);
  const med = await prisma.medicine.findUnique({ where: { id: medicineId } });
  if (!med) throw notFound("Medicine not found.");
  const current = await medicineStock(med.id);
  let newStock: number;
  if (reason === "COUNT") newStock = qty;
  else if (reason === "ADJUSTMENT_IN") newStock = current + qty;
  else newStock = current - qty;
  if (newStock < 0) throw badRequest("Stock cannot go negative.");
  if (newStock < current) {
    const unsold = await prisma.medicineBarcode.findMany({
      where: { medicine_id: medicineId, sold: false },
      orderBy: { created_at: "asc" },
    });
    const toMark = current - newStock;
    if (unsold.length < toMark) throw badRequest("Not enough un-sold unit labels to remove.");
    for (let i = 0; i < toMark; i++) {
      await prisma.medicineBarcode.update({ where: { id: unsold[i].id }, data: { sold: true } });
    }
  }
  await applyBatchDelta(med.id, current, newStock);
  const mType = reason === "COUNT" ? "COUNT" : reason === "ADJUSTMENT_IN" ? "IN" : "OUT";
  await prisma.stockMovement.create({
    data: { medicine_id: medicineId, type: mType, quantity: reason === "COUNT" ? newStock : qty, reason: reason === "COUNT" ? null : reason, notes },
  });
  await prisma.medicine.update({ where: { id: medicineId }, data: { quantity: newStock } });
  return { medicine_id: medicineId, previous: current, new_stock: newStock, reason };
}

export async function checkout(actor: AuthUser, body: any) {
  assertManage(actor);
  const items = Array.isArray(body?.items) ? body.items : [];
  if (items.length === 0) throw badRequest("At least one item is required.");
  const prescriptionId = body?.prescription_id != null ? toInt(body.prescription_id) : null;
  if (prescriptionId !== null && prescriptionId === null) throw badRequest("Invalid prescription id.");
  // Validate everything first (no partial writes).
  const needed: Record<number, number> = {};
  for (const item of items) {
    const medicineId = toInt(item?.medicine_id);
    if (medicineId === null) throw badRequest("medicine_id is required.");
    const qty = toInt(item?.quantity);
    if (qty === null || qty < 1) throw badRequest("Quantity must be a whole number >= 1.");
    const med = await prisma.medicine.findUnique({ where: { id: medicineId } });
    if (!med) throw badRequest("Medicine not found.");
    if (med.requires_prescription && prescriptionId === null) throw badRequest(med.name + " requires an approved prescription.");
    needed[medicineId] = (needed[medicineId] || 0) + qty;
  }
  for (const [medicineId, qty] of Object.entries(needed)) {
    const available = await medicineStock(Number(medicineId));
    if (available < qty) throw badRequest("Insufficient stock for medicine " + medicineId + ".");
  }
  await prisma.$transaction(async (tx) => {
    for (const item of items) {
      const medicineId = toInt(item.medicine_id) as number;
      const qty = toInt(item.quantity) as number;
      const batches = await tx.pharmacyBatch.findMany({ where: { medicine_id: medicineId }, orderBy: { expiry_date: "asc" } });
      let remaining = qty;
      for (const b of batches) {
        if (remaining <= 0) break;
        const dec = Math.min(b.quantity, remaining);
        if (dec > 0) {
          await tx.pharmacyBatch.update({ where: { id: b.id }, data: { quantity: { decrement: dec } } });
          remaining -= dec;
        }
      }
      const unsold = await tx.medicineBarcode.findMany({ where: { medicine_id: medicineId, sold: false }, orderBy: { created_at: "asc" } });
      if (unsold.length < qty) throw badRequest("Not enough unit labels.");
      for (let i = 0; i < qty; i++) {
        await tx.medicineBarcode.update({ where: { id: unsold[i].id }, data: { sold: true } });
      }
      await tx.stockMovement.create({ data: { medicine_id: medicineId, type: "OUT", quantity: qty, notes: "Sold at checkout" } });
    }
  });
  const total = items.reduce((sum: number, it: any) => sum + (toInt(it?.quantity) ?? 0), 0);
  return { ok: true, total, items: items.map((it: any) => ({ medicine_id: toInt(it.medicine_id), quantity: toInt(it.quantity) })) };
}


export async function updateMedicine(actor: AuthUser, id: number, body: any) {
  assertManage(actor);
  const med = await prisma.medicine.findUnique({ where: { id } });
  if (!med) throw notFound("Medicine not found.");
  const name = str(body?.name, 200) ?? med.name;
  if (!name) throw badRequest("Medicine name is required.");
  const unit = str(body?.unit_of_measure, 40) || med.unit_of_measure || med.unit || "each";
  if (!UNIT_CHOICES.includes(unit)) throw badRequest("Invalid unit of measure.");
  let category_id = med.category_id;
  let categoryName = med.category;
  if (body?.category_id !== undefined) {
    if (body?.category_id === null || String(body.category_id).trim() === "") { category_id = null; categoryName = null; }
    else {
      const cid = toInt(body.category_id);
      if (cid === null) throw badRequest("Invalid category.");
      const cat = await prisma.category.findUnique({ where: { id: cid } });
      if (!cat) throw badRequest("Category not found.");
      category_id = cid; categoryName = cat.name;
    }
  }
  const data: any = {
    name,
    generic_name: body?.generic_name !== undefined ? str(body.generic_name, 200) : med.generic_name,
    category: categoryName,
    category_id,
    strength: body?.strength !== undefined ? str(body.strength, 80) : med.strength,
    unit,
    unit_of_measure: unit,
    requires_prescription: body?.requires_prescription !== undefined ? (body.requires_prescription === true || body.requires_prescription === "true") : med.requires_prescription,
    description: body?.description !== undefined ? str(body.description, 2000) : med.description,
    reorder_level: body?.reorder_level !== undefined ? Math.max(0, toInt(body.reorder_level) ?? med.reorder_level) : med.reorder_level,
  };
  if (body?.selling_price !== undefined || body?.price_per_unit !== undefined) {
    const sp = toNum(body?.selling_price ?? body?.price_per_unit);
    if (sp !== null && sp >= 0) data.selling_price = sp;
  }
  return prisma.medicine.update({ where: { id }, data });
}

export async function deleteMedicine(actor: AuthUser, id: number) {
  assertManage(actor);
  const med = await prisma.medicine.findUnique({ where: { id } });
  if (!med) throw notFound("Medicine not found.");
  const dispCount = await prisma.pharmacyDispenseItem.count({ where: { medicine_id: id } });
  if (dispCount > 0) throw badRequest("Cannot delete medicine with dispense history. Deactivate it instead.");
  await prisma.$transaction(async (tx) => {
    await tx.medicineBarcode.deleteMany({ where: { medicine_id: id } });
    await tx.stockMovement.deleteMany({ where: { medicine_id: id } });
    await tx.pharmacyBatch.deleteMany({ where: { medicine_id: id } });
    await tx.medicine.delete({ where: { id } });
  });
  return { id };
}
