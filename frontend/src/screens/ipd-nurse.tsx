import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Activity, ArrowLeft, ClipboardList, HeartPulse } from "lucide-react";
import { useToast } from "../state/app-context";
import { Card, EmptyState, ErrorState, Skeleton, TextField } from "../components/ui";
import { createIpdAssessment, getIpdAdmission, listIpdAssessments, requestIpdDischarge, type IpdAdmission, type IpdAssessment } from "../api/ipd";
import { listVitals, type Vital } from "../api/vitals";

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

  const load = useCallback(async () => {
    if (!Number.isInteger(admissionId) || admissionId <= 0) { setError("Invalid admission."); setLoading(false); return; }
    setLoading(true);
    try {
      const res = await getIpdAdmission(admissionId);
      const adm = (res.data as any) ?? null;
      setAdmission(adm);
      const [vRes, aRes] = await Promise.all([
        adm?.patient_id ? listVitals(adm.patient_id, adm.id).catch(() => ({ data: [] as any[] })) : Promise.resolve({ data: [] as any[] }),
        listIpdAssessments(admissionId).catch(() => ({ data: [] as any[] })),
      ]);
      setVitals((((vRes as any).data ?? []) as any[]));
      setAssessments((((aRes as any).data ?? []) as any[]));
      setError(null);
    } catch (e: any) { setError(e?.message ?? "Failed to load inpatient."); }
    finally { setLoading(false); }
  }, [admissionId]);
  useEffect(() => { void load(); }, [load]);

  async function onRequestDischarge() { if (!admission) return; if (!window.confirm("Send a discharge request for this patient?")) return; setRequestingDischarge(true); try { await requestIpdDischarge(admission.id); notify("success", "Discharge request sent to doctor for approval."); await load(); } catch (e: any) { notify("error", e?.message ?? "Could not request discharge."); } finally { setRequestingDischarge(false); } }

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
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><Link to="/nurse/ipd" className="admin-outline-button"><ArrowLeft size={16} /> Back to IPD</Link></div>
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
              {admission.status === "admitted" && !["pending","pending_doctor","pending_reception"].includes(String(admission.discharge_request_status ?? "")) ? <button className="admin-outline-button ipd-info-card__btn" type="button" disabled={requestingDischarge} onClick={() => void onRequestDischarge()}>{requestingDischarge ? "Requesting..." : "Request discharge"}</button> : null}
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
      </div>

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
    </div>
  );
}
