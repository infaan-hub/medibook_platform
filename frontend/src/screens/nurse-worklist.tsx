import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, CheckSquare, Clock3, FlaskConical, Stethoscope } from "lucide-react";
import { useToast } from "../state/app-context";
import { Card, EmptyState, ErrorState, Skeleton } from "../components/ui";
import { collectLabSample, createIpdNurseTask, listIpdAdmissions, listIpdNurseTasks, listTreatmentTasks, updateIpdNurseTask, type IpdAdmission, type IpdNurseTask, type IpdTreatmentTask } from "../api/ipd";
import { listLabOrders, type LabOrder } from "../api/lab-orders";
import { appointmentNatureLabel, isVitalsPanelTest } from "../lib/lab-orders";
import { useRealtimeSync } from "../realtime/socket";

function fmtDateTime(value: string | null | undefined): string { if (!value) return "-"; const d = new Date(value); if (Number.isNaN(d.getTime())) return String(value); return d.toLocaleString(); }

type VitalTask = {
  kind: "vital_order";
  id: number;
  admission_id: number | null;
  patient_id: number;
  patient_name: string;
  appointment_id: number | null;
  appointment_type: string | null;
  context_label: string;
  test_name: string;
  status: string;
  sample_status?: string | null;
  sample_collected_at?: string | null;
  ordered_at?: string | null;
};

function vitalTaskContext(order: LabOrder): { admissionId: number | null; context: string } {
  const admissionId = Number(order.ipd_admission_id || 0) || null;
  if (admissionId) return { admissionId, context: `IPD admission #${admissionId}` };
  if (order.appointment) {
    return {
      admissionId: null,
      context: appointmentNatureLabel(order.appointment_type) ?? "Online appointment",
    };
  }
  return { admissionId: null, context: "Doctor order" };
}

export function NurseTasksScreen() {
  const { notify } = useToast();
  const [tasks, setTasks] = useState<IpdNurseTask[]>([]);
  const [vitalOrders, setVitalOrders] = useState<VitalTask[]>([]);
  const [treatmentTasks, setTreatmentTasks] = useState<IpdTreatmentTask[]>([]);
  const [admissions, setAdmissions] = useState<IpdAdmission[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ admission_id: "", title: "", task_type: "general", due_at: "", notes: "" });
  const [showForm, setShowForm] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [taskRes, admRes, trRes, labRes] = await Promise.all([
        listIpdNurseTasks(),
        listIpdAdmissions({ status: "admitted" }).catch(() => ({ data: [] as any[] })),
        listTreatmentTasks().catch(() => ({ data: [] as any[] })),
        listLabOrders().catch(() => ({ data: [] as any[] })),
      ]);
      setTasks((taskRes.data ?? []) as any);
      setTreatmentTasks(((trRes as any).data ?? []) as any[]);
      const adms = ((admRes as any).data ?? []) as IpdAdmission[];
      setAdmissions(adms);
      const admissionNames = new Map(adms.map((a) => [a.id, a.patient_name]));
      const labRows = ((labRes as any).data ?? []) as LabOrder[];
      const vitalRows: VitalTask[] = labRows
        .filter((l) => isVitalsPanelTest(String(l?.test_name ?? "")))
        .map((l) => {
          const { admissionId, context } = vitalTaskContext(l);
          const patientName =
            l.patient_name ||
            (admissionId ? admissionNames.get(admissionId) : undefined) ||
            (l.patient ? `Patient #${l.patient}` : "Patient");
          return {
            kind: "vital_order" as const,
            id: l.id,
            admission_id: admissionId,
            patient_id: l.patient,
            patient_name: patientName,
            appointment_id: l.appointment ?? null,
            appointment_type: l.appointment_type ?? null,
            context_label: context,
            test_name: l.test_name,
            status: l.status,
            sample_status: l.sample_status ?? null,
            sample_collected_at: l.sample_collected_at ?? null,
            ordered_at: l.ordered_at ?? null,
          };
        });
      setVitalOrders(vitalRows);
      setError(null);
    }
    catch (e:any) { setError(e?.message ?? "Failed to load tasks."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useRealtimeSync({
    refresh: () => { void load(); },
    events: ["platform.data.updated", "appointment.updated"],
  });
  async function markDone(id:number) { try { await updateIpdNurseTask(id, { status: "done" }); notify("success","Task marked done."); await load(); } catch (e:any) { notify("error", e?.message ?? "Could not update task."); } }
  async function markVitalDone(id:number) { try { await collectLabSample(id, "collected"); notify("success","Vital order marked collected."); await load(); } catch (e:any) { notify("error", e?.message ?? "Could not update vital order."); } }
  async function submitTask(e: React.FormEvent) {
    e.preventDefault();
    if (!form.title.trim()) { notify("error", "Task title is required."); return; }
    setSaving(true);
    try {
      await createIpdNurseTask({ admission_id: form.admission_id ? Number(form.admission_id) : undefined, title: form.title.trim(), task_type: form.task_type, due_at: form.due_at || undefined, notes: form.notes || undefined });
      notify("success", "Task created.");
      setForm({ admission_id: "", title: "", task_type: "general", due_at: "", notes: "" });
      setShowForm(false);
      await load();
    } catch (e:any) { notify("error", e?.message ?? "Could not create task."); }
    finally { setSaving(false); }
  }

  const pending = tasks.filter(t => t.status === "pending");
  const since24h = Date.now() - 24 * 60 * 60 * 1000;
  const done = tasks.filter(t => t.status !== "pending" && ((t.completed_at ? new Date(t.completed_at).getTime() : new Date(t.created_at).getTime()) >= since24h));
  const pendingVitals = vitalOrders.filter(v => v.sample_status !== "collected" && v.status !== "resulted" && v.status !== "cancelled");
  const doneVitals = vitalOrders.filter(v => (v.sample_status === "collected" || v.status === "resulted" || v.status === "cancelled") && ((v.sample_collected_at ? new Date(v.sample_collected_at).getTime() : (v.ordered_at ? new Date(v.ordered_at).getTime() : 0)) >= since24h));
  const pendingTreatments = treatmentTasks.filter(t => !t.completed);
  const doneTreatments = treatmentTasks.filter(t => t.completed && ((t.created_at ? new Date(t.created_at).getTime() : 0) >= since24h));

  return <div className="admin-workspace">
    <div className="admin-page-header"><div><p className="admin-eyebrow">Nurse</p><h1>Nurse Tasks / Worklist</h1><p>Track pending nursing tasks and vital orders.</p></div><div className="admin-header-actions"><Link className="admin-outline-button" to="/nurse/dashboard"><ArrowLeft size={16} /> Back to dashboard</Link></div></div>
    {error && <ErrorState message={error} onRetry={() => void load()} />}
    {loading ? <Skeleton lines={6} /> : <>
      <Card className="admin-chart-card" style={{ marginBottom: 16 }}>
        <div className="admin-card-heading"><div><h2>Nursing workspace</h2><p>Open nursing notes or add a task.</p></div></div>
        <div style={{ display:"flex", gap:10, flexWrap:"wrap" }}>
          <Link to="/nurse/notes" className="admin-outline-button"><Stethoscope size={16} /> Nursing notes / progress notes</Link>
          <button type="button" className="admin-primary-button" onClick={() => setShowForm((v)=>!v)}><CheckSquare size={16} /> {showForm ? "Close task form" : "Add task"}</button>
        </div>
        {showForm && <form onSubmit={submitTask} style={{ marginTop: 16 }}>
          <div className="admin-form-grid">
            <label className="admin-field"><span>Admitted patient (optional)</span>
              <select value={form.admission_id} onChange={(e)=>setForm({...form, admission_id:e.target.value})}>
                <option value="">General task</option>
                {admissions.map((a)=><option key={a.id} value={a.id}>{a.patient_name} ({a.admission_number})</option>)}
              </select>
            </label>
            <label className="admin-field"><span>Task</span><input value={form.title} onChange={(e)=>setForm({...form, title:e.target.value})} placeholder="Task title" /></label>
            <label className="admin-field"><span>Type</span><select value={form.task_type} onChange={(e)=>setForm({...form, task_type:e.target.value})}><option value="general">General</option><option value="vitals">Vitals</option><option value="medication">Medication</option><option value="lab">Lab/sample</option><option value="handover">Handover</option></select></label>
            <label className="admin-field"><span>Due at</span><input type="datetime-local" value={form.due_at} onChange={(e)=>setForm({...form, due_at:e.target.value})} /></label>
            <label className="admin-field" style={{ gridColumn:"1 / -1" }}><span>Notes</span><input value={form.notes} onChange={(e)=>setForm({...form, notes:e.target.value})} placeholder="Optional notes" /></label>
          </div>
          <div style={{ marginTop: 12 }}><button className="admin-primary-button" type="submit" disabled={saving}>{saving ? "Saving..." : "Save task"}</button></div>
        </form>}
      </Card>

      <Card className="admin-table-card">
        <div className="admin-card-heading"><div><h2>Pending tasks</h2><p>Tasks that need action.</p></div><span className="admin-chart-caption"><Clock3 size={15} /> {pending.length + pendingVitals.length + pendingTreatments.length} pending</span></div>
        {(pending.length===0 && pendingVitals.length===0 && pendingTreatments.length===0) ? <EmptyState title="No pending tasks" description="Pending nursing tasks, vital orders, and treatment assessments will appear here." /> : <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Task</th><th>Type</th><th>Patient / Admission</th><th>Due / Ordered</th><th>Action</th></tr></thead><tbody>
          {pending.map(t => (<tr key={`task-${t.id}`}><td>{t.title}</td><td>{t.task_type}</td><td>{t.admission_id ? <Link to={`/nurse/ipd/${t.admission_id}`}>Admission #{t.admission_id}</Link> : "-"}</td><td>{fmtDateTime(t.due_at||null)}</td><td><button className="admin-primary-button" type="button" onClick={()=>void markDone(t.id)}>Mark done</button></td></tr>))}
          {pendingVitals.map(v => (<tr key={`vital-${v.id}`}><td>{v.test_name}</td><td><span style={{display:"inline-flex",alignItems:"center",gap:6}}><FlaskConical size={14}/> Vital order</span></td><td>{v.admission_id ? <Link to={`/nurse/ipd/${v.admission_id}`}>{v.patient_name}</Link> : <span>{v.patient_name}</span>}<div className="admin-chart-caption" style={{marginTop:2}}>{v.context_label}</div></td><td>{fmtDateTime(v.ordered_at||null)}</td><td><Link className="admin-primary-button" to={`/nursing/vital-task/${v.id}${v.admission_id ? `?admission=${v.admission_id}` : ""}`}>Open</Link></td></tr>))}
          {pendingTreatments.map(t => (<tr key={`treat-${t.id}`}><td>Treatment #{t.id} - {t.diagnosis || "Assessment required"}</td><td>Treatment assessment</td><td><Link to={`/nurse/ipd/${t.admission_id}`}>{t.patient_name}</Link></td><td>{fmtDateTime(t.created_at)}</td><td><Link className="admin-primary-button" to={`/nurse/treatment-tasks/${t.id}?admission=${t.admission_id}`}>Open</Link></td></tr>))}
        </tbody></table></div>}
      </Card>
      <Card className="admin-table-card" style={{marginTop:16}}>
        <div className="admin-card-heading"><div><h2>Completed / other</h2><p>Completed tasks and collected vital orders (last 24 hours).</p></div><span className="admin-chart-caption"><CheckSquare size={15} /> {done.length + doneVitals.length + doneTreatments.length}</span></div>
        {(done.length===0 && doneVitals.length===0 && doneTreatments.length===0) ? <EmptyState title="No completed tasks" description="Completed tasks from the last 24 hours will show here." /> : <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Task</th><th>Type</th><th>Status</th><th>Completed / Ordered</th></tr></thead><tbody>
          {done.slice(0,50).map(t => (<tr key={`task-${t.id}`}><td>{t.title}</td><td>{t.task_type}</td><td>{t.status}</td><td>{fmtDateTime(t.completed_at||null)}</td></tr>))}
          {doneVitals.slice(0,50).map(v => (<tr key={`vital-${v.id}`}><td>{v.test_name}</td><td>Vital order</td><td>{v.sample_status === "collected" ? "Collected" : v.status}</td><td>{fmtDateTime(v.sample_collected_at || v.ordered_at || null)}</td></tr>))}
          {doneTreatments.slice(0,50).map(t => (<tr key={`treat-${t.id}`}><td>Treatment #{t.id} - {t.diagnosis || "Assessment"}</td><td>Treatment assessment</td><td>Completed</td><td>{fmtDateTime(t.created_at)}</td></tr>))}
        </tbody></table></div>}
      </Card>
    </>}
  </div>;
}
