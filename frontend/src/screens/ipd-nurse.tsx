import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Activity, ArrowLeft, ClipboardList, FlaskConical, HeartPulse, Pill, Stethoscope, CheckSquare } from "lucide-react";
import { useToast } from "../state/app-context";
import { Card, EmptyState, ErrorState, Skeleton, TextField } from "../components/ui";
import { collectLabSample, createIpdAssessment, createIpdMar, createIpdNurseTask, createIpdNursingNote, getIpdAdmission, listIpdAssessments, listIpdMar, listIpdNurseTasks, listIpdNursingNotes, requestIpdDischarge, updateIpdMar, updateIpdNurseTask, type IpdAdmission, type IpdAssessment, type IpdMarEntry, type IpdNurseTask, type IpdNursingNote } from "../api/ipd";
import { createVital, listVitals, type Vital } from "../api/vitals";
import { listLabOrders, type LabOrder } from "../api/lab-orders";

function fmtDate(value: string | null | undefined): string { if (!value) return "-"; const d = new Date(value); if (Number.isNaN(d.getTime())) return String(value).slice(0, 10); return d.toLocaleDateString(); }
function fmtDateTime(value: string | null | undefined): string { if (!value) return "-"; const d = new Date(value); if (Number.isNaN(d.getTime())) return String(value); return d.toLocaleString(); }
function num(v: string) { return v === "" ? undefined : Number(v); }

export function IpdNursePatientDetailScreen() {
  const { id } = useParams();
  const admissionId = Number(id);
  const { notify } = useToast();
  const [admission, setAdmission] = useState<IpdAdmission | null>(null);
  const [vitals, setVitals] = useState<Vital[]>([]);
  const [labs, setLabs] = useState<LabOrder[]>([]);
  const [notes, setNotes] = useState<IpdNursingNote[]>([]);
  const [mars, setMars] = useState<IpdMarEntry[]>([]);
  const [tasks, setTasks] = useState<IpdNurseTask[]>([]);
  const [assessments, setAssessments] = useState<IpdAssessment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [requestingDischarge, setRequestingDischarge] = useState(false);
  const [savingVital, setSavingVital] = useState(false);
  const [savingNote, setSavingNote] = useState(false);
  const [savingMar, setSavingMar] = useState(false);
  const [savingTask, setSavingTask] = useState(false);
  const [savingAssessment, setSavingAssessment] = useState(false);
  const [vitalForm, setVitalForm] = useState({ systolic_bp: "", diastolic_bp: "", pulse_bpm: "", temperature_c: "", spo2_percent: "", weight_kg: "", height_cm: "", glucose_mg_dl: "", notes: "" });
  const [noteText, setNoteText] = useState(""); const [noteType, setNoteType] = useState("progress");
  const [marForm, setMarForm] = useState({ medication_name:"", dose:"", route:"", frequency:"", scheduled_time:"", notes:"" });
  const [taskForm, setTaskForm] = useState({ title:"", task_type:"general", due_at:"", notes:"" });
  const [assessment, setAssessment] = useState({ chief_complaint:"", allergies:"", pain_score:"", fall_risk:"no", mobility:"independent", notes:"" });

  const load = useCallback(async () => {
    if (!Number.isInteger(admissionId) || admissionId <= 0) { setError("Invalid admission."); setLoading(false); return; }
    setLoading(true);
    try {
      const res = await getIpdAdmission(admissionId);
      const adm = (res.data as any) ?? null;
      setAdmission(adm);
      if (adm?.patient_id) {
        const [vRes, lRes, nRes, mRes, tRes, aRes] = await Promise.all([
          listVitals(adm.patient_id, adm.id).catch(() => ({ data: [] as any[] })),
          listLabOrders(adm.patient_id, adm.id).catch(() => ({ data: [] as any[] })),
          listIpdNursingNotes(adm.id).catch(() => ({ data: [] as any[] })),
          listIpdMar(adm.id).catch(() => ({ data: [] as any[] })),
          listIpdNurseTasks(adm.id).catch(() => ({ data: [] as any[] })),
          listIpdAssessments(adm.id).catch(() => ({ data: [] as any[] })),
        ]);
        setVitals(((vRes as any).data ?? []) as any[]); setLabs(((lRes as any).data ?? []) as any[]); setNotes(((nRes as any).data ?? []) as any[]);
        setMars(((mRes as any).data ?? []) as any[]); setTasks(((tRes as any).data ?? []) as any[]); setAssessments(((aRes as any).data ?? []) as any[]);
      }
      setError(null);
    } catch (e: any) { setError(e?.message ?? "Failed to load inpatient."); }
    finally { setLoading(false); }
  }, [admissionId]);
  useEffect(() => { void load(); }, [load]);

  async function onRequestDischarge() { if (!admission) return; if (!window.confirm("Send a discharge request for this patient?")) return; setRequestingDischarge(true); try { await requestIpdDischarge(admission.id); notify("success", "Discharge request sent to doctor for approval."); await load(); } catch (e: any) { notify("error", e?.message ?? "Could not request discharge."); } finally { setRequestingDischarge(false); } }
  async function submitVital(e: React.FormEvent) { e.preventDefault(); if (!admission) return; setSavingVital(true); try { await createVital({ patient: admission.patient_id, ipd_admission: admission.id, systolic_bp: num(vitalForm.systolic_bp), diastolic_bp: num(vitalForm.diastolic_bp), pulse_bpm: num(vitalForm.pulse_bpm), temperature_c: num(vitalForm.temperature_c), spo2_percent: num(vitalForm.spo2_percent), weight_kg: num(vitalForm.weight_kg), height_cm: num(vitalForm.height_cm), glucose_mg_dl: num(vitalForm.glucose_mg_dl), notes: vitalForm.notes } as any); notify("success","Vitals recorded."); setVitalForm({ systolic_bp:"", diastolic_bp:"", pulse_bpm:"", temperature_c:"", spo2_percent:"", weight_kg:"", height_cm:"", glucose_mg_dl:"", notes:"" }); await load(); } catch (err:any) { notify("error", err?.message ?? "Could not save vitals."); } finally { setSavingVital(false); } }
  async function submitNote(e: React.FormEvent) { e.preventDefault(); if (!admission) return; if (!noteText.trim()) { notify("error", "Note content is required."); return; } setSavingNote(true); try { await createIpdNursingNote({ admission_id: admission.id, note_type: noteType, content: noteText.trim() }); notify("success","Nursing note added."); setNoteText(""); setNoteType("progress"); await load(); } catch (err:any) { notify("error", err?.message ?? "Could not save note."); } finally { setSavingNote(false); } }
  async function submitMar(e: React.FormEvent) { e.preventDefault(); if (!admission) return; if (!marForm.medication_name.trim()) { notify("error","Medication name is required."); return; } setSavingMar(true); try { await createIpdMar({ admission_id: admission.id, ...marForm, scheduled_time: marForm.scheduled_time || undefined }); notify("success","Medication added to MAR."); setMarForm({ medication_name:"", dose:"", route:"", frequency:"", scheduled_time:"", notes:"" }); await load(); } catch (err:any) { notify("error", err?.message ?? "Could not save MAR entry."); } finally { setSavingMar(false); } }
  async function setMarStatus(id:number, status:string) { try { await updateIpdMar(id,{ status }); notify("success","MAR updated."); await load(); } catch (err:any) { notify("error", err?.message ?? "Could not update MAR."); } }
  async function submitTask(e: React.FormEvent) { e.preventDefault(); if (!admission) return; if (!taskForm.title.trim()) { notify("error","Task title is required."); return; } setSavingTask(true); try { await createIpdNurseTask({ admission_id: admission.id, ...taskForm, due_at: taskForm.due_at || undefined }); notify("success","Task created."); setTaskForm({ title:"", task_type:"general", due_at:"", notes:"" }); await load(); } catch (err:any) { notify("error", err?.message ?? "Could not create task."); } finally { setSavingTask(false); } }
  async function markTask(id:number, status:string) { try { await updateIpdNurseTask(id,{ status }); notify("success","Task updated."); await load(); } catch (err:any) { notify("error", err?.message ?? "Could not update task."); } }
  async function submitAssessment(e: React.FormEvent) { e.preventDefault(); if (!admission) return; setSavingAssessment(true); try { await createIpdAssessment({ admission_id: admission.id, template_type: "admission", data: assessment }); notify("success","Assessment saved."); await load(); } catch (err:any) { notify("error", err?.message ?? "Could not save assessment."); } finally { setSavingAssessment(false); } }
  async function markSample(labOrderId:number) { try { await collectLabSample(labOrderId, "collected"); notify("success","Sample marked as collected."); await load(); } catch (err:any) { notify("error", err?.message ?? "Could not update sample status."); } }

  if (loading) return <div className="admin-workspace"><Skeleton lines={8} /></div>;
  if (error) return <div className="admin-workspace"><ErrorState message={error} onRetry={() => void load()} /></div>;
  if (!admission) return <div className="admin-workspace"><EmptyState title="Admission not found" description="This inpatient record was not found." /></div>;

  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">Nurse / IPD / Inpatient</p>
          <h1>{admission.patient_name}</h1>
          <p>{admission.admission_number} ? {admission.patient_mrn}</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><Link to="/nurse/ipd" className="admin-outline-button"><ArrowLeft size={16} /> Back to IPD</Link></div>
      </div>

      <div className="admin-dashboard-grid">
        <Card className="admin-chart-card">
          <div className="admin-card-heading"><div><h2>Inpatient information</h2><p>Admission and patient details.</p></div>
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <span className={`admin-status-pill ${admission.status === "admitted" ? "is-confirmed" : "is-cancelled"}`}>{admission.status === "admitted" ? "Admitted" : "Discharged / Gone"}</span>
              {admission.status === "admitted" && admission.discharge_request_status === "pending_doctor" ? <span className="admin-status-pill is-pending">Waiting doctor approval</span> : null}
              {(admission.status === "admitted" && (admission.discharge_request_status === "pending_reception" || admission.discharge_request_status === "pending")) ? <span className="admin-status-pill is-pending">Waiting reception approval</span> : null}
              {admission.status === "admitted" && (admission.discharge_request_status === "rejected" || admission.discharge_request_status === "rejected_by_doctor" || admission.discharge_request_status === "rejected_by_reception") ? <span className="admin-status-pill is-cancelled">Discharge rejected</span> : null}
              {admission.status === "admitted" && !["pending","pending_doctor","pending_reception"].includes(String(admission.discharge_request_status ?? "")) ? <button className="admin-outline-button" type="button" disabled={requestingDischarge} onClick={() => void onRequestDischarge()}>{requestingDischarge ? "Requesting..." : "Request discharge"}</button> : null}
            </div>
          </div>
          <div className="admin-form-grid">
            <div><div className="admin-eyebrow">Patient name</div><div>{admission.patient_name}</div></div>
            <div><div className="admin-eyebrow">Patient MRN</div><div>{admission.patient_mrn}</div></div>
            <div><div className="admin-eyebrow">Admission number</div><div>{admission.admission_number}</div></div>
            <div><div className="admin-eyebrow">Admission date</div><div>{fmtDate(admission.admission_date)}</div></div>
            <div><div className="admin-eyebrow">Admission type</div><div>{admission.admission_type}</div></div>
            <div><div className="admin-eyebrow">Referring doctor</div><div>{admission.referring_doctor_name || "-"}</div></div>
            <div><div className="admin-eyebrow">Room</div><div>{admission.room || "-"}</div></div>
            <div><div className="admin-eyebrow">Bed</div><div>{admission.bed || "-"}</div></div>
          </div>
        </Card>

        <Card className="admin-chart-card">
          <div className="admin-card-heading"><div><h2>Record admission vitals</h2><p>Bedside vitals for this admitted patient.</p></div><HeartPulse size={19} /></div>
          <form onSubmit={submitVital}>
            <div className="admin-form-grid">
              <TextField id="sbp" label="Systolic BP" value={vitalForm.systolic_bp} onChange={(e) => setVitalForm({ ...vitalForm, systolic_bp: e.target.value })} />
              <TextField id="dbp" label="Diastolic BP" value={vitalForm.diastolic_bp} onChange={(e) => setVitalForm({ ...vitalForm, diastolic_bp: e.target.value })} />
              <TextField id="pulse" label="Pulse (bpm)" value={vitalForm.pulse_bpm} onChange={(e) => setVitalForm({ ...vitalForm, pulse_bpm: e.target.value })} />
              <TextField id="temp" label="Temperature (C)" value={vitalForm.temperature_c} onChange={(e) => setVitalForm({ ...vitalForm, temperature_c: e.target.value })} />
              <TextField id="spo2" label="SpO2 (%)" value={vitalForm.spo2_percent} onChange={(e) => setVitalForm({ ...vitalForm, spo2_percent: e.target.value })} />
              <TextField id="glu" label="Glucose (mg/dL)" value={vitalForm.glucose_mg_dl} onChange={(e) => setVitalForm({ ...vitalForm, glucose_mg_dl: e.target.value })} />
              <TextField id="vnotes" label="Notes" value={vitalForm.notes} onChange={(e) => setVitalForm({ ...vitalForm, notes: e.target.value })} />
            </div>
            <div style={{ marginTop: 12 }}><button className="admin-primary-button" type="submit" disabled={savingVital || admission.status !== "admitted"}>{savingVital ? "Saving..." : "Save vitals"}</button></div>
          </form>
        </Card>
      </div>

      <div className="admin-dashboard-grid">
        <Card className="admin-chart-card">
          <div className="admin-card-heading"><div><h2>Admission vitals</h2><p>Vitals recorded for this admission.</p></div><Activity size={19} /></div>
          {vitals.length === 0 ? <EmptyState title="No vitals" description="No vitals recorded for this admission yet." /> : (
            <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Recorded</th><th>BP</th><th>Pulse</th><th>Temp</th><th>SpO2</th><th>Notes</th></tr></thead><tbody>
              {vitals.map((v) => <tr key={v.id}><td>{fmtDateTime(v.recorded_at)}</td><td>{v.systolic_bp ?? "-"}{v.diastolic_bp != null ? `/${v.diastolic_bp}` : ""}</td><td>{v.pulse_bpm ?? "-"}</td><td>{v.temperature_c ?? "-"}</td><td>{v.spo2_percent ?? "-"}</td><td>{v.notes || "-"}</td></tr>)}
            </tbody></table></div>)}
        </Card>
        <Card className="admin-chart-card">
          <div className="admin-card-heading"><div><h2>Admission lab orders / samples</h2><p>Track labs and mark samples collected.</p></div><FlaskConical size={19} /></div>
          {labs.length === 0 ? <EmptyState title="No lab orders" description="No admission lab orders recorded." /> : (
            <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Test</th><th>Status</th><th>Sample</th><th>Action</th></tr></thead><tbody>
              {labs.map((l: any) => <tr key={l.id}><td>{l.test_name}</td><td>{l.status}</td><td>{l.sample_status || "pending"}</td><td>{l.sample_status !== "collected" ? <button className="admin-outline-button" type="button" onClick={() => void markSample(l.id)}>Mark collected</button> : <span className="admin-status-pill is-confirmed">Collected</span>}</td></tr>)}
            </tbody></table></div>)}
        </Card>
      </div>

      <div className="admin-dashboard-grid">
        <Card className="admin-chart-card">
          <div className="admin-card-heading"><div><h2>Medication Administration (MAR)</h2><p>Record and administer prescribed medications.</p></div><Pill size={19} /></div>
          <form onSubmit={submitMar} style={{ marginBottom: 12 }}>
            <div className="admin-form-grid">
              <TextField id="med" label="Medication" value={marForm.medication_name} onChange={(e)=>setMarForm({...marForm, medication_name:e.target.value})} />
              <TextField id="dose" label="Dose" value={marForm.dose} onChange={(e)=>setMarForm({...marForm, dose:e.target.value})} />
              <TextField id="route" label="Route" value={marForm.route} onChange={(e)=>setMarForm({...marForm, route:e.target.value})} />
              <TextField id="freq" label="Frequency" value={marForm.frequency} onChange={(e)=>setMarForm({...marForm, frequency:e.target.value})} />
              <label className="admin-field"><span>Scheduled time</span><input type="datetime-local" value={marForm.scheduled_time} onChange={(e)=>setMarForm({...marForm, scheduled_time:e.target.value})} /></label>
              <TextField id="mnote" label="Notes" value={marForm.notes} onChange={(e)=>setMarForm({...marForm, notes:e.target.value})} />
            </div>
            <div style={{ marginTop: 10 }}><button className="admin-primary-button" type="submit" disabled={savingMar || admission.status!=="admitted"}>{savingMar?"Saving...":"Add MAR entry"}</button></div>
          </form>
          {mars.length===0 ? <EmptyState title="No MAR entries" description="No medication administration records yet." /> : <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Medication</th><th>Dose/Route</th><th>Scheduled</th><th>Status</th><th>Action</th></tr></thead><tbody>{mars.map((m)=>(<tr key={m.id}><td>{m.medication_name}<div style={{fontSize:12,color:"#64748b"}}>{m.frequency||""}</div></td><td>{[m.dose,m.route].filter(Boolean).join(" / ")||"-"}</td><td>{fmtDateTime(m.scheduled_time||null)}</td><td>{m.status}</td><td style={{display:"flex",gap:6,flexWrap:"wrap"}}><button className="admin-outline-button" type="button" onClick={()=>void setMarStatus(m.id,"given")}>Given</button><button className="admin-outline-button" type="button" onClick={()=>void setMarStatus(m.id,"missed")}>Missed</button><button className="admin-outline-button" type="button" onClick={()=>void setMarStatus(m.id,"held")}>Held</button></td></tr>))}</tbody></table></div>}
        </Card>

        <Card className="admin-chart-card">
          <div className="admin-card-heading"><div><h2>Nurse tasks / worklist</h2><p>Track nursing tasks for this admission.</p></div><CheckSquare size={19} /></div>
          <form onSubmit={submitTask} style={{ marginBottom: 12 }}>
            <div className="admin-form-grid">
              <TextField id="tt" label="Task" value={taskForm.title} onChange={(e)=>setTaskForm({...taskForm, title:e.target.value})} />
              <label className="admin-field"><span>Type</span><select value={taskForm.task_type} onChange={(e)=>setTaskForm({...taskForm, task_type:e.target.value})}><option value="general">General</option><option value="vitals">Vitals</option><option value="medication">Medication</option><option value="lab">Lab/sample</option><option value="handover">Handover</option></select></label>
              <label className="admin-field"><span>Due at</span><input type="datetime-local" value={taskForm.due_at} onChange={(e)=>setTaskForm({...taskForm, due_at:e.target.value})} /></label>
              <TextField id="tn" label="Notes" value={taskForm.notes} onChange={(e)=>setTaskForm({...taskForm, notes:e.target.value})} />
            </div>
            <div style={{ marginTop: 10 }}><button className="admin-primary-button" type="submit" disabled={savingTask}>{savingTask?"Saving...":"Add task"}</button></div>
          </form>
          {tasks.length===0 ? <EmptyState title="No tasks" description="No tasks for this admission." /> : <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Task</th><th>Type</th><th>Due</th><th>Status</th><th>Action</th></tr></thead><tbody>{tasks.map((t)=>(<tr key={t.id}><td>{t.title}</td><td>{t.task_type}</td><td>{fmtDateTime(t.due_at||null)}</td><td>{t.status}</td><td>{t.status!=="done" ? <button className="admin-outline-button" type="button" onClick={()=>void markTask(t.id,"done")}>Mark done</button> : <span className="admin-status-pill is-confirmed">Done</span>}</td></tr>))}</tbody></table></div>}
        </Card>
      </div>

      <div className="admin-dashboard-grid">
        <Card className="admin-chart-card">
          <div className="admin-card-heading"><div><h2>Patient intake / assessment</h2><p>Structured nursing assessment.</p></div><ClipboardList size={19} /></div>
          <form onSubmit={submitAssessment}>
            <div className="admin-form-grid">
              <TextField id="cc" label="Chief complaint" value={assessment.chief_complaint} onChange={(e)=>setAssessment({...assessment, chief_complaint:e.target.value})} />
              <TextField id="all" label="Allergies" value={assessment.allergies} onChange={(e)=>setAssessment({...assessment, allergies:e.target.value})} />
              <TextField id="pain" label="Pain score (0-10)" value={assessment.pain_score} onChange={(e)=>setAssessment({...assessment, pain_score:e.target.value})} />
              <label className="admin-field"><span>Fall risk</span><select value={assessment.fall_risk} onChange={(e)=>setAssessment({...assessment, fall_risk:e.target.value})}><option value="no">No</option><option value="yes">Yes</option></select></label>
              <label className="admin-field"><span>Mobility</span><select value={assessment.mobility} onChange={(e)=>setAssessment({...assessment, mobility:e.target.value})}><option value="independent">Independent</option><option value="assisted">Assisted</option><option value="bedbound">Bedbound</option></select></label>
              <TextField id="an" label="Assessment notes" value={assessment.notes} onChange={(e)=>setAssessment({...assessment, notes:e.target.value})} />
            </div>
            <div style={{ marginTop: 10 }}><button className="admin-primary-button" type="submit" disabled={savingAssessment}>{savingAssessment?"Saving...":"Save assessment"}</button></div>
          </form>
          {assessments.length>0 && <div style={{ marginTop: 12, display:"grid", gap:8 }}>{assessments.map((a)=> (<div key={a.id} style={{border:"1px solid #e5e7eb",borderRadius:10,padding:10}}><div style={{fontSize:12,color:"#64748b"}}>{fmtDateTime(a.created_at)} ? {a.template_type}</div><pre style={{margin:"8px 0 0",whiteSpace:"pre-wrap",fontFamily:"inherit"}}>{JSON.stringify(a.data,null,2)}</pre></div>))}</div>}
        </Card>

        <Card className="admin-chart-card">
          <div className="admin-card-heading"><div><h2>Nursing notes / progress notes</h2><p>Record nursing observations and progress for this admission.</p></div><Stethoscope size={19} /></div>
          <form onSubmit={submitNote} style={{ marginBottom: 16 }}>
            <div className="admin-form-grid">
              <label className="admin-field"><span>Note type</span>
                <select value={noteType} onChange={(e) => setNoteType(e.target.value)}>
                  <option value="progress">Progress note</option><option value="nursing">Nursing note</option><option value="handover">Shift handover</option><option value="observation">Observation</option>
                </select>
              </label>
              <label className="admin-field" style={{ gridColumn: "1 / -1" }}><span>Note</span><textarea value={noteText} onChange={(e) => setNoteText(e.target.value)} rows={4} style={{ width: "100%", padding: 10, borderRadius: 10, border: "1px solid #dbe3ef" }} placeholder="Enter nursing note..." /></label>
            </div>
            <div style={{ marginTop: 12 }}><button className="admin-primary-button" type="submit" disabled={savingNote || admission.status !== "admitted"}>{savingNote ? "Saving..." : "Add note"}</button></div>
          </form>
          {notes.length === 0 ? <EmptyState title="No nursing notes" description="No notes recorded for this admission yet." /> : (
            <div style={{ display: "grid", gap: 10 }}>{notes.map((note) => (<div key={note.id} style={{ border: "1px solid #e5e7eb", borderRadius: 10, padding: 12, background: "#fff" }}><div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}><b>{note.author_name} <span style={{ color: "#64748b", fontWeight: 400 }}>({note.author_role || "staff"})</span></b><span style={{ color: "#64748b", fontSize: 12 }}>{fmtDateTime(note.created_at)} ? {note.note_type}</span></div><div style={{ marginTop: 8, whiteSpace: "pre-wrap" }}>{note.content}</div></div>))}</div>
          )}
        </Card>
      </div>
    </div>
  );
}
