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

type Def = { name: string; description: string; kind: "vital" | "test" | "procedure"; test_name?: string | null; unit: string; price: number };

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

  // Medical procedure supplies and consumables
  { kind: "procedure", test_name: "Injection and IV cannulation supplies", name: "IV Cannula (Venflon)", description: "Provides access to a peripheral vein.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Injection and IV cannulation supplies", name: "Disposable Syringes (2 ml)", description: "Disposable syringe for injection/medication administration.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Injection and IV cannulation supplies", name: "Disposable Syringes (5 ml)", description: "Disposable syringe for injection/medication administration.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Injection and IV cannulation supplies", name: "Disposable Syringes (10 ml)", description: "Disposable syringe for injection/medication administration.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Injection and IV cannulation supplies", name: "Disposable Syringes (20 ml)", description: "Disposable syringe for injection/medication administration.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Injection and IV cannulation supplies", name: "Disposable Syringes (50/60 ml)", description: "Disposable syringe for injection/medication administration.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Injection and IV cannulation supplies", name: "Injection Needles (assorted gauges/lengths)", description: "Injection needles, different gauges and lengths.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Injection and IV cannulation supplies", name: "IV Giving Set", description: "Connects an IV fluid container to the administration line.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Injection and IV cannulation supplies", name: "IV Extension Line", description: "Extends IV access tubing.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Injection and IV cannulation supplies", name: "Three-way Stopcock", description: "Controls connections in compatible IV lines.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Injection and IV cannulation supplies", name: "IV Fixation Dressing", description: "Secures and covers the cannula insertion site.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Injection and IV cannulation supplies", name: "Tourniquet", description: "Used during venous access and blood collection.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Injection and IV cannulation supplies", name: "IV Fluids (Normal saline / Ringer's lactate)", description: "IV fluids for administration (e.g. Normal saline, Ringer's lactate).", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Injection and IV cannulation supplies", name: "IV Flow Regulator", description: "Regulates fluid flow in compatible infusion systems.", unit: "piece", price: 0 },

  { kind: "procedure", test_name: "Wound dressing and surgical supplies", name: "Sterile Gauze", description: "Sterile gauze for wound dressing.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Wound dressing and surgical supplies", name: "Medical Cotton Wool", description: "Medical cotton wool for dressing/procedures.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Wound dressing and surgical supplies", name: "Adhesive Plaster / Tape", description: "Adhesive plaster/tape for securing dressings.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Wound dressing and surgical supplies", name: "Wound Dressing Pads", description: "Pads for wound dressing.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Wound dressing and surgical supplies", name: "Crepe Bandages", description: "Crepe bandage for support/dressing.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Wound dressing and surgical supplies", name: "Elastic Bandages", description: "Elastic bandage for support/dressing.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Wound dressing and surgical supplies", name: "Sterile Gloves", description: "Sterile gloves for procedures.", unit: "pair", price: 0 },
  { kind: "procedure", test_name: "Wound dressing and surgical supplies", name: "Surgical Sutures", description: "Sutures for wound closure.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Wound dressing and surgical supplies", name: "Scalpel Blades", description: "Scalpel blades for procedures.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Wound dressing and surgical supplies", name: "Dressing Packs", description: "Sterile dressing pack.", unit: "pack", price: 0 },

  { kind: "procedure", test_name: "Catheterization and urinary supplies", name: "Foley Catheter", description: "Urinary catheter for drainage.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Catheterization and urinary supplies", name: "Urine Drainage Bag", description: "Bag for urine drainage.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Catheterization and urinary supplies", name: "Intermittent Catheter", description: "Intermittent urinary catheter.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Catheterization and urinary supplies", name: "Sterile Lubricating Gel", description: "Sterile lubricating gel for procedures.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Catheterization and urinary supplies", name: "Urine Specimen Container", description: "Container for urine specimen.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Catheterization and urinary supplies", name: "Nephrostomy Drainage Supplies", description: "Supplies for nephrostomy drainage.", unit: "piece", price: 0 },

  { kind: "procedure", test_name: "Blood collection and laboratory procedure supplies", name: "Blood Collection Tubes", description: "Tubes for blood collection.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Blood collection and laboratory procedure supplies", name: "Vacutainer Holder", description: "Holder for vacutainer blood collection.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Blood collection and laboratory procedure supplies", name: "Blood Lancets", description: "Lancets for blood collection.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Blood collection and laboratory procedure supplies", name: "Microcollection Tubes", description: "Microcollection tubes for small-volume samples.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Blood collection and laboratory procedure supplies", name: "Specimen Containers", description: "Containers for specimens.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Blood collection and laboratory procedure supplies", name: "Alcohol Swabs", description: "Alcohol swabs for skin antisepsis before collection.", unit: "piece", price: 0 },

  { kind: "procedure", test_name: "Respiratory and oxygen therapy supplies", name: "Nasal Oxygen Cannula", description: "Nasal cannula for oxygen delivery.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Respiratory and oxygen therapy supplies", name: "Oxygen Face Mask", description: "Face mask for oxygen delivery.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Respiratory and oxygen therapy supplies", name: "Nebulizer Kit", description: "Nebulizer kit for inhalation therapy.", unit: "kit", price: 0 },
  { kind: "procedure", test_name: "Respiratory and oxygen therapy supplies", name: "Nebulizer Chamber", description: "Nebulizer chamber for inhalation therapy.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Respiratory and oxygen therapy supplies", name: "Oxygen Humidifier Bottle", description: "Humidifier bottle for oxygen therapy.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Respiratory and oxygen therapy supplies", name: "Suction Catheter", description: "Catheter for suctioning.", unit: "piece", price: 0 },

  { kind: "procedure", test_name: "Other medical procedure consumables", name: "Disposable examination gloves", description: "Patient examination.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Other medical procedure consumables", name: "Disposable face masks", description: "Infection prevention.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Other medical procedure consumables", name: "Surgical gowns", description: "Procedure protection.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Other medical procedure consumables", name: "Disposable aprons", description: "Patient-care protection.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Other medical procedure consumables", name: "Surgical caps", description: "Procedure hygiene.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Other medical procedure consumables", name: "Disposable shoe covers", description: "Procedure-area hygiene.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Other medical procedure consumables", name: "Medical lubricating gel", description: "Medical procedures.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Other medical procedure consumables", name: "Antiseptic solution", description: "Skin and surface antisepsis, according to product.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Other medical procedure consumables", name: "Normal saline wound wash", description: "Wound cleansing.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Other medical procedure consumables", name: "Sharps containers", description: "Disposal of needles and sharps.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Other medical procedure consumables", name: "Clinical waste bags", description: "Healthcare waste management.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Other medical procedure consumables", name: "Disposable underpads", description: "Patient protection.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Other medical procedure consumables", name: "Adult diapers", description: "Patient care.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Other medical procedure consumables", name: "Disposable bed sheets", description: "Patient protection.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Other medical procedure consumables", name: "Tongue depressors", description: "Oral examination.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Other medical procedure consumables", name: "Disposable kidney dishes", description: "Clinical waste collection.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Other medical procedure consumables", name: "Medical specimen transport bags", description: "Specimen transportation.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Other medical procedure consumables", name: "Surgical drapes", description: "Procedure field protection.", unit: "piece", price: 0 },

  // Missed / additional procedure supplies
  { kind: "procedure", test_name: "Injection and IV cannulation supplies", name: "Insulin syringes (U-100)", description: "Single-use insulin syringe.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Injection and IV cannulation supplies", name: "Insulin pen needles", description: "Single-use pen needles for insulin pen.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Injection and IV cannulation supplies", name: "Tuberculin syringe (1 ml)", description: "Single-use 1 ml syringe.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Injection and IV cannulation supplies", name: "Butterfly needle (winged infusion set)", description: "Winged infusion set for venous access/blood draw.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Injection and IV cannulation supplies", name: "IV cannula transparent dressing (film)", description: "Transparent film dressing for cannula site.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Injection and IV cannulation supplies", name: "Heparin/saline flush syringe (prefilled)", description: "Prefilled flush syringe for line maintenance.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Injection and IV cannulation supplies", name: "IV burette set (pediatric)", description: "Burette infusion set for controlled pediatric dosing.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Injection and IV cannulation supplies", name: "Blood transfusion set", description: "Giving set for blood transfusion.", unit: "piece", price: 0 },

  { kind: "procedure", test_name: "Wound dressing and surgical supplies", name: "Povidone-iodine swabs", description: "Antiseptic swab for skin/wound prep.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Wound dressing and surgical supplies", name: "Chlorhexidine swabs", description: "Antiseptic swab for skin prep.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Wound dressing and surgical supplies", name: "Non-adherent dressing (paraffin gauze)", description: "Non-adherent wound dressing.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Wound dressing and surgical supplies", name: "Steri-strips (wound closure strips)", description: "Adhesive strips for wound closure.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Wound dressing and surgical supplies", name: "Suture removal blade/kit (disposable)", description: "Disposable suture removal blade/kit.", unit: "piece", price: 0 },

  { kind: "procedure", test_name: "Catheterization and urinary supplies", name: "Catheter leg bag straps", description: "Straps for securing catheter leg bag.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Catheterization and urinary supplies", name: "Catheter valve/spigot", description: "Valve/spigot for catheter drainage control.", unit: "piece", price: 0 },

  { kind: "procedure", test_name: "Blood collection and laboratory procedure supplies", name: "Blood culture bottles", description: "Bottles for blood culture specimen.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Blood collection and laboratory procedure supplies", name: "EDTA blood collection tube", description: "Vacutainer tube (EDTA) for hematology.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Blood collection and laboratory procedure supplies", name: "Citrate blood collection tube", description: "Vacutainer tube (citrate) for coagulation tests.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Blood collection and laboratory procedure supplies", name: "Fluoride blood collection tube", description: "Vacutainer tube (fluoride) for glucose testing.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Blood collection and laboratory procedure supplies", name: "Heparin blood collection tube", description: "Vacutainer tube (heparin) for chemistry.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Blood collection and laboratory procedure supplies", name: "Safety blood collection set", description: "Safety set for blood collection.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Blood collection and laboratory procedure supplies", name: "Specimen labels/barcode labels", description: "Labels for specimen identification.", unit: "piece", price: 0 },

  { kind: "procedure", test_name: "Respiratory and oxygen therapy supplies", name: "Nebulizer mask (adult/child)", description: "Nebulizer mask for inhalation therapy.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Respiratory and oxygen therapy supplies", name: "Oropharyngeal airway", description: "Airway adjunct for airway management.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Respiratory and oxygen therapy supplies", name: "Yankauer suction tip", description: "Suction tip for oral suctioning.", unit: "piece", price: 0 },

  { kind: "procedure", test_name: "Other medical procedure consumables", name: "Nasogastric (NG) tube", description: "Tube for gastric feeding/drainage.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Other medical procedure consumables", name: "Disposable ECG electrodes", description: "Single-use ECG electrodes.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Other medical procedure consumables", name: "Umbilical cord clamp", description: "Clamp for umbilical cord.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Other medical procedure consumables", name: "Sterile water ampoules", description: "Sterile water for procedures/irrigation as appropriate.", unit: "piece", price: 0 },
  { kind: "procedure", test_name: "Other medical procedure consumables", name: "Disposable vaginal speculum", description: "Single-use speculum for examination.", unit: "piece", price: 0 },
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
  const k = str(body?.kind, 20); const kind = k === "test" ? "test" : k === "procedure" ? "procedure" : "vital";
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
  const k = body?.kind !== undefined ? str(body.kind, 20) : (row as any).kind; const kind = k === "test" ? "test" : k === "procedure" ? "procedure" : "vital";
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
  const patient_id = body?.patient_id ? Math.floor(Number(body.patient_id)) : null;
  const result = await prisma.$transaction(async (tx) => {
    const updated = await tx.mediEquipment.update({ where: { id }, data: { stock: { decrement: qty } } });
    const usage = await tx.mediEquipmentUsage.create({ data: { equipment_id: id, quantity: qty, unit_price, total_price, used_by: (actor as any).id ?? null, patient_id: Number.isFinite(patient_id as any) && (patient_id as any) > 0 ? patient_id : null, context, notes } as any });
    return { equipment: updated, usage };
  });
  return result;
}
