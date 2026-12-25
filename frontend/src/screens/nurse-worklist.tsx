import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { BedDouble, CheckSquare, Clock3 } from "lucide-react";
import { useToast } from "../state/app-context";
import { Card, EmptyState, ErrorState, Skeleton } from "../components/ui";
import { listIpdAdmissions, listIpdNurseTasks, updateIpdNurseTask, type IpdAdmission, type IpdNurseTask } from "../api/ipd";

function fmtDateTime(value: string | null | undefined): string { if (!value) return "-"; const d = new Date(value); if (Number.isNaN(d.getTime())) return String(value); return d.toLocaleString(); }

export function NurseTasksScreen() {
  const { notify } = useToast();
  const [tasks, setTasks] = useState<IpdNurseTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setLoading(true);
    try { const res = await listIpdNurseTasks(); setTasks((res.data ?? []) as any); setError(null); }
    catch (e:any) { setError(e?.message ?? "Failed to load tasks."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  async function markDone(id:number) { try { await updateIpdNurseTask(id, { status: "done" }); notify("success","Task marked done."); await load(); } catch (e:any) { notify("error", e?.message ?? "Could not update task."); } }
  const pending = tasks.filter(t => t.status === "pending");
  const done = tasks.filter(t => t.status !== "pending");
  return <div className="admin-workspace">
    <div className="admin-page-header"><div><p className="admin-eyebrow">Nurse</p><h1>Nurse Tasks / Worklist</h1><p>Track pending nursing tasks and follow-ups.</p></div></div>
    {error && <ErrorState message={error} onRetry={() => void load()} />}
    {loading ? <Skeleton lines={6} /> : <>
      <Card className="admin-table-card">
        <div className="admin-card-heading"><div><h2>Pending tasks</h2><p>Tasks that need action.</p></div><span className="admin-chart-caption"><Clock3 size={15} /> {pending.length} pending</span></div>
        {pending.length===0 ? <EmptyState title="No pending tasks" description="Pending nursing tasks will appear here." /> : <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Task</th><th>Type</th><th>Admission</th><th>Due</th><th>Action</th></tr></thead><tbody>{pending.map(t => (<tr key={t.id}><td>{t.title}</td><td>{t.task_type}</td><td>{t.admission_id ? <Link to={`/nurse/ipd/${t.admission_id}`}>Admission #{t.admission_id}</Link> : "-"}</td><td>{fmtDateTime(t.due_at||null)}</td><td><button className="admin-primary-button" type="button" onClick={()=>void markDone(t.id)}>Mark done</button></td></tr>))}</tbody></table></div>}
      </Card>
      <Card className="admin-table-card" style={{marginTop:16}}>
        <div className="admin-card-heading"><div><h2>Completed / other</h2><p>Recently completed tasks.</p></div><span className="admin-chart-caption"><CheckSquare size={15} /> {done.length}</span></div>
        {done.length===0 ? <EmptyState title="No completed tasks" description="Completed tasks will show here." /> : <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Task</th><th>Type</th><th>Status</th><th>Completed</th></tr></thead><tbody>{done.slice(0,50).map(t => (<tr key={t.id}><td>{t.title}</td><td>{t.task_type}</td><td>{t.status}</td><td>{fmtDateTime(t.completed_at||null)}</td></tr>))}</tbody></table></div>}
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
