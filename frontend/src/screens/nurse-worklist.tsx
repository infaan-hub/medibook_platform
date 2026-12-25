import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { BedDouble, CheckSquare, Clock3, FlaskConical } from "lucide-react";
import { useToast } from "../state/app-context";
import { Card, EmptyState, ErrorState, Skeleton } from "../components/ui";
import { collectLabSample, listIpdAdmissions, listIpdNurseTasks, listTreatmentTasks, updateIpdNurseTask, type IpdAdmission, type IpdNurseTask, type IpdTreatmentTask } from "../api/ipd";
import { listLabOrders, type LabOrder } from "../api/lab-orders";

function fmtDateTime(value: string | null | undefined): string { if (!value) return "-"; const d = new Date(value); if (Number.isNaN(d.getTime())) return String(value); return d.toLocaleString(); }
const VITAL_TEST_NAMES = new Set(["Systolic (mmHg)","Diastolic (mmHg)","Pulse (bpm)","Temperature (?C)","SpO2 (%)","Glucose (mg/dL)","Weight (kg)","Height (cm)","Systolic","Diastolic","Pulse","Temperature","SpO2","Glucose","Weight","Height"]);

type VitalTask = { kind: "vital_order"; id: number; admission_id: number; patient_name: string; test_name: string; status: string; sample_status?: string | null; ordered_at?: string | null };

export function NurseTasksScreen() {
  const { notify } = useToast();
  const [tasks, setTasks] = useState<IpdNurseTask[]>([]);
  const [vitalOrders, setVitalOrders] = useState<VitalTask[]>([]);
  const [treatmentTasks, setTreatmentTasks] = useState<IpdTreatmentTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [taskRes, admRes, trRes] = await Promise.all([
        listIpdNurseTasks(),
        listIpdAdmissions({ status: "admitted" }).catch(() => ({ data: [] as any[] })),
        listTreatmentTasks().catch(() => ({ data: [] as any[] })),
      ]);
      setTasks((taskRes.data ?? []) as any);
      setTreatmentTasks(((trRes as any).data ?? []) as any[]);
      const admissions = ((admRes as any).data ?? []) as IpdAdmission[];
      const labResults = await Promise.all(admissions.map(async (a) => {
        const r = await listLabOrders(a.patient_id, a.id).catch(() => ({ data: [] as any[] }));
        const rows = ((r as any).data ?? []) as LabOrder[];
        return rows.filter((l: any) => VITAL_TEST_NAMES.has(String(l.test_name))).map((l: any) => ({
          kind: "vital_order" as const, id: l.id, admission_id: a.id, patient_name: a.patient_name, test_name: l.test_name,
          status: l.status, sample_status: l.sample_status ?? null, ordered_at: l.ordered_at ?? null,
        }));
      }));
      setVitalOrders(labResults.flat());
      setError(null);
    }
    catch (e:any) { setError(e?.message ?? "Failed to load tasks."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  async function markDone(id:number) { try { await updateIpdNurseTask(id, { status: "done" }); notify("success","Task marked done."); await load(); } catch (e:any) { notify("error", e?.message ?? "Could not update task."); } }
  async function markVitalDone(id:number) { try { await collectLabSample(id, "collected"); notify("success","Vital order marked collected."); await load(); } catch (e:any) { notify("error", e?.message ?? "Could not update vital order."); } }

  const pending = tasks.filter(t => t.status === "pending");
  const done = tasks.filter(t => t.status !== "pending");
  const pendingVitals = vitalOrders.filter(v => v.sample_status !== "collected" && v.status !== "resulted" && v.status !== "cancelled");
  const doneVitals = vitalOrders.filter(v => v.sample_status === "collected" || v.status === "resulted" || v.status === "cancelled");
  const pendingTreatments = treatmentTasks.filter(t => !t.completed);
  const doneTreatments = treatmentTasks.filter(t => t.completed);

  return <div className="admin-workspace">
    <div className="admin-page-header"><div><p className="admin-eyebrow">Nurse</p><h1>Nurse Tasks / Worklist</h1><p>Track pending nursing tasks and vital orders.</p></div></div>
    {error && <ErrorState message={error} onRetry={() => void load()} />}
    {loading ? <Skeleton lines={6} /> : <>
      <Card className="admin-table-card">
        <div className="admin-card-heading"><div><h2>Pending tasks</h2><p>Tasks that need action.</p></div><span className="admin-chart-caption"><Clock3 size={15} /> {pending.length + pendingVitals.length + pendingTreatments.length} pending</span></div>
        {(pending.length===0 && pendingVitals.length===0 && pendingTreatments.length===0) ? <EmptyState title="No pending tasks" description="Pending nursing tasks, vital orders, and treatment assessments will appear here." /> : <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Task</th><th>Type</th><th>Patient / Admission</th><th>Due / Ordered</th><th>Action</th></tr></thead><tbody>
          {pending.map(t => (<tr key={`task-${t.id}`}><td>{t.title}</td><td>{t.task_type}</td><td>{t.admission_id ? <Link to={`/nurse/ipd/${t.admission_id}`}>Admission #{t.admission_id}</Link> : "-"}</td><td>{fmtDateTime(t.due_at||null)}</td><td><button className="admin-primary-button" type="button" onClick={()=>void markDone(t.id)}>Mark done</button></td></tr>))}
          {pendingVitals.map(v => (<tr key={`vital-${v.id}`}><td>{v.test_name}</td><td><span style={{display:"inline-flex",alignItems:"center",gap:6}}><FlaskConical size={14}/> Vital order</span></td><td><Link to={`/nurse/ipd/${v.admission_id}`}>{v.patient_name}</Link></td><td>{fmtDateTime(v.ordered_at||null)}</td><td><button className="admin-primary-button" type="button" onClick={()=>void markVitalDone(v.id)}>Mark collected</button></td></tr>))}
          {pendingTreatments.map(t => (<tr key={`treat-${t.id}`}><td>Treatment #{t.id} - {t.diagnosis || "Assessment required"}</td><td>Treatment assessment</td><td><Link to={`/nurse/ipd/${t.admission_id}`}>{t.patient_name}</Link></td><td>{fmtDateTime(t.created_at)}</td><td><Link className="admin-primary-button" to={`/nurse/treatment-tasks/${t.id}?admission=${t.admission_id}`}>Open</Link></td></tr>))}
        </tbody></table></div>}
      </Card>
      <Card className="admin-table-card" style={{marginTop:16}}>
        <div className="admin-card-heading"><div><h2>Completed / other</h2><p>Completed tasks and collected vital orders.</p></div><span className="admin-chart-caption"><CheckSquare size={15} /> {done.length + doneVitals.length + doneTreatments.length}</span></div>
        {(done.length===0 && doneVitals.length===0 && doneTreatments.length===0) ? <EmptyState title="No completed tasks" description="Completed tasks will show here." /> : <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Task</th><th>Type</th><th>Status</th><th>Completed / Ordered</th></tr></thead><tbody>
          {done.slice(0,50).map(t => (<tr key={`task-${t.id}`}><td>{t.title}</td><td>{t.task_type}</td><td>{t.status}</td><td>{fmtDateTime(t.completed_at||null)}</td></tr>))}
          {doneVitals.slice(0,50).map(v => (<tr key={`vital-${v.id}`}><td>{v.test_name}</td><td>Vital order</td><td>{v.sample_status === "collected" ? "Collected" : v.status}</td><td>{fmtDateTime(v.ordered_at||null)}</td></tr>))}
          {doneTreatments.slice(0,50).map(t => (<tr key={`treat-${t.id}`}><td>Treatment #{t.id} - {t.diagnosis || "Assessment"}</td><td>Treatment assessment</td><td>Completed</td><td>{fmtDateTime(t.created_at)}</td></tr>))}
        </tbody></table></div>}
      </Card>
    </>}
  </div>;
}

export function NurseBedBoardScreen() {
  const [rows, setRows] = useState<IpdAdmission[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setLoading(true);
    try { const res = await listIpdAdmissions({ status: "admitted" }); setRows((res.data ?? []) as any); setError(null); }
    catch (e:any) { setError(e?.message ?? "Failed to load bed board."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const grouped = useMemo(() => {
    const map = new Map<string, IpdAdmission[]>();
    for (const r of rows) {
      const key = (r.room || "Unassigned room").trim() || "Unassigned room";
      const arr = map.get(key) ?? [];
      arr.push(r);
      map.set(key, arr);
    }
    return Array.from(map.entries()).sort((a,b)=>a[0].localeCompare(b[0]));
  }, [rows]);

  return <div className="admin-workspace">
    <div className="admin-page-header"><div><p className="admin-eyebrow">Nurse</p><h1>Bed / Ward Board</h1><p>Admitted patients by room and bed assignment.</p></div></div>
    {error && <ErrorState message={error} onRetry={() => void load()} />}
    {loading ? <Skeleton lines={6} /> : rows.length === 0 ? <EmptyState title="No admitted patients" description="Admitted inpatients will appear here." /> : (
      <div style={{ display:"grid", gap:16 }}>
        {grouped.map(([room, items]) => (
          <Card key={room} className="admin-table-card">
            <div className="admin-card-heading"><div><h2>{room}</h2><p>Room occupancy</p></div><span className="admin-chart-caption"><BedDouble size={15} /> {items.length} patient(s)</span></div>
            <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Bed</th><th>Patient</th><th>MRN</th><th>Admission</th><th>Doctor</th><th>Action</th></tr></thead><tbody>
              {items.map((r) => (<tr key={r.id}><td>{r.bed || "-"}</td><td>{r.patient_name}</td><td>{r.patient_mrn}</td><td>{r.admission_number}</td><td>{r.referring_doctor_name || "-"}</td><td><Link className="admin-outline-button" to={`/nurse/ipd/${r.id}`}>Open</Link></td></tr>))}
            </tbody></table></div>
          </Card>
        ))}
      </div>
    )}
  </div>;
}
