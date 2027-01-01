import { useEffect, useMemo, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { apiGet } from "../api/client";
import { download } from "../api/reports";
import { Card, EmptyState, ErrorState, Skeleton } from "../components/ui";
import { useToast } from "../state/app-context";
import { formatTsh } from "../components/VisitReceipts";

function fmtDate(v: any) {
  if (!v) return "-";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString();
}
function fmtDateTime(v: any) {
  if (!v) return "-";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleString();
}
function fullName(obj: any) {
  return [obj?.first_name, obj?.last_name].filter(Boolean).join(" ") || obj?.username || "-";
}

export function ReceptionDischargeSummaryScreen() {
  const { id } = useParams();
  const { notify } = useToast();
  const [data, setData] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      try {
        const res = await apiGet<any>("/visit-billing/discharge-summary", { id: Number(id) });
        if (active) { setData(res.data); setError(null); }
      } catch (e: any) {
        if (active) setError(e?.message ?? "Could not load discharge summary.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [id]);

  const title = useMemo(() => {
    if (!data) return "Discharge summary";
    const p = data.patient;
    const name = fullName(p);
    return `Discharge summary - ${name}`;
  }, [data]);

  function buildText() {
    if (!data) return "";
    const p = data.patient || {};
    const a = data.account || {};
    const appt = data.appointment;
    const adm = data.admission;
    const ins = data.insurance || {};
    const insurancePayer = ins.payer_type === "insurance" || ins.payer_type === "mixed";
    const lines: string[] = [];
    lines.push("MEDIBOOK DISCHARGE SUMMARY");
    lines.push(`Generated: ${fmtDateTime(data.generated_at)}`);
    lines.push("");
    lines.push("PATIENT");
    lines.push(`Name: ${fullName(p)}`);
    lines.push(`Patient ID: ${p.id ?? "-"}`);
    lines.push(`Phone: ${p.phone || "-"}`);
    lines.push(`Email: ${p.email || "-"}`);
    lines.push(`Gender: ${p.patient?.gender || p.gender || "-"}`);
    lines.push(`DOB: ${fmtDate(p.patient?.date_of_birth || p.date_of_birth || p.dob)}`);
    lines.push(`Address: ${p.patient?.address || p.address || "-"}`);
    lines.push("");
    lines.push("VISIT");
    lines.push(`Bill: #${a.id ?? "-"} (${a.kind || "-"})`);
    lines.push(`Status: ${a.status || "-"}`);
    if (appt) {
      lines.push(`Appointment: #${appt.id} (${appt.appointment_type || "-"}) ${fmtDate(appt.appointment_date)} ${appt.start_time || ""}`);
      lines.push(`Doctor: ${appt.doctor_name || "-"}`);
      lines.push(`Appointment status: ${appt.status || "-"}`);
      lines.push(`Reason: ${appt.reason || "-"}`);
    }
    if (adm) {
      lines.push(`Admission: #${adm.id} ${adm.admission_number || ""}`);
      lines.push(`Admission status: ${adm.status || "-"}`);
      lines.push(`Admitted: ${fmtDateTime(adm.admission_date)}`);
      lines.push(`Discharged: ${fmtDateTime(adm.discharged_at)}`);
    }
    lines.push("");
    lines.push("BILLS");
    for (const c of (a.charges || [])) {
      const split = insurancePayer && c.total != null
        ? `, covered ${formatTsh(Number(c.insurance_covered || 0))}, patient due ${formatTsh(Number(c.patient_due || 0))}, patient balance ${formatTsh(Number(c.patient_balance || 0))}`
        : `, balance ${c.balance == null ? "Pending" : formatTsh(c.balance)}`;
      lines.push(`- ${c.label} [${c.category}] x${c.quantity} @ ${c.unit_price == null ? "Pending" : formatTsh(c.unit_price)} = ${c.total == null ? "Pending" : formatTsh(c.total)} (paid ${formatTsh(c.paid || 0)}${split})`);
    }
    lines.push(`Total: ${formatTsh(Number(a.total || 0))}`);
    if (insurancePayer) {
      lines.push(`Covered by insurance: ${formatTsh(Number(ins.covered_amount || 0))}`);
      lines.push(`Patient due (copay): ${formatTsh(Number(ins.patient_due_amount || 0))}`);
    }
    lines.push(`Paid: ${formatTsh(Number(a.paid || 0))}`);
    lines.push(`${insurancePayer ? "Patient balance" : "Balance"}: ${formatTsh(Number(a.balance || 0))}`);
    lines.push("");
    lines.push("INSURANCE / PAYER");
    lines.push(`Payer: ${insurancePayer ? (ins.payer_type === "mixed" ? "Mixed (Insurance + Cash)" : "Insurance") : "Cash"}`);
    if (insurancePayer) {
      lines.push(`Insurer: ${ins.provider || "-"}`);
      lines.push(`Scheme / plan: ${ins.scheme || "-"}`);
      lines.push(`Member / policy holder no.: ${ins.member_no || "-"}`);
      lines.push(`Policy no.: ${ins.policy_no || "-"}`);
      lines.push(`Relationship: ${ins.relationship || "-"}`);
      lines.push(`Employer / sponsor: ${ins.employer || "-"}`);
      lines.push(`Authorization / pre-approval no.: ${ins.auth_no || "-"}`);
      lines.push(`Insurance status: ${ins.status || "-"}`);
      lines.push(`Copay: ${Number(ins.copay_percent || 0)}%`);
      lines.push(`Covered by insurance: ${formatTsh(Number(ins.covered_amount || 0))}`);
      lines.push(`Patient due (copay): ${formatTsh(Number(ins.patient_due_amount || 0))}`);
      lines.push(`Patient paid: ${formatTsh(Number(ins.paid || 0))}`);
      lines.push(`Evidence: ${ins.evidence_reference || "No evidence attached"}`);
      if (ins.notes) lines.push(`Coverage note: ${ins.notes}`);
      if (ins.claim) lines.push(`Claim: ${ins.claim.claim_no || "-"} (${ins.claim.status || "-"})${ins.claim.reference ? ` ref ${ins.claim.reference}` : ""}`);
    }
    lines.push("");
    lines.push("PAYMENTS");
    for (const pmt of (a.payments || [])) {
      lines.push(`- #${pmt.id} ${formatTsh(pmt.amount)} ${pmt.method || ""} ${fmtDateTime(pmt.created_at)} ref:${pmt.reference || pmt.request_key || "-"}`);
    }
    if (!(a.payments || []).length) lines.push("- None");
    lines.push("");
    lines.push("TREATMENTS / DIAGNOSIS");
    for (const t of (data.treatments || [])) {
      lines.push(`- ${fmtDate(t.created_at)} Diagnosis: ${t.diagnosis || "-"} | Notes: ${t.treatment_notes || "-"} | Prescription: ${t.prescription || "-"}`);
    }
    if (!(data.treatments || []).length) lines.push("- None");
    lines.push("");
    lines.push("PRESCRIPTIONS");
    for (const rx of (data.prescriptions || [])) {
      const items = (rx.items || []).map((it: any) => `${it.medication || it.name || "Medicine"} (${it.dosage || ""} ${it.frequency || ""} ${it.duration_days ? it.duration_days + " days" : ""})`.trim()).join("; ");
      lines.push(`- ${fmtDate(rx.created_at)} ${items || rx.notes || "Prescription"}`);
    }
    if (!(data.prescriptions || []).length) lines.push("- None");
    lines.push("");
    lines.push("LAB RESULTS");
    for (const l of (data.lab_orders || [])) {
      lines.push(`- ${l.test_name} [${l.status}] result: ${l.result_value || "-"} ${l.unit || ""} (${l.result_notes || "no notes"})`);
    }
    if (!(data.lab_orders || []).length) lines.push("- None");
    lines.push("");
    lines.push("VITALS");
    for (const v of (data.vitals || [])) {
      lines.push(`- ${fmtDateTime(v.recorded_at)} BP:${v.systolic_bp ?? "-"}${v.diastolic_bp != null ? "/" + v.diastolic_bp : ""} Pulse:${v.pulse_bpm ?? "-"} Temp:${v.temperature_c ?? "-"} SpO2:${v.spo2_percent ?? "-"} Weight:${v.weight_kg ?? "-"}`);
    }
    if (!(data.vitals || []).length) lines.push("- None");
    return lines.join("\n");
  }

  async function onShare() {
    const text = buildText();
    const url = window.location.href;
    try {
      if (navigator.share) {
        await navigator.share({ title, text: text.slice(0, 2000), url });
        return;
      }
    } catch {
      // fall through to copy
    }
    try {
      await navigator.clipboard.writeText(url);
      notify("success", "Discharge summary link copied.");
    } catch {
      notify("error", "Could not share. Copy the page URL manually.");
    }
  }

  function onDownload() {
    const text = buildText();
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `discharge-summary-${id}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(a.href);
  }

  function onPrint() {
    window.print();
  }

  async function onDownloadPdf() {
    if (pdfBusy) return;
    setPdfBusy(true);
    try {
      await download("/visit-billing/discharge-summary/pdf", { id: Number(id) }, `Discharge-Summary-${id}.pdf`);
    } catch (e: any) {
      notify("error", e?.message || "Could not download the discharge summary PDF.");
    } finally {
      setPdfBusy(false);
    }
  }

  if (loading) return <div className="admin-workspace"><Skeleton lines={8} /></div>;
  if (error || !data) return <div className="admin-workspace"><ErrorState message={error || "Discharge summary not found."} onRetry={() => window.location.reload()} /></div>;

  const p = data.patient || {};
  const a = data.account || {};
  const appt = data.appointment;
  const adm = data.admission;
  const charges = Array.isArray(a.charges) ? a.charges : [];
  const payments = Array.isArray(a.payments) ? a.payments : [];
  const ins = data.insurance || {};
  const insurancePayer = ins.payer_type === "insurance" || ins.payer_type === "mixed";
  const payerLabel = insurancePayer ? (ins.payer_type === "mixed" ? "Mixed (Insurance + Cash)" : "Insurance") : "Cash";

  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">Reception</p>
          <h1>Discharge summary</h1>
          <p>Full visit summary for the patient. Print, download, or share.</p>
        </div>
        <div className="admin-header-actions" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Link className="treat-back-btn" to={`/billing/visits/${a.id}`}><ArrowLeft size={16} /> Back to bill</Link>
          <button className="admin-outline-button" type="button" onClick={onShare}>Share</button>
          <button className="admin-outline-button" type="button" onClick={onDownload}>Download text</button>
          <button className="admin-outline-button" type="button" disabled={pdfBusy} onClick={() => void onDownloadPdf()}>{pdfBusy ? "Preparing PDF..." : "Download PDF"}</button>
          <button className="admin-primary-button" type="button" onClick={onPrint}>Print / Save PDF</button>
        </div>
      </div>

      <div id="discharge-summary-print">
        <Card className="admin-chart-card">
          <div className="admin-card-heading"><div><h2>Patient details</h2><p>Identity and contact.</p></div></div>
          <div className="medicine-detail-grid">
            {([
              ["Patient", fullName(p)],
              ["Patient ID", String(p.id ?? "-")],
              ["Username", p.username || "-"],
              ["Phone", p.phone || "-"],
              ["Email", p.email || "-"],
              ["Gender", p.patient?.gender || p.gender || "-"],
              ["Date of birth", fmtDate(p.patient?.date_of_birth || p.date_of_birth || p.dob)],
              ["Address", p.patient?.address || p.address || "-"],
            ] as [string, string][]).map(([label, value]) => (
              <div key={label} className="medicine-detail-grid__item">
                <span className="medicine-detail-grid__label">{label}</span>
                <strong className="medicine-detail-grid__value">{value}</strong>
              </div>
            ))}
          </div>
        </Card>

        <Card className="admin-chart-card" style={{ marginTop: 16 }}>
          <div className="admin-card-heading"><div><h2>Visit details</h2><p>Encounter and billing status.</p></div></div>
          <div className="medicine-detail-grid">
            {([
              ["Bill", `#${a.id ?? "-"} (${a.kind || "-"})`],
              ["Bill status", a.status || "-"],
              ["Payment status", a.payment_status || "-"],
              ["Appointment", appt ? `#${appt.id} ${appt.appointment_type || ""}` : "-"],
              ["Appointment date", appt ? `${fmtDate(appt.appointment_date)} ${appt.start_time || ""}` : "-"],
              ["Appointment status", appt?.status || "-"],
              ["Doctor", appt?.doctor_name || "-"],
              ["Reason", appt?.reason || "-"],
              ["Admission", adm ? `#${adm.id} ${adm.admission_number || ""}` : "-"],
              ["Admission status", adm?.status || "-"],
              ["Admitted", adm ? fmtDateTime(adm.admission_date) : "-"],
              ["Discharged", adm ? fmtDateTime(adm.discharged_at) : "-"],
            ] as [string, string][]).map(([label, value]) => (
              <div key={label} className="medicine-detail-grid__item">
                <span className="medicine-detail-grid__label">{label}</span>
                <strong className="medicine-detail-grid__value">{value}</strong>
              </div>
            ))}
          </div>
        </Card>

        <Card className="admin-chart-card" style={{ marginTop: 16 }}>
          <div className="admin-card-heading"><div><h2>Insurance / payer</h2><p>Payer snapshot for this visit - later profile edits do not change this bill.</p></div></div>
          <div className="medicine-detail-grid">
            {([
              ["Payer", payerLabel],
              ...(insurancePayer ? [
                ["Insurer / provider", ins.provider || "-"],
                ["Scheme / plan", ins.scheme || "-"],
                ["Member / policy holder no.", ins.member_no || "-"],
                ["Policy no.", ins.policy_no || "-"],
                ["Relationship", ins.relationship || "-"],
                ["Employer / sponsor", ins.employer || "-"],
                ["Authorization / pre-approval no.", ins.auth_no || "-"],
                ["Insurance status", String(ins.status || "-").replace(/_/g, " ")],
                ["Copay", `${Number(ins.copay_percent || 0)}%`],
                ["Covered by insurance", formatTsh(Number(ins.covered_amount || 0))],
                ["Patient due (copay)", formatTsh(Number(ins.patient_due_amount || 0))],
                ["Patient paid", formatTsh(Number(ins.paid || 0))],
                ["Evidence reference", ins.evidence_reference || "No evidence attached"],
                ["Coverage note", ins.notes || "-"],
                ["Claim", ins.claim ? `${ins.claim.claim_no || "-"} (${String(ins.claim.status || "-").replace(/_/g, " ")})${ins.claim.reference ? ` - ref ${ins.claim.reference}` : ""}` : "-"],
              ] : [["Insurance", "Not required for this visit"]]),
            ] as [string, string][]).map(([label, value]) => (
              <div key={label} className="medicine-detail-grid__item">
                <span className="medicine-detail-grid__label">{label}</span>
                <strong className="medicine-detail-grid__value" style={{ textTransform: label === "Insurance status" ? "capitalize" : undefined }}>{value}</strong>
              </div>
            ))}
          </div>
        </Card>

        <Card className="admin-chart-card" style={{ marginTop: 16 }}>
          <div className="admin-card-heading"><div><h2>Bill summary</h2><p>All connected charges and payments.</p></div></div>
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap", marginBottom: 12 }}>
            <div><div className="medicine-detail-grid__label">Total</div><strong>{formatTsh(Number(a.total || 0))}</strong></div>
            {insurancePayer && <div><div className="medicine-detail-grid__label">Covered by insurance</div><strong>{formatTsh(Number(ins.covered_amount || 0))}</strong></div>}
            {insurancePayer && <div><div className="medicine-detail-grid__label">Patient due (copay)</div><strong>{formatTsh(Number(ins.patient_due_amount || 0))}</strong></div>}
            <div><div className="medicine-detail-grid__label">Paid</div><strong>{formatTsh(Number(a.paid || 0))}</strong></div>
            <div><div className="medicine-detail-grid__label">{insurancePayer ? "Patient balance" : "Balance"}</div><strong>{formatTsh(Number(a.balance || 0))}</strong></div>
            <div><div className="medicine-detail-grid__label">Pending charges</div><strong>{Number(a.pending || 0)}</strong></div>
          </div>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead><tr><th>Charge</th><th>Category</th><th>Qty</th><th>Unit</th><th>Total</th>{insurancePayer && <><th>Covered</th><th>Patient due</th></>}<th>Paid</th><th>{insurancePayer ? "Patient balance" : "Balance"}</th></tr></thead>
              <tbody>
                {charges.map((c: any) => (
                  <tr key={c.id}>
                    <td>{c.label}</td>
                    <td>{c.category}</td>
                    <td>{c.quantity}</td>
                    <td>{c.unit_price == null ? "Pending" : formatTsh(c.unit_price)}</td>
                    <td>{c.total == null ? "Pending" : formatTsh(c.total)}</td>
                    {insurancePayer && <td>{c.total == null ? "Pending" : formatTsh(Number(c.insurance_covered || 0))}</td>}
                    {insurancePayer && <td>{c.total == null ? "Pending" : formatTsh(Number(c.patient_due ?? c.total ?? 0))}</td>}
                    <td>{formatTsh(Number(c.paid || 0))}</td>
                    <td>{insurancePayer
                      ? (c.total == null ? "Pending" : formatTsh(Number(c.patient_balance || 0)))
                      : (c.balance == null ? "Pending" : formatTsh(c.balance))}</td>
                  </tr>
                ))}
                {!charges.length && <tr><td colSpan={insurancePayer ? 9 : 7}>No charges.</td></tr>}
              </tbody>
            </table>
          </div>
          <h3 style={{ marginTop: 16 }}>Payments</h3>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead><tr><th>Receipt</th><th>Amount</th><th>Method</th><th>Reference</th><th>Date</th></tr></thead>
              <tbody>
                {payments.map((pm: any) => (
                  <tr key={pm.id}>
                    <td>#{pm.id}</td>
                    <td>{formatTsh(Number(pm.amount || 0))}</td>
                    <td>{pm.method || "-"}</td>
                    <td>{pm.reference || pm.request_key || "-"}</td>
                    <td>{fmtDateTime(pm.created_at)}</td>
                  </tr>
                ))}
                {!payments.length && <tr><td colSpan={5}>No payments.</td></tr>}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="admin-chart-card" style={{ marginTop: 16 }}>
          <div className="admin-card-heading"><div><h2>Treatments & diagnosis</h2><p>Clinical notes for this visit.</p></div></div>
          {(data.treatments || []).length ? (data.treatments || []).map((t: any) => (
            <div key={t.id} style={{ padding: "10px 0", borderBottom: "1px solid #e5edf5" }}>
              <div style={{ fontSize: 12, color: "#64748b" }}>{fmtDateTime(t.created_at)} {t.doctor?.user ? `· Dr. ${fullName(t.doctor.user)}` : ""}</div>
              <div><strong>Diagnosis:</strong> {t.diagnosis || "-"}</div>
              <div><strong>Treatment notes:</strong> {t.treatment_notes || "-"}</div>
              {t.doctor_description ? <div><strong>Doctor description:</strong> {t.doctor_description}</div> : null}
              {t.prescription ? <div><strong>Prescription (text):</strong> {t.prescription}</div> : null}
            </div>
          )) : <EmptyState title="No treatments" description="No treatment records found for this visit." />}
        </Card>

        <Card className="admin-chart-card" style={{ marginTop: 16 }}>
          <div className="admin-card-heading"><div><h2>Prescriptions</h2><p>Prescribed medicines.</p></div></div>
          {(data.prescriptions || []).length ? (data.prescriptions || []).map((rx: any) => (
            <div key={rx.id} style={{ padding: "10px 0", borderBottom: "1px solid #e5edf5" }}>
              <div style={{ fontSize: 12, color: "#64748b" }}>{fmtDateTime(rx.created_at)} {rx.doctor?.user ? `· Dr. ${fullName(rx.doctor.user)}` : ""}</div>
              {(rx.items || []).length ? (
                <ul style={{ margin: "6px 0 0 18px" }}>
                  {(rx.items || []).map((it: any) => (
                    <li key={it.id}>{it.medication} {it.dosage ? `- ${it.dosage}` : ""} {it.frequency ? `, ${it.frequency}` : ""} {it.duration_days ? `, ${it.duration_days} days` : ""} {it.instructions ? `(${it.instructions})` : ""}</li>
                  ))}
                </ul>
              ) : <div>{rx.notes || "No items"}</div>}
            </div>
          )) : <EmptyState title="No prescriptions" description="No prescriptions found for this visit." />}
        </Card>

        <Card className="admin-chart-card" style={{ marginTop: 16 }}>
          <div className="admin-card-heading"><div><h2>Lab orders & results</h2><p>Tests requested and results.</p></div></div>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead><tr><th>Test</th><th>Status</th><th>Result</th><th>Unit</th><th>Notes</th><th>Ordered</th></tr></thead>
              <tbody>
                {(data.lab_orders || []).map((l: any) => (
                  <tr key={l.id}>
                    <td>{l.test_name}</td>
                    <td>{l.status}</td>
                    <td>{l.result_value || "-"}</td>
                    <td>{l.unit || "-"}</td>
                    <td>{l.result_notes || "-"}</td>
                    <td>{fmtDateTime(l.ordered_at)}</td>
                  </tr>
                ))}
                {!(data.lab_orders || []).length && <tr><td colSpan={6}>No lab orders.</td></tr>}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="admin-chart-card" style={{ marginTop: 16 }}>
          <div className="admin-card-heading"><div><h2>Vitals</h2><p>Recorded vital signs.</p></div></div>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead><tr><th>Recorded</th><th>BP</th><th>Pulse</th><th>Temp (°C)</th><th>SpO2</th><th>Weight (kg)</th><th>Glucose</th></tr></thead>
              <tbody>
                {(data.vitals || []).map((v: any) => (
                  <tr key={v.id}>
                    <td>{fmtDateTime(v.recorded_at)}</td>
                    <td>{v.systolic_bp ?? "-"}{v.diastolic_bp != null ? `/${v.diastolic_bp}` : ""}</td>
                    <td>{v.pulse_bpm ?? "-"}</td>
                    <td>{v.temperature_c ?? "-"}</td>
                    <td>{v.spo2_percent ?? "-"}</td>
                    <td>{v.weight_kg ?? "-"}</td>
                    <td>{v.glucose_mg_dl ?? "-"}</td>
                  </tr>
                ))}
                {!(data.vitals || []).length && <tr><td colSpan={7}>No vitals recorded.</td></tr>}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="admin-chart-card" style={{ marginTop: 16 }}>
          <div className="admin-card-heading"><div><h2>Health records / documents</h2><p>Uploaded records for this visit.</p></div></div>
          {(data.health_records || []).length ? (data.health_records || []).map((r: any) => (
            <div key={r.id} style={{ padding: "8px 0", borderBottom: "1px solid #e5edf5" }}>
              <strong>{r.title || r.record_type || "Record"}</strong>
              <div style={{ fontSize: 12, color: "#64748b" }}>{fmtDateTime(r.created_at || r.uploaded_at)} {r.description || r.notes ? `· ${r.description || r.notes}` : ""}</div>
            </div>
          )) : <EmptyState title="No health records" description="No uploaded health records found for this visit." />}
        </Card>
      </div>

      <style>{`@media print { .admin-header-actions, .admin-outline-button, .admin-primary-button, a.admin-outline-button { display: none !important; } .admin-workspace { padding: 0 !important; } }`}</style>
    </div>
  );
}
