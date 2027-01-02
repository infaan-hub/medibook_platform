import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, CheckCircle2, FlaskConical, HeartPulse } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useToast } from "../state/app-context";
import { Card, ErrorState, Skeleton } from "../components/ui";
import { collectLabSample } from "../api/ipd";
import { getLabOrder, updateLabOrder } from "../api/lab-orders";
import { createVital } from "../api/vitals";
import { appointmentNatureLabel, isVitalsPanelTest, referenceLabel, resultLabel, vitalsTestHint } from "../lib/lab-orders";

type VitalKey = "systolic_bp" | "diastolic_bp" | "pulse_bpm" | "temperature_c" | "spo2_percent" | "weight_kg" | "height_cm" | "glucose_mg_dl";

const FIELD_BY_PREFIX: Record<string, VitalKey> = {
  systolic: "systolic_bp",
  diastolic: "diastolic_bp",
  pulse: "pulse_bpm",
  temperature: "temperature_c",
  spo2: "spo2_percent",
  glucose: "glucose_mg_dl",
  weight: "weight_kg",
  height: "height_cm",
};

function fieldMeta(key: VitalKey, t: (key: string) => string): { id: string; label: string; placeholder: string } {
  switch (key) {
    case "systolic_bp": return { id: "sbp", label: t("nurseVitalTask.systolicBp"), placeholder: t("nurseVitalTask.sbpPh") };
    case "diastolic_bp": return { id: "dbp", label: t("nurseVitalTask.diastolicBp"), placeholder: t("nurseVitalTask.dbpPh") };
    case "pulse_bpm": return { id: "pulse", label: t("nurseVitalTask.pulse"), placeholder: t("nurseVitalTask.pulsePh") };
    case "temperature_c": return { id: "temp", label: t("nurseVitalTask.temperature"), placeholder: t("nurseVitalTask.tempPh") };
    case "spo2_percent": return { id: "spo2", label: t("nurseVitalTask.spo2"), placeholder: t("nurseVitalTask.spo2Ph") };
    case "weight_kg": return { id: "wt", label: t("nurseVitalTask.weight"), placeholder: t("nurseVitalTask.wtPh") };
    case "height_cm": return { id: "ht", label: t("nurseVitalTask.height"), placeholder: t("nurseVitalTask.htPh") };
    case "glucose_mg_dl": return { id: "glu", label: t("nurseVitalTask.glucose"), placeholder: t("nurseVitalTask.gluPh") };
  }
}

const ALL_VITAL_KEYS: VitalKey[] = ["systolic_bp", "diastolic_bp", "pulse_bpm", "temperature_c", "spo2_percent", "weight_kg", "height_cm", "glucose_mg_dl"];

function fieldsForTest(testName: string): VitalKey[] {
  const hint = vitalsTestHint(testName);
  if (!hint) return ALL_VITAL_KEYS;
  const key = FIELD_BY_PREFIX[hint.prefix];
  return key ? [key] : ALL_VITAL_KEYS;
}

function fmtDateTime(value?: string | null): string {
  if (!value) return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}
function fmtDate(value?: string | null): string {
  if (!value) return "-";
  const d = new Date(value.length <= 10 ? `${value}T00:00:00` : value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

export function NurseVitalTaskScreen() {
  const { t } = useTranslation();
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
      setError(t("nurseVitalTask.orderNotFound"));
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await getLabOrder(orderId);
      const found = ((res as any)?.data ?? res) || null;
      if (!found) { setOrder(null); setError(t("nurseVitalTask.orderNotFound")); return; }
      if (!isVitalsPanelTest(String(found.test_name ?? ""))) { setOrder(null); setError(t("nurseVitalTask.notVitalTest")); return; }
      setOrder(found);
      setError(null);
    } catch (e: any) {
      setOrder(null);
      setError(e?.message ?? t("nurseVitalTask.loadFailed"));
    } finally {
      setLoading(false);
    }
  }, [id, t]);

  useEffect(() => { void load(); }, [load]);

  function num(v: string) { return v === "" ? undefined : Number(v); }

  const activeFields = fieldsForTest(String(order?.test_name ?? ""));
  const singleSpecific = activeFields.length === 1;

  async function submitVitals(e: FormEvent) {
    e.preventDefault();
    const patientId = Number(order?.patient ?? 0) || undefined;
    if (!patientId) { notify("error", t("nurseVitalTask.missingPatient")); return; }
    const admissionId = Number(order?.ipd_admission_id || queryAdmissionId || 0) || 0;
    const appointmentId = Number(order?.appointment || 0) || null;
    const missing = activeFields.filter((k) => form[k] === "");
    if (missing.length > 0) {
      notify("error", t("nurseVitalTask.missingField", { field: fieldMeta(missing[0], t).label }));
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
        notes: [
          form.chief_complaint ? t("nurseVitalTask.complaintNote", { value: form.chief_complaint }) : "",
          form.triage_priority && !singleSpecific ? t("nurseVitalTask.triageNote", { value: form.triage_priority }) : "",
          order?.test_name ? t("nurseVitalTask.doctorOrderNote", { value: order.test_name }) : "",
          form.notes,
        ].filter(Boolean).join(" | "),
      });
      if (order?.id) {
        const resultValue = singleSpecific
          ? String(form[activeFields[0]] ?? "").trim()
          : activeFields
              .map((k) => {
                const v = String((form as any)[k] ?? "").trim();
                if (!v) return null;
                return `${fieldMeta(k, t).label}: ${v}`;
              })
              .filter(Boolean)
              .join(", ");
        const resultNotes = [
          form.chief_complaint ? t("nurseVitalTask.complaintNote", { value: form.chief_complaint }) : "",
          form.triage_priority && !singleSpecific ? t("nurseVitalTask.triageNote", { value: form.triage_priority }) : "",
          form.notes,
        ].filter(Boolean).join(" | ");
        await updateLabOrder(order.id, { status: "resulted", result_value: resultValue, result_notes: resultNotes });
        if (order?.sample_status !== "collected") {
          await collectLabSample(order.id, "collected").catch(() => {});
        }
      }
      notify("success", t("nurseVitalTask.saved"));
      navigate("/nurse/tasks");
    } catch (err: any) {
      notify("error", err?.message ?? t("nurseVitalTask.saveFailed"));
    } finally {
      setSaving(false);
    }
  }

  const admissionId = Number(order?.ipd_admission_id || queryAdmissionId || 0) || 0;
  const patientId = Number(order?.patient || 0) || 0;
  const appointmentId = Number(order?.appointment || 0) || 0;
  const patientName = order?.patient_name || order?.patient_username || (order?.patient ? t("nurseVitalTask.patientNumber", { id: order.patient }) : t("nurseVitalTask.patient"));
  const contextLabel = admissionId > 0
    ? t("nurseVitalTask.ipdAdmission", { id: admissionId })
    : order?.appointment
      ? [appointmentNatureLabel(order?.appointment_type) ?? t("nurseVitalTask.onlineAppointment"), order?.appointment_date].filter(Boolean).join(" · ")
      : t("nurseVitalTask.doctorOrder");
  const vitalTaskPath = `/nursing/vital-task/${id || ""}${admissionId > 0 ? `?admission=${admissionId}` : ""}`;
  const procedureRequestUrl = patientId > 0
    ? `/nurse/procedure/${patientId}/request?context=vital${admissionId > 0 ? `&admission=${admissionId}` : ""}${appointmentId > 0 ? `&appointment=${appointmentId}` : ""}&next=${encodeURIComponent(vitalTaskPath)}`
    : null;
  const isResulted = order?.status === "resulted";

  if (loading) return <div className="admin-workspace"><Skeleton lines={8} /></div>;
  if (error) return <div className="admin-workspace"><ErrorState message={error} onRetry={() => void load()} /></div>;
  if (!order) return <div className="admin-workspace"><ErrorState message={t("nurseVitalTask.orderNotFound")} onRetry={() => void load()} /></div>;

  const enteredValue = singleSpecific ? String(form[activeFields[0]] ?? "").trim() : "";

  return (
    <div className="admin-workspace">
      <Link to="/nurse/tasks" className="lab-back-link"><ArrowLeft size={16} /> {t("nurseVitalTask.backToTasks")}</Link>

      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">Nurse / Vital task / Lab order #{order.id}</p>
          <h1>{order.test_name}</h1>
          <p>Review what was ordered, then enter and confirm the result for this specific order.</p>
        </div>
        <div className="admin-header-actions">
          {procedureRequestUrl ? <Link to={procedureRequestUrl} className="admin-outline-button">Request procedure</Link> : null}
        </div>
      </div>

      <Card className="lab-detail-card">
        <div className="lab-card-heading">
          <div className="lab-card-heading__main">
            <span className="lab-card-heading__icon"><FlaskConical size={20} /></span>
            <div>
              <h2>Order details</h2>
              <p>What the doctor ordered for this specific lab order.</p>
            </div>
          </div>
          <span className={`lab-status lab-status--${order.status || "ordered"}`}>{String(order.status || "ordered")}</span>
        </div>
        <div className="lab-detail-grid">
          <div className="lab-detail-item"><span className="lab-detail-item__icon"><HeartPulse size={17} /></span><div className="lab-detail-item__body"><span className="lab-detail-item__label">Patient</span><div className="lab-detail-item__value">{patientName}</div><div className="lab-detail-item__sub">{contextLabel}</div></div></div>
          <div className="lab-detail-item"><span className="lab-detail-item__icon"><FlaskConical size={17} /></span><div className="lab-detail-item__body"><span className="lab-detail-item__label">Ordered by</span><div className="lab-detail-item__value">{order.ordered_by ? `Dr. ${order.ordered_by}` : "-"}</div><div className="lab-detail-item__sub">Ordered {fmtDateTime(order.ordered_at)}</div></div></div>
          <div className="lab-detail-item"><span className="lab-detail-item__icon"><CheckCircle2 size={17} /></span><div className="lab-detail-item__body"><span className="lab-detail-item__label">Results required by</span><div className="lab-detail-item__value">{order.result_due_date ? fmtDate(order.result_due_date) : "No due date"}</div></div></div>
          <div className="lab-detail-item"><span className="lab-detail-item__icon"><HeartPulse size={17} /></span><div className="lab-detail-item__body"><span className="lab-detail-item__label">Visit / appointment</span><div className="lab-detail-item__value">{order.appointment ? `Visit #${order.appointment}` : ((order as any).ipd_admission_id ? `IPD admission #${(order as any).ipd_admission_id}` : "Not linked to a visit")}</div><div className="lab-detail-item__sub">{(order as any).ipd_admission_id ? "IPD admission" : (order.appointment_date ? fmtDate(order.appointment_date) : undefined)}</div></div></div>
          <div className="lab-detail-item"><span className="lab-detail-item__icon"><FlaskConical size={17} /></span><div className="lab-detail-item__body"><span className="lab-detail-item__label">Reference range</span><div className="lab-detail-item__value">{referenceLabel(order) || "No reference range"}</div><div className="lab-detail-item__sub">{order.unit ? `Unit: ${order.unit}` : "No unit"}</div></div></div>
          <div className="lab-detail-item"><span className="lab-detail-item__icon"><CheckCircle2 size={17} /></span><div className="lab-detail-item__body"><span className="lab-detail-item__label">Result status</span><div className="lab-detail-item__value"><span className={`lab-status lab-status--${order.status || "ordered"}`}>{String(order.status || "ordered")}</span></div><div className="lab-detail-item__sub">{order.resulted_at ? `Confirmed ${fmtDateTime(order.resulted_at)}` : "Awaiting result confirmation"}</div></div></div>
        </div>
      </Card>

      <Card className="lab-detail-card lab-result-card">
        <div className="lab-card-heading">
          <div className="lab-card-heading__main">
            <span className="lab-card-heading__icon lab-card-heading__icon--result">{isResulted ? <CheckCircle2 size={20} /> : <FlaskConical size={20} />}</span>
            <div>
              <h2>{isResulted ? "Confirmed result" : "Enter result data"}</h2>
              <p>{isResulted ? "This result has been recorded." : `Fill the ${String(order.test_name || "measurement").toLowerCase()} for this vitals order and confirm the result.`}</p>
            </div>
          </div>
          <span className={`lab-status lab-status--${order.status || "ordered"}`}>{String(order.status || "ordered")}</span>
        </div>

        {isResulted ? (
          <div className="lab-result-panel">
            <div className="lab-detail-grid">
              <div className="lab-detail-item"><div className="lab-detail-item__body"><span className="lab-detail-item__label">Result</span><div className="lab-detail-item__value">{resultLabel(order as any)}</div></div></div>
              <div className="lab-detail-item"><div className="lab-detail-item__body"><span className="lab-detail-item__label">Result notes</span><div className="lab-detail-item__value">{order.result_notes || "-"}</div></div></div>
            </div>
          </div>
        ) : (
          <form className="lab-result-panel" onSubmit={submitVitals} noValidate>
            <div className="lab-result-fields">
              {activeFields.map((key) => {
                const meta = fieldMeta(key, t);
                return (
                  <label key={key} className="admin-field lab-result-field">
                    <span>{meta.label}{order.unit ? <em> ({order.unit})</em> : null}<b className="lab-required">Required</b></span>
                    <div className="lab-input-with-unit">
                      <input id={meta.id} type="number" step="any" value={(form as any)[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} placeholder={meta.placeholder} autoComplete="off" />
                      {order.unit ? <span className="lab-input-unit">{order.unit}</span> : null}
                    </div>
                  </label>
                );
              })}
              <label className="admin-field lab-result-field">
                <span>Result notes / interpretation <small>Optional</small></span>
                <textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="e.g. Sample slightly haemolysed; repeat in one week." rows={4} />
              </label>
            </div>

            <div className="lab-result-summary">
              <h3>Result summary</h3>
              <dl className="lab-result-summary__list">
                <div><dt>Patient</dt><dd>{patientName}</dd></div>
                <div><dt>Test</dt><dd>{order.test_name}</dd></div>
                <div><dt>Reference range</dt><dd>{referenceLabel(order) || "No reference range"}</dd></div>
                <div><dt>Result</dt><dd>{enteredValue ? `${enteredValue}${order.unit ? ` ${order.unit}` : ""}` : "Not entered"}</dd></div>
              </dl>
              <p className="lab-result-summary__note">Confirming marks this order as Resulted and saves the value{order.unit ? ` in ${order.unit}` : ""} to the patient's record.</p>
            </div>

            <div className="lab-form-actions">
              <button type="submit" className="admin-primary-button" disabled={saving}>{saving ? "Saving..." : "Confirm result"}</button>
            </div>
          </form>
        )}
      </Card>
    </div>
  );
}
