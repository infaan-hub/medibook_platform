import { useCallback, useEffect, useState, type FormEvent } from "react";
import { FlaskConical, Printer } from "lucide-react";
import { listLabOrders, updateLabOrder, type LabOrder } from "../api/lab-orders";
import { Button, Card, EmptyState, ErrorState, Skeleton, TextField } from "../components/ui";
import { useToast } from "../state/app-context";
import { useRealtimeSync } from "../realtime/socket";

function flag(order: LabOrder) {
  const v = Number(order.result_value);
  if (!order.result_value || Number.isNaN(v)) return "unknown";
  if (order.reference_min != null && v < order.reference_min) return "low";
  if (order.reference_max != null && v > order.reference_max) return "high";
  if (order.reference_min != null || order.reference_max != null) return "normal";
  return "unknown";
}

export function LabDashboardScreen({ section = "dashboard" }: { section?: "dashboard" | "orders" | "results" }) {
  const { notify } = useToast();
  const [rows, setRows] = useState<LabOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<LabOrder | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ status: "in_progress", result_value: "", result_notes: "" });

  const load = useCallback(async () => {
    setLoading(true);
    try { const res = await listLabOrders(); setRows((res.data ?? []) as any); setError(null); }
    catch (e: any) { setError(e?.message ?? "Failed to load lab orders."); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useRealtimeSync({ refresh: () => { void load(); }, events: ["platform.data.updated", "appointment.updated"] });

  function pick(o: LabOrder) {
    setSelected(o);
    setForm({ status: o.status || "in_progress", result_value: o.result_value || "", result_notes: o.result_notes || "" });
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setSaving(true);
    try {
      await updateLabOrder(selected.id, { status: form.status as any, result_value: form.result_value, result_notes: form.result_notes });
      notify("success", "Lab order updated.");
      await load();
    } catch (err: any) { notify("error", err?.message ?? "Update failed."); }
    finally { setSaving(false); }
  }

  function printReport(o: LabOrder) {
    const w = window.open("", "_blank", "width=600,height=700");
    if (!w) return;
    const patient = (o as any).patient_name || `Patient #${o.patient}`;
    w.document.write(`<html><body style="font-family:Arial;padding:24px"><h2>MediBook Lab Report</h2><p><b>Patient:</b> ${patient}</p><p><b>Test:</b> ${o.test_name}</p><p><b>Status:</b> ${o.status}</p><p><b>Result:</b> ${o.result_value || "-"} ${o.unit || ""}</p><p><b>Reference:</b> ${o.reference_min ?? "-"} - ${o.reference_max ?? "-"} ${o.unit || ""}</p><p><b>Flag:</b> ${flag(o)}</p><p><b>Notes:</b> ${o.result_notes || "-"}</p><p><b>Date:</b> ${new Date().toLocaleString()}</p><script>window.print()</script></body></html>`);
    w.document.close();
  }

  return <div className="page coordinator-doctors">
    <div className="page__header"><div><h1 className="page__title">Medical Laboratory (MLT)</h1><p className="page__subtitle">Receive orders, track samples, enter/verify results, and print reports.</p></div></div>
    <div style={{display:"grid", gap:16, gridTemplateColumns:"repeat(auto-fit,minmax(320px,1fr))"}}>
      {(section === "dashboard" || section === "orders") && <Card style={{padding:16}}>
        <h2><FlaskConical size={18}/> Lab order queue</h2>
        {error && <ErrorState message={error} onRetry={()=>void load()} />}
        {loading ? <Skeleton lines={5} /> : rows.length===0 ? <EmptyState title="No lab orders" description="Doctor-ordered lab tests will appear here." /> : (
          <div style={{display:"grid", gap:8, marginTop:10, maxHeight:500, overflow:"auto"}}>
            {rows.map((o)=> (
              <button key={o.id} type="button" onClick={()=>pick(o)} style={{textAlign:"left", padding:10, border:selected?.id===o.id?"2px solid #2563eb":"1px solid #ddd", borderRadius:8, background:"#fff"}}>
                <b>{o.test_name}</b> <span style={{opacity:.7}}>#{o.id}</span>
                <div style={{fontSize:12,opacity:.75}}>Patient: {(o as any).patient_name || o.patient} • Status: {o.status}</div>
                <div style={{fontSize:12,opacity:.75}}>Result: {o.result_value || "Pending"} {o.unit || ""}</div>
              </button>
            ))}
          </div>
        )}
      </Card>}

      {(section === "dashboard" || section === "results") && <Card style={{padding:16}}>
        <h2>Result entry / verification</h2>
        {!selected ? <p style={{opacity:.75}}>Select a lab order.</p> : (
          <form onSubmit={submit}>
            <p><b>{selected.test_name}</b> — {(selected as any).patient_name || `Patient #${selected.patient}`}</p>
            <p style={{fontSize:13,opacity:.75}}>Reference: {selected.reference_min ?? "-"} to {selected.reference_max ?? "-"} {selected.unit || ""}</p>
            <div className="admin-form-grid">
              <label className="admin-field"><span>Status</span>
                <select value={form.status} onChange={(e)=>setForm({...form, status:e.target.value})}>
                  <option value="ordered">Ordered</option>
                  <option value="in_progress">In progress / sample collected</option>
                  <option value="resulted">Resulted / verified</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </label>
              <TextField id="rv" label={`Result value (${selected.unit || "value"})`} value={form.result_value} onChange={(e)=>setForm({...form, result_value:e.target.value})} />
              <TextField id="rn" label="Result notes" value={form.result_notes} onChange={(e)=>setForm({...form, result_notes:e.target.value})} />
            </div>
            <div style={{display:"flex", gap:8, marginTop:12}}>
              <Button type="submit" disabled={saving}>{saving?"Saving...":"Save result"}</Button>
              <Button type="button" variant="secondary" onClick={()=>printReport(selected)}><Printer size={14}/> Print report</Button>
            </div>
          </form>
        )}
      </Card>}
    </div>
  </div>;
}
