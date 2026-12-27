import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { apiGet, apiPost } from "../api/client";
import { checkIn } from "../api/queue";
import { useSession, useToast } from "../state/app-context";

const tsh = (v: number) => "TSh " + Number(v || 0).toLocaleString();
const fetchBill = (id?: string) => apiGet<any>("/visit-billing/" + (id ? "?id=" + encodeURIComponent(id) : ""));
const action = (body: any) => apiPost<any>("/visit-billing/", body);
const newKey = () => crypto.randomUUID();

export function VisitBillingScreen() {
  const { id } = useParams();
  const { user } = useSession();
  const { notify } = useToast();
  const cashier = user?.role === "reception" || user?.role === "admin";
  const [data, setData] = useState<any>(null);
  const [tariffs, setTariffs] = useState<any[]>([]);
  const [checkIns, setCheckIns] = useState<any[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const paymentKey = useRef("");
  const load = useCallback(async () => {
    try {
      const res = await fetchBill(id);
      setData(res.data);
      if (!id && user?.role === "admin") setTariffs((await apiGet<any>("/visit-billing/?scope=tariffs")).data ?? []);
      if (!id && (user?.role === "reception" || user?.role === "admin")) setCheckIns((await apiGet<any>("/visit-billing/?scope=checkins")).data ?? []);
      setError("");
    } catch (e:any) { setError(e.message || "Could not load visit bills."); }
  }, [id, user?.role]);
  useEffect(() => { setData(null); void load(); }, [load]);
  async function submit(body:any) {
    if (busy) return false;
    setBusy(true);
    try {
      await action({ id: Number(id), ...body });
      notify("success", "Billing updated.");
      await load();
      return true;
    } catch (e:any) { notify("error", e.message || "Billing update failed."); return false; }
    finally { setBusy(false); }
  }
  if (error) return <div className="admin-workspace"><p>{error}</p><button onClick={()=>void load()}>Retry</button></div>;
  if (!data) return <div className="admin-workspace">Loading billing…</div>;
  if (!id) return <div className="admin-workspace">
    <h1>Visit billing</h1><p>One bill per appointment, walk-in or admission.</p>
    {cashier && checkIns.length > 0 && <section><h2>Appointment check-in</h2>
      {checkIns.map(a=><p key={a.id}>{[a.patient.first_name, a.patient.last_name].filter(Boolean).join(" ") || a.patient.username} · {a.start_time} · Appointment #{a.id}{" "}
        <button disabled={busy} onClick={async()=>{setBusy(true); try { await checkIn(a.id); notify("success","Checked in. Visit bill opened."); await load(); } catch(e:any) { notify("error",e.message); } finally {setBusy(false);} }}>Check in</button>
      </p>)}
    </section>}
    <table className="admin-table"><thead><tr><th>Visit</th><th>Patient ID</th><th>Total</th><th>Balance</th><th>Status</th><th></th></tr></thead>
      <tbody>{(data as any[]).map(b=><tr key={b.id}><td>{b.kind} #{b.admission_id ?? b.appointment_id}</td><td>{b.patient_id}</td><td>{tsh(b.total)}</td><td>{tsh(b.balance)}</td><td>{b.payment_status} · {b.percent}% {b.review_required ? "· Review required" : ""} {b.status === "closed" ? "· Closed" : ""}</td><td><Link to={"/billing/visits/"+b.id}>Open</Link></td></tr>)}</tbody>
    </table>
    {user?.role === "admin" && <section><h2>Tariffs</h2><p>Use consultation, bed_day or lab: followed by the normalized test name.</p>
      <form onSubmit={e=>{e.preventDefault(); const f=new FormData(e.currentTarget); void submit({action:"tariff",code:f.get("code"),label:f.get("label"),unit_price:Number(f.get("price"))});}}>
        <input name="code" placeholder="Tariff code" required /><input name="label" placeholder="Label" required /><input name="price" type="number" min="0" step="1" placeholder="TSh" required /><button disabled={busy}>Save tariff</button>
      </form>{tariffs.map(t=><p key={t.code}>{t.code} · {t.label} · {tsh(t.unit_price)}</p>)}
    </section>}
  </div>;
  const open = data.status === "open";
  return <div className="admin-workspace">
    <Link to="/billing/visits">Back to visit billing</Link>
    <h1>{data.kind} bill #{data.id}</h1>
    <p>{[data.patient?.first_name, data.patient?.last_name].filter(Boolean).join(" ") || data.patient?.username} · {data.admission_id ? "Admission #"+data.admission_id : "Appointment #"+data.appointment_id} · {data.status}</p>
    <h2>{data.payment_status} · {data.percent}% paid</h2>
    {data.review_required && <section><p>Imported active visit. Reconcile existing receipts and any unlinked charges before approving this bill.</p>
      {user?.role === "admin" && <button disabled={busy} onClick={()=>{if(window.confirm("Have you reconciled all historical charges and payments for this visit?")) void submit({action:"review"});}}>Confirm reconciliation</button>}
    </section>}
    <p>Total {tsh(data.total)} · Paid {tsh(data.paid)} · Balance {tsh(data.balance)}</p>
    {data.pending > 0 && <p>{data.pending} charge(s) require pricing before closure.</p>}
    <table className="admin-table"><thead><tr><th>Charge</th><th>Category</th><th>Qty</th><th>Price</th><th>Action</th></tr></thead>
      <tbody>{data.charges.map((c:any)=><tr key={c.id}><td>{c.label}</td><td>{c.category}</td><td>{c.quantity}</td><td>{c.unit_price == null ? "Pending" : tsh(c.unit_price*c.quantity)}</td><td>
        {open && cashier && c.unit_price == null && <form onSubmit={e=>{e.preventDefault(); const f=new FormData(e.currentTarget); void submit({action:"price",charge_id:c.id,unit_price:Number(f.get("price"))});}}><input name="price" type="number" min="0" step="1" required placeholder="TSh" /><button disabled={busy}>Set price</button></form>}
        {open && user?.role === "admin" && !data.payments.length && !c.source_key.startsWith("pharmacy_bill:") && <button disabled={busy} onClick={()=>{const reason=window.prompt("Reason for voiding charge"); if(reason) void submit({action:"void",charge_id:c.id,reason});}}>Void</button>}
      </td></tr>)}</tbody></table>
    {open && cashier && <>
      <h3>Add charge</h3>
      <form onSubmit={e=>{e.preventDefault(); const f=new FormData(e.currentTarget); void submit({action:"charge",category:f.get("category"),label:f.get("label"),quantity:Number(f.get("qty")),unit_price:Number(f.get("price")),request_key:newKey()});}}>
        <select name="category">{["consultation","lab","procedure","bed","other"].map(c=><option key={c}>{c}</option>)}</select>
        <input name="label" required placeholder="Description" /><input name="qty" type="number" min="1" defaultValue="1" required />
        <input name="price" type="number" min="0" step="1" required placeholder="Unit TSh" /><button disabled={busy}>Add</button>
      </form>
      <h3>Record payment / deposit</h3>
      <form onSubmit={e=>{e.preventDefault(); const f=new FormData(e.currentTarget); paymentKey.current ||= newKey(); void submit({action:"payment",amount:Number(f.get("amount")),method:f.get("method"),request_key:paymentKey.current}).then(ok=>{if(ok) paymentKey.current="";});}}>
        <input name="amount" type="number" min="1" max={data.balance} step="1" required placeholder="TSh received" />
        <select name="method">{["cash","mobile_money","card","bank","insurance"].map(m=><option key={m}>{m}</option>)}</select>
        <button disabled={busy || data.balance <= 0 || data.review_required}>Record payment</button>
      </form>
      <button disabled={busy || data.pending > 0 || data.balance > 0 || data.review_required} onClick={()=>void submit({action:"close"})}>Close bill</button>
    </>}
    <h2>Receipts</h2>
    {data.payments.map((p:any)=><div key={p.id}><p>Receipt #{p.id} · {new Date(p.created_at).toLocaleString()} · {p.method} · {tsh(p.amount)}</p>
      <button onClick={()=>{ const w=window.open("","_blank"); if(!w) return; w.document.title="Receipt #"+p.id; const pre=w.document.createElement("pre"); pre.textContent="MediBook\nReceipt #"+p.id+"\nVisit bill #"+data.id+"\nPatient ID "+data.patient_id+"\n"+new Date(p.created_at).toLocaleString()+"\n"+p.method+"\n"+tsh(p.amount)+"\nCurrent balance "+tsh(data.balance); w.document.body.appendChild(pre); w.print(); }}>Print receipt</button>
    </div>)}
  </div>;
}
