import { badRequest, unauthorized } from "@/lib/errors";
import { handler } from "@/lib/route";
import { dischargeSummary } from "@/services/visit-billing.service";
import { pdfFilename, pdfResponse } from "@/reports/http";
import PDFDocument from "pdfkit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function asText(v: any) {
  if (v == null || v === "") return "-";
  return String(v);
}
function fmtDate(v: any) {
  if (!v) return "-";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleString();
}
function fullName(p: any) {
  return [p?.first_name, p?.last_name].filter(Boolean).join(" ") || p?.username || "-";
}
function money(v: any): string {
  const n = Number(v ?? 0);
  if (!Number.isFinite(n)) return "-";
  return `TSh ${Math.round(n).toLocaleString("en-US")}`;
}
function lossDate(v: any): string {
  if (!v) return "-";
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

function addSection(doc: any, title: string) {
  doc.moveDown(0.6);
  doc.fontSize(12).fillColor("#0f766e").font("Helvetica-Bold").text(title);
  doc.moveDown(0.2);
  doc.moveTo(doc.page.margins.left, doc.y).lineTo(doc.page.width - doc.page.margins.right, doc.y).strokeColor("#d7e7e5").stroke();
  doc.moveDown(0.4);
  doc.fillColor("#1f2937").font("Helvetica");
}

function addKV(doc: any, label: string, value: any) {
  if (value == null || String(value).trim() === "" || String(value).trim() === "-") return;
  doc.fontSize(9).fillColor("#64748b").font("Helvetica-Bold").text(label.toUpperCase(), { continued: false });
  doc.fontSize(10).fillColor("#111827").font("Helvetica").text(String(value), { paragraphGap: 6 });
}

function addCard(doc: any, rows: Array<[string, any]>) {
  const visible = rows.filter(([, v]) => v != null && String(v).trim() !== "" && String(v).trim() !== "-");
  if (visible.length === 0) return;
  const startY = doc.y;
  visible.forEach(([k, v]) => addKV(doc, k, v));
  doc.moveDown(0.2);
  doc.moveTo(doc.page.margins.left, doc.y).lineTo(doc.page.width - doc.page.margins.right, doc.y).strokeColor("#edf2f7").stroke();
  doc.moveDown(0.3);
  if (doc.y < startY) doc.moveDown();
}

async function renderDischargePdf(data: any): Promise<Buffer> {
  const doc = new PDFDocument({ size: "A4", margin: 40, bufferPages: true });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  const patient = data.patient || {};
  const account = data.account || {};

  doc.fontSize(20).fillColor("#0f766e").font("Helvetica-Bold").text("MediBook Zanzibar");
  doc.fontSize(10).fillColor("#475569").font("Helvetica").text("Discharge Summary / Patient Report");
  doc.moveDown(0.5);
  doc.fontSize(16).fillColor("#111827").font("Helvetica-Bold").text(fullName(patient));
  doc.fontSize(10).fillColor("#475569").font("Helvetica").text(`Visit bill #${asText(account.id)} · ${asText(account.kind)} · ${asText(account.status)}`);
  doc.text(`Generated: ${fmtDate(data.generated_at)}`);

  addSection(doc, "Patient information");
  addCard(doc, [
    ["Patient ID", patient.id],
    ["Phone", patient.phone],
    ["Email", patient.email],
    ["Gender", patient.patient?.gender || patient.gender],
    ["Date of birth", patient.patient?.date_of_birth || patient.date_of_birth],
    ["Address", patient.patient?.address || patient.address],
  ]);

  const ins = data.insurance || {};
  const payerType = String(ins.payer_type || account.payer_type || "cash").toLowerCase();
  const insured = payerType === "insurance" || payerType === "mixed";
  const payerLabel = payerType === "mixed" ? "Mixed (Insurance + Cash)" : payerType === "insurance" ? "Insurance" : "Cash";
  const covered = Number(ins.covered_amount ?? account.covered_amount ?? 0);
  const patientDue = Number(ins.patient_due_amount ?? account.patient_due_amount ?? 0);
  const patientPaid = Number(ins.paid ?? account.paid ?? 0);
  const claim = ins.claim || null;

  addSection(doc, "Bill summary");
  addCard(doc, [
    ["Payer", payerLabel],
    ["Total", money(account.total ?? account.total_amount)],
    ["Covered by insurance", insured ? money(covered) : "-"],
    ["Patient due (copay)", insured ? money(patientDue) : "-"],
    ["Patient paid", money(patientPaid)],
    ["Balance (patient due)", money(account.balance)],
    ["Pending charges", account.pending ? String(account.pending) : "-"],
    ["Bill status", account.status],
  ]);

  addSection(doc, "Insurance / payer details");
  addCard(doc, insured ? [
    ["Payer", payerLabel],
    ["Insurer / provider", ins.provider],
    ["Scheme / plan", ins.scheme],
    ["Member / policy holder no.", ins.member_no],
    ["Policy no.", ins.policy_no || account.insurance_policy_no],
    ["Relationship", ins.relationship],
    ["Employer / sponsor", ins.employer],
    ["Valid from", ins.valid_from ? lossDate(ins.valid_from) : "-"],
    ["Valid to", ins.valid_to ? lossDate(ins.valid_to) : "-"],
    ["Authorization / pre-approval no.", ins.auth_no],
    ["Insurance status", String(ins.status || account.insurance_status || "-").replace(/_/g, " ")],
    ["Copay", `${Number(ins.copay_percent ?? account.copay_percent ?? 0)}%`],
    ["Covered by insurance", money(covered)],
    ["Patient due (copay)", money(patientDue)],
    ["Patient paid", money(patientPaid)],
    ["Evidence reference", ins.evidence_reference || "No evidence attached"],
    ["Coverage note", ins.notes],
    ["Claim", claim ? `${claim.claim_no || "-"} (${String(claim.status || "-").replace(/_/g, " ")})${claim.reference ? ` - ref ${claim.reference}` : ""}${Number(claim.amount_approved || 0) > 0 ? ` - approved ${money(claim.amount_approved)}` : ""}` : "-"],
  ] : [
    ["Payer", "Cash"],
    ["Insurance", "Not required for this visit"],
  ]);

  addSection(doc, "Diagnosis & treatments");
  const treatments = Array.isArray(data.treatments) ? data.treatments : [];
  if (treatments.length === 0) doc.fontSize(10).fillColor("#64748b").text("No treatment records.");
  for (const t of treatments) {
    addCard(doc, [
      ["Diagnosis", t.diagnosis],
      ["Treatment notes", t.treatment_notes],
      ["Doctor description", t.doctor_description],
      ["Prescription", t.prescription],
      ["Date", fmtDate(t.created_at)],
    ]);
  }

  addSection(doc, "Prescriptions");
  const prescriptions = Array.isArray(data.prescriptions) ? data.prescriptions : [];
  if (prescriptions.length === 0) doc.fontSize(10).fillColor("#64748b").text("No prescriptions.");
  for (const p of prescriptions) {
    const items = Array.isArray(p.items) ? p.items : [];
    addCard(doc, [
      ["Prescription", p.code || `#${p.id}`],
      ["Doctor", p.doctor_name],
      ["Diagnosis", p.diagnosis],
      ["Items", items.map((i: any) => `${i.name || i.medication || "Medicine"}${i.quantity ? ` x${i.quantity}` : ""}${i.instructions ? ` (${i.instructions})` : ""}`).join("; ") || "-"],
      ["Status", p.status],
      ["Date", fmtDate(p.created_at)],
    ]);
  }

  addSection(doc, "Tests / labs");
  const labs = Array.isArray(data.lab_orders) ? data.lab_orders : (Array.isArray(data.labs) ? data.labs : []);
  if (labs.length === 0) doc.fontSize(10).fillColor("#64748b").text("No lab/test results.");
  for (const l of labs) {
    addCard(doc, [
      ["Test", l.test_name],
      ["Status", l.status],
      ["Result", l.result_value],
      ["Unit", l.unit],
      ["Reference", (l.reference_min != null || l.reference_max != null) ? `${l.reference_min ?? ""}-${l.reference_max ?? ""}` : ""],
      ["Result date", fmtDate(l.resulted_at)],
      ["Date", fmtDate(l.ordered_at || l.created_at)],
    ]);
  }

  addSection(doc, "Vitals");
  const vitals = Array.isArray(data.vitals) ? data.vitals : [];
  if (vitals.length === 0) doc.fontSize(10).fillColor("#64748b").text("No vitals recorded.");
  for (const v of vitals) {
    addCard(doc, [
      ["Recorded at", fmtDate(v.recorded_at)],
      ["Blood pressure", (v.systolic_bp || v.diastolic_bp) ? `${v.systolic_bp ?? "-"} / ${v.diastolic_bp ?? "-"} mmHg` : ""],
      ["Pulse", v.pulse_bpm ? `${v.pulse_bpm} bpm` : ""],
      ["Temperature", v.temperature_c ? `${v.temperature_c} °C` : ""],
      ["SpO2", v.spo2_percent ? `${v.spo2_percent}%` : ""],
      ["Weight", v.weight_kg ? `${v.weight_kg} kg` : ""],
      ["Glucose", v.glucose_mg_dl ? `${v.glucose_mg_dl} mg/dL` : ""],
    ]);
  }

  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    doc.fontSize(8).fillColor("#94a3b8").text(`MediBook Zanzibar · Discharge Summary · Page ${i + 1} of ${range.count}`, doc.page.margins.left, doc.page.height - 28, {
      width: doc.page.width - doc.page.margins.left - doc.page.margins.right,
      align: "center",
    });
  }

  doc.end();
  return done;
}

export const GET = handler(async ({ req, user }) => {
  if (!user) throw unauthorized();
  const url = new URL(req.url);
  const id = Number(url.searchParams.get("id"));
  if (!Number.isSafeInteger(id) || id <= 0) throw badRequest("Invalid account ID.");
  const data = await dischargeSummary(user, id);
  const buffer = await renderDischargePdf(data);
  const name = fullName((data as any).patient).replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "") || "Patient";
  return pdfResponse(buffer, pdfFilename({ report: "Discharge Summary", subject: name, period: new Date().toISOString().slice(0, 10) }));
});
