import { useCallback, useEffect, useState } from "react";
import { useDebouncedValue } from "../lib/use-debounced-value";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Lock, Search, Trash2, UserPlus } from "lucide-react";
import { deleteAdminUser, getAdminUser, listAdminUsers, unlockAdminUser, updateAdminUser } from "../api/admin";
import type { User } from "../api/types";
import { Card, EmptyState, ErrorState, Skeleton } from "../components/ui";
import { useToast } from "../state/app-context";
import { formatDate as intlDate } from "../lib/intl";

const message = (e: any) => e?.message ?? "Something went wrong.";

type RoleProps = { role: string; title: string; basePath: string; singular: string };

export function AdminRoleAccountsScreen({ role, title, basePath, singular }: RoleProps) {
  const { notify } = useToast();
  const navigate = useNavigate();
  const [users, setUsers] = useState<User[]>([]);
  const [query, setQuery] = useState("");
  const dq = useDebouncedValue(query, 250);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await listAdminUsers({ role, page_size: 200 });
      setUsers(res.data.results ?? []);
      setError(null);
    } catch (e: any) { setError(message(e)); }
    finally { setLoading(false); }
  }, [role]);

  useEffect(() => { void load(); }, [load]);

  async function handleDelete(user: User) {
    if (!window.confirm(`Delete ${user.first_name || user.username}'s account? This cannot be undone.`)) return;
    setBusyId(user.id);
    try { await deleteAdminUser(user.id); notify("success", "Account deleted."); setUsers((cur) => cur.filter((u) => u.id !== user.id)); }
    catch (e: any) { notify("error", message(e)); }
    finally { setBusyId(null); }
  }

  async function handleUnlock(user: User) {
    setBusyId(user.id);
    try {
      const res = await unlockAdminUser(user.id);
      notify("success", "Account unlocked.");
      setUsers((cur) => cur.map((u) => (u.id === user.id ? { ...u, ...res.data } : u)));
    } catch (e: any) { notify("error", message(e)); }
    finally { setBusyId(null); }
  }

  const filtered = users.filter((u) => `${u.first_name || ""} ${u.last_name || ""} ${u.email || ""} ${u.username || ""} ${u.phone || ""}`.toLowerCase().includes(dq.trim().toLowerCase()));

  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">Admin</p>
          <h1>{title}</h1>
          <p>Manage {title.toLowerCase()} accounts.</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Link to="/admin" className="admin-outline-button"><ArrowLeft size={16} /> Back</Link>
        </div>
      </div>

      <Card className="admin-table-card">
        <div className="admin-table-toolbar">
          <div className="admin-search"><Search size={16} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Search ${title.toLowerCase()}...`} /></div>
          <span className="admin-chart-caption">{filtered.length} account{filtered.length === 1 ? "" : "s"}</span>
        </div>
        {error && <ErrorState message={error} onRetry={() => void load()} />}
        {loading ? <Skeleton lines={5} /> : filtered.length === 0 ? <EmptyState title={`No ${title.toLowerCase()} found`} description={`No ${singular.toLowerCase()} accounts match.`} /> : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead><tr><th>User</th><th>Phone</th><th>Joined</th><th>Status</th><th /></tr></thead>
              <tbody>
                {filtered.map((user) => (
                  <tr key={user.id} className="doctor-prescription-list__row" role="link" tabIndex={0} onClick={() => navigate(`${basePath}/${user.id}`)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); navigate(`${basePath}/${user.id}`); } }}>
                    <td>
                      <span className="admin-table-user">
                        <b>{user.first_name || user.username} {user.last_name || ""}</b>
                        <small>{user.email || "-"}</small>
                      </span>
                    </td>
                    <td>{user.phone || "-"}</td>
                    <td>{user.date_joined ? intlDate(user.date_joined) : "-"}</td>
                    <td>
                      {user.account_locked ? <span className="admin-status admin-status--pending"><Lock size={12} /> Locked</span> : <span className="admin-status admin-status--good">Active</span>}
                    </td>
                    <td onClick={(e) => e.stopPropagation()}>
                      {user.account_locked && <button className="admin-table-action" disabled={busyId === user.id} onClick={() => void handleUnlock(user)}><Lock size={14} /> {busyId === user.id ? "..." : "Unlock"}</button>}
                      <button className="admin-table-action" style={{ color: "var(--color-danger, #dc2626)", marginLeft: 8 }} disabled={busyId === user.id} onClick={() => void handleDelete(user)}><Trash2 size={14} /> {busyId === user.id ? "..." : "Delete"}</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

export function AdminAccountDetailScreen({ role, title, basePath, singular }: RoleProps) {
  const { id } = useParams();
  const navigate = useNavigate();
  const { notify } = useToast();
  const [user, setUser] = useState<User | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ first_name: "", last_name: "", email: "", phone: "", username: "", is_active: true });

  const load = useCallback(async () => {
    try {
      const res = await getAdminUser(Number(id));
      const u = res.data;
      if (String(u.role) !== role) { setError(`${singular} not found.`); return; }
      setUser(u);
      setForm({
        first_name: u.first_name || "",
        last_name: u.last_name || "",
        email: u.email || "",
        phone: u.phone || "",
        username: u.username || "",
        is_active: (u as any).is_active !== false,
      });
      setError(null);
    } catch (e: any) { setError(message(e)); }
  }, [id, role, singular]);

  useEffect(() => { void load(); }, [load]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    setSaving(true);
    try {
      const res = await updateAdminUser(user.id, form as any);
      setUser((cur) => ({ ...(cur as any), ...(res.data as any) }));
      notify("success", "Account updated.");
    } catch (e: any) { notify("error", message(e)); }
    finally { setSaving(false); }
  }

  async function handleUnlock() {
    if (!user) return;
    setSaving(true);
    try { const res = await unlockAdminUser(user.id); setUser((cur) => ({ ...(cur as any), ...(res.data as any) })); notify("success", "Account unlocked."); }
    catch (e: any) { notify("error", message(e)); }
    finally { setSaving(false); }
  }

  async function handleDelete() {
    if (!user) return;
    if (!window.confirm(`Delete ${user.first_name || user.username}'s account? This cannot be undone.`)) return;
    setSaving(true);
    try { await deleteAdminUser(user.id); notify("success", "Account deleted."); navigate(basePath); }
    catch (e: any) { notify("error", message(e)); setSaving(false); }
  }

  if (error) return <div className="admin-workspace"><ErrorState message={error} onRetry={() => void load()} /></div>;
  if (!user) return <div className="admin-workspace"><Skeleton lines={8} /></div>;

  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">Admin / {title}</p>
          <h1>{user.first_name || user.username} {user.last_name || ""}</h1>
          <p>{singular} account details and management.</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><Link to={basePath} className="admin-outline-button"><ArrowLeft size={16} /> Back</Link></div>
      </div>

      <Card className="admin-table-card">
        <div className="admin-card-heading"><div><h2>Account information</h2></div></div>
        <div className="ipd-info-grid">
          <div className="ipd-info-item"><span className="ipd-info-item__label">Name</span><strong className="ipd-info-item__value">{user.first_name || "-"} {user.last_name || ""}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">Username</span><strong className="ipd-info-item__value">{user.username || "-"}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">Email</span><strong className="ipd-info-item__value">{user.email || "-"}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">Phone</span><strong className="ipd-info-item__value">{user.phone || "-"}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">Role</span><strong className="ipd-info-item__value" style={{ textTransform: "capitalize" }}>{String(user.role || "-").replace(/_/g, " ")}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">Joined</span><strong className="ipd-info-item__value">{user.date_joined ? intlDate(user.date_joined) : "-"}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">Status</span><strong className="ipd-info-item__value">{user.account_locked ? "Locked" : ((user as any).is_active === false ? "Inactive" : "Active")}</strong></div>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 14 }}>
          {user.account_locked ? <button className="admin-primary-button" disabled={saving} onClick={() => void handleUnlock()}><Lock size={14} /> {saving ? "Saving..." : "Unlock account"}</button> : null}
          <button className="admin-outline-button" style={{ color: "var(--color-danger, #dc2626)" }} disabled={saving} onClick={() => void handleDelete()}><Trash2 size={14} /> Delete account</button>
        </div>
      </Card>

      <Card className="admin-table-card">
        <div className="admin-card-heading"><div><h2>Manage account</h2><p>Update account details.</p></div></div>
        <form onSubmit={save} style={{ display: "grid", gap: 10, maxWidth: 640 }}>
          <label>First name<input className="field__input" value={form.first_name} onChange={(e) => setForm((f) => ({ ...f, first_name: e.target.value }))} /></label>
          <label>Last name<input className="field__input" value={form.last_name} onChange={(e) => setForm((f) => ({ ...f, last_name: e.target.value }))} /></label>
          <label>Username<input className="field__input" value={form.username} onChange={(e) => setForm((f) => ({ ...f, username: e.target.value }))} /></label>
          <label>Email<input className="field__input" type="email" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} /></label>
          <label>Phone<input className="field__input" value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} /></label>
          <label style={{ display: "flex", gap: 8, alignItems: "center" }}><input type="checkbox" checked={form.is_active} onChange={(e) => setForm((f) => ({ ...f, is_active: e.target.checked }))} /> Active account</label>
          <div><button className="admin-primary-button" disabled={saving} type="submit">{saving ? "Saving..." : "Save changes"}</button></div>
        </form>
      </Card>
    </div>
  );
}
