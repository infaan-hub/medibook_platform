import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { useToast } from "../state/app-context";
import { Card, EmptyState, ErrorState, Skeleton } from "../components/ui";
import { createIpdNursingNote, listIpdAdmissions, listIpdNursingNotes, type IpdAdmission, type IpdNursingNote } from "../api/ipd";

function fmtDateTime(value: string | null | undefined): string { if (!value) return "-"; const d = new Date(value); if (Number.isNaN(d.getTime())) return String(value); return d.toLocaleString(); }

export function NurseNotesScreen() {
  const { notify } = useToast();
  const [notes, setNotes] = useState<IpdNursingNote[]>([]);
  const [admissions, setAdmissions] = useState<IpdAdmission[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ admission_id: "", note_type: "progress", content: "" });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [nRes, aRes] = await Promise.all([listIpdNursingNotes(), listIpdAdmissions({ status: "admitted" }).catch(() => ({ data: [] as any[] }))]);
      setNotes(((nRes as any).data ?? []) as any[]);
      setAdmissions(((aRes as any).data ?? []) as any[]);
      setError(null);
    } catch (e:any) { setError(e?.message ?? "Failed to load notes."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const admissionId = Number(form.admission_id);
    if (!admissionId) { notify("error", "Select an admitted patient."); return; }
    if (!form.content.trim()) { notify("error", "Note content is required."); return; }
    setSaving(true);
    try {
      await createIpdNursingNote({ admission_id: admissionId, note_type: form.note_type, content: form.content.trim() });
      notify("success", "Nursing note added.");
      setForm({ admission_id: "", note_type: "progress", content: "" });
      await load();
    } catch (err:any) { notify("error", err?.message ?? "Could not save note."); }
    finally { setSaving(false); }
  }

  return <div className="admin-workspace">
    <div className="admin-page-header"><div><p className="admin-eyebrow">Nurse</p><h1>Nursing notes / progress notes</h1><p>Notes visible to all nurses. Add and review nursing progress notes.</p></div><div className="admin-header-actions"><Link className="admin-outline-button" to="/nurse/dashboard"><ArrowLeft size={16} /> Back to dashboard</Link></div></div>
    {error && <ErrorState message={error} onRetry={() => void load()} />}
    {loading ? <Skeleton lines={6} /> : <>
      <Card className="admin-chart-card" style={{ marginBottom: 16 }}>
        <div className="admin-card-heading"><div><h2>Add note</h2><p>Select admitted patient and add a note.</p></div></div>
        <form onSubmit={submit}>
          <div className="admin-form-grid">
            <label className="admin-field"><span>Admitted patient</span>
              <select value={form.admission_id} onChange={(e)=>setForm({...form, admission_id:e.target.value})}>
                <option value="">Select patient...</option>
                {admissions.map((a) => <option key={a.id} value={a.id}>{a.patient_name} ({a.admission_number})</option>)}
              </select>
            </label>
            <label className="admin-field"><span>Note type</span>
              <select value={form.note_type} onChange={(e)=>setForm({...form, note_type:e.target.value})}>
                <option value="progress">Progress note</option><option value="nursing">Nursing note</option><option value="handover">Shift handover</option><option value="observation">Observation</option>
              </select>
            </label>
            <label className="admin-field" style={{ gridColumn: "1 / -1" }}><span>Note</span>
              <textarea value={form.content} onChange={(e)=>setForm({...form, content:e.target.value})} rows={4} style={{ width:"100%", padding:10, borderRadius:10, border:"1px solid #dbe3ef" }} placeholder="Enter nursing note..." />
            </label>
          </div>
          <div style={{ marginTop: 12 }}><button className="admin-primary-button" type="submit" disabled={saving}>{saving ? "Saving..." : "Add note"}</button></div>
        </form>
      </Card>

      <Card className="admin-table-card">
        <div className="admin-card-heading"><div><h2>All nursing notes</h2><p>Visible to all nurses.</p></div><span className="admin-chart-caption">{notes.length} notes</span></div>
        {notes.length === 0 ? <EmptyState title="No nursing notes" description="Notes added by nurses will appear here." /> : (
          <div style={{ display:"grid", gap:10 }}>
            {notes.map((note) => (
              <div key={note.id} style={{ border:"1px solid #e5e7eb", borderRadius:10, padding:12, background:"#fff" }}>
                <div style={{ display:"flex", justifyContent:"space-between", gap:8, flexWrap:"wrap" }}>
                  <b>{note.author_name} <span style={{ color:"#64748b", fontWeight:400 }}>({note.author_role || "staff"})</span></b>
                  <span style={{ color:"#64748b", fontSize:12 }}>{fmtDateTime(note.created_at)} ? {note.note_type}</span>
                </div>
                <div style={{ color:"#475569", fontSize:12, marginTop:4 }}>{note.patient_name || "Patient"} {note.admission_number ? "(" + note.admission_number + ")" : ""}</div>
                <div style={{ marginTop:8, whiteSpace:"pre-wrap" }}>{note.content}</div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </>}
  </div>;
}
