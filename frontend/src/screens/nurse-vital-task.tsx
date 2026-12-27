import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, HeartPulse } from "lucide-react";
import { useToast } from "../state/app-context";
import { Card, ErrorState, Skeleton, TextField } from "../components/ui";
import { getIpdAdmission, collectLabSample } from "../api/ipd";
import { listLabOrders } from "../api/lab-orders";
import { createVital } from "../api/vitals";

const VITAL_TESTS = new Set(["Systolic (mmHg)","Diastolic (mmHg)","Pulse (bpm)","Temperature (?C)","SpO2 (%)","Glucose (mg/dL)","Weight (kg)","Height (cm)","Systolic","Diastolic","Pulse","Temperature","SpO2","Glucose","Weight","Height"]);

export function NurseVitalTaskScreen() {
  const { id } = useParams();
  const [sp] = useSearchParams();
  const admissionId = Number(sp.get("admission") || 0);
  const navigate = useNavigate();
  const { notify } = useToast();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [order, setOrder] = useState<any>(null);
  const [admission, setAdmission] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    systolic_bp: "", diastolic_bp: "", pulse_bpm: "", temperature_c: "",
    spo2_percent: "", weight_kg: "", height_cm: "", glucose_mg_dl: "",
    notes: "", triage_priority: "normal", chief_complaint: "",
  });

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    try {
      let found: any = null;
      let adm: any = null;
      if (admissionId > 0) {
        const [ordersRes, admRes] = await Promise.all([
          listLabOrders(undefined, admissionId),
          getIpdAdmission(admissionId).catch(() => null),
        ]);
        const rows = (ordersRes.data as any[]) ?? [];
        found = rows.find((r: any) => Number(r.id) === Number(id)) || null;
        adm = (admRes as any)?.data ?? admRes ?? null;
      }
      setOrder(found);
      setAdmission(adm);
      setError(found ? null : "Vital order not found.");
    } catch (e: any) {
      setError(e?.message ?? "Failed to load vital order.");
    } finally {
      setLoading(false);
    }
  }, [id, admissionId]);

  useEffect(() => { void load(); }, [load]);

  function num(v: string) { return v === "" ? undefined : Number(v); }

  async function submitVitals(e: FormEvent) {
    e.preventDefault();
    const patientId = order?.patient ?? admission?.patient_id ?? admission?.patient?.id;
    if (!patientId) { notify("error", "Patient not found for this vital order."); return; }
    setSaving(true);
    try {
      await createVital({
        patient: patientId,
        appointment: order?.appointment ?? undefined,
        systolic_bp: num(form.systolic_bp),
        diastolic_bp: num(form.diastolic_bp),
        pulse_bpm: num(form.pulse_bpm),
        temperature_c: num(form.temperature_c),
        spo2_percent: num(form.spo2_percent),
        weight_kg: num(form.weight_kg),
        height_cm: num(form.height_cm),
        glucose_mg_dl: num(form.glucose_mg_dl),
        notes: [form.chief_complaint ? `Chief complaint: ${form.chief_complaint}` : "", form.triage_priority ? `Triage: ${form.triage_priority}` : "", order?.test_name ? `Doctor order: ${order.test_name}` : "", form.notes].filter(Boolean).join(" | "),
      } as any);
      if (order?.id && order?.sample_status !== "collected" && order?.status !== "resulted") {
        await collectLabSample(order.id, "collected").catch(() => {});
      }
      notify("success", "Vitals saved and handed off to doctor.");
      navigate("/nurse/tasks");
    } catch (err: any) {
      notify("error", err?.message ?? "Could not save vitals.");
    } finally {
      setSaving(false);
    }
  }

  const patientName = order?.patient_name || [admission?.patient?.first_name, admission?.patient?.last_name].filter(Boolean).join(" ") || admission?.patient_name || "Patient";

  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">Nurse</p>
          <h1>Vital task</h1>
          <p>Record doctor-ordered vitals and hand off to doctor.</p>
        </div>
        <div className="admin-header-actions">
          <Link className="admin-outline-button" to="/nurse/tasks"><ArrowLeft size={16} /> Back to tasks</Link>
        </div>
      </div>

      {error && <ErrorState message={error} onRetry={() => void load()} />}
      {loading ? <Skeleton lines={6} /> : order && (
        <>
          <Card className="admin-table-card" style={{ marginBottom: 16 }}>
            <div className="admin-card-heading">
              <div>
                <h2>Doctor vital order</h2>
                <p>Patient: <b>{patientName}</b></p>
              </div>
              <HeartPulse size={19} />
            </div>
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead><tr><th>Test</th><th>Patient</th><th>Status</th><th>Ordered</th></tr></thead>
                <tbody>
                  <tr>
                    <td>{order.test_name}</td>
                    <td>{patientName}</td>
                    <td>{(order.sample_status === "collected" || order.status === "resulted") ? "Completed" : "Pending"}</td>
                    <td>{order.ordered_at ? new Date(order.ordered_at).toLocaleString() : "-"}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </Card>

          <Card className="admin-chart-card">
            <div className="admin-card-heading"><div><h2>Record vitals</h2><p>Capture vitals and hand off to doctor.</p></div><HeartPulse size={19} /></div>
            <form onSubmit={submitVitals}>
              <div className="admin-form-grid">
                <label className="admin-field"><span>Triage priority</span>
                  <select value={form.triage_priority} onChange={(e) => setForm({ ...form, triage_priority: e.target.value })}>
                    <option value="normal">Normal</option><option value="urgent">Urgent</option><option value="emergency">Emergency</option>
                  </select>
                </label>
                <TextField id="chief_complaint" label="Chief complaint" value={form.chief_complaint} onChange={(e) => setForm({ ...form, chief_complaint: e.target.value })} />
                <TextField id="sbp" label="Systolic BP" value={form.systolic_bp} onChange={(e) => setForm({ ...form, systolic_bp: e.target.value })} />
                <TextField id="dbp" label="Diastolic BP" value={form.diastolic_bp} onChange={(e) => setForm({ ...form, diastolic_bp: e.target.value })} />
                <TextField id="pulse" label="Pulse (bpm)" value={form.pulse_bpm} onChange={(e) => setForm({ ...form, pulse_bpm: e.target.value })} />
                <TextField id="temp" label="Temperature (C)" value={form.temperature_c} onChange={(e) => setForm({ ...form, temperature_c: e.target.value })} />
                <TextField id="spo2" label="SpO2 (%)" value={form.spo2_percent} onChange={(e) => setForm({ ...form, spo2_percent: e.target.value })} />
                <TextField id="wt" label="Weight (kg)" value={form.weight_kg} onChange={(e) => setForm({ ...form, weight_kg: e.target.value })} />
                <TextField id="ht" label="Height (cm)" value={form.height_cm} onChange={(e) => setForm({ ...form, height_cm: e.target.value })} />
                <TextField id="glu" label="Glucose (mg/dL)" value={form.glucose_mg_dl} onChange={(e) => setForm({ ...form, glucose_mg_dl: e.target.value })} />
                <TextField id="vnotes" label="Nurse notes" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
              </div>
              <div style={{ marginTop: 12 }}>
                <button className="admin-primary-button" type="submit" disabled={saving}>{saving ? "Saving..." : "Save vitals / handoff to doctor"}</button>
              </div>
            </form>
          </Card>
        </>
      )}
    </div>
  );
}
