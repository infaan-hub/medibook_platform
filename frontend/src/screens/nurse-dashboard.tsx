import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Activity, CheckCircle2, Clock3, HeartPulse, Stethoscope, Users } from "lucide-react";
import { getWalkInQueue, type WalkInQueueItem } from "../api/reception";
import { createVital } from "../api/vitals";
import { Card, EmptyState, ErrorState, Skeleton, TextField } from "../components/ui";
import { useToast } from "../state/app-context";
import { useRealtimeSync } from "../realtime/socket";

function MetricCard({ label, value, icon, tone, detail }: { label: string; value: number | string; icon: ReactNode; tone: string; detail: string }) {
  return <Card className="admin-metric"><span className={`admin-metric__icon ${tone}`}>{icon}</span><span className="admin-metric__label">{label}</span><strong>{value}</strong><span className="admin-metric__detail">{detail}</span></Card>;
}

export function NurseDashboardScreen({ section = "dashboard" }: { section?: "dashboard" | "triage" | "vitals" }) {
  const { notify } = useToast();
  const [queue, setQueue] = useState<WalkInQueueItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<WalkInQueueItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    systolic_bp: "", diastolic_bp: "", pulse_bpm: "", temperature_c: "", spo2_percent: "", weight_kg: "", height_cm: "", glucose_mg_dl: "", notes: "", triage_priority: "normal", chief_complaint: ""
  });

  const load = useCallback(async () => {
    setLoading(true);
    try { const res = await getWalkInQueue(); setQueue((res.data ?? []) as any); setError(null); }
    catch (e: any) { setError(e?.message ?? "Failed to load queue."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useRealtimeSync({ refresh: () => { void load(); }, events: ["appointment.created", "appointment.updated"] });

  const stats = useMemo(() => {
    const waiting = queue.filter((x) => ["pending","confirmed","checked_in"].includes(x.status)).length;
    const ready = queue.filter((x) => x.status === "checked_in").length;
    return { total: queue.length, waiting, ready };
  }, [queue]);

  function num(v: string) { return v === "" ? undefined : Number(v); }

  async function submitVitals(e: FormEvent) {
    e.preventDefault();
    if (!selected?.patient?.id) { notify("error", "Select a patient from queue."); return; }
    setSaving(true);
    try {
      await createVital({
        patient: selected.patient.id,
        appointment: selected.id,
        systolic_bp: num(form.systolic_bp),
        diastolic_bp: num(form.diastolic_bp),
        pulse_bpm: num(form.pulse_bpm),
        temperature_c: num(form.temperature_c),
        spo2_percent: num(form.spo2_percent),
        weight_kg: num(form.weight_kg),
        height_cm: num(form.height_cm),
        glucose_mg_dl: num(form.glucose_mg_dl),
        notes: [form.chief_complaint ? `Chief complaint: ${form.chief_complaint}` : "", form.triage_priority ? `Triage: ${form.triage_priority}` : "", form.notes].filter(Boolean).join(" | "),
      } as any);
      notify("success", "Vitals saved and patient ready for doctor.");
      setForm({ systolic_bp: "", diastolic_bp: "", pulse_bpm: "", temperature_c: "", spo2_percent: "", weight_kg: "", height_cm: "", glucose_mg_dl: "", notes: "", triage_priority: "normal", chief_complaint: "" });
    } catch (err: any) { notify("error", err?.message ?? "Could not save vitals."); }
    finally { setSaving(false); }
  }

  const title = section === "triage" ? "Triage Queue" : section === "vitals" ? "Record Vitals" : "Nurse Dashboard";
  const subtitle = section === "triage" ? "Review waiting walk-ins and select a patient for triage." : section === "vitals" ? "Capture vitals and hand off patient to doctor." : "Triage overview, vitals capture, and doctor handoff.";

  return <div className="admin-workspace">
    <div className="admin-page-header">
      <div>
        <p className="admin-eyebrow">Nurse</p>
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>
      <div className="admin-header-actions">
        <Link to="/nurse/triage" className="admin-outline-button"><Activity size={16} /> Triage Queue</Link>
        <Link to="/nurse/vitals" className="admin-primary-button"><HeartPulse size={16} /> Record Vitals</Link>
      </div>
    </div>

    {error && <ErrorState message={error} onRetry={() => void load()} />}
    {loading ? <Skeleton lines={6} /> : <>
      <div className="admin-metrics">
        <MetricCard label="Queue total" value={stats.total} detail="Walk-ins/checked-in today" tone="admin-metric__icon--blue" icon={<Users size={19} />} />
        <MetricCard label="Waiting triage" value={stats.waiting} detail="Need nurse attention" tone="admin-metric__icon--amber" icon={<Clock3 size={19} />} />
        <MetricCard label="Checked in" value={stats.ready} detail="Ready for vitals/handoff" tone="admin-metric__icon--teal" icon={<CheckCircle2 size={19} />} />
        <MetricCard label="Triage mode" value={section === "vitals" ? "Vitals" : "Queue"} detail="Nurse workflow" tone="admin-metric__icon--violet" icon={<Stethoscope size={19} />} />
      </div>

      <div className="admin-dashboard-grid">
        {(section === "dashboard" || section === "triage") && <Card className="admin-chart-card">
          <div className="admin-card-heading"><div><h2>Triage queue</h2><p>Select a patient to record vitals.</p></div><Activity size={19} /></div>
          {queue.length === 0 ? <EmptyState title="No patients in queue" description="Walk-in/checked-in patients will appear here." /> : (
            <div style={{ display: "grid", gap: 8 }}>
              {queue.map((item) => (
                <button key={item.id} type="button" onClick={() => setSelected(item)} style={{ textAlign: "left", padding: 12, border: selected?.id === item.id ? "2px solid #2563eb" : "1px solid #e5e7eb", borderRadius: 10, background: "#fff" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                    <b>#{item.queue_number ?? "-"} {item.patient ? `${item.patient.first_name} ${item.patient.last_name}` : "Patient"}</b>
                    <span className={`admin-status ${item.status === "completed" ? "admin-status--good" : "admin-status--pending"}`}>{item.status}</span>
                  </div>
                  <div style={{ fontSize: 12, opacity: .75, marginTop: 4 }}>Doctor: {item.doctor?.user ? `Dr. ${item.doctor.user.first_name} ${item.doctor.user.last_name}` : "-"}</div>
                  <div style={{ fontSize: 12, opacity: .75 }}>Time: {item.start_time}-{item.end_time}</div>
                </button>
              ))}
            </div>
          )}
        </Card>}

        {(section === "dashboard" || section === "vitals") && <Card className="admin-chart-card">
          <div className="admin-card-heading"><div><h2>Record vitals</h2><p>Capture triage details and hand off to doctor.</p></div><HeartPulse size={19} /></div>
          <p style={{ marginBottom: 10, fontSize: 13, opacity: .8 }}>Selected patient: <b>{selected?.patient ? `${selected.patient.first_name} ${selected.patient.last_name}` : "Select a patient from queue"}</b></p>
          <form onSubmit={submitVitals}>
            <div className="admin-form-grid">
              <TextField id="cc" label="Chief complaint" value={form.chief_complaint} onChange={(e) => setForm({ ...form, chief_complaint: e.target.value })} />
              <label className="admin-field"><span>Triage priority</span>
                <select value={form.triage_priority} onChange={(e) => setForm({ ...form, triage_priority: e.target.value })}>
                  <option value="normal">Normal</option><option value="urgent">Urgent</option><option value="emergency">Emergency</option>
                </select>
              </label>
              <TextField id="sbp" label="Systolic BP" value={form.systolic_bp} onChange={(e) => setForm({ ...form, systolic_bp: e.target.value })} />
              <TextField id="dbp" label="Diastolic BP" value={form.diastolic_bp} onChange={(e) => setForm({ ...form, diastolic_bp: e.target.value })} />
              <TextField id="pulse" label="Pulse (bpm)" value={form.pulse_bpm} onChange={(e) => setForm({ ...form, pulse_bpm: e.target.value })} />
              <TextField id="temp" label="Temperature (°C)" value={form.temperature_c} onChange={(e) => setForm({ ...form, temperature_c: e.target.value })} />
              <TextField id="spo2" label="SpO2 (%)" value={form.spo2_percent} onChange={(e) => setForm({ ...form, spo2_percent: e.target.value })} />
              <TextField id="wt" label="Weight (kg)" value={form.weight_kg} onChange={(e) => setForm({ ...form, weight_kg: e.target.value })} />
              <TextField id="ht" label="Height (cm)" value={form.height_cm} onChange={(e) => setForm({ ...form, height_cm: e.target.value })} />
              <TextField id="glu" label="Glucose (mg/dL)" value={form.glucose_mg_dl} onChange={(e) => setForm({ ...form, glucose_mg_dl: e.target.value })} />
              <TextField id="vnotes" label="Nurse notes" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </div>
            <div style={{ marginTop: 12 }}><button className="admin-primary-button" type="submit" disabled={saving || !selected}>{saving ? "Saving..." : "Save vitals / handoff to doctor"}</button></div>
          </form>
        </Card>}
      </div>
    </>}
  </div>;
}
