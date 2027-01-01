import { badRequest, handler } from "@/lib/route";
import { unauthorized } from "@/lib/errors";
import { getInsuranceBill, logInsuranceClaimAction } from "@/services/insurance.service";
import { pdfFilename, pdfResponse } from "@/reports/http";
import PDFDocument from "pdfkit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function money(v: unknown): string {
  const n = Number(v ?? 0);
  if (!Number.isFinite(n)) return "-";
  return `TSh ${Math.round(n).toLocaleString("en-US")}`;
}

function asText(v: unknown): string {
  if (v == null || v === "") return "-";
  return String(v);
}

function fmtDate(v: unknown): string {
  if (!v) return "-";
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

function fullName(p: any): string {
  return [p?.first_name, p?.last_name].filter(Boolean).join(" ") || p?.username || "-";
}

function addSection(doc: any, title: string) {
  if (doc.y > doc.page.height - 150) doc.addPage();
  doc.moveDown(0.6);
  doc.fontSize(12).fillColor("#0f766e").font("Helvetica-Bold").text(title);
  doc.moveDown(0.2);
  doc
    .moveTo(doc.page.margins.left, doc.y)
    .lineTo(doc.page.width - doc.page.margins.right, doc.y)
    .strokeColor("#d7e7e5")
    .stroke();
  doc.moveDown(0.4);
  doc.fillColor("#1f2937").font("Helvetica");
}

function addKV(doc: any, label: string, value: unknown) {
  if (value == null || String(value).trim() === "" || String(value).trim() === "-") return;
  doc.fontSize(8).fillColor("#64748b").font("Helvetica-Bold").text(label.toUpperCase(), { continued: false });
  doc.fontSize(10).fillColor("#111827").font("Helvetica").text(String(value), { paragraphGap: 5 });
}

function addCard(doc: any, rows: Array<[string, unknown]>) {
  const visible = rows.filter(([, v]) => v != null && String(v).trim() !== "" && String(v).trim() !== "-");
  if (visible.length === 0) return;
  visible.forEach(([k, v]) => addKV(doc, k, v));
  doc.moveDown(0.2);
  doc
    .moveTo(doc.page.margins.left, doc.y)
    .lineTo(doc.page.width - doc.page.margins.right, doc.y)
    .strokeColor("#edf2f7")
    .stroke();
  doc.moveDown(0.3);
}

async function renderClaimPdf(data: any): Promise<Buffer> {
  const doc = new PDFDocument({ size: "A4", margin: 40, bufferPages: true });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  const patient = data.patient || {};
  const invoice = data.insurance || {};
  const claim = data.claim || {};
  const account = data.account || {};
  const admission = data.admission || null;
  const appointment = data.appointment || null;

  doc.fontSize(20).fillColor("#0f766e").font("Helvetica-Bold").text("MediBook Zanzibar");
  doc.fontSize(10).fillColor("#475569").font("Helvetica").text("Insurance Bill / Claim Form");
  doc.moveDown(0.5);
  doc.fontSize(16).fillColor("#111827").font("Helvetica-Bold").text(`Claim ${asText(claim.claim_no)}`);
  doc.fontSize(10).fillColor("#475569").font("Helvetica").text(`Visit bill #${asText(account.id)}  •  ${asText(account.kind)}  •  ${asText(claim.status_label || claim.status)}`);
  doc.text(`Generated: ${fmtDate(data.generated_at)}`);

  addSection(doc, "Patient details");
  addCard(doc, [
    ["Patient", fullName(patient)],
    ["Patient ID", patient.id],
    ["Phone", patient.phone],
    ["Email", patient.email],
    ["Gender", patient.patient?.gender],
    ["Date of birth", patient.patient?.date_of_birth ? fmtDate(patient.patient.date_of_birth) : "-"],
  ]);

  addSection(doc, "Insurance details");
  addCard(doc, [
    ["Payer type", String(invoice.payer_type || "cash").replace(/^./, (c) => c.toUpperCase())],
    ["Insurer / provider", invoice.provider],
    ["Scheme / plan", invoice.scheme],
    ["Member / policy holder no.", invoice.member_no],
    ["Policy no.", invoice.policy_no],
    ["Relationship", invoice.relationship],
    ["Employer / sponsor", invoice.employer],
    ["Valid from", invoice.valid_from ? fmtDate(invoice.valid_from) : "-"],
    ["Valid to", invoice.valid_to ? fmtDate(invoice.valid_to) : "-"],
    ["Authorization / pre-approval no.", invoice.auth_no],
    ["Insurance status", invoice.status],
    ["Copay percentage", `${invoice.copay_percent ?? 0}%`],
    ["Coverage notes", invoice.notes],
  ]);

  addSection(doc, "Visit / admission details");
  addCard(doc, [
    ["Visit bill", `#${account.id} (${account.kind})`],
    ["Visit status", account.status],
    ["Appointment", appointment ? `#${appointment.id} • ${asText(appointment.appointment_date)} ${asText(appointment.start_time)} • ${asText(appointment.status)}` : "-"],
    ["Admission", admission ? `${asText(admission.admission_number)} • ${asText(admission.ward || admission.room || "")} ${asText(admission.bed || "")} • ${asText(admission.status)}` : "-"],
    ["Admission date", admission?.admission_date ? fmtDate(admission.admission_date) : "-"],
    ["Discharge date", admission?.discharged_at ? fmtDate(admission.discharged_at) : "-"],
    ["Admission notes", admission?.notes],
  ]);

  addSection(doc, "Charges and insurance split");
  const charges = Array.isArray(account.charges) ? account.charges : [];
  const left = doc.page.margins.left;
  const usable = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const cols = [
    { key: "label", title: "Description", width: usable * 0.34, align: "left" },
    { key: "category", title: "Category", width: usable * 0.12, align: "left" },
    { key: "qty", title: "Qty", width: usable * 0.07, align: "right" },
    { key: "total", title: "Total", width: usable * 0.15, align: "right" },
    { key: "covered", title: "Insurer", width: usable * 0.16, align: "right" },
    { key: "patient_due", title: "Patient due", width: usable * 0.16, align: "right" },
  ] as const;

  const drawHeader = () => {
    let x = left;
    const y = doc.y;
    doc.fontSize(8).fillColor("#475569").font("Helvetica-Bold");
    for (const c of cols) {
      doc.text(c.title, x, y, { width: c.width - 4, align: c.align });
      x += c.width;
    }
    doc.moveDown(0.5);
    doc
      .moveTo(left, doc.y)
      .lineTo(left + usable, doc.y)
      .strokeColor("#d7e7e5")
      .stroke();
    doc.moveDown(0.2);
  };

  drawHeader();
  if (!charges.length) {
    doc.fontSize(9).fillColor("#64748b").font("Helvetica").text("No charges recorded on this visit.");
  }
  for (const c of charges) {
    if (doc.y > doc.page.height - 120) {
      doc.addPage();
      drawHeader();
    }
    const values = [
      String(c.label || "-"),
      String(c.category || "-"),
      String(c.quantity ?? ""),
      c.total == null ? "Pending" : money(c.total),
      c.total == null ? "-" : money(c.insurance_covered),
      c.total == null ? "-" : money(c.patient_due),
    ];
    let x = left;
    let maxH = 0;
    const rowY = doc.y;
    doc.fontSize(8).fillColor("#111827").font("Helvetica");
    cols.forEach((col, i) => {
      const h = doc.heightOfString(values[i], { width: col.width - 4, align: col.align });
      if (h > maxH) maxH = h;
      doc.text(values[i], x, rowY, { width: col.width - 4, align: col.align });
      x += col.width;
    });
    doc.y = rowY + Math.max(maxH, 10) + 4;
  }

  doc.moveDown(0.4);
  addCard(doc, [
    ["Charges total", money(account.total ?? invoice.total)],
    ["Covered by insurance", money(invoice.covered_amount)],
    ["Copay amount (patient due)", money(invoice.patient_due_amount)],
    ["Patient paid", money(invoice.paid)],
    ["Patient balance outstanding", money(invoice.patient_balance)],
    ["Claim amount claimed", money(claim.amount_claimed)],
    ["Claim amount approved", money(claim.amount_approved)],
  ]);

  addSection(doc, "Claim status and evidence");
  const evidence = Array.isArray(data.evidence) ? data.evidence : [];
  addCard(doc, [
    ["Claim status", claim.status_label || claim.status],
    ["Claim reference", claim.reference],
    ["Submitted at", claim.submitted_at ? fmtDate(claim.submitted_at) : "-"],
    ["Claim notes", claim.notes],
    ["Evidence reference", invoice.evidence_reference],
  ]);
  if (evidence.length) {
    doc.fontSize(9).fillColor("#111827").font("Helvetica");
    evidence.forEach((e: any, idx: number) => {
      doc.text(`${idx + 1}. ${asText(e.label)} — ${asText(e.filename)} (media #${asText(e.media_id)})`);
    });
  } else {
    doc.fontSize(9).fillColor("#64748b").font("Helvetica").text("No evidence attached.");
  }

  addSection(doc, "Audit trail");
  const events = Array.isArray(data.events) ? data.events : [];
  if (!events.length) {
    doc.fontSize(9).fillColor("#64748b").font("Helvetica").text("No claim activity recorded.");
  }
  for (const e of events.slice(-30)) {
    if (doc.y > doc.page.height - 80) doc.addPage();
    doc
      .fontSize(8)
      .fillColor("#111827")
      .font("Helvetica")
      .text(`${fmtDate(e.created_at)}  •  ${asText(e.action)}  •  ${asText(e.status)}  •  ${asText(e.actor_name)}${e.note ? ` — ${e.note}` : ""}`);
  }

  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    doc
      .fontSize(8)
      .fillColor("#94a3b8")
      .font("Helvetica")
      .text(
        `MediBook Zanzibar • Insurance Claim Form • ${asText(claim.claim_no)} • Page ${i + 1} of ${range.count}`,
        doc.page.margins.left,
        doc.page.height - 28,
        { width: usable, align: "center" },
      );
  }

  doc.end();
  return done;
}

export const GET = handler(async ({ req, user, params }) => {
  if (!user) throw unauthorized();
  const id = Number(params.id);
  if (!Number.isSafeInteger(id) || id <= 0) throw badRequest("Invalid account ID.");
  const data = await getInsuranceBill(user, id);
  const buffer = await renderClaimPdf(data);
  await logInsuranceClaimAction(user, id, "downloaded", "Insurance claim PDF downloaded").catch(() => null);
  const name = fullName((data as any).patient).replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "") || "Patient";
  const claimNo = String((data as any).claim?.claim_no || "").replace(/[^a-zA-Z0-9-]+/g, "-");
  return pdfResponse(
    buffer,
    pdfFilename({ report: "Insurance Claim", subject: `${name}-${claimNo}`, period: new Date().toISOString().slice(0, 10) }),
  );
});
