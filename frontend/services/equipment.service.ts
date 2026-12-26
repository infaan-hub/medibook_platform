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

type Def = { name: string; description: string; kind: "vital" | "test"; test_name?: string | null; unit: string; price: number };

const DEFAULTS: Def[] = [
  // Vital supplies
  { kind: "vital", test_name: "Vital signs (general)", name: "Disposable lancets", description: "Single-use finger prick (blood sugar).", unit: "piece", price: 0 },
  { kind: "vital", test_name: "Vital signs (general)", name: "Glucose test strips", description: "Single-use blood glucose test.", unit: "piece", price: 0 },
  { kind: "vital", test_name: "Vital signs (general)", name: "Alcohol prep swabs / alcohol pads", description: "Single-use skin cleaning before test.", unit: "piece", price: 0 },
  { kind: "vital", test_name: "Vital signs (general)", name: "Cotton wool / cotton balls", description: "Single-use after prick.", unit: "piece", price: 0 },
  { kind: "vital", test_name: "Vital signs (general)", name: "Small adhesive bandages (plasters/spot bandages)", description: "Single-use cover after prick.", unit: "piece", price: 0 },
  { kind: "vital", test_name: "Vital signs (general)", name: "Thermometer probe covers / disposable thermometer sheaths", description: "Single-use hygiene cover for temperature checks.", unit: "piece", price: 0 },
  { kind: "vital", test_name: "Vital signs (general)", name: "Pulse oximeter finger probe covers (disposable)", description: "Single-use hygiene cover for SpO2 checks.", unit: "piece", price: 0 },
  { kind: "vital", test_name: "Vital signs (general)", name: "BP monitor cuff cover / disposable cuff sleeve", description: "Single-use hygiene cover for BP checks (where available).", unit: "piece", price: 0 },
  { kind: "vital", test_name: "Vital signs (general)", name: "Urine collection cup (disposable)", description: "For collecting urine sample.", unit: "piece", price: 0 },
  { kind: "vital", test_name: "Vital signs (general)", name: "Disposable gloves (small pack)", description: "Hygiene during home testing.", unit: "pack", price: 0 },
  { kind: "vital", test_name: "Vital signs (general)", name: "Sharps/container for used lancets (small lancet box)", description: "Safe disposal of lancets/needles.", unit: "piece", price: 0 },
  { kind: "vital", test_name: "Vital signs (general)", name: "Glucometer control solution", description: "Checks glucose meter/strip accuracy.", unit: "piece", price: 0 },
  { kind: "vital", test_name: "Vital signs (general)", name: "Logbook/blood sugar diary sheets", description: "Record vital readings (consumable).", unit: "piece", price: 0 },

  // Test supplies (by test name)
  { kind: "test", test_name: "Blood glucose test", name: "Blood glucose test strips", description: "Single-use blood glucose test strip (for glucometer).", unit: "piece", price: 0 },
  { kind: "test", test_name: "Blood glucose test", name: "Blood glucose lancets (disposable)", description: "Single-use finger prick for glucose test.", unit: "piece", price: 0 },
  { kind: "test", test_name: "Blood glucose test", name: "Blood glucose alcohol swabs", description: "Single-use skin cleaning before glucose test.", unit: "piece", price: 0 },
  { kind: "test", test_name: "Urine glucose test", name: "Urine glucose test strips", description: "Check sugar in urine.", unit: "piece", price: 0 },
  { kind: "test", test_name: "Urine glucose test", name: "Urine glucose test disposable cup", description: "Collect urine sample for glucose test.", unit: "piece", price: 0 },
  { kind: "test", test_name: "Urine ketone test", name: "Urine ketone test strips", description: "Check ketones in urine.", unit: "piece", price: 0 },
  { kind: "test", test_name: "Urine ketone test", name: "Urine ketone test disposable cup", description: "Collect urine sample for ketone test.", unit: "piece", price: 0 },
  { kind: "test", test_name: "Urinalysis (urine dipstick)", name: "Urinalysis reagent strips (dipsticks)", description: "Check urine parameters (glucose, protein, etc.).", unit: "piece", price: 0 },
  { kind: "test", test_name: "Urinalysis (urine dipstick)", name: "Urinalysis disposable urine cup", description: "Collect urine sample for dipstick test.", unit: "piece", price: 0 },
  { kind: "test", test_name: "Pregnancy test (hCG)", name: "Pregnancy test strip/cassette/midstream kit", description: "Single-use hCG pregnancy test.", unit: "piece", price: 0 },
  { kind: "test", test_name: "Pregnancy test (hCG)", name: "Pregnancy test urine cup", description: "Collect urine for pregnancy test.", unit: "piece", price: 0 },
  { kind: "test", test_name: "Ovulation test (LH)", name: "Ovulation test strips", description: "Single-use LH ovulation test.", unit: "piece", price: 0 },
  { kind: "test", test_name: "Ovulation test (LH)", name: "Ovulation test urine cup", description: "Collect urine for ovulation test.", unit: "piece", price: 0 },
  { kind: "test", test_name: "Malaria rapid diagnostic test (RDT)", name: "Malaria RDT kit (single-use)", description: "Rapid malaria test kit (lancet/buffer/dropper as supplied).", unit: "kit", price: 0 },
  { kind: "test", test_name: "Malaria rapid diagnostic test (RDT)", name: "Malaria test alcohol swab", description: "Single-use skin cleaning for malaria RDT.", unit: "piece", price: 0 },
  { kind: "test", test_name: "HIV self-test", name: "HIV self-test kit (single-use)", description: "Single-use HIV self-test kit (supplies as included).", unit: "kit", price: 0 },
  { kind: "test", test_name: "Syphilis rapid test", name: "Syphilis rapid test kit (single-use)", description: "Single-use syphilis rapid test (where sold).", unit: "kit", price: 0 },
  { kind: "test", test_name: "Hepatitis B (HBsAg) rapid test", name: "HBsAg rapid test kit (single-use)", description: "Single-use Hepatitis B surface antigen rapid test (where sold).", unit: "kit", price: 0 },
  { kind: "test", test_name: "H. pylori antigen rapid test", name: "H. pylori stool antigen rapid test kit (single-use)", description: "Single-use H. pylori test kit (where sold).", unit: "kit", price: 0 },
  { kind: "test", test_name: "H. pylori antigen rapid test", name: "Stool collection container (H. pylori)", description: "Disposable stool collection container.", unit: "piece", price: 0 },
  { kind: "test", test_name: "Fecal occult blood test (FOBT)", name: "FOBT kit/cards (single-use)", description: "Single-use fecal occult blood test kit/cards.", unit: "kit", price: 0 },
  { kind: "test", test_name: "Fecal occult blood test (FOBT)", name: "FOBT stool collection stick/container", description: "Disposable stool collection stick/container.", unit: "piece", price: 0 },
  { kind: "test", test_name: "UTI dipstick test", name: "UTI urine reagent strips", description: "Single-use UTI/urine reagent strips.", unit: "piece", price: 0 },
  { kind: "test", test_name: "UTI dipstick test", name: "UTI test disposable urine cup", description: "Collect urine sample for UTI dipstick test.", unit: "piece", price: 0 },
  { kind: "test", test_name: "Cholesterol home test", name: "Cholesterol test strips/cassette", description: "Single-use cholesterol test strip/cassette.", unit: "piece", price: 0 },
  { kind: "test", test_name: "Cholesterol home test", name: "Cholesterol test lancet", description: "Single-use lancet for cholesterol test.", unit: "piece", price: 0 },
  { kind: "test", test_name: "Cholesterol home test", name: "Cholesterol test alcohol swab", description: "Single-use skin cleaning for cholesterol test.", unit: "piece", price: 0 },
  { kind: "test", test_name: "Hemoglobin (Hb) quick test", name: "Hemoglobin test strip/cuvette (single-use)", description: "Single-use Hb test strip/cuvette (where available).", unit: "piece", price: 0 },
  { kind: "test", test_name: "Hemoglobin (Hb) quick test", name: "Hemoglobin test lancet", description: "Single-use lancet for Hb test.", unit: "piece", price: 0 },
  { kind: "test", test_name: "Hemoglobin (Hb) quick test", name: "Hemoglobin test alcohol swab", description: "Single-use skin cleaning for Hb test.", unit: "piece", price: 0 },
  { kind: "test", test_name: "COVID-19 antigen rapid test", name: "COVID-19 antigen rapid test kit (single-use)", description: "Single-use antigen test kit (swab/buffer as supplied).", unit: "kit", price: 0 },
  { kind: "test", test_name: "Stool collection (lab)", name: "Disposable stool container with spoon", description: "For stool sample collection.", unit: "piece", price: 0 },
  { kind: "test", test_name: "Specimen collection", name: "Sterile specimen container", description: "Urine/stool specimen collection container.", unit: "piece", price: 0 },
  { kind: "test", test_name: "Specimen collection", name: "Labeled specimen bag", description: "Bag for specimen transport/labeling.", unit: "piece", price: 0 },
  { kind: "test", test_name: "Sputum collection (lab)", name: "Disposable sputum container", description: "For sputum sample collection.", unit: "piece", price: 0 },
];

export async function ensureDefaults() {
  const existing = await prisma.mediEquipment.findMany({ select: { id: true, name: true } });
  const byName = new Map(existing.map((e) => [e.name.toLowerCase(), e]));
  for (const d of DEFAULTS) {
    const ex = byName.get(d.name.toLowerCase());
    if (!ex) {
      await prisma.mediEquipment.create({ data: { name: d.name, description: d.description, kind: d.kind, test_name: d.test_name ?? null, unit: d.unit, price: d.price, stock: 0 } });
    } else {
      await prisma.mediEquipment.update({ where: { id: ex.id }, data: { kind: d.kind, test_name: d.test_name ?? null, description: d.description, unit: d.unit } });
    }
  }
  // Keep old "Glucose test strips" as vital general (don't duplicate with blood glucose test strips name variant)
  await prisma.mediEquipment.updateMany({ where: { name: { in: ["Glucose test strips","Alcohol prep swabs / alcohol pads","Cotton wool / cotton balls","Small adhesive bandages (plasters/spot bandages)","Thermometer probe covers / disposable thermometer sheaths","Pulse oximeter finger probe covers (disposable)","BP monitor cuff cover / disposable cuff sleeve","Sharps/container for used lancets (small lancet box)","Glucometer control solution","Logbook/blood sugar diary sheets"] } }, data: { kind: "vital", test_name: "Vital signs (general)" } });
}

export async function listEquipment(actor: AuthUser) {
  assertView(actor);
  await ensureDefaults();
  return prisma.mediEquipment.findMany({ orderBy: [{ kind: "asc" }, { test_name: "asc" }, { name: "asc" }] });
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
  const kind = str(body?.kind, 20) === "test" ? "test" : "vital";
  const test_name = str(body?.test_name, 120);
  const unit = str(body?.unit, 40) || "piece";
  const price = Math.max(0, Number(body?.price ?? 0) || 0);
  const stock = posInt(body?.stock ?? 0, "Stock");
  return prisma.mediEquipment.create({ data: { name, description, kind, test_name, unit, price, stock } as any });
}

export async function updateEquipment(actor: AuthUser, id: number, body: any) {
  assertManage(actor);
  const row = await prisma.mediEquipment.findUnique({ where: { id } });
  if (!row) throw notFound("Equipment not found.");
  const name = str(body?.name, 200) ?? row.name;
  const description = body?.description !== undefined ? str(body.description, 2000) : row.description;
  const kind = body?.kind !== undefined ? (str(body.kind, 20) === "test" ? "test" : "vital") : (row as any).kind;
  const test_name = body?.test_name !== undefined ? str(body.test_name, 120) : (row as any).test_name;
  const unit = str(body?.unit, 40) || row.unit;
  const price = body?.price !== undefined ? Math.max(0, Number(body.price) || 0) : row.price;
  const active = body?.active !== undefined ? !!body.active : row.active;
  return prisma.mediEquipment.update({ where: { id }, data: { name, description, kind, test_name, unit, price, active } as any });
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
