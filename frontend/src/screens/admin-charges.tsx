import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, BadgeDollarSign, BedDouble, FlaskConical, Package, Pill, Stethoscope, Wrench } from "lucide-react";
import { apiGet, apiPost } from "../api/client";
import { listMedicines, saveMedicine, saveBatch } from "../api/pharmacy";
import { listEquipment, getEquipment, createEquipment, updateEquipment, addEquipmentStock } from "../api/equipment";
import { Card, EmptyState, ErrorState, Skeleton } from "../components/ui";
import { useToast } from "../state/app-context";

const tsh = (n: any) => `TSh ${Number(n || 0).toLocaleString()}`;

export function AdminChargesHomeScreen() {
  const cards = [
    { to: "/admin/charges/consult", title: "Consultation fee", desc: "Set consultation charge.", icon: <Stethoscope size={20} /> },
    { to: "/admin/charges/home-service", title: "Home service fee", desc: "Set home service charge.", icon: <Stethoscope size={20} /> },
    { to: "/admin/charges/rch", title: "RCH fee", desc: "Set RCH service charge.", icon: <Stethoscope size={20} /> },
    { to: "/admin/charges/psychological", title: "Psychological fee", desc: "Set psychological service charge.", icon: <Stethoscope size={20} /> },
    { to: "/admin/charges/physiotherapy", title: "Physiotherapy fee", desc: "Set physiotherapy charge.", icon: <Stethoscope size={20} /> },
    { to: "/admin/charges/emergency", title: "Emergency fee", desc: "Set emergency service charge.", icon: <Stethoscope size={20} /> },
    { to: "/admin/charges/medicine", title: "Medicine fees & stock", desc: "Set medicine prices and add stock.", icon: <Pill size={20} /> },
    { to: "/admin/charges/procedure/equip", title: "Medical procedure / equipment", desc: "Set equipment stock and price.", icon: <Wrench size={20} /> },
    { to: "/admin/charges/stay", title: "Bed / stay fee", desc: "Set inpatient bed day charge.", icon: <BedDouble size={20} /> },
    { to: "/admin/charges/tests", title: "Vital / test fees", desc: "Set charges for tests and vitals.", icon: <FlaskConical size={20} /> },
  ];
  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">Admin</p>
          <h1>Charges & Fees</h1>
          <p>Set service charges and prices.</p>
        </div>
        <div style={{ display:"flex", gap:8 }}><Link to="/admin" className="admin-outline-button"><ArrowLeft size={16} /> Back</Link></div>
      </div>
      <div className="admin-dashboard-grid">
        {cards.map((c) => (
          <Link key={c.to} to={c.to} style={{ textDecoration: "none", color: "inherit" }}>
            <Card className="admin-chart-card" style={{ height: "100%" }}>
              <div className="admin-card-heading">
                <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                  <span style={{ color: "#0f766e" }}>{c.icon}</span>
                  <div><h2 style={{ margin: 0 }}>{c.title}</h2><p style={{ margin: "4px 0 0" }}>{c.desc}</p></div>
                </div>
              </div>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}

function useTariffs() {
  const [tariffs, setTariffs] = useState<any[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = async () => {
    setError(null);
    try {
      const res = await apiGet<any>("/visit-billing/?scope=tariffs");
      const v = (res as any)?.data ?? [];
      setTariffs(Array.isArray(v) ? v : []);
    } catch (e: any) { setError(e?.message ?? "Failed to load tariffs."); }
  };
  useEffect(() => { void load(); }, []);
  return { tariffs, error, reload: load, setTariffs };
}

function TariffEditor({ code, label, title, description }: { code: string; label: string; title: string; description: string }) {
  const { notify } = useToast();
  const { tariffs, error, reload } = useTariffs();
  const [price, setPrice] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const t = (tariffs || []).find((x: any) => x.code === code);
    if (t) setPrice(String(t.unit_price ?? ""));
  }, [tariffs, code]);
  const current = (tariffs || []).find((x: any) => x.code === code);
  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div><p className="admin-eyebrow">Admin / Charges</p><h1>{title}</h1><p>{description}</p></div>
        <div style={{ display:"flex", gap:8 }}><Link to="/admin/charges" className="admin-outline-button"><ArrowLeft size={16} /> Back</Link></div>
      </div>
      <Card className="admin-table-card">
        {error ? <ErrorState message={error} onRetry={() => void reload()} /> : !tariffs ? <Skeleton lines={4} /> : (
          <form onSubmit={async (e) => { e.preventDefault(); setBusy(true); try { await apiPost("/visit-billing/", { action: "tariff", code, label, unit_price: Number(price || 0) }); notify("success", "Charge saved."); await reload(); } catch (err: any) { notify("error", err?.message ?? "Failed to save charge."); } finally { setBusy(false); } }} style={{ display:"grid", gap:12, maxWidth: 420 }}>
            <div><div className="admin-eyebrow">Current price</div><div style={{ fontSize: 20, fontWeight: 700 }}>{current ? tsh(current.unit_price) : "Not set"}</div></div>
            <label>Price (TSh)<input className="field__input" type="number" min="0" step="1" value={price} onChange={(e) => setPrice(e.target.value)} required /></label>
            <div><button className="admin-primary-button" disabled={busy} type="submit">{busy ? "Saving..." : "Save charge"}</button></div>
          </form>
        )}
      </Card>
    </div>
  );
}

export function AdminConsultChargeScreen() {
  return <TariffEditor code="consultation" label="Consultation fee" title="Consultation fee" description="Set the consultation charge used for visits." />;
}

export function AdminStayChargeScreen() {
  return <TariffEditor code="bed_day" label="Bed day fee" title="Bed / stay fee" description="Set the inpatient bed/stay daily charge." />;
}

export function AdminHomeServiceChargeScreen() {
  return <TariffEditor code="home_service" label="Home service fee" title="Home service fee" description="Set the home service charge." />;
}

export function AdminRchChargeScreen() {
  return <TariffEditor code="rch" label="RCH fee" title="RCH fee" description="Set the RCH service charge." />;
}

export function AdminPsychologicalChargeScreen() {
  return <TariffEditor code="psychological" label="Psychological fee" title="Psychological fee" description="Set the psychological service charge." />;
}

export function AdminPhysiotherapyChargeScreen() {
  return <TariffEditor code="physiotherapy" label="Physiotherapy fee" title="Physiotherapy fee" description="Set the physiotherapy charge." />;
}

export function AdminEmergencyChargeScreen() {
  return <TariffEditor code="emergency" label="Emergency fee" title="Emergency fee" description="Set the emergency service charge." />;
}

export function AdminMedicineChargesScreen() {
  const navigate = useNavigate();
  const [rows, setRows] = useState<any[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  useEffect(() => {
    let alive = true;
    (async () => {
      try { const res = await listMedicines(); if (alive) setRows((res as any)?.data ?? []); }
      catch (e: any) { if (alive) setError(e?.message ?? "Failed to load medicines."); }
    })();
    return () => { alive = false; };
  }, []);
  const filtered = (rows || []).filter((m: any) => !q.trim() || `${m.name} ${m.generic_name || ""} ${m.category || ""}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div><p className="admin-eyebrow">Admin / Charges</p><h1>Medicine fees & stock</h1><p>Set medicine price and manage stock.</p></div>
        <div style={{ display:"flex", gap:8 }}><Link to="/admin/charges" className="admin-outline-button"><ArrowLeft size={16} /> Back</Link></div>
      </div>
      <Card className="admin-table-card">
        <div className="admin-card-heading"><div><h2>Medicines</h2></div><input value={q} onChange={(e)=>setQ(e.target.value)} placeholder="Search medicine..." style={{ padding: "10px 12px", border: "1px solid #dbe3ef", borderRadius: 10, width: "min(220px,100%)" }} /></div>
        {error ? <ErrorState message={error} /> : !rows ? <Skeleton lines={5} /> : filtered.length === 0 ? <EmptyState title="No medicines" description="No medicines found." /> : (
          <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Medicine</th><th>Category</th><th>Stock</th><th>Price</th></tr></thead><tbody>
            {filtered.map((m:any) => (
              <tr key={m.id} className="doctor-prescription-list__row" role="link" tabIndex={0} onClick={() => navigate(`/admin/charges/medicine/${m.id}`)} onKeyDown={(e)=>{ if(e.key==="Enter"||e.key===" "){e.preventDefault(); navigate(`/admin/charges/medicine/${m.id}`);} }}>
                <td>{m.name}</td><td>{m.category || "-"}</td><td>{m.stock ?? m.quantity ?? 0}</td><td>{tsh(m.selling_price ?? 0)}</td>
              </tr>
            ))}
          </tbody></table></div>
        )}
      </Card>
    </div>
  );
}

export function AdminMedicineChargeDetailScreen() {
  const { id } = useParams();
  const { notify } = useToast();
  const [med, setMed] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<any>({});
  const [batch, setBatch] = useState({ batch_number: "", quantity: "", expiry_date: "", purchase_price: "" });
  const load = async () => {
    try {
      const res = await listMedicines();
      const rows = (res as any)?.data ?? [];
      const found = rows.find((m: any) => String(m.id) === String(id));
      if (!found) throw new Error("Medicine not found.");
      setMed(found);
      setForm({
        name: found.name || "",
        generic_name: found.generic_name || "",
        category: found.category || "",
        form: found.form || "",
        strength: found.strength || "",
        unit: found.unit || "",
        unit_of_measure: found.unit_of_measure || "",
        manufacturer: found.manufacturer || "",
        barcode: found.barcode || "",
        reorder_level: found.reorder_level ?? 0,
        selling_price: found.selling_price ?? 0,
        requires_prescription: !!found.requires_prescription,
        description: found.description || "",
        total_packages: found.total_packages ?? "",
        package_size: found.package_size ?? "",
        is_active: found.is_active !== false,
      });
      setError(null);
    } catch (e: any) { setError(e?.message ?? "Failed to load medicine."); }
  };
  useEffect(() => { void load(); }, [id]);
  if (error) return <div className="admin-workspace"><ErrorState message={error} /></div>;
  if (!med) return <div className="admin-workspace"><Skeleton lines={6} /></div>;
  const set = (k: string, v: any) => setForm((f: any) => ({ ...f, [k]: v }));
  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div><p className="admin-eyebrow">Admin / Charges / Medicine</p><h1>{med.name}</h1><p>Full medicine information, price and stock.</p></div>
        <div style={{ display:"flex", gap:8 }}><Link to="/admin/charges/medicine" className="admin-outline-button"><ArrowLeft size={16} /> Back</Link></div>
      </div>

      <Card className="admin-table-card">
        <div className="admin-card-heading"><div><h2>Medicine information</h2><p>Current details (type/generic as pharmacy).</p></div></div>
        <div className="ipd-info-grid">
          <div className="ipd-info-item"><span className="ipd-info-item__label">Name</span><strong className="ipd-info-item__value">{med.name || "-"}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">Generic name</span><strong className="ipd-info-item__value">{med.generic_name || "-"}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">Category</span><strong className="ipd-info-item__value">{med.category || "-"}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">Form</span><strong className="ipd-info-item__value">{med.form || "-"}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">Strength</span><strong className="ipd-info-item__value">{med.strength || "-"}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">Unit</span><strong className="ipd-info-item__value">{med.unit || "-"}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">Unit of measure</span><strong className="ipd-info-item__value">{med.unit_of_measure || "-"}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">Manufacturer</span><strong className="ipd-info-item__value">{med.manufacturer || "-"}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">Barcode</span><strong className="ipd-info-item__value">{med.barcode || "-"}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">Selling price</span><strong className="ipd-info-item__value">{tsh(med.selling_price ?? 0)}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">Stock (batches)</span><strong className="ipd-info-item__value">{med.stock ?? med.quantity ?? 0}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">Reorder level</span><strong className="ipd-info-item__value">{med.reorder_level ?? 0}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">Requires prescription</span><strong className="ipd-info-item__value">{med.requires_prescription ? "Yes" : "No"}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">Status</span><strong className="ipd-info-item__value">{med.is_active === false ? "Inactive" : "Active"}</strong></div>
        </div>
      </Card>

      <Card className="admin-table-card">
        <div className="admin-card-heading"><div><h2>Edit medicine information</h2><p>Update medicine details and price.</p></div></div>
        <form onSubmit={async (e)=>{ e.preventDefault(); setBusy(true); try { await saveMedicine({ id: med.id, ...form, reorder_level: Number(form.reorder_level||0), selling_price: Number(form.selling_price||0), total_packages: form.total_packages === "" ? null : Number(form.total_packages||0), package_size: form.package_size === "" ? null : Number(form.package_size||0) }); notify("success","Medicine saved."); await load(); } catch(err:any){ notify("error", err?.message ?? "Failed to save medicine."); } finally { setBusy(false); } }} style={{ display:"grid", gap:10, gridTemplateColumns:"repeat(auto-fit,minmax(220px,1fr))" }}>
          <label>Name<input className="field__input" value={form.name} onChange={(e)=>set("name",e.target.value)} required /></label>
          <label>Generic name<input className="field__input" value={form.generic_name} onChange={(e)=>set("generic_name",e.target.value)} /></label>
          <label>Category<input className="field__input" value={form.category} onChange={(e)=>set("category",e.target.value)} /></label>
          <label>Form<input className="field__input" value={form.form} onChange={(e)=>set("form",e.target.value)} placeholder="Tablet / Syrup / Injection..." /></label>
          <label>Strength<input className="field__input" value={form.strength} onChange={(e)=>set("strength",e.target.value)} placeholder="e.g. 500mg" /></label>
          <label>Unit<input className="field__input" value={form.unit} onChange={(e)=>set("unit",e.target.value)} placeholder="e.g. tablet, ml" /></label>
          <label>Type / Unit of measure<select className="field__input" value={form.unit_of_measure} onChange={(e)=>set("unit_of_measure",e.target.value)}><option value="">Select type</option><option value="each">Each</option><option value="tablet">Tablet</option><option value="capsule">Capsule</option><option value="strip">Strip</option><option value="bottle">Bottle</option><option value="ml">ml</option><option value="box">Box</option><option value="pack">Pack</option></select></label>
          <label>Manufacturer<input className="field__input" value={form.manufacturer} onChange={(e)=>set("manufacturer",e.target.value)} /></label>
          <label>Barcode<input className="field__input" value={form.barcode} onChange={(e)=>set("barcode",e.target.value)} /></label>
          <label>Reorder level<input className="field__input" type="number" min="0" value={form.reorder_level} onChange={(e)=>set("reorder_level",e.target.value)} /></label>
          <label>Selling price (TSh)<input className="field__input" type="number" min="0" step="0.01" value={form.selling_price} onChange={(e)=>set("selling_price",e.target.value)} /></label>
          <label>Total packages<input className="field__input" type="number" min="0" value={form.total_packages} onChange={(e)=>set("total_packages",e.target.value)} /></label>
          <label>Package size<input className="field__input" type="number" min="0" value={form.package_size} onChange={(e)=>set("package_size",e.target.value)} /></label>
          <label style={{ display:"flex", gap:8, alignItems:"center" }}><input type="checkbox" checked={!!form.requires_prescription} onChange={(e)=>set("requires_prescription",e.target.checked)} /> Requires prescription</label>
          <label style={{ display:"flex", gap:8, alignItems:"center" }}><input type="checkbox" checked={!!form.is_active} onChange={(e)=>set("is_active",e.target.checked)} /> Active</label>
          <label style={{ gridColumn:"1/-1" }}>Description<textarea className="field__input" value={form.description} onChange={(e)=>set("description",e.target.value)} rows={3} /></label>
          <div style={{ gridColumn:"1/-1" }}><button className="admin-primary-button" disabled={busy} type="submit">{busy?"Saving...":"Save medicine"}</button></div>
        </form>
      </Card>

      <Card className="admin-table-card">
        <div className="admin-card-heading"><div><h2>Add stock batch</h2></div></div>
        <form onSubmit={async (e)=>{ e.preventDefault(); setBusy(true); try { await saveBatch({ medicine_id: med.id, batch_number: batch.batch_number.trim(), quantity: Number(batch.quantity||0), received_qty: Number(batch.quantity||0), expiry_date: batch.expiry_date, purchase_price: Number(batch.purchase_price||0) }); notify("success","Stock added."); setBatch({ batch_number:"", quantity:"", expiry_date:"", purchase_price:"" }); await load(); } catch(err:any){ notify("error", err?.message ?? "Failed to add stock."); } finally { setBusy(false); } }} style={{ display:"grid", gap:10, maxWidth:420 }}>
          <label>Batch number<input className="field__input" value={batch.batch_number} onChange={(e)=>setBatch(b=>({...b,batch_number:e.target.value}))} required /></label>
          <label>Quantity<input className="field__input" type="number" min="1" value={batch.quantity} onChange={(e)=>setBatch(b=>({...b,quantity:e.target.value}))} required /></label>
          <label>Expiry date<input className="field__input" type="date" value={batch.expiry_date} onChange={(e)=>setBatch(b=>({...b,expiry_date:e.target.value}))} required /></label>
          <label>Purchase price (TSh)<input className="field__input" type="number" min="0" step="0.01" value={batch.purchase_price} onChange={(e)=>setBatch(b=>({...b,purchase_price:e.target.value}))} /></label>
          <div><button className="admin-primary-button" disabled={busy} type="submit">{busy?"Saving...":"Add stock"}</button></div>
        </form>
      </Card>
    </div>
  );
}

export function AdminProcedureEquipChargesScreen() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const [rows, setRows] = useState<any[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ name: "", kind: "procedure", price: "", stock: "" });
  const load = async () => { try { const res = await listEquipment(); setRows((res as any)?.data ?? []); setError(null); } catch (e:any) { setError(e?.message ?? "Failed to load equipment."); } };
  useEffect(() => { void load(); }, []);
  const filtered = (rows || []).filter((r:any)=> !q.trim() || `${r.name} ${r.type || ""} ${r.category || ""}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div><p className="admin-eyebrow">Admin / Charges</p><h1>Medical procedure / equipment</h1><p>Manage equipment stock and price.</p></div>
        <div style={{ display:"flex", gap:8 }}><Link to="/admin/charges" className="admin-outline-button"><ArrowLeft size={16} /> Back</Link></div>
      </div>
      <Card className="admin-table-card">
        <div className="admin-card-heading"><div><h2>Add equipment</h2><p>Create new procedure/medical equipment with stock and price.</p></div></div>
        <form onSubmit={async (e)=>{ e.preventDefault(); if(!form.name.trim()) return; setBusy(true); try { await createEquipment({ name: form.name.trim(), kind: form.kind, price: Number(form.price||0), stock: Number(form.stock||0) }); notify("success","Equipment added."); setForm({ name:"", kind:"procedure", price:"", stock:"" }); await load(); } catch(err:any){ notify("error", err?.message ?? "Failed to add equipment."); } finally { setBusy(false); } }} style={{ display:"flex", gap:8, flexWrap:"wrap", alignItems:"end" }}>
          <label>Name<input className="field__input" value={form.name} onChange={(e)=>setForm(f=>({...f,name:e.target.value}))} required /></label>
          <label>Type<select className="field__input" value={form.kind} onChange={(e)=>setForm(f=>({...f,kind:e.target.value}))}><option value="procedure">Procedure</option><option value="vital">Vital</option><option value="test">Test</option></select></label>
          <label>Price (TSh)<input className="field__input" type="number" min="0" step="0.01" value={form.price} onChange={(e)=>setForm(f=>({...f,price:e.target.value}))} /></label>
          <label>Stock<input className="field__input" type="number" min="0" step="1" value={form.stock} onChange={(e)=>setForm(f=>({...f,stock:e.target.value}))} /></label>
          <button className="admin-primary-button" disabled={busy} type="submit">{busy?"Saving...":"Add equipment"}</button>
        </form>
      </Card>
      <Card className="admin-table-card">
        <div className="admin-card-heading"><div><h2>Equipment</h2></div><input value={q} onChange={(e)=>setQ(e.target.value)} placeholder="Search equipment..." style={{ padding: "10px 12px", border: "1px solid #dbe3ef", borderRadius: 10, width: "min(220px,100%)" }} /></div>
        {error ? <ErrorState message={error} /> : !rows ? <Skeleton lines={5} /> : filtered.length === 0 ? <EmptyState title="No equipment" description="No equipment found." /> : (
          <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Name</th><th>Type</th><th>Stock</th><th>Unit price</th></tr></thead><tbody>
            {filtered.map((r:any)=> (
              <tr key={r.id} className="doctor-prescription-list__row" role="link" tabIndex={0} onClick={() => navigate(`/admin/charges/procedure/equip/${r.id}`)} onKeyDown={(e)=>{ if(e.key==="Enter"||e.key===" "){e.preventDefault(); navigate(`/admin/charges/procedure/equip/${r.id}`);} }}>
                <td>{r.name}</td><td>{r.kind || r.category || "-"}</td><td>{r.stock ?? 0}</td><td>{tsh(r.price ?? 0)}</td>
              </tr>
            ))}
          </tbody></table></div>
        )}
      </Card>
    </div>
  );
}

export function AdminProcedureEquipChargeDetailScreen() {
  const { id } = useParams();
  const { notify } = useToast();
  const [row, setRow] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [price, setPrice] = useState("");
  const [qty, setQty] = useState("");
  const [busy, setBusy] = useState(false);
  const load = async () => {
    try { const res = await getEquipment(Number(id)); const d = (res as any)?.data ?? null; if (!d) throw new Error("Equipment not found."); setRow(d); setPrice(String(d.price ?? 0)); setError(null); }
    catch (e:any) { setError(e?.message ?? "Failed to load equipment."); }
  };
  useEffect(() => { void load(); }, [id]);
  if (error) return <div className="admin-workspace"><ErrorState message={error} /></div>;
  if (!row) return <div className="admin-workspace"><Skeleton lines={6} /></div>;
  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div><p className="admin-eyebrow">Admin / Charges / Equipment</p><h1>{row.name}</h1><p>Set price and add stock.</p></div>
        <div style={{ display:"flex", gap:8 }}><Link to="/admin/charges/procedure/equip" className="admin-outline-button"><ArrowLeft size={16} /> Back</Link></div>
      </div>
      <Card className="admin-table-card">
        <div className="admin-card-heading"><div><h2>Equipment price</h2></div></div>
        <form onSubmit={async (e)=>{ e.preventDefault(); setBusy(true); try { await updateEquipment(row.id, { price: Number(price||0) }); notify("success","Price saved."); await load(); } catch(err:any){ notify("error", err?.message ?? "Failed to save price."); } finally { setBusy(false); } }} style={{ display:"grid", gap:10, maxWidth:420 }}>
          <div><div className="admin-eyebrow">Current stock</div><strong>{row.stock ?? 0}</strong></div>
          <label>Unit price (TSh)<input className="field__input" type="number" min="0" step="0.01" value={price} onChange={(e)=>setPrice(e.target.value)} /></label>
          <div><button className="admin-primary-button" disabled={busy} type="submit">{busy?"Saving...":"Save price"}</button></div>
        </form>
      </Card>
      <Card className="admin-table-card">
        <div className="admin-card-heading"><div><h2>Add stock</h2></div></div>
        <form onSubmit={async (e)=>{ e.preventDefault(); setBusy(true); try { await addEquipmentStock(row.id, { quantity: Number(qty||0) }); notify("success","Stock added."); setQty(""); await load(); } catch(err:any){ notify("error", err?.message ?? "Failed to add stock."); } finally { setBusy(false); } }} style={{ display:"grid", gap:10, maxWidth:420 }}>
          <label>Quantity to add<input className="field__input" type="number" min="1" value={qty} onChange={(e)=>setQty(e.target.value)} required /></label>
          <div><button className="admin-primary-button" disabled={busy} type="submit">{busy?"Saving...":"Add stock"}</button></div>
        </form>
      </Card>
    </div>
  );
}

export function AdminTestVitalChargesScreen() {
  const { notify } = useToast();
  const { tariffs, error, reload } = useTariffs();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"lab" | "vital">("lab");
  const [price, setPrice] = useState("");
  const [busy, setBusy] = useState(false);
  const rows = (tariffs || []).filter((t:any) => String(t.code).startsWith("lab:") || String(t.code) === "vital" || String(t.code).startsWith("vital:"));
  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div><p className="admin-eyebrow">Admin / Charges</p><h1>Vital / test fees</h1><p>Set charges for lab tests and vitals.</p></div>
        <div style={{ display:"flex", gap:8 }}><Link to="/admin/charges" className="admin-outline-button"><ArrowLeft size={16} /> Back</Link></div>
      </div>
      <Card className="admin-table-card">
        <div className="admin-card-heading"><div><h2>Add / update fee</h2></div></div>
        <form onSubmit={async (e)=>{ e.preventDefault(); const n = name.trim(); if(!n) return; const code = kind === "lab" ? `lab:${n.toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_+|_+$/g,'')}` : (n.toLowerCase()==='vital' ? 'vital' : `vital:${n.toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_+|_+$/g,'')}`); setBusy(true); try { await apiPost("/visit-billing/", { action:"tariff", code, label: n, unit_price: Number(price||0) }); notify("success","Fee saved."); setName(""); setPrice(""); await reload(); } catch(err:any){ notify("error", err?.message ?? "Failed to save fee."); } finally { setBusy(false); } }} style={{ display:"flex", gap:8, flexWrap:"wrap", alignItems:"end" }}>
          <label>Type<select className="field__input" value={kind} onChange={(e)=>setKind(e.target.value as any)}><option value="lab">Lab test</option><option value="vital">Vital</option></select></label>
          <label>Name<input className="field__input" value={name} onChange={(e)=>setName(e.target.value)} placeholder={kind === "lab" ? "e.g. Malaria test" : "e.g. Blood pressure"} required /></label>
          <label>Price (TSh)<input className="field__input" type="number" min="0" step="1" value={price} onChange={(e)=>setPrice(e.target.value)} required /></label>
          <button className="admin-primary-button" disabled={busy} type="submit">{busy?"Saving...":"Save fee"}</button>
        </form>
      </Card>
      <Card className="admin-table-card">
        <div className="admin-card-heading"><div><h2>Configured test/vital fees</h2></div></div>
        {error ? <ErrorState message={error} /> : !tariffs ? <Skeleton lines={4} /> : rows.length === 0 ? <EmptyState title="No fees set" description="Add a lab test or vital fee above." /> : (
          <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Type</th><th>Name</th><th>Code</th><th>Price</th></tr></thead><tbody>
            {rows.map((t:any)=> (<tr key={t.code}><td>{String(t.code).startsWith("lab:") ? "Lab test" : "Vital"}</td><td>{t.label}</td><td>{t.code}</td><td>{tsh(t.unit_price)}</td></tr>))}
          </tbody></table></div>
        )}
      </Card>
    </div>
  );
}
