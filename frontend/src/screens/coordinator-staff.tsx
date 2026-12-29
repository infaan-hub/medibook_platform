import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Search, UserPlus } from "lucide-react";
import { createCoordinatorStaff, getCoordinatorStaff, type CoordinatorStaff } from "../api/coordinator";
import { Button, Card, EmptyState, ErrorState, Skeleton, TextField } from "../components/ui";
import { useToast } from "../state/app-context";
import { useRealtimeSync } from "../realtime/socket";

const ROLE_OPTIONS = [
  { value: "reception", label: "Reception (Front Desk)" },
  { value: "nurse", label: "Nurse (Triage/Vitals)" },
  { value: "lab_technician", label: "Medical Laboratory Technician (MLT)" },
] as const;

const ROLE_LABEL: Record<string, string> = {
  reception: "Reception",
  nurse: "Nurse",
  lab_technician: "Lab Technician (MLT)",
};

export function CoordinatorStaffScreen() {
  const { notify } = useToast();
  const [rows, setRows] = useState<CoordinatorStaff[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [role, setRole] = useState("");
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ username: "", email: "", password: "", first_name: "", last_name: "", phone: "", role: "reception" as "reception" | "nurse" | "lab_technician" });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getCoordinatorStaff(role || undefined);
      setRows(res.data ?? []);
      setError(null);
    } catch (e: any) { setError(e?.message ?? "Failed to load staff."); }
    finally { setLoading(false); }
  }, [role]);

  useEffect(() => { void load(); }, [load]);
  useRealtimeSync({ refresh: () => { void load(); }, events: ["user.created", "user.deleted", "user.updated"] });

  function update(name: string, value: string) { setForm((c) => ({ ...c, [name]: value })); }
  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await createCoordinatorStaff(form);
      notify("success", `${ROLE_LABEL[form.role] ?? form.role} account created.`);
      setForm({ username: "", email: "", password: "", first_name: "", last_name: "", phone: "", role: "reception" });
      await load();
    } catch (err: any) { notify("error", err?.message ?? "Could not create staff account."); }
    finally { setSaving(false); }
  }

  const filtered = rows.filter((u) => `${u.first_name} ${u.last_name} ${u.email} ${u.username} ${u.role}`.toLowerCase().includes(query.toLowerCase()));

  return <div className="page coordinator-doctors">
    <div style={{ marginBottom: 8 }}><Link to="/coordinator/dashboard" className="treat-back-btn"><ArrowLeft size={16} /> Back to dashboard</Link></div>
    <div className="page__header"><div><h1 className="page__title">Staff Management</h1><p className="page__subtitle">Create and manage Reception, Nurse, and Medical Laboratory Technician accounts.</p></div></div>

    <Card style={{ marginBottom: 16, padding: 16 }}>
      <h2 style={{ marginBottom: 12 }}>Add staff account</h2>
      <form onSubmit={submit}>
        <div className="admin-form-grid">
          <TextField id="st-first" label="First name" value={form.first_name} onChange={(e) => update("first_name", e.target.value)} required />
          <TextField id="st-last" label="Last name" value={form.last_name} onChange={(e) => update("last_name", e.target.value)} required />
          <TextField id="st-user" label="Username" value={form.username} onChange={(e) => update("username", e.target.value)} required />
          <TextField id="st-email" label="Email" type="email" value={form.email} onChange={(e) => update("email", e.target.value)} required />
          <TextField id="st-pass" label="Temporary password" type="password" value={form.password} onChange={(e) => update("password", e.target.value)} required />
          <TextField id="st-phone" label="Phone" value={form.phone} onChange={(e) => update("phone", e.target.value)} />
          <label className="admin-field"><span>Role</span>
            <select value={form.role} onChange={(e) => update("role", e.target.value)}>
              {ROLE_OPTIONS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
            </select>
          </label>
        </div>
        <div style={{ marginTop: 12 }}><Button type="submit" disabled={saving}><UserPlus size={16} /> {saving ? "Creating..." : "Create staff account"}</Button></div>
      </form>
    </Card>

    <Card className="admin-table-card">
      <div className="admin-table-toolbar">
        <div className="admin-search"><Search size={16} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search staff..." /></div>
        <div className="admin-filter-tabs">
          {[ ["", "All"], ["reception", "Reception"], ["nurse", "Nurse"], ["lab_technician", "Lab Tech"] ].map(([k,l]) => <button key={k} className={role===k?"active":""} onClick={() => setRole(k)}>{l}</button>)}
        </div>
      </div>
      {error && <ErrorState message={error} onRetry={() => void load()} />}
      {loading ? <Skeleton lines={5} /> : filtered.length === 0 ? <EmptyState title="No staff accounts" description="Create a reception, nurse, or lab technician account." /> : (
        <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Name</th><th>Role</th><th>Contact</th><th>Joined</th></tr></thead><tbody>
          {filtered.map((u) => <tr key={u.id}>
            <td><b>{u.first_name || u.username} {u.last_name}</b><div style={{fontSize:12,opacity:.7}}>@{u.username}</div></td>
            <td><span className={`admin-role admin-role--${u.role}`}>{ROLE_LABEL[u.role] ?? u.role}</span></td>
            <td>{u.email}{u.phone ? <div style={{fontSize:12,opacity:.7}}>{u.phone}</div> : null}</td>
            <td>{u.date_joined ? new Date(u.date_joined).toLocaleDateString() : "-"}</td>
          </tr>)}
        </tbody></table></div>
      )}
    </Card>
  </div>;
}
