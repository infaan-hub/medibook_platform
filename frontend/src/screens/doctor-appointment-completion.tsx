import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, CheckCircle2, Printer, Send, Share2, Download } from "lucide-react";
import { apiGet, apiPost } from "../api/client";
import { getAppointment } from "../api/appointments";
import type { Appointment, Envelope } from "../api/types";
import { Card, ErrorState, Skeleton } from "../components/ui";
import { useToast } from "../state/app-context";

function money(v: unknown) {
  return "TSh " + new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(Math.round(Number(v || 0)));
}
function fmtDate(v: unknown) {
  if (!v) return "-";
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleString();
}
function patientName(s: any) {
  const p = s?.patient;
  if (!p) return s?.patient_name || "-";
  return [p.first_name, p.last_name].filter(Boolean).join(" ").trim() || p.username || p.email || "-";
}

function labelize(key: string) {
  return key.replace(/_/g, " ").replace(/\b\w/g, (m) => m.toUpperCase());
}

function SummaryBlock({ title, rows }: { title: string; rows: any[] }) {
  if (!rows?.length) return null;
  return (
    <Card className="admin-table-card" style={{ marginBottom: 16 }}>
      <div className="admin-card-heading"><div><h2>{title}</h2><p>{rows.length} item{rows.length === 1 ? "" : "s"}</p></div></div>
      <div style={{ display: "grid", gap: 12 }}>
        {rows.map((r: any, i: number) => {
          const entries = Object.entries(r).filter(([, v]) => v != null && String(v).trim() !== "" && String(v).trim() !== "-");
          return (
            <div key={r.id ?? i} style={{ padding: "16px", border: "1px solid #e6edf5", borderRadius: 14, background: "#fbfdff" }}>
              <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
                {entries.map(([k, v]) => (
                  <div key={k} style={{ minWidth: 0 }}>
                    <div style={{ color: "#64748b", fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 4 }}>{labelize(k)}</div>
                    <div style={{ color: "#0f172a", fontSize: 14, lineHeight: 1.6, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{String(v)}</div>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

export function DoctorAppointmentCompletionScreen() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { notify } = useToast();
  const appointmentId = Number(id || 0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [appointment, setAppointment] = useState<Appointment | null>(null);
  const [bill, setBill] = useState<any>(null);
  const [summary, setSummary] = useState<any>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!Number.isFinite(appointmentId) || appointmentId <= 0) { setError("Invalid appointment."); setLoading(false); return; }
    setLoading(true);
    try {
      const appt = (await getAppointment(appointmentId)) as Envelope<Appointment>;
      setAppointment((appt as any)?.data ?? appt ?? null);
      const billsRes = await apiGet<any[]>(`/visit-billing?appointment_id=${appointmentId}`);
      const bills = ((billsRes as any)?.data ?? billsRes ?? []) as any[];
      const account = bills[0] ?? null;
      if (account?.id) {
        const detailRes = await apiGet<any>(`/visit-billing/?id=${account.id}`);
        const detail = (detailRes as any)?.data ?? detailRes;
        setBill(detail);
        if (Number(detail?.balance || 0) <= 0 || String(detail?.status) === "closed" || String(detail?.status) === "paid") {
          const sumRes = await apiGet<any>(`/visit-billing/discharge-summary?id=${account.id}`);
          setSummary((sumRes as any)?.data ?? sumRes);
        } else {
          setSummary(null);
        }
      } else {
        setBill(null);
        setSummary(null);
      }
      setError(null);
    } catch (e: any) {
      setError(e?.message ?? "Failed to load completion details.");
    } finally {
      setLoading(false);
    }
  }, [appointmentId]);

  useEffect(() => { void load(); }, [load]);

  const isPaid = useMemo(() => bill && (Number(bill.balance || 0) <= 0 || String(bill.status) === "closed" || String(bill.status) === "paid"), [bill]);

  async function confirmPayment() {
    if (!bill?.id) return;
    const amount = Math.max(0, Number(bill.balance || 0));
    if (amount <= 0) { notify("success", "Bill is already paid."); await load(); return; }
    setBusy("payment");
    try {
      await apiPost("/visit-billing/", { action: "payment", id: bill.id, amount, method: "cash", reference: `Doctor completion appt #${appointmentId}`, request_key: `doctor-complete-${appointmentId}-${bill.id}` });
      notify("success", "Payment confirmed.");
      await load();
    } catch (e: any) {
      notify("error", e?.message ?? "Could not confirm payment.");
    } finally {
      setBusy(null);
    }
  }

  async function appointToReception() {
    if (!bill?.id) return;
    setBusy("handoff");
    try {
      await apiPost("/visit-billing/", { action: "handoff", id: bill.id });
      notify("success", "Reception notified to confirm payment.");
    } catch (e: any) {
      notify("error", e?.message ?? "Could not notify reception.");
    } finally {
      setBusy(null);
    }
  }

  function shareSummary() {
    if (!summary) return;
    const text = `Discharge Summary - Visit #${summary.account?.id}\nPatient: ${patientName(summary)}\nDiagnosis: ${(summary.treatments || []).map((t: any) => t.diagnosis).filter(Boolean).join("; ") || "-"}\nTotal: ${money(summary.account?.total_amount)}\nPaid: ${money(summary.account?.total_paid)}\nBalance: ${money(summary.account?.balance)}`;
    if (navigator.share) { void navigator.share({ title: "Discharge Summary", text }).catch(() => {}); return; }
    void navigator.clipboard?.writeText(text);
    notify("success", "Summary copied.");
  }

  function downloadSummary() {
    if (!summary) return;
    const lines: string[] = [];
    lines.push(`DISCHARGE SUMMARY - Visit #${summary.account?.id}`);
    lines.push(`Patient: ${patientName(summary)}`);
    lines.push(`Date: ${fmtDate(summary.generated_at)}`);
    lines.push("");
    lines.push("DIAGNOSIS/TREATMENTS:");
    for (const t of summary.treatments || []) {
      lines.push(`- Diagnosis: ${t.diagnosis || "-"}`);
      if (t.treatment_notes) lines.push(`  Notes: ${t.treatment_notes}`);
      if (t.doctor_description) lines.push(`  Doctor description: ${t.doctor_description}`);
      if (t.prescription) lines.push(`  Prescription: ${t.prescription}`);
    }
    lines.push("");
    lines.push("PRESCRIPTIONS:");
    for (const p of summary.prescriptions || []) lines.push(`- ${p.code || `Prescription #${p.id}`}: ${(p.items || []).map((i: any) => i.name || i.medication).filter(Boolean).join(", ") || "-"}`);
    lines.push("");
    lines.push("TESTS/LABS:");
    for (const l of summary.labs || []) lines.push(`- ${l.test_name}: ${l.result_value || l.status || "-"} ${l.unit || ""}`.trim());
    const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `discharge-summary-${summary.account?.id}.txt`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const backTo = appointment?.appointment_type === "HOME_SERVICE" ? "/doctor/home-visit" : "/doctor/appointments";

  if (loading) return <div className="admin-workspace"><Skeleton lines={8} /></div>;
  if (error) return <div className="admin-workspace"><ErrorState message={error} onRetry={() => void load()} /></div>;

  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">Doctor</p>
          <h1>Complete appointment</h1>
          <p>Review bills, confirm payment, then share discharge summary.</p>
        </div>
        <div className="admin-header-actions">
          <Link className="admin-outline-button" to={backTo}><ArrowLeft size={16} /> Back</Link>
        </div>
      </div>

      <Card className="admin-table-card" style={{ marginBottom: 16 }}>
        <div className="admin-card-heading"><div><h2>Appointment</h2><p>#{appointment?.id} · {appointment?.appointment_date} {appointment?.start_time?.slice(0,5)} · {String(appointment?.status || "").replace(/_/g, " ")}</p></div></div>
        <div style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
          <div><div style={{ color: "#64748b", fontSize: 12 }}>Patient</div><div style={{ fontWeight: 600 }}>{(appointment as any)?.patient_name || (appointment as any)?.patient?.first_name || `Patient #${appointment?.patient ?? "-"}`}</div></div>
          <div><div style={{ color: "#64748b", fontSize: 12 }}>Type</div><div>{String(appointment?.appointment_type || "-").replace(/_/g, " ")}</div></div>
          <div><div style={{ color: "#64748b", fontSize: 12 }}>Reason</div><div>{appointment?.reason || "-"}</div></div>
        </div>
      </Card>

      <Card className="admin-table-card" style={{ marginBottom: 16 }}>
        <div className="admin-card-heading">
          <div>
            <h2>Bill summary (all connected bills)</h2>
            <p>{bill ? `Visit bill #${bill.id} · ${String(bill.status || "").replace(/_/g, " ")}` : "No visit bill found for this appointment."}</p>
          </div>
        </div>
        {!bill ? <p style={{ color: "#64748b" }}>No bill was found for this appointment.</p> : (
          <>
            {(() => {
              const charges = Array.isArray(bill.charges) ? bill.charges : [];
              const total = charges.reduce((s: number, c: any) => s + (Number(c.total_amount ?? c.amount ?? (Number(c.unit_price || 0) * Number(c.quantity || 0))) || 0), 0);
              const paid = charges.reduce((s: number, c: any) => s + (Number(c.paid ?? c.amount_paid ?? 0) || 0), 0);
              const balance = Math.max(0, total - paid);
              const showTotal = Number(bill.total_amount || 0) > 0 ? Number(bill.total_amount) : total;
              const showPaid = Number(bill.total_paid || 0) > 0 ? Number(bill.total_paid) : paid;
              const showBalance = (Number(bill.total_amount || 0) > 0 || Number(bill.total_paid || 0) > 0) ? Number(bill.balance || 0) : balance;
              return (
                <>
                  <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", marginBottom: 14 }}>
                    <div><div style={{ color: "#64748b", fontSize: 12 }}>Total</div><div style={{ fontWeight: 700 }}>{money(showTotal)}</div></div>
                    <div><div style={{ color: "#64748b", fontSize: 12 }}>Paid</div><div style={{ fontWeight: 700 }}>{money(showPaid)}</div></div>
                    <div><div style={{ color: "#64748b", fontSize: 12 }}>Balance</div><div style={{ fontWeight: 700, color: showBalance > 0 ? "#b91c1c" : "#166534" }}>{money(showBalance)}</div></div>
                  </div>
                  <div className="admin-table-wrap">
                    <table className="admin-table">
                      <thead><tr><th>Charge</th><th>Category</th><th>Paid amount</th><th>Status</th></tr></thead>
                      <tbody>
                        {charges.map((c: any) => {
                          const amount = Number(c.total_amount ?? c.amount ?? (Number(c.unit_price || 0) * Number(c.quantity || 0))) || 0;
                          const paidAmt = Number(c.paid ?? c.amount_paid ?? 0) || 0;
                          const chargeBalance = c.balance != null ? Number(c.balance) : Math.max(0, amount - paidAmt);
                          const status = (isPaid || (chargeBalance <= 0 && (amount > 0 || paidAmt > 0))) ? "Paid" : (String(c.status || "posted").replace(/_/g, " "));
                          return (
                            <tr key={c.id}>
                              <td>{c.label || c.description || `Charge #${c.id}`}</td>
                              <td>{String(c.category || "-").replace(/_/g, " ")}</td>
                              <td>{money(paidAmt > 0 ? paidAmt : amount)}</td>
                              <td>{status}</td>
                            </tr>
                          );
                        })}
                        {charges.length === 0 && <tr><td colSpan={4} style={{ color: "#64748b" }}>No charges found.</td></tr>}
                      </tbody>
                    </table>
                  </div>
                </>
              );
            })()}

            {!isPaid && (
              <div style={{ marginTop: 14, display: "flex", gap: 10, flexWrap: "wrap" }}>
                <button className="admin-primary-button" type="button" disabled={busy !== null} onClick={() => void confirmPayment()}>
                  {busy === "payment" ? "Confirming..." : "Confirm payment"}
                </button>
                <button className="admin-outline-button" type="button" disabled={busy !== null} onClick={() => void appointToReception()}>
                  <Send size={15} /> {busy === "handoff" ? "Sending..." : "Appoint to reception"}
                </button>
              </div>
            )}
            {isPaid && <div style={{ marginTop: 14, padding: 12, borderRadius: 10, background: "#ecfdf5", color: "#166534", fontWeight: 600 }}>Payment confirmed. Discharge summary is available below.</div>}
          </>
        )}
      </Card>

      {isPaid && summary && (
        <>
          <Card className="admin-table-card" style={{ marginBottom: 16 }}>
            <div className="admin-card-heading"><div><h2>Discharge summary</h2><p>Full treatment, diagnosis, prescription, tests, and doctor description.</p></div></div>
          </Card>

          <SummaryBlock title="Diagnosis & treatments" rows={(summary.treatments || []).map((t: any) => ({
            diagnosis: t.diagnosis || "-",
            treatment_notes: t.treatment_notes || "",
            doctor_description: t.doctor_description || "",
            prescription: t.prescription || "",
            date: fmtDate(t.created_at),
          }))} />

          <SummaryBlock title="Prescriptions" rows={(summary.prescriptions || []).map((p: any) => ({
            prescription: p.code || `#${p.id}`,
            doctor: p.doctor_name || "-",
            diagnosis: p.diagnosis || "",
            items: (p.items || []).map((i: any) => `${i.name || i.medication || "Medicine"}${i.quantity ? ` x${i.quantity}` : ""}`).join(", ") || "-",
            status: p.status || "-",
          }))} />

          <SummaryBlock title="Tests / labs" rows={(summary.labs || []).map((l: any) => ({
            test: l.test_name,
            status: l.status,
            result: l.result_value || "",
            unit: l.unit || "",
            reference: (l.reference_min != null || l.reference_max != null) ? `${l.reference_min ?? ""}-${l.reference_max ?? ""}` : "",
          }))} />

          <SummaryBlock title="Vitals" rows={(summary.vitals || []).map((v: any) => ({
            recorded_at: fmtDate(v.recorded_at),
            blood_pressure: (v.systolic_bp || v.diastolic_bp) ? `${v.systolic_bp ?? "-"} / ${v.diastolic_bp ?? "-"} mmHg` : "",
            pulse: v.pulse_bpm ? `${v.pulse_bpm} bpm` : "",
            temperature: v.temperature_c ? `${v.temperature_c} °C` : "",
            spo2: v.spo2_percent ? `${v.spo2_percent}%` : "",
            weight: v.weight_kg ? `${v.weight_kg} kg` : "",
            glucose: v.glucose_mg_dl ? `${v.glucose_mg_dl} mg/dL` : "",
          }))} />

          <Card className="admin-table-card">
            <div className="admin-card-heading"><div><h2>Actions</h2><p>Share, print, or complete this appointment.</p></div></div>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <button className="admin-outline-button" type="button" onClick={shareSummary}><Share2 size={15} /> Share</button>
              <button className="admin-outline-button" type="button" onClick={downloadSummary}><Download size={15} /> Download</button>
              <button className="admin-outline-button" type="button" onClick={() => window.print()}><Printer size={15} /> Print</button>
              <button className="admin-primary-button" type="button" onClick={() => { notify("success", "Appointment completed."); navigate(backTo); }}><CheckCircle2 size={15} /> Complete appointment</button>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
