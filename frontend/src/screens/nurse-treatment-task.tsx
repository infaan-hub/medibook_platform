import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, ClipboardList } from "lucide-react";
import { useToast } from "../state/app-context";
import { Card, EmptyState, ErrorState, Skeleton, TextField } from "../components/ui";
import { completeTreatmentTask, createIpdAssessment, getIpdAdmission, getTreatmentTask, type IpdTreatmentTask } from "../api/ipd";

function fmtDate(v: string | null | undefined) { if (!v) return "-"; const d = new Date(v); if (Number.isNaN(d.getTime())) return String(v); return d.toLocaleString(); }

export function NurseTreatmentTaskScreen() {
  const { id } = useParams();
  const treatmentId = Number(id);
  const [sp] = useSearchParams();
  const navigate = useNavigate();
  const [task, setTask] = useState<IpdTreatmentTask | null>(null);
  const [patientId, setPatientId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const admissionId = Number(sp.get("admission") || task?.admission_id || 0) || task?.admission_id || null;

  const load = useCallback(async () => {
    if (!Number.isInteger(treatmentId) || treatmentId <= 0) { setError("Invalid treatment task."); setLoading(false); return; }
    setLoading(true);
    try {
      const res = await getTreatmentTask(treatmentId);
      const t = (res.data as any) ?? null;
      setTask(t);
      const admId = Number(sp.get("admission") || t?.admission_id || 0);
      if (admId > 0) {
        const admRes: any = await getIpdAdmission(admId).catch(() => null);
        const adm = admRes?.data ?? admRes;
        const pid = Number(adm?.patient_id ?? adm?.patient?.id ?? 0);
        if (pid > 0) setPatientId(pid);
      }
      setError(null);
    }
    catch (e:any) { setError(e?.message ?? "Failed to load treatment."); }
    finally { setLoading(false); }
  }, [treatmentId, sp]);
  useEffect(() => { void load(); }, [load]);

  if (loading) return <div className="admin-workspace"><Skeleton lines={8} /></div>;
  if (error) return <div className="admin-workspace"><ErrorState message={error} onRetry={() => void load()} /></div>;
  if (!task) return <div className="admin-workspace"><EmptyState title="Treatment not found" description="This treatment task was not found." /></div>;

  const assessUrl = `/nurse/treatment-tasks/${task.id}/assess?admission=${admissionId ?? task.admission_id ?? ""}`;
  const procedureUrl = patientId ? `/nurse/procedure/${patientId}?admission=${admissionId ?? task.admission_id ?? ""}&next=${encodeURIComponent(assessUrl)}` : null;

  if (procedureUrl) {
    navigate(procedureUrl, { replace: true });
    return <div className="admin-workspace"><Skeleton lines={6} /></div>;
  }

  return <div className="admin-workspace">
    <Card className="admin-chart-card">
      <div className="admin-card-heading"><div><h2>Treatment task</h2><p>Could not open procedure page for this task.</p></div></div>
      <button className="admin-primary-button" type="button" onClick={() => navigate(assessUrl)}>Continue to assessment</button>
    </Card>
  </div>;
}

export function NurseTreatmentAssessScreen() {
  const { id } = useParams();
  const treatmentId = Number(id);
  const [sp] = useSearchParams();
  const admissionId = Number(sp.get("admission") || 0);
  const navigate = useNavigate();
  const { notify } = useToast();
  const [task, setTask] = useState<IpdTreatmentTask | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ allergies:"", pain_score:"", fall_risk:"no", mobility:"independent", notes:"" });

  const load = useCallback(async () => {
    if (!Number.isInteger(treatmentId) || treatmentId <= 0) { setError("Invalid treatment task."); setLoading(false); return; }
    setLoading(true);
    try { const res = await getTreatmentTask(treatmentId); setTask((res.data as any) ?? null); setError(null); }
    catch (e:any) { setError(e?.message ?? "Failed to load treatment."); }
    finally { setLoading(false); }
  }, [treatmentId]);
  useEffect(() => { void load(); }, [load]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const resolvedAdmissionId = admissionId || task?.admission_id;
    if (!resolvedAdmissionId) { notify("error", "Admission not found for this treatment."); return; }
    setSaving(true);
    try {
      await createIpdAssessment({ admission_id: resolvedAdmissionId, template_type: "treatment_assessment", data: { treatment_id: treatmentId, ...form } });
      await completeTreatmentTask({ treatment_id: treatmentId, admission_id: resolvedAdmissionId });
      notify("success", "Assessment saved and task completed.");
      navigate("/nurse/tasks");
    } catch (err:any) { notify("error", err?.message ?? "Could not save assessment."); }
    finally { setSaving(false); }
  }

  if (loading) return <div className="admin-workspace"><Skeleton lines={8} /></div>;
  if (error) return <div className="admin-workspace"><ErrorState message={error} onRetry={() => void load()} /></div>;

  return <div className="admin-workspace">
    <div className="admin-page-header">
      <div>
        <p className="admin-eyebrow">Nurse / Treatment Task / Assess</p>
        <h1>Patient intake / assessment</h1>
        <p>Complete assessment for treatment #{treatmentId}.</p>
      </div>
      <Link to={`/nurse/treatment-tasks/${treatmentId}?admission=${admissionId || task?.admission_id || ""}`} className="admin-outline-button"><ArrowLeft size={16} /> Back</Link>
    </div>

    <Card className="admin-chart-card">
      <div className="admin-card-heading"><div><h2>Patient intake / assessment</h2><p>Record assessment before completing this task.</p></div><ClipboardList size={19} /></div>
      <form onSubmit={submit}>
        <div className="admin-form-grid">
          <TextField id="all" label="Allergies" value={form.allergies} onChange={(e)=>setForm({...form, allergies:e.target.value})} />
          <TextField id="pain" label="Pain score (0-10)" value={form.pain_score} onChange={(e)=>setForm({...form, pain_score:e.target.value})} />
          <label className="admin-field"><span>Fall risk</span><select value={form.fall_risk} onChange={(e)=>setForm({...form, fall_risk:e.target.value})}><option value="no">No</option><option value="yes">Yes</option></select></label>
          <label className="admin-field"><span>Mobility</span><select value={form.mobility} onChange={(e)=>setForm({...form, mobility:e.target.value})}><option value="independent">Independent</option><option value="assisted">Assisted</option><option value="bedbound">Bedbound</option></select></label>
          <TextField id="an" label="Assessment notes" value={form.notes} onChange={(e)=>setForm({...form, notes:e.target.value})} />
        </div>
        <div style={{ marginTop: 12 }}><button className="admin-primary-button" type="submit" disabled={saving}>{saving ? "Saving..." : "Save assessment"}</button></div>
      </form>
    </Card>
  </div>;
}
