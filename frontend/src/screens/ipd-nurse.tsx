import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Activity, ArrowLeft, ClipboardList, FlaskConical, HeartPulse, Pill, Stethoscope } from "lucide-react";
import { useToast } from "../state/app-context";
import { Card, EmptyState, ErrorState, Skeleton, TextField } from "../components/ui";
import { getIpdAdmission, requestIpdDischarge, type IpdAdmission } from "../api/ipd";
import { createVital, listVitals, type Vital } from "../api/vitals";
import { listLabOrders, type LabOrder } from "../api/lab-orders";

function fmtDate(value: string | null | undefined): string {
  if (!value) return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value).slice(0, 10);
  return d.toLocaleDateString();
}
function fmtDateTime(value: string | null | undefined): string {
  if (!value) return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString();
}
function num(v: string) { return v === "" ? undefined : Number(v); }

export function IpdNursePatientDetailScreen() {
  const { id } = useParams();
  const admissionId = Number(id);
  const { notify } = useToast();
  const [admission, setAdmission] = useState<IpdAdmission | null>(null);
  const [vitals, setVitals] = useState<Vital[]>([]);
  const [labs, setLabs] = useState<LabOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [requestingDischarge, setRequestingDischarge] = useState(false);
  const [savingVital, setSavingVital] = useState(false);
  const [vitalForm, setVitalForm] = useState({ systolic_bp: "", diastolic_bp: "", pulse_bpm: "", temperature_c: "", spo2_percent: "", weight_kg: "", height_cm: "", glucose_mg_dl: "", notes: "" });

  const load = useCallback(async () => {
    if (!Number.isInteger(admissionId) || admissionId <= 0) { setError("Invalid admission."); setLoading(false); return; }
    setLoading(true);
    try {
      const res = await getIpdAdmission(admissionId);
      const adm = (res.data as any) ?? null;
      setAdmission(adm);
      if (adm?.patient_id) {
        const [vRes, lRes] = await Promise.all([
          listVitals(adm.patient_id, adm.id).catch(() => ({ data: [] as any[] })),
          listLabOrders(adm.patient_id, adm.id).catch(() => ({ data: [] as any[] })),
        ]);
        setVitals(((vRes as any).data ?? []) as any[]);
        setLabs(((lRes as any).data ?? []) as any[]);
      }
      setError(null);
    } catch (e: any) { setError(e?.message ?? "Failed to load inpatient."); }
    finally { setLoading(false); }
  }, [admissionId]);
  useEffect(() => { void load(); }, [load]);

  async function onRequestDischarge() {
    if (!admission) return;
    if (!window.confirm("Send a discharge request for this patient?")) return;
    setRequestingDischarge(true);
    try { await requestIpdDischarge(admission.id); notify("success", "Discharge request sent."); await load(); }
    catch (e: any) { notify("error", e?.message ?? "Could not request discharge."); }
    finally { setRequestingDischarge(false); }
  }

  async function submitVital(e: React.FormEvent) {
    e.preventDefault();
    if (!admission) return;
    setSavingVital(true);
    try {
      await createVital({
        patient: admission.patient_id,
        ipd_admission: admission.id,
        systolic_bp: num(vitalForm.systolic_bp),
        diastolic_bp: num(vitalForm.diastolic_bp),
        pulse_bpm: num(vitalForm.pulse_bpm),
        temperature_c: num(vitalForm.temperature_c),
        spo2_percent: num(vitalForm.spo2_percent),
        weight_kg: num(vitalForm.weight_kg),
        height_cm: num(vitalForm.height_cm),
        glucose_mg_dl: num(vitalForm.glucose_mg_dl),
        notes: vitalForm.notes,
      } as any);
      notify("success", "Vitals recorded.");
      setVitalForm({ systolic_bp: "", diastolic_bp: "", pulse_bpm: "", temperature_c: "", spo2_percent: "", weight_kg: "", height_cm: "", glucose_mg_dl: "", notes: "" });
      await load();
    } catch (err: any) { notify("error", err?.message ?? "Could not save vitals."); }
    finally { setSavingVital(false); }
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
          <Link to="/nurse/ipd" className="admin-outline-button"><ArrowLeft size={16} /> Back to IPD</Link>
        </div>
      </div>

      <div className="admin-dashboard-grid">
        <Card className="admin-chart-card">
          <div className="admin-card-heading"><div><h2>Inpatient information</h2><p>Admission and patient details.</p></div>
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <span className={`admin-status-pill ${admission.status === "admitted" ? "is-confirmed" : "is-cancelled"}`}>{admission.status === "admitted" ? "Admitted" : "Discharged / Gone"}</span>
              {admission.status === "admitted" && admission.discharge_request_status === "pending" ? <span className="admin-status-pill is-pending">Discharge requested</span> : null}
              {admission.status === "admitted" && admission.discharge_request_status === "rejected" ? <span className="admin-status-pill is-cancelled">Discharge rejected</span> : null}
              {admission.status === "admitted" && admission.discharge_request_status !== "pending" ? <button className="admin-outline-button" type="button" disabled={requestingDischarge} onClick={() => void onRequestDischarge()}>{requestingDischarge ? "Requesting..." : "Request discharge"}</button> : null}
            </div>
          </div>
          <div className="admin-form-grid">
            <div><div className="admin-eyebrow">Patient name</div><div>{admission.patient_name}</div></div>
            <div><div className="admin-eyebrow">Patient MRN</div><div>{admission.patient_mrn}</div></div>
            <div><div className="admin-eyebrow">Admission number</div><div>{admission.admission_number}</div></div>
            <div><div className="admin-eyebrow">Admission date</div><div>{fmtDate(admission.admission_date)}</div></div>
            <div><div className="admin-eyebrow">Admission type</div><div>{admission.admission_type}</div></div>
            <div><div className="admin-eyebrow">Referring doctor</div><div>{admission.referring_doctor_name || "-"}</div></div>
            <div><div className="admin-eyebrow">Room</div><div>{admission.room || "-"}</div></div>
            <div><div className="admin-eyebrow">Bed</div><div>{admission.bed || "-"}</div></div>
            <div><div className="admin-eyebrow">Status</div><div>{admission.status === "admitted" ? "Admitted" : "Discharged / Gone"}</div></div>
            <div style={{ gridColumn: "1 / -1" }}><div className="admin-eyebrow">Notes</div><div>{admission.notes || "-"}</div></div>
          </div>
        </Card>

        <Card className="admin-chart-card">
          <div className="admin-card-heading"><div><h2>Record admission vitals</h2><p>Bedside vitals for this admitted patient.</p></div><HeartPulse size={19} /></div>
          <form onSubmit={submitVital}>
            <div className="admin-form-grid">
              <TextField id="sbp" label="Systolic BP" value={vitalForm.systolic_bp} onChange={(e) => setVitalForm({ ...vitalForm, systolic_bp: e.target.value })} />
              <TextField id="dbp" label="Diastolic BP" value={vitalForm.diastolic_bp} onChange={(e) => setVitalForm({ ...vitalForm, diastolic_bp: e.target.value })} />
              <TextField id="pulse" label="Pulse (bpm)" value={vitalForm.pulse_bpm} onChange={(e) => setVitalForm({ ...vitalForm, pulse_bpm: e.target.value })} />
              <TextField id="temp" label="Temperature (C)" value={vitalForm.temperature_c} onChange={(e) => setVitalForm({ ...vitalForm, temperature_c: e.target.value })} />
              <TextField id="spo2" label="SpO2 (%)" value={vitalForm.spo2_percent} onChange={(e) => setVitalForm({ ...vitalForm, spo2_percent: e.target.value })} />
              <TextField id="wt" label="Weight (kg)" value={vitalForm.weight_kg} onChange={(e) => setVitalForm({ ...vitalForm, weight_kg: e.target.value })} />
              <TextField id="ht" label="Height (cm)" value={vitalForm.height_cm} onChange={(e) => setVitalForm({ ...vitalForm, height_cm: e.target.value })} />
              <TextField id="glu" label="Glucose (mg/dL)" value={vitalForm.glucose_mg_dl} onChange={(e) => setVitalForm({ ...vitalForm, glucose_mg_dl: e.target.value })} />
              <TextField id="vnotes" label="Notes" value={vitalForm.notes} onChange={(e) => setVitalForm({ ...vitalForm, notes: e.target.value })} />
            </div>
            <div style={{ marginTop: 12 }}><button className="admin-primary-button" type="submit" disabled={savingVital || admission.status !== "admitted"}>{savingVital ? "Saving..." : "Save vitals"}</button></div>
          </form>
        </Card>
      </div>

      <div className="admin-dashboard-grid">
        <Card className="admin-chart-card">
          <div className="admin-card-heading"><div><h2>Admission vitals</h2><p>Vitals recorded for this admission.</p></div><Activity size={19} /></div>
          {vitals.length === 0 ? <EmptyState title="No vitals" description="No vitals recorded for this admission yet." /> : (
            <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Recorded</th><th>BP</th><th>Pulse</th><th>Temp</th><th>SpO2</th><th>Weight</th><th>Notes</th></tr></thead><tbody>
              {vitals.map((v) => <tr key={v.id}><td>{fmtDateTime(v.recorded_at)}</td><td>{v.systolic_bp ?? "-"}{v.diastolic_bp != null ? `/${v.diastolic_bp}` : ""}</td><td>{v.pulse_bpm ?? "-"}</td><td>{v.temperature_c ?? "-"}</td><td>{v.spo2_percent ?? "-"}</td><td>{v.weight_kg ?? "-"}</td><td>{v.notes || "-"}</td></tr>)}
            </tbody></table></div>
          )}
        </Card>

        <Card className="admin-chart-card">
          <div className="admin-card-heading"><div><h2>Admission lab orders</h2><p>Lab orders for this admission.</p></div><FlaskConical size={19} /></div>
          {labs.length === 0 ? <EmptyState title="No lab orders" description="No admission lab orders recorded." /> : (
            <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Test</th><th>Status</th><th>Ordered</th><th>Result</th></tr></thead><tbody>
              {labs.map((l) => <tr key={l.id}><td>{l.test_name}</td><td>{l.status}</td><td>{fmtDate(l.ordered_at)}</td><td>{l.result_value || "-"}</td></tr>)}
            </tbody></table></div>
          )}
        </Card>
      </div>
    </div>
  );
}
