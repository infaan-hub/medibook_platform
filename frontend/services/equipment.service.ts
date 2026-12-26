import { prisma } from "@/lib/db";
import { badRequest, notFound } from "@/lib/errors";
import type { AuthUser } from "@/lib/auth";

const MANAGE = ["admin", "pharmacist"];
const VIEW = ["admin", "pharmacist", "coordinator", "doctor", "nurse", "reception", "lab_technician"];

function assertManage(actor: AuthUser) {
  if (!MANAGE.includes(actor.role as string)) throw badRequest("You are not allowed to manage equipment.");
}
function assertView(actor: AuthUser) {
  if (!VIEW.includes(actor.role as string)) throw badRequest("You are not allowed to view equipment.");
}
function str(v: any, max: number) {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  if (!s) return null;
  return s.slice(0, max);
}
function posInt(v: any, name: string) {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n) || n < 0) throw badRequest(name + " must be a whole number >= 0.");
  return n;
}

const DEFAULTS: { name: string; description: string; unit: string; price: number }[] = [
  { name: "Disposable lancets", description: "Finger-prick for blood sugar testing.", unit: "piece", price: 0 },
  { name: "Glucose test strips", description: "Blood glucose reading (for glucometer).", unit: "piece", price: 0 },
  { name: "Alcohol prep swabs / alcohol pads", description: "Clean finger/skin before testing.", unit: "piece", price: 0 },
  { name: "Cotton wool / cotton balls", description: "Stop bleeding after prick.", unit: "piece", price: 0 },
  { name: "Small adhesive bandages (plasters/spot bandages)", description: "Cover prick site.", unit: "piece", price: 0 },
  { name: "Urine glucose test strips", description: "Check sugar in urine.", unit: "piece", price: 0 },
  { name: "Urine ketone test strips", description: "Check ketones.", unit: "piece", price: 0 },
  { name: "Urinalysis reagent strips (dipsticks)", description: "Check urine parameters (glucose, protein, etc.).", unit: "piece", price: 0 },
  { name: "Pregnancy test strips/cassettes", description: "hCG check (common pharmacy purchase).", unit: "piece", price: 0 },
  { name: "Ovulation test strips", description: "LH check (related home monitoring).", unit: "piece", price: 0 },
  { name: "Thermometer probe covers / disposable thermometer sheaths", description: "Hygienic temperature checks.", unit: "piece", price: 0 },
  { name: "Pulse oximeter finger probe covers (disposable)", description: "Hygienic SpO2 checks.", unit: "piece", price: 0 },
  { name: "BP monitor cuff cover / disposable cuff sleeve", description: "Hygienic BP checks (where available).", unit: "piece", price: 0 },
  { name: "Sharps/container for used lancets (small lancet box)", description: "Safe disposal of lancets.", unit: "piece", price: 0 },
  { name: "Glucometer control solution", description: "Checks glucose meter/strip accuracy.", unit: "piece", price: 0 },
  { name: "Logbook/blood sugar diary sheets", description: "Record vital readings.", unit: "piece", price: 0 },
];

export async function ensureDefaults() {
  const count = await prisma.mediEquipment.count();
  if (count > 0) return;
  for (const d of DEFAULTS) {
    await prisma.mediEquipment.create({ data: { name: d.name, description: d.description, unit: d.unit, price: d.price, stock: 0 } });
  }
}

export async function listEquipment(actor: AuthUser) {
  assertView(actor);
  await ensureDefaults();
  return prisma.mediEquipment.findMany({ orderBy: { name: "asc" } });
}

export async function getEquipment(actor: AuthUser, id: number) {
  assertView(actor);
  await ensureDefaults();
  const row = await prisma.mediEquipment.findUnique({ where: { id }, include: { usages: { orderBy: { created_at: "desc" }, take: 50 } } });
  if (!row) throw notFound("Equipment not found.");
  return row;
}

export async function createEquipment(actor: AuthUser, body: any) {
  assertManage(actor);
  const name = str(body?.name, 200);
  if (!name) throw badRequest("Name is required.");
  const description = str(body?.description, 2000);
  const unit = str(body?.unit, 40) || "piece";
  const price = Math.max(0, Number(body?.price ?? 0) || 0);
  const stock = posInt(body?.stock ?? 0, "Stock");
  return prisma.mediEquipment.create({ data: { name, description, unit, price, stock } });
}

export async function updateEquipment(actor: AuthUser, id: number, body: any) {
  assertManage(actor);
  const row = await prisma.mediEquipment.findUnique({ where: { id } });
  if (!row) throw notFound("Equipment not found.");
  const name = str(body?.name, 200) ?? row.name;
  const description = body?.description !== undefined ? str(body.description, 2000) : row.description;
  const unit = str(body?.unit, 40) || row.unit;
  const price = body?.price !== undefined ? Math.max(0, Number(body.price) || 0) : row.price;
  const active = body?.active !== undefined ? !!body.active : row.active;
  return prisma.mediEquipment.update({ where: { id }, data: { name, description, unit, price, active } });
}

export async function deleteEquipment(actor: AuthUser, id: number) {
  assertManage(actor);
  const row = await prisma.mediEquipment.findUnique({ where: { id } });
  if (!row) throw notFound("Equipment not found.");
  await prisma.mediEquipment.delete({ where: { id } });
  return { id };
}

export async function addEquipmentStock(actor: AuthUser, id: number, body: any) {
  assertManage(actor);
  const row = await prisma.mediEquipment.findUnique({ where: { id } });
  if (!row) throw notFound("Equipment not found.");
  const qty = Math.floor(Number(body?.quantity ?? 0));
  if (!Number.isFinite(qty) || qty <= 0) throw badRequest("Quantity to add must be greater than zero.");
  const updated = await prisma.mediEquipment.update({ where: { id }, data: { stock: { increment: qty } } });
  return { equipment: updated, added: qty };
}

export async function recordEquipmentUsage(actor: AuthUser, id: number, body: any) {
  assertView(actor); // nurse/lab/doctor can record usage
  const row = await prisma.mediEquipment.findUnique({ where: { id } });
  if (!row) throw notFound("Equipment not found.");
  const qty = Math.floor(Number(body?.quantity ?? 0));
  if (!Number.isFinite(qty) || qty <= 0) throw badRequest("Quantity used must be greater than zero.");
  if (row.stock < qty) throw badRequest("Not enough stock. Available: " + row.stock);
  const unit_price = row.price;
  const total_price = unit_price * qty;
  const context = str(body?.context, 60);
  const notes = str(body?.notes, 500);
  const result = await prisma.$transaction(async (tx) => {
    const updated = await tx.mediEquipment.update({ where: { id }, data: { stock: { decrement: qty } } });
    const usage = await tx.mediEquipmentUsage.create({ data: { equipment_id: id, quantity: qty, unit_price, total_price, used_by: (actor as any).id ?? null, context, notes } });
    return { equipment: updated, usage };
  });
  return result;
}
