import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Activity, ArrowLeft, ClipboardList, HeartPulse } from "lucide-react";
import { useToast } from "../state/app-context";
import { Card, EmptyState, ErrorState, Skeleton, TextField } from "../components/ui";
import { createIpdAssessment, getIpdAdmission, listIpdAssessments, requestIpdDischarge, type IpdAdmission, type IpdAssessment } from "../api/ipd";
import { createVital, listVitals, type Vital } from "../api/vitals";
import { apiGet, apiPost } from "../api/client";

function fmtDate(value: string | null | undefined): string { if (!value) return "-"; const d = new Date(value); if (Number.isNaN(d.getTime())) return String(value).slice(0, 10); return d.toLocaleDateString(); }
function fmtDateTime(value: string | null | undefined): string { if (!value) return "-"; const d = new Date(value); if (Number.isNaN(d.getTime())) return String(value); return d.toLocaleString(); }

export function IpdNursePatientDetailScreen() {
  const { id } = useParams();
  const admissionId = Number(id);
  const { notify } = useToast();
  const [admission, setAdmission] = useState<IpdAdmission | null>(null);
  const [vitals, setVitals] = useState<Vital[]>([]);
  const [assessments, setAssessments] = useState<IpdAssessment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [requestingDischarge, setRequestingDischarge] = useState(false);
  const [savingAssessment, setSavingAssessment] = useState(false);
  const [form, setForm] = useState({ allergies: "", pain_score: "", fall_risk: "no", mobility: "independent", notes: "" });
  const [vitalPick, setVitalPick] = useState<Record<string, boolean>>({ systolic_bp: false, diastolic_bp: false, pulse_bpm: false, temperature_c: false, spo2_percent: false, glucose_mg_dl: false });
  const [vitalPickConfirmed, setVitalPickConfirmed] = useState(false);
  const [savingVital, setSavingVital] = useState(false);
  const [vitalForm, setVitalForm] = useState({ systolic_bp: "", diastolic_bp: "", pulse_bpm: "", temperature_c: "", spo2_percent: "", glucose_mg_dl: "" });
  const [bill, setBill] = useState<any>(null);
  const [billBusy, setBillBusy] = useState(false);
  const [chargeCategory, setChargeCategory] = useState<string | null>(null);
  const [chargeLabel, setChargeLabel] = useState("");
  const [chargeAmount, setChargeAmount] = useState("");
  const [savingCharge, setSavingCharge] = useState(false);
  const isReceptionView = typeof window !== "undefined" && window.location.pathname.startsWith("/reception/ipd");

  const load = useCallback(async () => {
    if (!Number.isInteger(admissionId) || admissionId <= 0) { setError("Invalid admission."); setLoading(false); return; }
    setLoading(true);
    try {
      const res = await getIpdAdmission(admissionId);
      const adm = (res.data as any) ?? null;
      setAdmission(adm);
      const [vRes, aRes, billRes] = await Promise.all([
        adm?.patient_id ? listVitals(adm.patient_id, adm.id).catch(() => ({ data: [] as any[] })) : Promise.resolve({ data: [] as any[] }),
        listIpdAssessments(admissionId).catch(() => ({ data: [] as any[] })),
        (typeof window !== "undefined" && window.location.pathname.startsWith("/reception/ipd"))
          ? apiGet<any>(`/visit-billing/?admission_id=${admissionId}`).then((r: any) => {
              const rows = Array.isArray(r?.data) ? r.data : (r?.data ? [r.data] : []);
              const match = rows.find((x: any) => Number(x.admission_id) === Number(admissionId)) ?? rows[0] ?? null;
              return match ? apiGet<any>(`/visit-billing/?id=${match.id}`) : null;
            }).catch(() => null)
          : Promise.resolve(null),
      ]);
      setVitals((((vRes as any).data ?? []) as any[]));
      setAssessments((((aRes as any).data ?? []) as any[]));
      setBill((billRes as any)?.data ?? null);
      setError(null);
    } catch (e: any) { setError(e?.message ?? "Failed to load inpatient."); }
    finally { setLoading(false); }
  }, [admissionId]);
  useEffect(() => { void load(); }, [load]);

  async function onRequestDischarge() { if (!admission) return; if (!window.confirm("Send a discharge request for this patient?")) return; setRequestingDischarge(true); try { await requestIpdDischarge(admission.id); notify("success", "Discharge request sent to doctor for approval."); await load(); } catch (e: any) { notify("error", e?.message ?? "Could not request discharge."); } finally { setRequestingDischarge(false); } }

  function num(v: string) { return v === "" ? undefined : Number(v); }
  async function submitVitals(e: React.FormEvent) {
    e.preventDefault();
    if (!admission) return;
    const selectedKeys = Object.keys(vitalPick).filter((k) => (vitalPick as any)[k]);
    if (selectedKeys.length === 0) { notify("error", "Select at least one vital test."); return; }
    setSavingVital(true);
    try {
      await createVital({
        patient: admission.patient_id,
        ipd_admission: admission.id,
        systolic_bp: vitalPick.systolic_bp ? num(vitalForm.systolic_bp) : undefined,
        diastolic_bp: vitalPick.diastolic_bp ? num(vitalForm.diastolic_bp) : undefined,
        pulse_bpm: vitalPick.pulse_bpm ? num(vitalForm.pulse_bpm) : undefined,
        temperature_c: vitalPick.temperature_c ? num(vitalForm.temperature_c) : undefined,
        spo2_percent: vitalPick.spo2_percent ? num(vitalForm.spo2_percent) : undefined,
        glucose_mg_dl: vitalPick.glucose_mg_dl ? num(vitalForm.glucose_mg_dl) : undefined,
      } as any);
      notify("success", "Vitals saved and handed over to doctor.");
      setVitalForm({ systolic_bp: "", diastolic_bp: "", pulse_bpm: "", temperature_c: "", spo2_percent: "", glucose_mg_dl: "" });
      setVitalPick({ systolic_bp: false, diastolic_bp: false, pulse_bpm: false, temperature_c: false, spo2_percent: false, glucose_mg_dl: false });
      setVitalPickConfirmed(false);
      await load();
    } catch (err: any) { notify("error", err?.message ?? "Could not save vitals."); }
    finally { setSavingVital(false); }
  }

  async function submitAssessment(e: React.FormEvent) {
    e.preventDefault();
    if (!admission) return;
    setSavingAssessment(true);
    try {
      await createIpdAssessment({
        admission_id: admission.id,
        patient_id: admission.patient_id,
        template_type: "patient_intake",
        data: { allergies: form.allergies, pain_score: form.pain_score, fall_risk: form.fall_risk, mobility: form.mobility, notes: form.notes },
      } as any);
      notify("success", "Assessment saved.");
      setForm({ allergies: "", pain_score: "", fall_risk: "no", mobility: "independent", notes: "" });
      await load();
    } catch (err: any) { notify("error", err?.message ?? "Could not save assessment."); }
    finally { setSavingAssessment(false); }
  }

  if (loading) return <div className="admin-workspace"><Skeleton lines={8} /></div>;
  if (error) return <div className="admin-workspace"><ErrorState message={error} onRetry={() => void load()} /></div>;
  if (!admission) return <div className="admin-workspace"><EmptyState title="Admission not found" description="This inpatient record was not found." /></div>;

  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">Nurse / IPD / Inpatient</p>
          <h1>{admission.patient_name}</h1>
          <p>{admission.admission_number} ? {admission.patient_mrn}</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {isReceptionView && admission?.status === "admitted" ? <Link to={`/reception/ipd/${admission.id}/appointment/`} className="treat-back-btn">New IPD appointment</Link> : null}
          <Link to={window.location.pathname.startsWith("/reception/ipd") ? "/reception/ipd" : "/nurse/ipd"} className="treat-back-btn"><ArrowLeft size={16} /> Back to IPD</Link>
        </div>
      </div>

      <div className="admin-dashboard-grid">
        <Card className="admin-chart-card ipd-info-card">
          <div className="admin-card-heading ipd-info-card__heading">
            <div>
              <h2>Inpatient information</h2>
              <p>Admission and patient details.</p>
            </div>
            <div className="ipd-info-card__actions">
              <span className={`admin-status-pill ${admission.status === "admitted" ? "is-confirmed" : "is-cancelled"}`}>{admission.status === "admitted" ? "Admitted" : "Discharged / Gone"}</span>
              {admission.status === "admitted" && admission.discharge_request_status === "pending_doctor" ? <span className="admin-status-pill is-pending">Waiting doctor approval</span> : null}
              {(admission.status === "admitted" && (admission.discharge_request_status === "pending_reception" || admission.discharge_request_status === "pending")) ? <span className="admin-status-pill is-pending">Waiting reception approval</span> : null}
              {admission.status === "admitted" && (admission.discharge_request_status === "rejected" || admission.discharge_request_status === "rejected_by_doctor" || admission.discharge_request_status === "rejected_by_reception") ? <span className="admin-status-pill is-cancelled">Discharge rejected</span> : null}
              {!isReceptionView && admission.status === "admitted" && !["pending","pending_doctor","pending_reception"].includes(String(admission.discharge_request_status ?? "")) ? <button className="admin-outline-button ipd-info-card__btn" type="button" disabled={requestingDischarge} onClick={() => void onRequestDischarge()}>{requestingDischarge ? "Requesting..." : "Request discharge"}</button> : null}
            </div>
          </div>
          <div className="ipd-info-grid">
            <div className="ipd-info-item"><span className="ipd-info-item__label">Patient name</span><strong className="ipd-info-item__value">{admission.patient_name}</strong></div>
            <div className="ipd-info-item"><span className="ipd-info-item__label">Patient MRN</span><strong className="ipd-info-item__value">{admission.patient_mrn}</strong></div>
            <div className="ipd-info-item"><span className="ipd-info-item__label">Admission number</span><strong className="ipd-info-item__value">{admission.admission_number}</strong></div>
            <div className="ipd-info-item"><span className="ipd-info-item__label">Admission date</span><strong className="ipd-info-item__value">{fmtDate(admission.admission_date)}</strong></div>
            <div className="ipd-info-item"><span className="ipd-info-item__label">Admission type</span><strong className="ipd-info-item__value" style={{ textTransform: "capitalize" }}>{String(admission.admission_type || "-").replace(/_/g, " ")}</strong></div>
            <div className="ipd-info-item"><span className="ipd-info-item__label">Referring doctor</span><strong className="ipd-info-item__value">{admission.referring_doctor_name || "-"}</strong></div>
            <div className="ipd-info-item"><span className="ipd-info-item__label">Room</span><strong className="ipd-info-item__value">{admission.room || "-"}</strong></div>
            <div className="ipd-info-item"><span className="ipd-info-item__label">Bed</span><strong className="ipd-info-item__value">{admission.bed || "-"}</strong></div>
          </div>
        </Card>

        {!isReceptionView && (
          <Card className="admin-chart-card">
            <div className="admin-card-heading"><div><h2>Patient assessment</h2><p>Record assessment before completing this task.</p></div><ClipboardList size={19} /></div>
            <form onSubmit={submitAssessment}>
              <div className="admin-form-grid">
                <TextField id="allergies" label="Allergies" value={form.allergies} onChange={(e) => setForm({ ...form, allergies: e.target.value })} />
                <TextField id="pain_score" label="Pain score (0-10)" value={form.pain_score} onChange={(e) => setForm({ ...form, pain_score: e.target.value })} />
                <label className="admin-field"><span>Fall risk</span>
                  <select value={form.fall_risk} onChange={(e) => setForm({ ...form, fall_risk: e.target.value })}>
                    <option value="no">No</option>
                    <option value="yes">Yes</option>
                  </select>
                </label>
                <label className="admin-field"><span>Mobility</span>
                  <select value={form.mobility} onChange={(e) => setForm({ ...form, mobility: e.target.value })}>
                    <option value="independent">Independent</option>
                    <option value="assisted">Assisted</option>
                    <option value="bedbound">Bedbound</option>
                  </select>
                </label>
                <label className="admin-field" style={{ gridColumn: "1 / -1" }}><span>Assessment notes</span>
                  <textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} rows={3} />
                </label>
              </div>
              <div style={{ marginTop: 12 }}><button className="admin-primary-button" type="submit" disabled={savingAssessment || admission.status !== "admitted"}>{savingAssessment ? "Saving..." : "Save assessment"}</button></div>
            </form>
          </Card>
        )}
      </div>

        {isReceptionView && (
          <Card className="admin-chart-card ipd-info-card">
            <div className="admin-card-heading">
              <div>
                <h2>Bill summary</h2>
                <p>Charges for this admission/patient. Add charges where needed.</p>
              </div>
            </div>
            {(() => {
              const charges = Array.isArray((bill as any)?.charges) ? (bill as any).charges : [];
              const sum = (pred: (c: any) => boolean) => charges.filter(pred).reduce((n: number, c: any) => n + (c.total != null ? Number(c.total) : Number(c.quantity || 0) * Number(c.unit_price || 0)), 0);
              const rows = [
                { key: "medicine", label: "Total medical bill", category: "medicine", amount: sum((c) => c.category === "medicine" || /medicine|drug/i.test(String(c.label || ""))), defaultLabel: "Medicine" },
                { key: "procedure", label: "Total medical procedure", category: "procedure", amount: sum((c) => c.category === "procedure" || /procedure/i.test(String(c.label || ""))), defaultLabel: "Medical procedure" },
                { key: "consultation", label: "Total consultation fee", category: "consultation", amount: sum((c) => c.category === "consultation" || /consult/i.test(String(c.label || ""))), defaultLabel: "Consultation fee" },
                { key: "bed", label: "Total bed fee bill", category: "bed", amount: sum((c) => c.category === "bed" || c.category === "ipd_bed" || /bed/i.test(String(c.label || ""))), defaultLabel: "Bed fee" },
                { key: "lab", label: "Tests fee", category: "lab", amount: sum((c) => c.category === "lab" || /test|lab/i.test(String(c.label || ""))), defaultLabel: "Test fee" },
                { key: "vital", label: "Vital fee", category: "vital", amount: sum((c) => c.category === "vital" || /vital/i.test(String(c.label || ""))), defaultLabel: "Vital fee" },
              ];
              const total = Number((bill as any)?.total ?? sum(() => true));
              const balance = Number((bill as any)?.balance ?? 0);
              const money = (v: number) => "TSh " + Number(v || 0).toLocaleString();
              const canPay = !!bill && balance > 0 && (bill as any)?.status === "open";
              const canDischarge = !!admission && admission.status === "admitted" && (!bill || balance <= 0);
              const saveCharge = async (category: string, fallbackLabel: string) => {
                if (!bill?.id) { notify("error", "No bill account found for this admission."); return; }
                const amount = Number(chargeAmount);
                if (!Number.isFinite(amount) || amount < 0) { notify("error", "Enter a valid amount."); return; }
                const label = (chargeLabel || fallbackLabel).trim();
                if (!label) { notify("error", "Enter a label."); return; }
                setSavingCharge(true);
                try {
                  await apiPost("/visit-billing/", { action: "charge", id: bill.id, category, label, unit_price: Math.round(amount), quantity: 1, request_key: crypto.randomUUID().replace(/-/g, "").slice(0, 32) });
                  notify("success", "Charge added.");
                  setChargeCategory(null); setChargeLabel(""); setChargeAmount("");
                  await load();
                } catch (e: any) { notify("error", e?.message ?? "Could not add charge."); }
                finally { setSavingCharge(false); }
              };
              return (
                <>
                  <div style={{ display: "grid", gap: 10 }}>
                    {rows.map((r) => (
                      <div key={r.key} style={{ border: "1px solid #e5edf5", borderRadius: 10, padding: "10px 12px", background: "#fbfdff" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
                          <div>
                            <div className="ipd-info-item__label">{r.label}</div>
                            <strong className="ipd-info-item__value">{money(r.amount)}</strong>
                          </div>
                          <button type="button" className="admin-outline-button" style={{ padding: "6px 10px", fontSize: 12 }} disabled={!bill?.id} onClick={() => {
                            if (chargeCategory === r.key) { setChargeCategory(null); return; }
                            setChargeCategory(r.key); setChargeLabel(r.defaultLabel); setChargeAmount("");
                          }}>{chargeCategory === r.key ? "Cancel" : "Add charge"}</button>
                        </div>
                        {chargeCategory === r.key && (
                          <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap", alignItems: "end" }}>
                            <label className="admin-field" style={{ flex: "1 1 180px", margin: 0 }}>
                              <span>Label</span>
                              <input value={chargeLabel} onChange={(e) => setChargeLabel(e.target.value)} placeholder={r.defaultLabel} />
                            </label>
                            <label className="admin-field" style={{ flex: "0 1 160px", margin: 0 }}>
                              <span>Amount (TSh)</span>
                              <input value={chargeAmount} onChange={(e) => setChargeAmount(e.target.value)} placeholder="0" inputMode="numeric" />
                            </label>
                            <button type="button" className="admin-primary-button" disabled={savingCharge || !bill?.id} onClick={() => void saveCharge(r.category, r.defaultLabel)}>{savingCharge ? "Saving..." : "Save"}</button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>

                  <div style={{ marginTop: 14, paddingTop: 12, borderTop: "1px solid #e5edf5", display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
                    <div>
                      <div className="ipd-info-item__label">Total bill</div>
                      <div style={{ fontSize: 18, fontWeight: 700, color: "#0f172a" }}>{money(total)}</div>
                      <div style={{ fontSize: 12, color: balance > 0 ? "#b45309" : "#047857" }}>{balance > 0 ? `Balance: ${money(balance)}` : "No outstanding balance"}</div>
                    </div>
                    <div>
                      {canPay ? (
                        <button className="admin-primary-button" type="button" disabled={billBusy} onClick={async () => {
                          if (!bill || billBusy) return;
                          if (!window.confirm(`Confirm receiving ${money(balance)} full payment?`)) return;
                          setBillBusy(true);
                          try {
                            await apiPost("/visit-billing/", { action: "payment", id: bill.id, amount: balance, method: "cash", request_key: crypto.randomUUID() });
                            notify("success", "Payment confirmed. Patient has no bill.");
                            await load();
                          } catch (e: any) { notify("error", e?.message ?? "Could not confirm payment."); }
                          finally { setBillBusy(false); }
                        }}>{billBusy ? "Saving..." : "Confirm payment"}</button>
                      ) : canDischarge ? (
                        <button className="admin-primary-button" type="button" disabled={billBusy} onClick={async () => {
                          if (!admission || billBusy) return;
                          if (!window.confirm("Close bill and discharge this patient?")) return;
                          setBillBusy(true);
                          try {
                            if (bill?.id && (bill as any)?.status !== "closed") {
                              await apiPost("/visit-billing/", { action: "close", id: bill.id });
                            }
                            await apiPost("/ipd/admissions/", { action: "discharge", id: admission.id });
                            notify("success", "Bill closed and patient discharged.");
                            await load();
                          } catch (e: any) { notify("error", e?.message ?? "Could not close bill/discharge patient."); }
                          finally { setBillBusy(false); }
                        }}>{billBusy ? "Saving..." : (bill?.id && (bill as any)?.status !== "closed" ? "Close bill & Discharge" : "Discharge")}</button>
                      ) : (
                        <span style={{ fontSize: 13, color: "#64748b", display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                          <span>{admission?.status === "discharged" ? "Patient discharged" : !bill?.id ? "No bill account found for this admission." : "No bill action available"}</span>
                          {admission?.status === "discharged" && bill?.id && window.location.pathname.startsWith("/reception/ipd") && <Link className="admin-outline-button" to={`/reception/discharge/${bill.id}`}>Discharge summary</Link>}
                        </span>
                      )}
                    </div>
                  </div>
                  {!bill?.id ? <div style={{ marginTop: 10, fontSize: 12, color: "#b45309" }}>No visit bill account is linked to this admission yet. Charges can be added once a bill account exists.</div> : null}
                </>
              );
            })()}
          </Card>
        )}

      {!window.location.pathname.startsWith("/reception/ipd") && (<>
      <Card className="admin-chart-card">
        <div className="admin-card-heading">
          <div><h2>Vital test</h2><p>Select tests, confirm, then fill and save handover to doctor.</p></div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <Link
              className="admin-outline-button"
              to={`/nurse/procedure/${admission.patient_id}/request?admission=${admission.id}&next=${encodeURIComponent(`/nurse/ipd/${admission.id}`)}`}
              style={{ padding: "6px 10px", fontSize: 12, fontWeight: 600, whiteSpace: "nowrap" }}
            >
              Request procedure / equipment
            </Link>
            <HeartPulse size={19} />
          </div>
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
          {[
            ["systolic_bp", "Systolic BP"],
            ["diastolic_bp", "Diastolic BP"],
            ["pulse_bpm", "Pulse (bpm)"],
            ["temperature_c", "Temperature (C)"],
            ["spo2_percent", "SpO2 (%)"],
            ["glucose_mg_dl", "Glucose (mg/dL)"],
          ].map(([key, label]) => (
            <label key={key} style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13 }}>
              <input type="checkbox" checked={(vitalPick as any)[key]} onChange={(e) => { setVitalPick({ ...vitalPick, [key]: e.target.checked }); setVitalPickConfirmed(false); }} />
              {label}
            </label>
          ))}
        </div>
        <div style={{ marginBottom: 12 }}>
          <button type="button" className="admin-outline-button" onClick={() => {
            const any = Object.values(vitalPick).some(Boolean);
            if (!any) { notify("error", "Select at least one vital test."); return; }
            setVitalPickConfirmed(true);
          }}>Confirm</button>
        </div>
        {vitalPickConfirmed && (
          <form onSubmit={submitVitals}>
            <div className="admin-form-grid">
              {vitalPick.systolic_bp && <TextField id="v-sbp" label="Systolic BP" value={vitalForm.systolic_bp} onChange={(e) => setVitalForm({ ...vitalForm, systolic_bp: e.target.value })} />}
              {vitalPick.diastolic_bp && <TextField id="v-dbp" label="Diastolic BP" value={vitalForm.diastolic_bp} onChange={(e) => setVitalForm({ ...vitalForm, diastolic_bp: e.target.value })} />}
              {vitalPick.pulse_bpm && <TextField id="v-pulse" label="Pulse (bpm)" value={vitalForm.pulse_bpm} onChange={(e) => setVitalForm({ ...vitalForm, pulse_bpm: e.target.value })} />}
              {vitalPick.temperature_c && <TextField id="v-temp" label="Temperature (C)" value={vitalForm.temperature_c} onChange={(e) => setVitalForm({ ...vitalForm, temperature_c: e.target.value })} />}
              {vitalPick.spo2_percent && <TextField id="v-spo2" label="SpO2 (%)" value={vitalForm.spo2_percent} onChange={(e) => setVitalForm({ ...vitalForm, spo2_percent: e.target.value })} />}
              {vitalPick.glucose_mg_dl && <TextField id="v-glu" label="Glucose (mg/dL)" value={vitalForm.glucose_mg_dl} onChange={(e) => setVitalForm({ ...vitalForm, glucose_mg_dl: e.target.value })} />}
            </div>
            <div style={{ marginTop: 12 }}><button className="admin-primary-button" type="submit" disabled={savingVital || admission.status !== "admitted"}>{savingVital ? "Saving..." : "Save vitals / handover to doctor"}</button></div>
          </form>
        )}
      </Card>

      <Card className="admin-chart-card">
        <div className="admin-card-heading"><div><h2>Saved assessments</h2><p>Assessments recorded for this admission.</p></div><ClipboardList size={19} /></div>
        {assessments.length === 0 ? <EmptyState title="No assessments" description="No assessments recorded for this admission yet." /> : (
          <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Time</th><th>Nurse</th><th>Allergies</th><th>Pain</th><th>Fall risk</th><th>Mobility</th><th>Notes</th></tr></thead><tbody>
            {assessments.map((a: any) => {
              const d = a.data || {};
              return <tr key={a.id}><td>{fmtDateTime(a.created_at)}</td><td>{a.nurse_name || (a.author_id ? `User #${a.author_id}` : "-")}</td><td>{d.allergies || "-"}</td><td>{d.pain_score ?? "-"}</td><td style={{ textTransform: "capitalize" }}>{String(d.fall_risk || "-")}</td><td style={{ textTransform: "capitalize" }}>{String(d.mobility || "-")}</td><td>{d.notes || "-"}</td></tr>;
            })}
          </tbody></table></div>
        )}
      </Card>

      <Card className="admin-chart-card">
        <div className="admin-card-heading"><div><h2>Admission vitals</h2><p>Vitals recorded for this admission.</p></div><Activity size={19} /></div>
        {vitals.length === 0 ? <EmptyState title="No vitals" description="No vitals recorded for this admission yet." /> : (
          <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Recorded</th><th>BP</th><th>Pulse</th><th>Temp</th><th>SpO2</th><th>Notes</th></tr></thead><tbody>
            {vitals.map((v) => <tr key={v.id}><td>{fmtDateTime(v.recorded_at)}</td><td>{v.systolic_bp ?? "-"}{v.diastolic_bp != null ? `/${v.diastolic_bp}` : ""}</td><td>{v.pulse_bpm ?? "-"}</td><td>{v.temperature_c ?? "-"}</td><td>{v.spo2_percent ?? "-"}</td><td>{v.notes || "-"}</td></tr>)}
          </tbody></table></div>)}
      </Card>
      </>)}
    </div>
  );
}
