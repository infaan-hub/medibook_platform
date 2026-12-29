import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, HeartPulse } from "lucide-react";
import { useToast } from "../state/app-context";
import { Card, ErrorState, Skeleton, TextField } from "../components/ui";
import { collectLabSample } from "../api/ipd";
import { getLabOrder } from "../api/lab-orders";
import { createVital } from "../api/vitals";
import { appointmentNatureLabel, isVitalsPanelTest, vitalsTestHint } from "../lib/lab-orders";

type VitalKey = "systolic_bp" | "diastolic_bp" | "pulse_bpm" | "temperature_c" | "spo2_percent" | "weight_kg" | "height_cm" | "glucose_mg_dl";

const FIELD_BY_PREFIX: Record<string, VitalKey> = {
  systolic: "systolic_bp",
  diastolic: "diastolic_bp",
  pulse: "pulse_bpm",
  temperature: "temperature_c",
  spo2: "spo2_percent",
  "spo₂": "spo2_percent",
  glucose: "glucose_mg_dl",
  weight: "weight_kg",
  height: "height_cm",
};

const FIELD_META: Record<VitalKey, { id: string; label: string; placeholder: string }> = {
  systolic_bp: { id: "sbp", label: "Systolic BP (mmHg)", placeholder: "e.g. 118" },
  diastolic_bp: { id: "dbp", label: "Diastolic BP (mmHg)", placeholder: "e.g. 78" },
  pulse_bpm: { id: "pulse", label: "Pulse (bpm)", placeholder: "e.g. 72" },
  temperature_c: { id: "temp", label: "Temperature (°C)", placeholder: "e.g. 36.8" },
  spo2_percent: { id: "spo2", label: "SpO2 (%)", placeholder: "e.g. 98" },
  weight_kg: { id: "wt", label: "Weight (kg)", placeholder: "e.g. 70.5" },
  height_cm: { id: "ht", label: "Height (cm)", placeholder: "e.g. 172" },
  glucose_mg_dl: { id: "glu", label: "Glucose (mg/dL)", placeholder: "e.g. 95" },
};

const ALL_VITAL_KEYS: VitalKey[] = ["systolic_bp", "diastolic_bp", "pulse_bpm", "temperature_c", "spo2_percent", "weight_kg", "height_cm", "glucose_mg_dl"];

function fieldsForTest(testName: string): VitalKey[] {
  const hint = vitalsTestHint(testName);
  if (!hint) return ALL_VITAL_KEYS;
  const key = FIELD_BY_PREFIX[hint.prefix];
  return key ? [key] : ALL_VITAL_KEYS;
}

export function NurseVitalTaskScreen() {
  const { id } = useParams();
  const [sp] = useSearchParams();
  const queryAdmissionId = Number(sp.get("admission") || 0) || 0;
  const navigate = useNavigate();
  const { notify } = useToast();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [order, setOrder] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    systolic_bp: "", diastolic_bp: "", pulse_bpm: "", temperature_c: "",
    spo2_percent: "", weight_kg: "", height_cm: "", glucose_mg_dl: "",
    notes: "", triage_priority: "normal", chief_complaint: "",
  });

  const load = useCallback(async () => {
    const orderId = Number(id);
    if (!id || !Number.isInteger(orderId) || orderId <= 0) {
      setOrder(null);
      setError("Vital order not found.");
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await getLabOrder(orderId);
      const found = ((res as any)?.data ?? res) || null;
      if (!found) {
        setOrder(null);
        setError("Vital order not found.");
        return;
      }
      if (!isVitalsPanelTest(String(found.test_name ?? ""))) {
        setOrder(null);
        setError("This lab order is not a vital test.");
        return;
      }
      setOrder(found);
      setError(null);
    } catch (e: any) {
      setOrder(null);
      setError(e?.message ?? "Failed to load vital order.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { void load(); }, [load]);

  function num(v: string) { return v === "" ? undefined : Number(v); }

  const activeFields = fieldsForTest(String(order?.test_name ?? ""));
  const singleSpecific = activeFields.length === 1;

  async function submitVitals(e: FormEvent) {
    e.preventDefault();
    const patientId = Number(order?.patient ?? 0) || undefined;
    if (!patientId) { notify("error", "Patient not found for this vital order."); return; }
    const admissionId = Number(order?.ipd_admission_id || queryAdmissionId || 0) || 0;
    const appointmentId = Number(order?.appointment || 0) || null;
    const missing = activeFields.filter((k) => form[k] === "");
    if (missing.length > 0) {
      notify("error", `Enter ${FIELD_META[missing[0]].label} before saving.`);
      return;
    }
    setSaving(true);
    try {
      await createVital({
        patient: patientId,
        appointment: appointmentId,
        ipd_admission: admissionId > 0 ? admissionId : null,
        systolic_bp: activeFields.includes("systolic_bp") ? num(form.systolic_bp) : undefined,
        diastolic_bp: activeFields.includes("diastolic_bp") ? num(form.diastolic_bp) : undefined,
        pulse_bpm: activeFields.includes("pulse_bpm") ? num(form.pulse_bpm) : undefined,
        temperature_c: activeFields.includes("temperature_c") ? num(form.temperature_c) : undefined,
        spo2_percent: activeFields.includes("spo2_percent") ? num(form.spo2_percent) : undefined,
        weight_kg: activeFields.includes("weight_kg") ? num(form.weight_kg) : undefined,
        height_cm: activeFields.includes("height_cm") ? num(form.height_cm) : undefined,
        glucose_mg_dl: activeFields.includes("glucose_mg_dl") ? num(form.glucose_mg_dl) : undefined,
        notes: [form.chief_complaint ? `Chief complaint: ${form.chief_complaint}` : "", form.triage_priority && !singleSpecific ? `Triage: ${form.triage_priority}` : "", order?.test_name ? `Doctor order: ${order.test_name}` : "", form.notes].filter(Boolean).join(" | "),
      });
      if (order?.id && order?.sample_status !== "collected" && order?.status !== "resulted") {
        await collectLabSample(order.id, "collected").catch(() => {});
      }
      notify("success", "Vital saved and handed off to doctor.");
      navigate("/nurse/tasks");
    } catch (err: any) {
      notify("error", err?.message ?? "Could not save vital.");
    } finally {
      setSaving(false);
    }
  }

  const admissionId = Number(order?.ipd_admission_id || queryAdmissionId || 0) || 0;
  const patientId = Number(order?.patient || 0) || 0;
  const appointmentId = Number(order?.appointment || 0) || 0;
  const patientName = order?.patient_name || order?.patient_username || (order?.patient ? `Patient #${order.patient}` : "Patient");
  const contextLabel = admissionId > 0
    ? `IPD admission #${admissionId}`
    : order?.appointment
      ? [appointmentNatureLabel(order?.appointment_type) ?? "Online appointment", order?.appointment_date].filter(Boolean).join(" · ")
      : "Doctor order";
  const vitalTaskPath = `/nursing/vital-task/${id || ""}${admissionId > 0 ? `?admission=${admissionId}` : ""}`;
  const procedureRequestUrl = patientId > 0
    ? `/nurse/procedure/${patientId}/request?context=vital${admissionId > 0 ? `&admission=${admissionId}` : ""}${appointmentId > 0 ? `&appointment=${appointmentId}` : ""}&next=${encodeURIComponent(vitalTaskPath)}`
    : null;

  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">Nurse</p>
          <h1>Vital task</h1>
          <p>Record the doctor-ordered vital and hand off to doctor.</p>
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
                <p>Patient: <b>{patientName}</b> · {contextLabel}</p>
              </div>
              <HeartPulse size={19} />
            </div>
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead><tr><th>Requested vital</th><th>Patient</th><th>Status</th><th>Ordered</th></tr></thead>
                <tbody>
                  <tr>
                    <td>{order.test_name}</td>
                    <td>
                      {patientName}
                      <div className="admin-chart-caption" style={{ marginTop: 2 }}>{contextLabel}</div>
                    </td>
                    <td>{(order.sample_status === "collected" || order.status === "resulted") ? "Completed" : "Pending"}</td>
                    <td>{order.ordered_at ? new Date(order.ordered_at).toLocaleString() : "-"}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </Card>

          <Card className="admin-chart-card">
            <div className="admin-card-heading">
              <div>
                <h2>{singleSpecific ? `Record ${order.test_name}` : "Record vitals"}</h2>
                <p>{singleSpecific ? "Select medical procedure (if used), then enter the requested measurement." : "Select medical procedure (if used), then capture vitals and hand off to doctor."}</p>
              </div>
              <HeartPulse size={19} />
            </div>
            {procedureRequestUrl && (
              <div style={{ marginBottom: 12, display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <Link className="admin-outline-button" to={procedureRequestUrl}>Add procedure</Link>
                <span style={{ color: "#64748b", fontSize: 13 }}>Record equipment/procedure used before measuring (billed as usual).</span>
              </div>
            )}
            <form onSubmit={submitVitals}>
              <div className="admin-form-grid">
                {!singleSpecific && (
                  <label className="admin-field"><span>Triage priority</span>
                    <select value={form.triage_priority} onChange={(e) => setForm({ ...form, triage_priority: e.target.value })}>
                      <option value="normal">Normal</option><option value="urgent">Urgent</option><option value="emergency">Emergency</option>
                    </select>
                  </label>
                )}
                {!singleSpecific && (
                  <TextField id="chief_complaint" label="Chief complaint" value={form.chief_complaint} onChange={(e) => setForm({ ...form, chief_complaint: e.target.value })} />
                )}
                {activeFields.map((key) => {
                  const meta = FIELD_META[key];
                  return (
                    <TextField
                      key={key}
                      id={meta.id}
                      label={meta.label}
                      value={form[key]}
                      onChange={(e) => setForm({ ...form, [key]: e.target.value })}
                      placeholder={meta.placeholder}
                    />
                  );
                })}
                <TextField id="vnotes" label="Nurse notes" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
              </div>
              <div style={{ marginTop: 12 }}>
                <button className="admin-primary-button" type="submit" disabled={saving}>{saving ? "Saving..." : "Save vital / handoff to doctor"}</button>
              </div>
            </form>
          </Card>
        </>
      )}
    </div>
  );
}
