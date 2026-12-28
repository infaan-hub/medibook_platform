import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { Activity, ArrowLeft, ClipboardList, FileText, FlaskConical, History, Plus, Stethoscope } from "lucide-react";
import { useToast } from "../state/app-context";
import { Card, EmptyState, ErrorState, Skeleton } from "../components/ui";
import { doctorApproveIpdDischarge, doctorRejectIpdDischarge, getIpdAdmission, listIpdAssessments, requestIpdDischarge, type IpdAdmission, type IpdAssessment } from "../api/ipd";
import { listVitals, type Vital } from "../api/vitals";
import { listLabOrders, type LabOrder } from "../api/lab-orders";
import { DoctorMedicalTreatmentScreen } from "./doctor-medical-treatment";
import VisitHistoryPage from "./visit-history";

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

export function IpdDoctorPatientDetailScreen() {
  const { id } = useParams();
  const admissionId = Number(id);
  const { notify } = useToast();
  const [admission, setAdmission] = useState<IpdAdmission | null>(null);
  const [vitals, setVitals] = useState<Vital[]>([]);
  const [labs, setLabs] = useState<LabOrder[]>([]);
  const [assessments, setAssessments] = useState<IpdAssessment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [requestingDischarge, setRequestingDischarge] = useState(false);
  const [decisionBusy, setDecisionBusy] = useState(false);

  const load = useCallback(async () => {
    if (!Number.isInteger(admissionId) || admissionId <= 0) {
      setError("Invalid admission.");
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await getIpdAdmission(admissionId);
      const adm = (res.data as any) ?? null;
      setAdmission(adm);
      if (adm?.patient_id) {
        const [vRes, lRes, aRes] = await Promise.all([
          listVitals(adm.patient_id, adm.id).catch(() => ({ data: [] as any[] })),
          listLabOrders(adm.patient_id, adm.id).catch(() => ({ data: [] as any[] })),
          listIpdAssessments(adm.id).catch(() => ({ data: [] as any[] })),
        ]);
        setVitals(((vRes as any).data ?? []) as any[]);
        setLabs(((lRes as any).data ?? []) as any[]);
        setAssessments((((aRes as any).data ?? []) as any[]));
      }
      setError(null);
    } catch (e: any) {
      setError(e?.message ?? "Failed to load inpatient.");
    } finally {
      setLoading(false);
    }
  }, [admissionId]);

  useEffect(() => { void load(); }, [load]);

  async function onRequestDischarge() {
    if (!admission) return;
    if (!window.confirm("Send a discharge request for this patient to reception?")) return;
    setRequestingDischarge(true);
    try {
      await requestIpdDischarge(admission.id);
      notify("success", "Discharge request sent to reception.");
      await load();
    } catch (e: any) {
      notify("error", e?.message ?? "Could not request discharge.");
    } finally {
      setRequestingDischarge(false);
    }
  }
  async function onDoctorApprove() {
    if (!admission) return;
    setDecisionBusy(true);
    try { await doctorApproveIpdDischarge(admission.id); notify("success", "Discharge request approved and sent to reception."); await load(); }
    catch (e: any) { notify("error", e?.message ?? "Could not approve request."); }
    finally { setDecisionBusy(false); }
  }
  async function onDoctorReject() {
    if (!admission) return;
    setDecisionBusy(true);
    try { await doctorRejectIpdDischarge(admission.id); notify("success", "Discharge request rejected."); await load(); }
    catch (e: any) { notify("error", e?.message ?? "Could not reject request."); }
    finally { setDecisionBusy(false); }
  }

  if (loading) return <div className="admin-workspace"><Skeleton lines={8} /></div>;
  if (error) return <div className="admin-workspace"><ErrorState message={error} onRetry={() => void load()} /></div>;
  if (!admission) return <div className="admin-workspace"><EmptyState title="Admission not found" description="This inpatient record was not found." /></div>;

  const patientId = admission.patient_id;

  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">Doctor / IPD / Inpatient</p>
          <h1>{admission.patient_name}</h1>
          <p>Inpatient admission details, vitals, lab orders and treatment.</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Link to="/doctor/ipd" className="admin-outline-button"><ArrowLeft size={16} /> Back</Link>
          <Link to={`/doctor/ipd/${admission.id}/medical-treatment`} className="admin-outline-button"><Stethoscope size={16} /> Medical treatment</Link>
          <Link to={`/doctor/ipd/${admission.id}/history`} className="admin-outline-button"><History size={16} /> History</Link>
          <Link to={`/doctor/ipd/${admission.id}/new?patient=${patientId}`} className="admin-primary-button"><Plus size={16} /> New Treatment</Link>
        </div>
      </div>

      <Card className="admin-table-card ipd-info-card">
        <div className="admin-card-heading ipd-info-card__heading">
          <div>
            <h2>Inpatient information</h2>
            <p>Admission and patient details.</p>
          </div>
          <div className="ipd-info-card__actions">
            <span className={`admin-status-pill ${admission.status === "admitted" ? "is-confirmed" : "is-cancelled"}`}>{admission.status === "admitted" ? "Admitted" : "Discharged / Gone"}</span>
            {admission.status === "admitted" && (admission.discharge_request_status === "pending" || admission.discharge_request_status === "pending_reception") ? <span className="admin-status-pill is-pending">Waiting reception approval</span> : null}
            {admission.status === "admitted" && admission.discharge_request_status === "pending_doctor" ? <span className="admin-status-pill is-pending">Nurse requested discharge</span> : null}
            {admission.status === "admitted" && (admission.discharge_request_status === "rejected" || admission.discharge_request_status === "rejected_by_reception" || admission.discharge_request_status === "rejected_by_doctor") ? <span className="admin-status-pill is-cancelled">Discharge rejected</span> : null}
            {admission.status === "admitted" && admission.discharge_request_status === "pending_doctor" ? (<><button className="admin-primary-button ipd-info-card__btn" type="button" disabled={decisionBusy} onClick={() => void onDoctorApprove()}>Accept discharge request</button><button className="admin-outline-button ipd-info-card__btn" type="button" disabled={decisionBusy} onClick={() => void onDoctorReject()}>Reject</button></>) : null}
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
          <div className="ipd-info-item"><span className="ipd-info-item__label">Status</span><strong className="ipd-info-item__value">{admission.status === "admitted" ? "Admitted" : "Discharged / Gone"}</strong></div>
        </div>
        {admission.notes ? <div style={{ marginTop: 12 }}><div className="ipd-info-item__label">Notes</div><div style={{ fontSize: 14, color: "#0f172a" }}>{admission.notes}</div></div> : null}
      </Card>

      <div className="admin-dashboard-grid">
        <Card className="admin-table-card">
          <div className="admin-card-heading">
            <div><h2><Activity size={18} style={{ verticalAlign: "text-bottom" }} /> Vitals</h2><p>Recorded vitals for this patient.</p></div>
            <Link to={`/doctor/ipd/${admission.id}/medical-treatment`} className="admin-outline-button"><Stethoscope size={15} /> Open workspace</Link>
          </div>
          {vitals.length === 0 ? <EmptyState title="No vitals recorded" description="Vitals recorded for this patient will appear here." /> : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead><tr><th>Date</th><th>Nurse</th><th>BP</th><th>Pulse</th><th>Temp</th><th>SpO2</th><th>Glucose</th></tr></thead>
                <tbody>
                  {vitals.slice(0, 10).map((v: any) => (
                    <tr key={v.id}>
                      <td>{fmtDateTime(v.recorded_at || v.created_at)}</td>
                      <td>{v.nurse_name || v.recorded_by_name || v.author_name || (v.recorded_by ? `User #${v.recorded_by}` : "-")}</td>
                      <td>{(v.systolic_bp != null || v.diastolic_bp != null) ? `${v.systolic_bp ?? "-"}${v.diastolic_bp != null ? `/${v.diastolic_bp}` : ""}` : "-"}</td>
                      <td>{v.heart_rate ?? v.pulse_bpm ?? "-"}</td>
                      <td>{v.temperature ?? v.temperature_c ?? "-"}</td>
                      <td>{v.spo2 ?? v.oxygen_saturation ?? v.spo2_percent ?? "-"}</td>
                      <td>{v.glucose_mg_dl ?? "-"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card className="admin-table-card">
          <div className="admin-card-heading">
            <div><h2><ClipboardList size={18} style={{ verticalAlign: "text-bottom" }} /> Patient assessment</h2><p>Nurse intake/assessment records for this admission.</p></div>
          </div>
          {assessments.length === 0 ? <EmptyState title="No assessments recorded" description="Nurse assessments for this admission will appear here." /> : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead><tr><th>Time</th><th>Nurse</th><th>Allergies</th><th>Pain</th><th>Fall risk</th><th>Mobility</th><th>Notes</th></tr></thead>
                <tbody>
                  {assessments.slice(0, 10).map((a: any) => {
                    const d = a.data || {};
                    return <tr key={a.id}><td>{fmtDateTime(a.created_at)}</td><td>{a.nurse_name || (a.author_id ? `User #${a.author_id}` : "-")}</td><td>{d.allergies || "-"}</td><td>{d.pain_score ?? "-"}</td><td style={{ textTransform: "capitalize" }}>{String(d.fall_risk || "-")}</td><td style={{ textTransform: "capitalize" }}>{String(d.mobility || "-")}</td><td>{d.notes || "-"}</td></tr>;
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card className="admin-table-card">
          <div className="admin-card-heading">
            <div><h2><FlaskConical size={18} style={{ verticalAlign: "text-bottom" }} /> Lab orders</h2><p>Lab orders for this patient.</p></div>
            <Link to={`/doctor/ipd/${admission.id}/results`} className="admin-outline-button"><FileText size={15} /> View results</Link>
          </div>
          {labs.length === 0 ? <EmptyState title="No lab orders" description="Lab orders for this patient will appear here." /> : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead><tr><th>Test</th><th>Status</th><th>Ordered</th><th>Result</th><th /></tr></thead>
                <tbody>
                  {labs.slice(0, 10).map((l: any) => {
                    const hasResult = !!(l.result_value || l.result_summary || l.status === "resulted" || l.status === "completed");
                    return (
                    <tr key={l.id}>
                      <td><b>{l.test_name}</b></td>
                      <td><span className={`admin-status-pill ${hasResult ? "is-confirmed" : "is-pending"}`}>{hasResult ? "Results" : String(l.status || "pending").replace("_", " ")}</span></td>
                      <td>{fmtDateTime(l.created_at || l.ordered_at)}</td>
                      <td>{l.result_value || l.result_summary || "-"}</td>
                      <td>{hasResult ? <Link className="admin-outline-button" to={`/doctor/ipd/${admission.id}/results`}>View</Link> : "-"}</td>
                    </tr>
                  ); })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

export function IpdDoctorTreatmentNewScreen() {
  const { id } = useParams();
  const admissionId = Number(id);
  const [patientId, setPatientId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    (async () => {
      try {
        const res = await getIpdAdmission(admissionId);
        const pid = (res.data as any)?.patient_id;
        if (!pid) { setError("Inpatient not found."); return; }
        const url = new URL(window.location.href);
        if (url.searchParams.get("patient") !== String(pid)) {
          url.searchParams.set("patient", String(pid));
          window.history.replaceState({}, "", url.toString());
        }
        setPatientId(Number(pid));
      } catch (e: any) {
        setError(e?.message ?? "Failed to load inpatient.");
      }
    })();
  }, [admissionId]);
  if (error) return <div className="admin-workspace"><ErrorState message={error} /></div>;
  if (!patientId) return <div className="admin-workspace"><Skeleton lines={8} /></div>;
  return <DoctorMedicalTreatmentScreen mode="new" ipdAdmissionId={admissionId} />;
}

export function IpdDoctorMedicalTreatmentScreen() {
  const { id } = useParams();
  const admissionId = Number(id);
  const [patientId, setPatientId] = useState<number | null>(null);
  const [admission, setAdmission] = useState<IpdAdmission | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    (async () => {
      try {
        const res = await getIpdAdmission(admissionId);
        const adm = (res.data as any) ?? null;
        const pid = adm?.patient_id;
        if (!pid) { setError("Inpatient not found."); return; }
        setAdmission(adm);
        const url = new URL(window.location.href);
        if (url.searchParams.get("patient") !== String(pid)) {
          url.searchParams.set("patient", String(pid));
          window.history.replaceState({}, "", url.toString());
        }
        setPatientId(Number(pid));
      } catch (e: any) {
        setError(e?.message ?? "Failed to load inpatient.");
      }
    })();
  }, [admissionId]);
  if (error) return <div className="admin-workspace"><ErrorState message={error} /></div>;
  if (!patientId) return <div className="admin-workspace"><Skeleton lines={8} /></div>;
  return <DoctorMedicalTreatmentScreen mode="page" ipdAdmissionId={admissionId} ipdAdmission={admission} />;
}

export function IpdDoctorHistoryScreen() {
  const { id } = useParams();
  const admissionId = Number(id);
  const [patientId, setPatientId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    (async () => {
      try {
        const res = await getIpdAdmission(admissionId);
        const pid = (res.data as any)?.patient_id;
        if (!pid) { setError("Inpatient not found."); return; }
        setPatientId(Number(pid));
      } catch (e: any) {
        setError(e?.message ?? "Failed to load inpatient.");
      }
    })();
  }, [admissionId]);
  if (error) return <div className="admin-workspace"><ErrorState message={error} /></div>;
  if (!patientId) return <div className="admin-workspace"><Skeleton lines={8} /></div>;
  return <VisitHistoryPage patientIdOverride={patientId} />;
}


export function IpdResultsScreen() {
  const { id } = useParams();
  const location = useLocation();
  const base = location.pathname.startsWith("/nurse/") ? "/nurse/ipd" : "/doctor/ipd";
  const admissionId = Number(id);
  const [admission, setAdmission] = useState<IpdAdmission | null>(null);
  const [labs, setLabs] = useState<LabOrder[]>([]);
  const [assessments, setAssessments] = useState<IpdAssessment[]>([]);
  const [vitals, setVitals] = useState<Vital[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!Number.isInteger(admissionId) || admissionId <= 0) { setError("Invalid admission."); setLoading(false); return; }
    setLoading(true);
    try {
      const res = await getIpdAdmission(admissionId);
      const adm = (res.data as any) ?? null;
      setAdmission(adm);
      if (adm?.patient_id) {
        const [lRes, vRes] = await Promise.all([
          listLabOrders(adm.patient_id, adm.id).catch(() => ({ data: [] as any[] })),
          listVitals(adm.patient_id, adm.id).catch(() => ({ data: [] as any[] })),
        ]);
        setLabs(((lRes as any).data ?? []) as any[]);
        setVitals(((vRes as any).data ?? []) as any[]);
      }
      setError(null);
    } catch (e:any) { setError(e?.message ?? "Failed to load results."); }
    finally { setLoading(false); }
  }, [admissionId]);
  useEffect(() => { void load(); }, [load]);

  if (loading) return <div className="admin-workspace"><Skeleton lines={8} /></div>;
  if (error) return <div className="admin-workspace"><ErrorState message={error} onRetry={() => void load()} /></div>;
  if (!admission) return <div className="admin-workspace"><EmptyState title="Admission not found" description="This inpatient record was not found." /></div>;

  const results = labs.filter((l:any) => l.result_value || l.result_summary || l.status === "resulted" || l.status === "completed");

  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">IPD / Results</p>
          <h1>Results - {admission.patient_name}</h1>
          <p>{admission.admission_number} ? {admission.patient_mrn}</p>
        </div>
        <div style={{ display:"flex", gap:8, flexWrap:"wrap" }}>
          <Link to={`${base}/${admission.id}`} className="admin-outline-button"><ArrowLeft size={16} /> Back to inpatient</Link>
        </div>
      </div>

      <Card className="admin-table-card">
        <div className="admin-card-heading"><div><h2>Lab / test results</h2><p>Results for tests and vital orders.</p></div></div>
        {results.length === 0 ? <EmptyState title="No results yet" description="Results will appear here when lab/nurse fills them." /> : (
          <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Test</th><th>Status</th><th>Ordered</th><th>Result</th><th>Notes</th></tr></thead><tbody>
            {results.map((l:any) => (
              <tr key={l.id}>
                <td><b>{l.test_name}</b></td>
                <td><span className="admin-status-pill is-confirmed">Results</span></td>
                <td>{fmtDateTime(l.created_at || l.ordered_at)}</td>
                <td>{l.result_value || l.result_summary || "-"}</td>
                <td>{l.result_notes || l.notes || "-"}</td>
              </tr>
            ))}
          </tbody></table></div>
        )}
      </Card>

      <Card className="admin-table-card" style={{ marginTop: 16 }}>
        <div className="admin-card-heading"><div><h2>Vitals recorded</h2><p>Vitals captured for this admission.</p></div></div>
        {vitals.length === 0 ? <EmptyState title="No vitals recorded" description="Vitals will appear here when nurse/doctor records them." /> : (
          <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Date</th><th>BP</th><th>Pulse</th><th>Temp</th><th>SpO2</th><th>Weight</th><th>Notes</th></tr></thead><tbody>
            {vitals.map((v:any) => (
              <tr key={v.id}>
                <td>{fmtDateTime(v.recorded_at || v.created_at)}</td>
                <td>{v.systolic_bp && v.diastolic_bp ? `${v.systolic_bp}/${v.diastolic_bp}` : "-"}</td>
                <td>{v.heart_rate ?? v.pulse_bpm ?? "-"}</td>
                <td>{v.temperature ?? v.temperature_c ?? "-"}</td>
                <td>{v.spo2 ?? v.oxygen_saturation ?? v.spo2_percent ?? "-"}</td>
                <td>{v.weight_kg ?? "-"}</td>
                <td>{v.notes || "-"}</td>
              </tr>
            ))}
          </tbody></table></div>
        )}
      </Card>
    </div>
  );
}

export { IpdResultsScreen as IpdDoctorResultsScreen };
