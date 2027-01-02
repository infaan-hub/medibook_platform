/**
 * Reception IPD appointment action page.
 *
 * Route: /reception/ipd/:id/appointment
 * Opened from the reception IPD detail (/reception/ipd/:id) when the
 * admission is active (status === "admitted"). The patient is fixed by the
 * admission; reception picks an IPD appointment (checked in immediately) or
 * an IPD emergency assigned to a current (referring) or quick (first
 * available) doctor.
 */
import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Stethoscope, Siren } from "lucide-react";
import { useToast } from "../state/app-context";
import { Card, EmptyState, ErrorState, Skeleton } from "../components/ui";
import { getIpdAdmission, createIpdAppointment, createIpdEmergency, type IpdAdmission } from "../api/ipd";
import { listDoctors } from "../api/doctors";

const EMERGENCY_REASONS = [
  "severe_pain",
  "breathing_difficulty",
  "injury",
  "accident",
  "sudden_illness",
  "high_fever",
  "allergic_reaction",
  "other",
];

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function nowHHMM(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function IpdAdmissionActionScreen() {
  const { id } = useParams();
  const admissionId = Number(id);
  const { notify } = useToast();
  const [admission, setAdmission] = useState<IpdAdmission | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [doctors, setDoctors] = useState<any[]>([]);
  const [mode, setMode] = useState<"appointment" | "emergency">("appointment");
  const [doctorId, setDoctorId] = useState<string>("");
  const [date, setDate] = useState(todayIso());
  const [startTime, setStartTime] = useState(nowHHMM());
  const [reason, setReason] = useState("");
  const [emergencyReason, setEmergencyReason] = useState(EMERGENCY_REASONS[EMERGENCY_REASONS.length - 1]);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [created, setCreated] = useState<any>(null);

  const load = useCallback(async () => {
    if (!Number.isInteger(admissionId) || admissionId <= 0) {
      setError("Invalid admission id.");
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await getIpdAdmission(admissionId);
      const adm = (res.data as any) ?? null;
      setAdmission(adm);
      let list: any[] = [];
      try {
        const dRes = await listDoctors({ page_size: 100 });
        const payload = (dRes as any)?.data ?? dRes ?? null;
        list = (payload?.results ?? payload ?? []) as any[];
      } catch {
        list = [];
      }
      setDoctors(list);
      // Default the doctor to the admission's referring (current) doctor.
      const referringId = adm?.referring_doctor_id ?? null;
      setDoctorId(referringId ? String(referringId) : (list.length ? String(list[0].id) : ""));
      setError(null);
    } catch (e: any) {
      setError(e?.message ?? "Failed to load admission.");
    }
    finally {
      setLoading(false);
    }
  }, [admissionId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!admission || submitting) return;
    setFormError(null);
    setSubmitting(true);
    try {
      const payload: any = {
        appointment_date: date,
        start_time: startTime,
        ...(mode === "appointment"
          ? { reason: reason || "IPD appointment for admitted patient" }
          : { emergency_reason: emergencyReason }),
      };
      if (doctorId) payload.doctor_id = Number(doctorId);
      const res = mode === "appointment"
        ? await createIpdAppointment(admission.id, payload)
        : await createIpdEmergency(admission.id, payload);
      setCreated((res as any)?.data ?? res ?? null);
      notify("success", "IPD appointment created.");
    } catch (err: any) {
      setFormError(err?.message ?? "Failed to create the appointment.");
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) return <div className="admin-workspace"><Skeleton lines={8} /></div>;
  if (error) return <div className="admin-workspace"><ErrorState message={error} onRetry={() => void load()} /></div>;
  if (!admission) return <div className="admin-workspace"><EmptyState title="Admission not found." description="The admission could not be loaded." /></div>;
  if (admission.status !== "admitted") {
    return (
      <div className="admin-workspace">
        <div className="admin-page-header">
          <div>
            <p className="admin-eyebrow">Nurse / IPD / Inpatient</p>
            <h1>IPD appointment</h1>
            <p>This admission is not active. Appointments are only available while the patient is admitted.</p>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Link to={`/reception/ipd/${admission.id}`} className="treat-back-btn"><ArrowLeft size={16} /> Back to IPD</Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">Nurse / IPD / Inpatient</p>
          <h1>IPD appointment for {admission.patient_name}</h1>
          <p>{admission.admission_number} · Patient {admission.patient_id} · Admission type: {String(admission.admission_type || "-")}</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Link to={`/reception/ipd/${admission.id}`} className="treat-back-btn"><ArrowLeft size={16} /> Back to IPD</Link>
        </div>
      </div>

      <Card className="admin-chart-card">
        <div className="admin-card-heading">
          <div>
            <h2>Admission</h2>
            <p>Patient and admission details. The patient is fixed by this admission.</p>
          </div>
        </div>
        <div style={{ display: "grid", gap: 6, fontSize: 14 }}>
          <div><b>Patient:</b> {admission.patient_name || `Patient #${admission.patient_id}`}</div>
          <div><b>Admission:</b> {admission.admission_number}</div>
          <div><b>Status:</b> {admission.status}</div>
          <div><b>Referring doctor:</b> {admission.referring_doctor_name || "-"}</div>
          <div><b>Room / Bed:</b> {[admission.room, admission.bed].filter(Boolean).join(" / ") || "-"}</div>
        </div>
      </Card>

      <Card className="admin-chart-card">
        <div className="admin-card-heading">
          <div>
            <h2>New IPD appointment</h2>
            <p>
              {mode === "appointment"
                ? "IPD appointment - checked in immediately (the doctor can start the consultation right away)."
                : "IPD emergency - assigned to a current (referring) or quick (first available) doctor."}
            </p>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className={`admin-outline-button${mode === "appointment" ? " is-active" : ""}`} onClick={() => setMode("appointment")}><Stethoscope size={14} /> IPD Appointment</button>
            <button type="button" className={`admin-outline-button${mode === "emergency" ? " is-active" : ""}`} onClick={() => setMode("emergency")}><Siren size={14} /> IPD Emergency</button>
          </div>
        </div>
        <form onSubmit={onSubmit} style={{ display: "grid", gap: 12, marginTop: 10 }}>
          <label className="admin-field">
            <span>Doctor (current or quick)</span>
            <select value={doctorId} onChange={(e) => setDoctorId(e.target.value)}>
              <option value="">Select a doctor</option>
              {doctors.map((d: any) => (
                <option key={d.id} value={String(d.id)}>{d.first_name || d.user?.first_name || ""} {d.last_name || d.user?.last_name || ""}</option>
              ))}
            </select>
          </label>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <label className="admin-field" style={{ flex: "1 1 160px" }}>
              <span>Date</span>
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </label>
            <label className="admin-field" style={{ flex: "1 1 120px" }}>
              <span>Start time</span>
              <input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
            </label>
            {mode === "appointment" ? (
              <label className="admin-field" style={{ flex: "1 1 120px" }}>
                <span>Reason</span>
                <input type="text" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Optional" />
              </label>
            ) : (
              <label className="admin-field" style={{ flex: "1 1 160px" }}>
                <span>Emergency reason</span>
                <select value={emergencyReason} onChange={(e) => setEmergencyReason(e.target.value)}>
                  {EMERGENCY_REASONS.map((r) => <option key={r} value={r}>{r.replace(/_/g, " ")}</option>)}
                </select>
              </label>
            )}
          </div>
          {formError ? <p className="form-note--error">{formError}</p> : null}
          <div>
            <button type="submit" className="admin-primary-button" disabled={submitting}>
              {submitting ? "Creating..." : mode === "appointment" ? "Create IPD appointment (check in now)" : "Create IPD emergency"}
            </button>
          </div>
        </form>
      </Card>

      {created ? (
        <Card className="admin-chart-card">
          <div className="admin-card-heading">
            <div>
              <h2>Created</h2>
              <p>The IPD appointment/emergency was created for this admission's patient.</p>
            </div>
          </div>
          <div style={{ display: "grid", gap: 6, fontSize: 14 }}>
            <div><b>ID:</b> {created.id ?? "-"}</div>
            <div><b>Patient:</b> {created.patient_name || (created.patient_id != null ? String(created.patient_id) : "-")}</div>
            <div><b>Doctor:</b> {created.doctor_name || (created.doctor_id != null ? String(created.doctor_id) : "-")}</div>
            <div><b>Date:</b> {created.appointment_date || "-"}</div>
            <div><b>Time:</b> {created.start_time || "-"} - {created.end_time || "-"}</div>
            <div><b>Status:</b> {created.status ?? "-"}</div>
            {created.checked_in_at ? <div><b>Checked in at:</b> {new Date(created.checked_in_at).toLocaleString()}</div> : null}
          </div>
          <div style={{ marginTop: 10 }}>
            <Link to={`/reception/ipd/${admission.id}`} className="admin-outline-button">Back to admission</Link>
          </div>
        </Card>
      ) : null}
    </div>
  );
}
