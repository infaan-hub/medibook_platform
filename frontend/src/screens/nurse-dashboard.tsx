import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Activity, Stethoscope } from "lucide-react";
import { getWalkInQueue, type WalkInQueueItem } from "../api/reception";
import { createVital } from "../api/vitals";
import { Button, Card, EmptyState, ErrorState, Skeleton, TextField } from "../components/ui";
import { useToast } from "../state/app-context";
import { useRealtimeSync } from "../realtime/socket";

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

  return <div className="page coordinator-doctors">
    <div className="page__header"><div><h1 className="page__title">Nurse / Triage</h1><p className="page__subtitle">Triage queue, record vitals, and hand off to doctor.</p></div></div>
    <div style={{display:"grid", gap:16, gridTemplateColumns:"repeat(auto-fit,minmax(320px,1fr))"}}>
      {(section === "dashboard" || section === "triage") && <Card style={{padding:16}}>
        <h2><Activity size={18}/> Triage queue</h2>
        {error && <ErrorState message={error} onRetry={()=>void load()} />}
        {loading ? <Skeleton lines={4} /> : queue.length===0 ? <EmptyState title="No patients in queue" description="Walk-in/checked-in patients will appear here." /> : (
          <div style={{display:"grid", gap:8, marginTop:10}}>
            {queue.map((item)=> (
              <button key={item.id} type="button" onClick={()=>setSelected(item)} style={{textAlign:"left", padding:10, border:selected?.id===item.id?"2px solid #2563eb":"1px solid #ddd", borderRadius:8, background:"#fff"}}>
                <b>#{item.queue_number} {item.patient ? `${item.patient.first_name} ${item.patient.last_name}` : "Patient"}</b>
                <div style={{fontSize:12,opacity:.75}}>Doctor: {item.doctor?.user ? `Dr. ${item.doctor.user.first_name} ${item.doctor.user.last_name}` : "-"}</div>
                <div style={{fontSize:12,opacity:.75}}>Time: {item.start_time}-{item.end_time} • {item.status}</div>
              </button>
            ))}
          </div>
        )}
      </Card>}

      {(section === "dashboard" || section === "vitals") && <Card style={{padding:16}}>
        <h2><Stethoscope size={18}/> Record vitals</h2>
        <p style={{opacity:.75, marginBottom:8}}>{selected?.patient ? `Patient: ${selected.patient.first_name} ${selected.patient.last_name}` : "Select a patient from queue."}</p>
        <form onSubmit={submitVitals}>
          <div className="admin-form-grid">
            <TextField id="cc" label="Chief complaint" value={form.chief_complaint} onChange={(e)=>setForm({...form, chief_complaint:e.target.value})} />
            <label className="admin-field"><span>Triage priority</span>
              <select value={form.triage_priority} onChange={(e)=>setForm({...form, triage_priority:e.target.value})}>
                <option value="normal">Normal</option><option value="urgent">Urgent</option><option value="emergency">Emergency</option>
              </select>
            </label>
            <TextField id="sbp" label="Systolic BP" value={form.systolic_bp} onChange={(e)=>setForm({...form, systolic_bp:e.target.value})} />
            <TextField id="dbp" label="Diastolic BP" value={form.diastolic_bp} onChange={(e)=>setForm({...form, diastolic_bp:e.target.value})} />
            <TextField id="pulse" label="Pulse (bpm)" value={form.pulse_bpm} onChange={(e)=>setForm({...form, pulse_bpm:e.target.value})} />
            <TextField id="temp" label="Temperature (°C)" value={form.temperature_c} onChange={(e)=>setForm({...form, temperature_c:e.target.value})} />
            <TextField id="spo2" label="SpO2 (%)" value={form.spo2_percent} onChange={(e)=>setForm({...form, spo2_percent:e.target.value})} />
            <TextField id="wt" label="Weight (kg)" value={form.weight_kg} onChange={(e)=>setForm({...form, weight_kg:e.target.value})} />
            <TextField id="ht" label="Height (cm)" value={form.height_cm} onChange={(e)=>setForm({...form, height_cm:e.target.value})} />
            <TextField id="glu" label="Glucose (mg/dL)" value={form.glucose_mg_dl} onChange={(e)=>setForm({...form, glucose_mg_dl:e.target.value})} />
            <TextField id="vnotes" label="Nurse notes" value={form.notes} onChange={(e)=>setForm({...form, notes:e.target.value})} />
          </div>
          <div style={{marginTop:12}}><Button type="submit" disabled={saving || !selected}>{saving?"Saving...":"Save vitals / handoff to doctor"}</Button></div>
        </form>
      </Card>}
    </div>
  </div>;
}
