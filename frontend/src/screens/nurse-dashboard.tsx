import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Activity, CheckCircle2, Clock3, HeartPulse, Stethoscope, Users } from "lucide-react";
import { getWalkInQueue, type WalkInQueueItem } from "../api/reception";
import { createVital } from "../api/vitals";
import { listLabOrders, type LabOrder } from "../api/lab-orders";
import { collectLabSample } from "../api/ipd";
import { Card, EmptyState, ErrorState, Skeleton, TextField } from "../components/ui";
import { useToast } from "../state/app-context";
import { useRealtimeSync } from "../realtime/socket";

function DonutChart({ parts }: { parts: { label: string; value: number; color: string }[] }) {
  const total = parts.reduce((s, p) => s + p.value, 0) || 1;
  const radius = 54;
  const circ = 2 * Math.PI * radius;
  let offset = 0;
  return (
    <div style={{ display: "flex", gap: 20, alignItems: "center", flexWrap: "wrap" }}>
      <svg width="140" height="140" viewBox="0 0 140 140" aria-label="Queue composition chart">
        <circle cx="70" cy="70" r={radius} fill="none" stroke="#e5e7eb" strokeWidth="16" />
        {parts.map((p) => {
          const dash = (p.value / total) * circ;
          const seg = <circle key={p.label} cx="70" cy="70" r={radius} fill="none" stroke={p.color} strokeWidth="16" strokeDasharray={`${dash} ${circ - dash}`} strokeDashoffset={-offset} transform="rotate(-90 70 70)" />;
          offset += dash;
          return seg;
        })}
        <text x="70" y="66" textAnchor="middle" fontSize="20" fontWeight="700" fill="#0f172a">{parts.reduce((s,p)=>s+p.value,0)}</text>
        <text x="70" y="84" textAnchor="middle" fontSize="10" fill="#64748b">Total</text>
      </svg>
      <div style={{ display: "grid", gap: 8, minWidth: 160 }}>
        {parts.map((p) => (
          <div key={p.label} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
            <span style={{ width: 10, height: 10, borderRadius: 999, background: p.color, display: "inline-block" }} />
            <span style={{ flex: 1, color: "#475569" }}>{p.label}</span>
            <b style={{ color: "#0f172a" }}>{p.value}</b>
          </div>
        ))}
      </div>
    </div>
  );
}

function BarChart({ items }: { items: { label: string; value: number; color: string }[] }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <div style={{ display: "grid", gap: 12 }}>
      {items.map((item) => (
        <div key={item.label}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, marginBottom: 6 }}>
            <span style={{ color: "#475569" }}>{item.label}</span>
            <b style={{ color: "#0f172a" }}>{item.value}</b>
          </div>
          <div style={{ height: 12, background: "#e5e7eb", borderRadius: 999, overflow: "hidden" }}>
            <div style={{ width: `${(item.value / max) * 100}%`, height: "100%", background: item.color, borderRadius: 999, transition: "width .3s ease" }} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function NurseDashboardScreen({ section = "dashboard" }: { section?: "dashboard" | "triage" | "vitals" }) {
  const { notify } = useToast();
  const [queue, setQueue] = useState<WalkInQueueItem[]>([]);
  const [vitalOrders, setVitalOrders] = useState<(LabOrder & { patient_name?: string; admission_id?: number | null })[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<WalkInQueueItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    systolic_bp: "", diastolic_bp: "", pulse_bpm: "", temperature_c: "", spo2_percent: "", weight_kg: "", height_cm: "", glucose_mg_dl: "", notes: "", triage_priority: "normal", chief_complaint: ""
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getWalkInQueue();
      const q = (res.data ?? []) as any[];
      setQueue(q);
      const patientIds = Array.from(new Set(q.map((x:any) => x?.patient?.id).filter(Boolean)));
      const orders = await Promise.all(patientIds.map(async (pid:number) => {
        const r = await listLabOrders(pid).catch(() => ({ data: [] as any[] }));
        return (((r as any).data ?? []) as any[]).filter((l) => ["Systolic (mmHg)","Diastolic (mmHg)","Pulse (bpm)","Temperature (?C)","SpO2 (%)","Glucose (mg/dL)","Weight (kg)","Height (cm)","Systolic","Diastolic","Pulse","Temperature","SpO2","Glucose","Weight","Height"].includes(String(l.test_name)));
      }));
      setVitalOrders(orders.flat() as any);
      setError(null);
    }
    catch (e: any) { setError(e?.message ?? "Failed to load queue."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useRealtimeSync({ refresh: () => { void load(); }, events: ["appointment.created", "appointment.updated"] });

  const stats = useMemo(() => {
    const waiting = queue.filter((x) => ["pending","confirmed","checked_in"].includes(x.status)).length;
    const ready = queue.filter((x) => x.status === "checked_in").length;
    const completed = queue.filter((x) => x.status === "completed").length;
    const pending = queue.filter((x) => x.status === "pending" || x.status === "confirmed").length;
    return { total: queue.length, waiting, ready, completed, pending };
  }, [queue]);

  function num(v: string) { return v === "" ? undefined : Number(v); }

  async function markVitalOrderDone(id: number) {
    try { await collectLabSample(id, "collected"); notify("success", "Vital order marked collected."); await load(); }
    catch (e:any) { notify("error", e?.message ?? "Could not update vital order."); }
  }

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

      </div>
    </div>

    {error && <ErrorState message={error} onRetry={() => void load()} />}
    {loading ? <Skeleton lines={6} /> : <>

      {section === "dashboard" && <div className="admin-dashboard-grid">
        <Card className="admin-chart-card">
          <div className="admin-card-heading"><div><h2>Queue composition</h2><p>Current patient flow status.</p></div><Activity size={19} /></div>
          <DonutChart parts={[
            { label: "Waiting / pending", value: stats.pending, color: "#f59e0b" },
            { label: "Checked in", value: stats.ready, color: "#14b8a6" },
            { label: "Completed", value: stats.completed, color: "#3b82f6" },
          ]} />
        </Card>
        <Card className="admin-chart-card">
          <div className="admin-card-heading"><div><h2>Triage workload</h2><p>Patients by nurse action state.</p></div><Stethoscope size={19} /></div>
          <BarChart items={[
            { label: "Queue total", value: stats.total, color: "#3b82f6" },
            { label: "Waiting triage", value: stats.waiting, color: "#f59e0b" },
            { label: "Checked in", value: stats.ready, color: "#14b8a6" },
            { label: "Completed", value: stats.completed, color: "#8b5cf6" },
          ]} />
        </Card>
      </div>}

      <div className="admin-dashboard-grid">
        {(section === "dashboard" || section === "triage") && <Card className="admin-chart-card">
          <div className="admin-card-heading"><div><h2>Triage queue</h2><p>Walk-in patients (not admitted). Select a patient to record vitals.</p></div><Activity size={19} /></div>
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

        {(section === "triage") && <Card className="admin-chart-card">
          <div className="admin-card-heading"><div><h2>Doctor-ordered vital orders</h2><p>Vital lab orders for walk-in/queue patients. Record vitals and mark collected.</p></div><HeartPulse size={19} /></div>
          {vitalOrders.length === 0 ? <EmptyState title="No vital orders" description="Doctor-ordered vital lab orders for walk-in patients will appear here." /> : (
            <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Test</th><th>Patient</th><th>Status</th><th>Action</th></tr></thead><tbody>
              {vitalOrders.map((l:any) => (
                <tr key={l.id}>
                  <td>{l.test_name}</td>
                  <td>{l.patient_name || ("Patient #" + l.patient)}</td>
                  <td>{(l.sample_status === "collected" || l.status === "resulted") ? "Completed" : "Pending"}</td>
                  <td>{(l.sample_status !== "collected" && l.status !== "resulted" && l.status !== "cancelled") ? <button className="admin-primary-button" type="button" onClick={() => void markVitalOrderDone(l.id)}>Mark collected</button> : <span className="admin-status-pill is-confirmed">Done</span>}</td>
                </tr>
              ))}
            </tbody></table></div>
          )}
        </Card>}

                {(section === "triage" || section === "vitals") && <Card className="admin-chart-card">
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
