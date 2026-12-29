import { useCallback, useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { Link, useNavigate, useParams, useLocation } from "react-router-dom";
import { TANZANIA_GENERICS } from "../data/tanzania-generics";
import { useToast, useSession } from "../state/app-context";
import { Card, EmptyState, ErrorState, Skeleton, TextField } from "../components/ui";
import {
  addStock,
  adjustStock,
  checkout,
  createMedicine,
  deleteMedicine,
  getMedicine,
  listCategories,
  listMedicines,
  listMovements,
  listStock,
  updateMedicine,
} from "../api/medicines";

const CAN_MANAGE = (user: any) => user?.role === "admin" || user?.role === "pharmacist";
const PIECE_UNITS = ["each", "tablet", "capsule"];
const PACKAGED_UNITS = ["each", "tablet", "capsule", "strip"];
const UNIT_CHOICES = ["each", "tablet", "capsule", "strip", "bottle", "ml", "box", "pack"];

function dataOf<T>(res: any): T {
  return (res as any)?.data ?? (res as any);
}

export function MedicinesListScreen() {
  const { notify } = useToast();
  const { user } = useSession();
  const canManage = CAN_MANAGE(user);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<any[]>([]);
  const [q, setQ] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await listMedicines(q || undefined);
      setRows(dataOf<any[]>(res));
      setError(null);
    } catch (e: any) {
      setError(e?.message ?? "Failed to load medicines.");
    } finally {
      setLoading(false);
    }
  }, [q]);
  useEffect(() => { void load(); }, [load]);

  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">Medicines</p>
          <h1>Medicine catalogue</h1>
          <p>Registered medicines with current stock.</p>
        </div>
        {canManage ? <Link className="admin-primary-button" to="/medicines/new">Add medicine</Link> : null}
      </div>
      {error ? <ErrorState message={error} onRetry={() => void load()} /> : null}
      {loading ? <Skeleton lines={6} /> : (
        <Card className="admin-table-card">
          <div className="admin-card-heading">
            <div>
              <h2>Medicines</h2>
              <p>All registered medicines.</p>
            </div>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search medicines..." style={{ padding: "10px 12px", border: "1px solid #dbe3ef", borderRadius: 10 }} />
          </div>
          {rows.length === 0 ? <EmptyState title="No medicines" description="Add medicines to the catalogue." /> : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead><tr><th>Name</th><th>Unit</th><th>Requires Rx</th><th>Stock</th></tr></thead>
                <tbody>
                  {rows.map((m: any) => (
                    <tr key={m.id}>
                      <td><b>{m.name}</b><div style={{ fontSize: 12, color: "#64748b" }}>{m.generic_name || "-"}</div></td>
                      <td>{m.unit_of_measure || "-"}</td>
                      <td>{m.requires_prescription ? "Yes" : "No"}</td>
                      <td>{m.stock ?? 0}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

const DRAFT_KEY = "medibook.medicineDraft";
const emptyMedicineForm = () => ({ name: "", strength: "", generic_name: "", description: "", requires_prescription: false, unit_of_measure: "tablet", category_id: "", price_per_unit: "", total_packages: "", package_size: "", quantity: "", batch_no: "", expiry_date: "", package_cost: "", cost_per_unit: "" });

export function MedicineNewScreen() {
  const { notify } = useToast();
  const { user } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const [form, setForm] = useState<any>(() => {
    try {
      const raw = sessionStorage.getItem(DRAFT_KEY);
      if (raw) return { ...emptyMedicineForm(), ...JSON.parse(raw) };
    } catch {}
    return emptyMedicineForm();
  });
  const [categories, setCategories] = useState<any[]>([]);

  useEffect(() => {
    listCategories().then((r: any) => setCategories(dataOf<any[]>(r)));
  }, []);

  // When returning from generic picker, apply selection and clear the state.
  useEffect(() => {
    const sel = (location.state as any)?.selectedGeneric;
    if (sel) {
      setForm((f: any) => ({ ...f, generic_name: String(sel) }));
      try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ ...form, generic_name: String(sel) })); } catch {}
      navigate(location.pathname, { replace: true, state: {} });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.state]);

  const unit = form.unit_of_measure;
  const isPackaged = PACKAGED_UNITS.includes(unit);
  const set = (patch: any) => setForm((f: any) => ({ ...f, ...patch }));

  const onSubmit = async (e: any) => {
    e.preventDefault();
    const payload: any = { name: form.name, unit_of_measure: unit, requires_prescription: !!form.requires_prescription };
    if (form.strength) payload.strength = form.strength;
    if (form.generic_name) payload.generic_name = form.generic_name;
    if (form.description) payload.description = form.description;
    if (form.category_id) payload.category_id = Number(form.category_id);
    if (isPackaged) {
      payload.price_per_unit = Number(form.price_per_unit);
      payload.total_packages = Number(form.total_packages);
      payload.package_size = Number(form.package_size);
      if (form.package_cost) payload.package_cost = Number(form.package_cost);
    } else {
      payload.price_per_unit = Number(form.price_per_unit);
      payload.quantity = Number(form.quantity);
      if (form.cost_per_unit) payload.cost_per_unit = Number(form.cost_per_unit);
    }
    if (form.batch_no) payload.batch_no = form.batch_no;
    if (form.expiry_date) payload.expiry_date = form.expiry_date;
    try {
      await createMedicine(payload);
      notify("success", "Medicine created.");
      try { sessionStorage.removeItem(DRAFT_KEY); } catch {}
      navigate(location.pathname.startsWith("/pharmacy") ? "/pharmacy/catalogue" : "/medicines");
    } catch (err: any) {
      notify("error", err?.message ?? "Could not create medicine.");
    }
  };

  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">Medicines</p>
          <h1>Add / update medicine</h1>
          <p>Register a medicine. Type-specific fields appear after the unit of measure is selected.</p>
        </div>
        <Link className="treat-back-btn" to="/pharmacy/catalogue"><ArrowLeft size={16} /> Back to catalogue</Link>
      </div>
      <form onSubmit={onSubmit}>
        <Card className="admin-chart-card">
          <div className="admin-card-heading"><div><h2>Common fields</h2><p>All medicine types.</p></div></div>
          <div className="admin-form-grid">
            {user?.role === "admin" ? <div className="admin-field"><span>Pharmacy (admin only)</span><input value={String((user as any)?.pharmacy_name || "Own pharmacy (auto)") } readOnly /></div> : null}
            <TextField id="mname" label="Medicine name" value={form.name} onChange={(e) => set({ name: e.target.value })} required />
            <TextField id="str" label="Strength" value={form.strength} onChange={(e) => set({ strength: e.target.value })} hint="e.g. 500 mg" />
            <div className="admin-field">
              <span>Generic (active ingredient)</span>
              <div style={{display:"flex",gap:8,alignItems:"center"}}>
                <input id="gname" value={form.generic_name} readOnly placeholder="Select generic..." style={{flex:1,padding:"10px 12px",border:"1px solid #dbe3ef",borderRadius:10,background:"#f8fafc"}} />
                <button type="button" className="admin-outline-button" onClick={() => { try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify(form)); } catch {}; const base = location.pathname.startsWith("/pharmacy") ? "/pharmacy/catalogue/new/generic" : "/medicines/new/generic"; navigate(base, { state: { returnTo: location.pathname } }); }}>Select</button>
                {form.generic_name ? <button type="button" className="admin-outline-button" onClick={() => set({ generic_name: "" })}>Clear</button> : null}
              </div>
              <small>Select from Tanzania generic medicines reference list.</small>
            </div>
            <label className="admin-field"><span>Category</span>
              <select value={form.category_id} onChange={(e) => set({ category_id: e.target.value })}>
                <option value="">-</option>
                {categories.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            <label className="admin-field"><span>Unit of measure</span>
              <select value={form.unit_of_measure} onChange={(e) => set({ unit_of_measure: e.target.value })}>
                {UNIT_CHOICES.map((u: string) => <option key={u} value={u}>{u}</option>)}
              </select>
            </label>
            <TextField id="bn" label="Batch number" value={form.batch_no} onChange={(e) => set({ batch_no: e.target.value })} hint="Required when opening stock > 0 (scan or type)" />
            <label className="admin-field"><span>Expiry date</span><input type="date" value={form.expiry_date} onChange={(e) => set({ expiry_date: e.target.value })} /><small>Required when opening stock &gt; 0 (must not be past)</small></label>
            <label className="admin-field"><span>Requires approved prescription (Rx)</span>
              <input type="checkbox" checked={!!form.requires_prescription} onChange={(e) => set({ requires_prescription: e.target.checked })} />
            </label>
            <TextField id="desc" label="Description" value={form.description} onChange={(e) => set({ description: e.target.value })} />
            <div className="admin-field"><span>Barcode</span><input readOnly value="Auto-generated (12-digit) on create" /></div>
          </div>
        </Card>
        {isPackaged ? (
          <Card className="admin-chart-card">
            <div className="admin-card-heading"><div><h2>Packaging fields</h2><p>Selling price per unit, total packages, units per package.</p></div></div>
            <div className="admin-form-grid">
              <TextField id="pup" label={`Selling price per ${unit}`} type="number" value={form.price_per_unit} onChange={(e) => set({ price_per_unit: e.target.value })} required />
              <TextField id="pc" label="Cost price per package" type="number" value={form.package_cost} onChange={(e) => set({ package_cost: e.target.value })} />
              <TextField id="tp" label="Total packages" type="number" value={form.total_packages} onChange={(e) => set({ total_packages: e.target.value })} required />
              <TextField id="pp" label={unit === "strip" ? "Strips per package" : "Pieces/Tablets/Capsules per package"} type="number" value={form.package_size} onChange={(e) => set({ package_size: e.target.value })} required />
            </div>
            <p>Opening stock = total packages × units per package.</p>
          </Card>
        ) : (
          <Card className="admin-chart-card">
            <div className="admin-card-heading"><div><h2>Stock fields</h2><p>Selling price per unit and quantity received.</p></div></div>
            <div className="admin-form-grid">
              <TextField id="pup2" label={`Selling price per ${unit}`} type="number" value={form.price_per_unit} onChange={(e) => set({ price_per_unit: e.target.value })} required />
              <TextField id="cpu" label="Cost per unit" type="number" value={form.cost_per_unit} onChange={(e) => set({ cost_per_unit: e.target.value })} />
              <TextField id="qty2" label="Quantity received" type="number" value={form.quantity} onChange={(e) => set({ quantity: e.target.value })} required />
            </div>
            <div className="admin-form-grid" style={{marginTop:12}}>
              <div className="admin-field"><span>Opening stock (computed)</span><input readOnly value={String(Number(form.quantity||0))} /></div>
            </div>
          </Card>
        )}
        
        <div style={{ marginTop: 12 }}><button className="admin-primary-button" type="submit">Create medicine</button></div>
      </form>
    </div>
  );
}

export function MedicineDetailScreen() {
  const { id } = useParams<{ id: string }>();
  const { notify } = useToast();
  const { user } = useSession();
  const location = useLocation();
  const navigate = useNavigate();
  const canManage = CAN_MANAGE(user);
  const base = location.pathname.startsWith("/doctor/") ? "/doctor/medicine-availability" : location.pathname.startsWith("/pharmacy") ? "/pharmacy/catalogue" : "/medicines";
  const [med, setMed] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [stockForm, setStockForm] = useState<any>({ total_packages: "", package_size: "", quantity: "", batch_no: "", expiry_date: "" });
  const [edit, setEdit] = useState<any>(null);
  const [categories, setCategories] = useState<any[]>([]);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const [res, catRes] = await Promise.all([getMedicine(Number(id)), listCategories().catch(() => ({ data: [] }))]);
      const m = dataOf<any>(res);
      setMed(m);
      setEdit({
        name: m?.name || "",
        strength: m?.strength || "",
        generic_name: m?.generic_name || "",
        description: m?.description || "",
        unit_of_measure: m?.unit_of_measure || m?.unit || "tablet",
        category_id: m?.category_id ? String(m.category_id) : "",
        requires_prescription: !!m?.requires_prescription,
        selling_price: m?.selling_price ?? "",

      });
      setCategories(dataOf<any[]>(catRes));
      setError(null);
    } catch (e: any) {
      setError(e?.message ?? "Failed to load medicine.");
    }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  if (error) return <div className="admin-workspace"><ErrorState message={error} onRetry={() => void load()} /></div>;
  if (!med || !edit) return <div className="admin-workspace"><Skeleton lines={4} /></div>;

  const unit = med.unit_of_measure || med.unit || "";
  const isPieceUnit = PIECE_UNITS.includes(unit);
  const computedQty = isPieceUnit ? (Number(stockForm.total_packages || 0) * Number(stockForm.package_size || 0)) : Number(stockForm.quantity || 0);
  const moneyTsh = (v: any) => "TSh " + new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(Math.round(Number(v || 0)));

  const onAddStock = async (e: any) => {
    e.preventDefault();
    const payload: any = { batch_no: stockForm.batch_no, expiry_date: stockForm.expiry_date };
    if (isPieceUnit) {
      payload.total_packages = Number(stockForm.total_packages);
      payload.pieces_per_package = Number(stockForm.package_size);
    } else {
      payload.quantity = Number(stockForm.quantity);
    }
    try {
      await addStock(Number(id), payload);
      notify("success", "Stock added.");
      setStockForm({ total_packages: "", package_size: "", quantity: "", batch_no: "", expiry_date: "" });
      await load();
    } catch (err: any) {
      notify("error", err?.message ?? "Could not add stock.");
    }
  };

  const onSave = async (e: any) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload: any = {
        name: edit.name,
        strength: edit.strength || null,
        generic_name: edit.generic_name || null,
        description: edit.description || null,
        unit_of_measure: edit.unit_of_measure,
        category_id: edit.category_id === "" ? null : Number(edit.category_id),
        requires_prescription: !!edit.requires_prescription,
        selling_price: edit.selling_price === "" ? undefined : Number(edit.selling_price),
      };
      await updateMedicine(Number(id), payload);
      notify("success", "Medicine updated.");
      await load();
    } catch (err: any) {
      notify("error", err?.message ?? "Could not update medicine.");
    } finally {
      setSaving(false);
    }
  };

  const onDelete = async () => {
    if (!window.confirm("Delete this medicine? This cannot be undone.")) return;
    try {
      await deleteMedicine(Number(id));
      notify("success", "Medicine deleted.");
      navigate(base);
    } catch (err: any) {
      notify("error", err?.message ?? "Could not delete medicine.");
    }
  };

  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">Medicines</p>
          <h1>{med.name}</h1>
          <p>{[med.unit_of_measure || med.unit, med.strength, med.generic_name].filter(Boolean).join(" ") || "-"}</p>
        </div>
        <div style={{display:"flex",gap:8}}>
          <Link className="treat-back-btn" to={base}><ArrowLeft size={16} /> Back to catalogue</Link>
          {canManage ? <button type="button" className="admin-outline-button" style={{borderColor:"#dc2626",color:"#dc2626"}} onClick={() => void onDelete()}>Delete</button> : null}
        </div>
      </div>

      <Card className="admin-table-card medicine-detail-card">
        <div className="admin-card-heading"><div><h2>Medicine information</h2><p>Current stock and details.</p></div></div>
        <div className="medicine-detail-grid">
          {([
            ["Name", med.name],
            ["Generic", med.generic_name || "-"],
            ["Strength", med.strength || "-"],
            ["Category", med.category || med.categoryRef?.name || "-"],
            ["Unit", unit || "-"],
            ["Requires Rx", med.requires_prescription ? "Yes" : "No"],
            ["Selling price", moneyTsh(med.selling_price)],
            ["Stock", String(med.stock ?? med.quantity ?? 0)],
            ["Barcode", med.barcode || "-"],
          ] as [string, string][]).map(([label, value]) => (
            <div key={label} className="medicine-detail-grid__item">
              <span className="medicine-detail-grid__label">{label}</span>
              <strong className="medicine-detail-grid__value">{value}</strong>
            </div>
          ))}
        </div>
        <div className="medicine-detail-grid__block">
          <span className="medicine-detail-grid__label">Description</span>
          <p className="medicine-detail-grid__text">{med.description || "-"}</p>
        </div>
        <div className="medicine-detail-grid__block">
          <span className="medicine-detail-grid__label">Batches / expiry</span>
          {(med.batches || []).length === 0 ? <p className="medicine-detail-grid__text">-</p> : (
            <ul className="medicine-detail-grid__list">
              {(med.batches || []).map((b: any) => <li key={b.id}><span>{b.batch_number}</span><span>Expires {new Date(b.expiry_date).toLocaleDateString()}</span><span>Qty {b.quantity}</span></li>)}
            </ul>
          )}
        </div>
      </Card>

      {canManage ? (
        <Card className="admin-chart-card">
          <div className="admin-card-heading"><div><h2>Edit medicine</h2><p>Update medicine information.</p></div></div>
          <form onSubmit={onSave}>
            <div className="admin-form-grid">
              <TextField id="en" label="Medicine name" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} required />
              <TextField id="est" label="Strength" value={edit.strength} onChange={(e) => setEdit({ ...edit, strength: e.target.value })} />
              <TextField id="egn" label="Generic (active ingredient)" value={edit.generic_name} onChange={(e) => setEdit({ ...edit, generic_name: e.target.value })} />
              <label className="admin-field"><span>Category</span>
                <select value={edit.category_id} onChange={(e) => setEdit({ ...edit, category_id: e.target.value })}>
                  <option value="">-</option>
                  {categories.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
              <label className="admin-field"><span>Unit of measure</span>
                <select value={edit.unit_of_measure} onChange={(e) => setEdit({ ...edit, unit_of_measure: e.target.value })}>
                  {UNIT_CHOICES.map((u: string) => <option key={u} value={u}>{u}</option>)}
                </select>
              </label>
              <TextField id="esp" label="Selling price (TSh)" type="number" value={String(edit.selling_price)} onChange={(e) => setEdit({ ...edit, selling_price: e.target.value })} />
              <label className="admin-field"><span>Requires approved prescription (Rx)</span>
                <input type="checkbox" checked={!!edit.requires_prescription} onChange={(e) => setEdit({ ...edit, requires_prescription: e.target.checked })} />
              </label>
              <TextField id="edesc" label="Description" value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} />
            </div>
            <div style={{ marginTop: 12 }}><button className="admin-primary-button" type="submit" disabled={saving}>{saving ? "Saving..." : "Save changes"}</button></div>
          </form>
        </Card>
      ) : null}

      {canManage ? (
        <Card className="admin-chart-card">
          <div className="admin-card-heading"><div><h2>Add stock</h2><p>Batch number and expiry are required. Expiry must be in the future.</p></div></div>
          <form onSubmit={onAddStock}>
            {isPieceUnit ? (
              <div className="admin-form-grid">
                <TextField id="tp" label="Total packages" type="number" value={stockForm.total_packages} onChange={(e) => setStockForm({ ...stockForm, total_packages: e.target.value })} required />
                <TextField id="pp" label="Pieces per package" type="number" value={stockForm.package_size} onChange={(e) => setStockForm({ ...stockForm, package_size: e.target.value })} required />
                <div className="admin-field"><span>Quantity to submit (computed)</span><input readOnly value={String(computedQty)} /></div>
              </div>
            ) : (
              <div className="admin-form-grid">
                <TextField id="q" label="Quantity to add" type="number" value={stockForm.quantity} onChange={(e) => setStockForm({ ...stockForm, quantity: e.target.value })} required />
                <div className="admin-field"><span>Quantity to submit (computed)</span><input readOnly value={String(computedQty)} /></div>
              </div>
            )}
            <TextField id="bn2" label="Batch number" value={stockForm.batch_no} onChange={(e) => setStockForm({ ...stockForm, batch_no: e.target.value })} required />
            <label className="admin-field"><span>Expiry date</span><input type="date" value={stockForm.expiry_date} onChange={(e) => setStockForm({ ...stockForm, expiry_date: e.target.value })} required /></label>
            <div style={{ marginTop: 12 }}><button className="admin-primary-button" type="submit">Add stock</button></div>
          </form>
        </Card>
      ) : null}
    </div>
  );
}

export function StockScreen() {
  const { notify } = useToast();
  const { user } = useSession();
  const canManage = CAN_MANAGE(user);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<any[]>([]);
  const [movements, setMovements] = useState<any[]>([]);
  const [q, setQ] = useState("");
  const [lowOnly, setLowOnly] = useState(false);
  const [adj, setAdj] = useState<any>({ medicine_id: "", reason: "ADJUSTMENT_IN", quantity: "", notes: "" });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [sRes, mRes] = await Promise.all([listStock(q || undefined, lowOnly || undefined), listMovements()]);
      setRows(dataOf<any[]>(sRes));
      setMovements(dataOf<any[]>(mRes));
      setError(null);
    } catch (e: any) {
      setError(e?.message ?? "Failed to load stock.");
    } finally {
      setLoading(false);
    }
  }, [q, lowOnly]);
  useEffect(() => { void load(); }, [load]);

  const onAdjust = async (e: any) => {
    e.preventDefault();
    try {
      await adjustStock({ ...adj, medicine_id: Number(adj.medicine_id), quantity: Number(adj.quantity) });
      notify("success", "Adjustment recorded.");
      setAdj({ medicine_id: "", reason: "ADJUSTMENT_IN", quantity: "", notes: "" });
      await load();
    } catch (err: any) {
      notify("error", err?.message ?? "Could not adjust stock.");
    }
  };

  return (
    <div className="admin-workspace">
      <div className="admin-page-header"><div><p className="admin-eyebrow">Medicines</p><h1>Stock</h1><p>Stock list (low_only = quantity &lt;= 10) and movement ledger.</p></div></div>
      {error ? <ErrorState message={error} onRetry={() => void load()} /> : null}
      {loading ? <Skeleton lines={6} /> : (
        <>
          <Card className="admin-table-card">
            <div className="admin-card-heading">
              <div><h2>Stock list</h2><p>Current stock per medicine.</p></div>
              <div>
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search..." style={{ padding: "10px 12px", border: "1px solid #dbe3ef", borderRadius: 10 }} />
                <label><input type="checkbox" checked={lowOnly} onChange={(e) => setLowOnly(e.target.checked)} /> Low only (≤ 10)</label>
              </div>
            </div>
            {rows.length === 0 ? <EmptyState title="No stock" description="No medicines found." /> : (
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead><tr><th>Medicine</th><th>Unit</th><th>Stock</th></tr></thead>
                  <tbody>
                    {rows.map((m: any) => (
                      <tr key={m.id}><td><b>{m.name}</b></td><td>{m.unit_of_measure || "-"}</td><td>{m.stock ?? 0}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
          {canManage ? (
            <Card className="admin-chart-card">
              <div className="admin-card-heading"><div><h2>Adjust stock</h2><p>COUNT, DAMAGED, LOST, EXPIRED, ADJUSTMENT_IN, ADJUSTMENT_OUT.</p></div></div>
              <form onSubmit={onAdjust}>
                <div className="admin-form-grid">
                  <label className="admin-field"><span>Medicine</span>
                    <select value={adj.medicine_id} onChange={(e) => setAdj({ ...adj, medicine_id: e.target.value })}>
                      <option value="">Select medicine...</option>
                      {rows.map((m: any) => <option key={m.id} value={m.id}>{m.name}</option>)}
                    </select>
                  </label>
                  <label className="admin-field"><span>Reason</span>
                    <select value={adj.reason} onChange={(e) => setAdj({ ...adj, reason: e.target.value })}>
                      {["COUNT", "DAMAGED", "LOST", "EXPIRED", "ADJUSTMENT_IN", "ADJUSTMENT_OUT"].map((r) => <option key={r} value={r}>{r}</option>)}
                    </select>
                  </label>
                  <TextField id="aq" label="Quantity" type="number" value={adj.quantity} onChange={(e) => setAdj({ ...adj, quantity: e.target.value })} required />
                  <TextField id="an" label="Notes" value={adj.notes} onChange={(e) => setAdj({ ...adj, notes: e.target.value })} />
                </div>
                <div style={{ marginTop: 12 }}><button className="admin-primary-button" type="submit">Apply adjustment</button></div>
              </form>
            </Card>
          ) : null}
          <Card className="admin-table-card">
            <div className="admin-card-heading"><div><h2>Movement ledger</h2><p>Stock movements.</p></div></div>
            {movements.length === 0 ? <EmptyState title="No movements" description="Stock movements will appear here." /> : (
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead><tr><th>Time</th><th>Medicine</th><th>Type</th><th>Qty</th><th>Reason</th></tr></thead>
                  <tbody>
                    {movements.map((m: any) => (
                      <tr key={m.id}>
                        <td>{new Date(m.created_at).toLocaleString()}</td>
                        <td>{m.medicine?.name || "-"}</td>
                        <td>{m.type}</td>
                        <td>{m.quantity}</td>
                        <td>{m.reason || "-"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}

export function CheckoutScreen() {
  const { notify } = useToast();
  const [rows, setRows] = useState<any[]>([]);
  const [medId, setMedId] = useState("");
  const [qty, setQty] = useState("1");
  const [prescId, setPrescId] = useState("");
  const selected = rows.find((m: any) => String(m.id) === String(medId));

  useEffect(() => {
    listStock().then((r: any) => setRows(dataOf<any[]>(r)));
  }, []);

  const onSubmit = async (e: any) => {
    e.preventDefault();
    try {
      await checkout({ items: [{ medicine_id: Number(medId), quantity: Number(qty) }], prescription_id: prescId ? Number(prescId) : undefined });
      notify("success", "Sale recorded.");
    } catch (err: any) {
      notify("error", err?.message ?? "Could not record sale.");
    }
  };

  return (
    <div className="admin-workspace">
      <div className="admin-page-header"><div><p className="admin-eyebrow">Checkout</p><h1>Sell / checkout</h1><p>Deducts stock (batch FIFO) and marks unit labels sold.</p></div></div>
      <form onSubmit={onSubmit}>
        <Card className="admin-chart-card">
          <div className="admin-form-grid">
            <label className="admin-field"><span>Medicine</span>
              <select value={medId} onChange={(e) => setMedId(e.target.value)}>
                <option value="">Select medicine...</option>
                {rows.map((m: any) => <option key={m.id} value={m.id}>{m.name} (stock {m.stock ?? 0})</option>)}
              </select>
            </label>
            <TextField id="cq" label="Quantity" type="number" value={qty} onChange={(e) => setQty(e.target.value)} required />
            {selected?.requires_prescription ? <TextField id="cp" label="Prescription ID" value={prescId} onChange={(e) => setPrescId(e.target.value)} required /> : null}
          </div>
          <div style={{ marginTop: 12 }}><button className="admin-primary-button" type="submit">Record sale</button></div>
        </Card>
      </form>
    </div>
  );
}


export function GenericPickerScreen() {
  const navigate = useNavigate();
  const location = useLocation();
  const returnTo = (location.state as any)?.returnTo || "/pharmacy/catalogue/new";
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("All");
  const categories = ["All", ...Array.from(new Set(TANZANIA_GENERICS.map((g) => g.category)))];
  const ql = q.trim().toLowerCase();
  const filtered = TANZANIA_GENERICS.filter((g) => (cat === "All" || g.category === cat) && (!ql || g.name.toLowerCase().includes(ql) || g.category.toLowerCase().includes(ql)));

  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">Medicines</p>
          <h1>Select generic (active ingredient)</h1>
          <p>Tanzania generic medicines reference list. Select one to return to the form.</p>
        </div>
        <button type="button" className="treat-back-btn" onClick={() => navigate(returnTo)}><ArrowLeft size={16} /> Back to form</button>
      </div>
      <Card className="admin-table-card">
        <div className="admin-card-heading">
          <div><h2>Generics</h2><p>{filtered.length} shown</p></div>
          <div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap"}}>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search generic..." style={{padding:"10px 12px",border:"1px solid #dbe3ef",borderRadius:10}} />
            <select value={cat} onChange={(e) => setCat(e.target.value)} style={{padding:"10px 12px",border:"1px solid #dbe3ef",borderRadius:10}}>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
        </div>
        {filtered.length === 0 ? <EmptyState title="No match" description="Try a different search." /> : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead><tr><th>Generic name</th><th>Category</th><th></th></tr></thead>
              <tbody>
                {filtered.map((g) => (
                  <tr key={g.category + "::" + g.name}>
                    <td><b>{g.name}</b></td>
                    <td>{g.category}</td>
                    <td><button type="button" className="admin-primary-button" onClick={() => navigate(returnTo, { state: { selectedGeneric: g.name } })}>Select</button></td>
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


export function MedicinePickerScreen() {
  const navigate = useNavigate();
  const location = useLocation();
  const returnTo = (location.state as any)?.returnTo || "/doctor/medical-treatment/new";
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    (async () => {
      try { const r = await listMedicines(q || undefined); setRows(dataOf<any[]>(r) || []); setError(null); }
      catch (e: any) { setError(e?.message ?? "Failed to load medicines."); }
      finally { setLoading(false); }
    })();
  }, [q]);
  const filtered = rows.filter((m: any) => {
    const s = q.trim().toLowerCase();
    if (!s) return true;
    return [m.name, m.generic_name, m.strength, m.category].some((v: any) => String(v || "").toLowerCase().includes(s));
  });
  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div><p className="admin-eyebrow">Prescription</p><h1>Select medicine</h1><p>Choose a medicine to return to the treatment form.</p></div>
        <button type="button" className="treat-back-btn" onClick={() => navigate(returnTo)}><ArrowLeft size={16} /> Back to form</button>
      </div>
      {error ? <ErrorState message={error} /> : null}
      <Card className="admin-table-card">
        <div className="admin-card-heading"><div><h2>Medicines</h2><p>{filtered.length} shown</p></div>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search medicine..." style={{padding:"10px 12px",border:"1px solid #dbe3ef",borderRadius:10}} />
        </div>
        {loading ? <Skeleton lines={4} /> : filtered.length === 0 ? <EmptyState title="No medicines" description="No medicines found." /> : (
          <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Name</th><th>Strength</th><th>Unit</th><th>Stock</th><th></th></tr></thead>
            <tbody>{filtered.map((m: any) => (
              <tr key={m.id}>
                <td><b>{m.name}</b><div style={{fontSize:12,color:"#64748b"}}>{m.generic_name || ""}</div></td>
                <td>{m.strength || "-"}</td>
                <td>{m.unit_of_measure || m.unit || "-"}</td>
                <td>{m.stock ?? m.quantity ?? 0}</td>
                <td><button type="button" className="admin-primary-button" onClick={() => navigate(returnTo, { state: { selectedMedicine: { id: m.id, name: m.name, strength: m.strength || "", unit: m.unit || "", unit_of_measure: m.unit_of_measure || m.unit || "" } } })}>Select</button></td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </Card>
    </div>
  );
}
