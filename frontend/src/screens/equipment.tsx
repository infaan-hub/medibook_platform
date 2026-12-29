import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { useSession, useToast } from "../state/app-context";
import { Card, EmptyState, ErrorState, Skeleton, TextField } from "../components/ui";
import { addEquipmentStock, createEquipment, deleteEquipment, getEquipment, listEquipment, recordEquipmentUsage, updateEquipment } from "../api/equipment";

const CAN_MANAGE = (user: any) => user?.role === "admin" || user?.role === "pharmacist";
function dataOf<T>(res: any): T { return (res as any)?.data ?? (res as any); }
function money(v: any) { return "TSh " + new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(Math.round(Number(v || 0))); }

export function EquipmentListScreen() {
  const { notify } = useToast();
  const { user } = useSession();
  const canManage = CAN_MANAGE(user);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<any[]>([]);
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("all");
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState<any>({ name: "", description: "", kind: "vital", test_name: "", unit: "piece", price: "", stock: "" });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await listEquipment();
      setRows(dataOf<any[]>(res) || []);
      setError(null);
    } catch (e: any) { setError(e?.message ?? "Failed to load equipment."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const onCreate = async (e: any) => {
    e.preventDefault();
    try {
      await createEquipment({ ...form, price: Number(form.price || 0), stock: Number(form.stock || 0), test_name: form.test_name || null });
      notify("success", "Equipment added.");
      setForm({ name: "", description: "", kind: "vital", test_name: "", unit: "piece", price: "", stock: "" });
      setShowAdd(false);
      await load();
    } catch (err: any) { notify("error", err?.message ?? "Could not add equipment."); }
  };

  const filtered = useMemo(() => rows.filter((r: any) => {
    if (kind !== "all" && r.kind !== kind) return false;
    const s = q.trim().toLowerCase();
    if (!s) return true;
    return [r.name, r.description, r.test_name, r.kind].some((v: any) => String(v || "").toLowerCase().includes(s));
  }), [rows, q, kind]);

  const groups = useMemo(() => {
    const map = new Map<string, any[]>();
    for (const r of filtered) {
      const prefix = r.kind === "test" ? "Test" : r.kind === "procedure" ? "Procedure" : "Vital";
      const fallback = r.kind === "test" ? "Other test" : r.kind === "procedure" ? "Other procedure" : "Vital supplies";
      const key = prefix + ": " + (r.test_name || fallback);
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(r);
    }
    return Array.from(map.entries());
  }, [filtered]);

  return (
    <div className="admin-workspace equip-page">
      <style>{`
        .equip-page .admin-page-header{display:flex;justify-content:space-between;gap:16px;align-items:flex-start;flex-wrap:wrap}
        .equip-page .equip-filters{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
        .equip-page .equip-filters input,.equip-page .equip-filters select{padding:10px 12px;border:1px solid #dbe3ef;border-radius:10px;min-width:0}
        .equip-page .equip-actions{display:flex;gap:8px;flex-wrap:wrap}
        @media (max-width: 720px){
          .equip-page .admin-page-header h1{font-size:28px;line-height:1.2}
          .equip-page .admin-table-wrap{margin:0 -4px}
          .equip-page .equip-filters{width:100%}
          .equip-page .equip-filters input,.equip-page .equip-filters select{flex:1 1 160px;width:100%}
          .equip-page .admin-primary-button,.equip-page .admin-outline-button{width:100%;justify-content:center}
          .equip-page .equip-actions{width:100%}
          .equip-page .equip-actions .admin-outline-button,.equip-page .equip-actions .admin-primary-button{width:100%}
          .equip-page .equip-table{width:100%;table-layout:fixed}
          .equip-page .equip-table th,.equip-page .equip-table td{padding:10px 6px;font-size:13px}
          .equip-page .equip-table th:nth-child(1),.equip-page .equip-table td:nth-child(1){width:60%;padding-right:14px}
          .equip-page .equip-table th:nth-child(2),.equip-page .equip-table td:nth-child(2){width:24%;white-space:nowrap;text-align:right;padding-right:4px}
          .equip-page .equip-table th:nth-child(3),.equip-page .equip-table td:nth-child(3){width:16%;text-align:right;white-space:nowrap;padding-left:4px}
        }
      `}</style>
      <div className="admin-page-header">
        <div style={{ minWidth: 0 }}><p className="admin-eyebrow">Pharmacy</p><h1 style={{ marginBottom: 8 }}>Medi-Equipment</h1><p>Vital, test and medical procedure supplies. Track stock, price and usage.</p></div>
        <div className="admin-header-actions">
          <Link className="treat-back-btn" to={user?.role === "admin" ? "/admin" : user?.role === "nurse" ? "/nurse/dashboard" : user?.role === "doctor" ? "/doctor/dashboard" : "/pharmacy/dashboard"}><ArrowLeft size={16} /> Back to dashboard</Link>
          {canManage ? <button className="admin-primary-button" type="button" onClick={() => setShowAdd((v) => !v)}>{showAdd ? "Close" : "Add equipment"}</button> : null}
        </div>
      </div>
      {error ? <ErrorState message={error} onRetry={() => void load()} /> : null}

      {showAdd && canManage ? (
        <Card className="admin-chart-card">
          <div className="admin-card-heading"><div><h2>Add equipment</h2><p>Name, kind, test name, description, unit, price and opening stock.</p></div></div>
          <form onSubmit={onCreate}>
            <div className="admin-form-grid">
              <TextField id="eqn" label="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
              <label className="admin-field"><span>Kind</span><select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}><option value="vital">Vital</option><option value="test">Test</option><option value="procedure">Procedure</option></select></label>
              <TextField id="eqtn" label="Test name / group" value={form.test_name} onChange={(e) => setForm({ ...form, test_name: e.target.value })} hint="e.g. Pregnancy test (hCG) or Vital signs (general)" />
              <TextField id="eqd" label="Description" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
              <TextField id="equ" label="Unit" value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} />
              <TextField id="eqp" label="Price (TSh)" type="number" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} />
              <TextField id="eqs" label="Opening stock" type="number" value={form.stock} onChange={(e) => setForm({ ...form, stock: e.target.value })} />
            </div>
            <div style={{ marginTop: 12 }}><button className="admin-primary-button" type="submit">Save equipment</button></div>
          </form>
        </Card>
      ) : null}

      <Card className="admin-table-card">
        <div className="admin-card-heading">
          <div><h2>Vital, test & procedure supplies</h2><p>{filtered.length} item(s)</p></div>
          <div className="equip-filters">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search equipment..." />
            <select value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="all">All</option><option value="vital">Vital</option><option value="test">Test</option><option value="procedure">Procedure</option>
            </select>
          </div>
        </div>
        {loading ? <Skeleton lines={4} /> : filtered.length === 0 ? <EmptyState title="No equipment" description="No items found." /> : (
          <div style={{ display: "grid", gap: 16 }}>
            {groups.map(([group, items]) => (
              <div key={group}>
                <h3 style={{ margin: "0 0 8px" }}>{group}</h3>
                <div className="admin-table-wrap"><table className="admin-table equip-table"><thead><tr><th>Name</th><th>Price</th><th>Stock</th></tr></thead>
                  <tbody>{items.map((r: any) => (
                    <tr key={r.id}>
                      <td style={{ fontWeight: 700 }}><Link to={"/pharmacy/equip/" + r.id} style={{ color: "#0f766e", fontWeight: 700, textDecoration: "none", display: "block", lineHeight: 1.35 }}>{r.name}</Link></td>
                      <td style={{ whiteSpace: "nowrap", textAlign: "right", paddingRight: 4 }}>{money(r.price)}</td>
                      <td style={{ textAlign: "right", paddingLeft: 4 }}>{r.stock ?? 0}</td>
                    </tr>
                  ))}</tbody>
                </table></div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

export function EquipmentDetailScreen() {
  const { id } = useParams<{ id: string }>();
  const { notify } = useToast();
  const { user } = useSession();
  const navigate = useNavigate();
  const canManage = CAN_MANAGE(user);
  const base = "/pharmacy/equip";
  const [row, setRow] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [edit, setEdit] = useState<any>(null);
  const [stockQty, setStockQty] = useState("");
  const [useQty, setUseQty] = useState("1");
  const [useContext, setUseContext] = useState("vital");
  const [useNotes, setUseNotes] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const res = await getEquipment(Number(id));
      const m = dataOf<any>(res);
      setRow(m);
      setEdit({ name: m.name || "", description: m.description || "", kind: m.kind || "vital", test_name: m.test_name || "", unit: m.unit || "piece", price: m.price ?? 0, active: !!m.active });
      setError(null);
    } catch (e: any) { setError(e?.message ?? "Failed to load equipment."); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  if (error) return <div className="admin-workspace"><ErrorState message={error} onRetry={() => void load()} /></div>;
  if (!row || !edit) return <div className="admin-workspace"><Skeleton lines={4} /></div>;

  const onSave = async (e: any) => {
    e.preventDefault();
    setSaving(true);
    try {
      await updateEquipment(Number(id), { ...edit, price: Number(edit.price || 0), test_name: edit.test_name || null });
      notify("success", "Equipment updated.");
      await load();
    } catch (err: any) { notify("error", err?.message ?? "Could not update."); }
    finally { setSaving(false); }
  };

  const onDelete = async () => {
    if (!window.confirm("Delete this equipment item?")) return;
    try { await deleteEquipment(Number(id)); notify("success", "Deleted."); navigate(base); }
    catch (err: any) { notify("error", err?.message ?? "Could not delete."); }
  };

  const onAddStock = async (e: any) => {
    e.preventDefault();
    try { await addEquipmentStock(Number(id), { quantity: Number(stockQty) }); notify("success", "Stock added."); setStockQty(""); await load(); }
    catch (err: any) { notify("error", err?.message ?? "Could not add stock."); }
  };

  const onUse = async (e: any) => {
    e.preventDefault();
    try {
      await recordEquipmentUsage(Number(id), { quantity: Number(useQty), context: useContext, notes: useNotes || undefined });
      notify("success", "Usage recorded. Stock updated.");
      setUseQty("1"); setUseNotes(""); await load();
    } catch (err: any) { notify("error", err?.message ?? "Could not record usage."); }
  };

  return (
    <div className="admin-workspace equip-page">
      <style>{`
        .equip-page .admin-page-header{display:flex;justify-content:space-between;gap:16px;align-items:flex-start;flex-wrap:wrap}
        .equip-page .equip-actions{display:flex;gap:8px;flex-wrap:wrap}
        .equip-page .equip-info-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px}
        .equip-page .admin-table-wrap{overflow-x:auto;-webkit-overflow-scrolling:touch}
        .equip-page .admin-form-grid{grid-template-columns:repeat(auto-fit,minmax(180px,1fr));}
        @media (max-width: 720px){
          .equip-page .admin-page-header h1{font-size:28px;line-height:1.2;word-break:break-word}
          .equip-page .equip-actions{width:100%}
          .equip-page .equip-actions .admin-outline-button,.equip-page .equip-actions .admin-primary-button{width:100%;justify-content:center}
        }
      `}</style>
      <div className="admin-page-header">
        <div style={{ minWidth: 0 }}><p className="admin-eyebrow">Medi-Equipment</p><h1 style={{ marginBottom: 8, wordBreak: "break-word" }}>{row.name}</h1><p>{row.description || "-"}</p></div>
        <div className="equip-actions">
          <Link className="treat-back-btn" to={base}><ArrowLeft size={16} /> Back to list</Link>
          {canManage ? <button type="button" className="admin-outline-button" style={{ borderColor: "#dc2626", color: "#dc2626" }} onClick={() => void onDelete()}>Delete</button> : null}
        </div>
      </div>

      <Card className="admin-table-card">
        <div className="admin-card-heading"><div><h2>Equipment information</h2><p>Kind, test name, price and stock.</p></div></div>
        <div className="admin-form-grid equip-info-grid">
          <div><b>Name:</b> {row.name}</div>
          <div><b>Kind:</b> {row.kind === "test" ? "Test" : row.kind === "procedure" ? "Procedure" : "Vital"}</div>
          <div><b>Group / test name:</b> {row.test_name || "-"}</div>
          <div><b>Unit:</b> {row.unit || "-"}</div>
          <div><b>Price:</b> {money(row.price)}</div>
          <div><b>Stock:</b> {row.stock ?? 0}</div>
          <div><b>Status:</b> {row.active ? "Active" : "Inactive"}</div>
        </div>
        <div style={{ marginTop: 10 }}><b>Description:</b> {row.description || "-"}</div>
      </Card>

      {canManage ? (
        <Card className="admin-chart-card">
          <div className="admin-card-heading"><div><h2>Edit equipment</h2><p>Update information and price.</p></div></div>
          <form onSubmit={onSave}>
            <div className="admin-form-grid">
              <TextField id="en" label="Name" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} required />
              <label className="admin-field"><span>Kind</span><select value={edit.kind} onChange={(e) => setEdit({ ...edit, kind: e.target.value })}><option value="vital">Vital</option><option value="test">Test</option><option value="procedure">Procedure</option></select></label>
              <TextField id="etn" label="Test name / group" value={edit.test_name} onChange={(e) => setEdit({ ...edit, test_name: e.target.value })} />
              <TextField id="ed" label="Description" value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} />
              <TextField id="eu" label="Unit" value={edit.unit} onChange={(e) => setEdit({ ...edit, unit: e.target.value })} />
              <TextField id="ep" label="Price (TSh)" type="number" value={String(edit.price)} onChange={(e) => setEdit({ ...edit, price: e.target.value })} />
              <label className="admin-field"><span>Active</span><input type="checkbox" checked={!!edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /></label>
            </div>
            <div style={{ marginTop: 12 }}><button className="admin-primary-button" type="submit" disabled={saving}>{saving ? "Saving..." : "Save changes"}</button></div>
          </form>
        </Card>
      ) : null}

      {canManage ? (
        <Card className="admin-chart-card">
          <div className="admin-card-heading"><div><h2>Add stock</h2><p>Increase available stock.</p></div></div>
          <form onSubmit={onAddStock}>
            <div className="admin-form-grid">
              <TextField id="sq" label="Quantity to add" type="number" value={stockQty} onChange={(e) => setStockQty(e.target.value)} required />
            </div>
            <div style={{ marginTop: 12 }}><button className="admin-primary-button" type="submit">Add stock</button></div>
          </form>
        </Card>
      ) : null}

      <Card className="admin-chart-card">
        <div className="admin-card-heading"><div><h2>Record usage</h2><p>When measuring vitals/lab, tick and record units used to track expenditure and remaining stock.</p></div></div>
        <form onSubmit={onUse}>
          <div className="admin-form-grid">
            <TextField id="uq" label="Units used" type="number" value={useQty} onChange={(e) => setUseQty(e.target.value)} required />
            <label className="admin-field"><span>Context</span>
              <select value={useContext} onChange={(e) => setUseContext(e.target.value)}>
                <option value="vital">Vital measurement</option>
                <option value="lab">Lab</option>
                <option value="nurse">Nurse</option>
                <option value="doctor">Doctor order</option>
                <option value="other">Other</option>
              </select>
            </label>
            <TextField id="un" label="Notes (optional)" value={useNotes} onChange={(e) => setUseNotes(e.target.value)} />
          </div>
          <div style={{ marginTop: 12 }}><button className="admin-primary-button" type="submit">Record usage</button></div>
        </form>
        <div style={{ marginTop: 16 }}>
          <h3 style={{ margin: "0 0 8px" }}>Recent usage</h3>
          {(row.usages || []).length === 0 ? <p style={{ color: "#64748b" }}>No usage recorded yet.</p> : (
            <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>When</th><th>Qty</th><th>Unit price</th><th>Total</th><th>Context</th><th>Notes</th></tr></thead>
              <tbody>{(row.usages || []).map((u: any) => (
                <tr key={u.id}><td>{new Date(u.created_at).toLocaleString()}</td><td>{u.quantity}</td><td>{money(u.unit_price)}</td><td>{money(u.total_price)}</td><td>{u.context || "-"}</td><td>{u.notes || "-"}</td></tr>
              ))}</tbody>
            </table></div>
          )}
        </div>
      </Card>
    </div>
  );
}
