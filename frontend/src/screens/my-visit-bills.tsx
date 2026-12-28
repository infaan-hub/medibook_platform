import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { apiGet } from "../api/client";
import { VisitReceipts, formatTsh } from "../components/VisitReceipts";
import { billingDetail, billingList } from "../lib/visit-billing-view";

export function MyVisitBillsScreen({ receipts = false }: { receipts?: boolean }) {
  const { id } = useParams();
  return <MyVisitBillsContent key={id ?? "list"} id={id} receipts={receipts} />;
}

function MyVisitBillsContent({ id, receipts }: { id?: string; receipts: boolean }) {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    setData(null); setError("");
    apiGet<any>("/visit-billing/", { scope: "mine", ...(id ? { id } : {}) })
      .then(r => { if (active) setData(id ? billingDetail(r.data) : billingList(r.data)); })
      .catch(e => { if (active) setError(e.message || "Could not load bills."); });
    return () => { active = false; };
  }, [id]);
  if (error) return <div className="admin-workspace"><p>{error}</p><Link to="/my/bills">My bills</Link></div>;
  if (!data) return <div className="admin-workspace">Loading bills…</div>;
  if (id) return <div className="admin-workspace">
    <Link to="/my/bills">Back to my bills</Link>
    <h1>{data.kind} bill #{data.id}</h1>
    <p>{data.admission_id ? "Admission #"+data.admission_id : "Appointment #"+data.appointment_id}</p>
    <h2>{data.payment_status} · {data.percent}% paid</h2>
    <p>Total {formatTsh(data.total)} · Paid {formatTsh(data.paid)} · Balance {formatTsh(data.balance)}</p>
    {data.pending > 0 && <p>Some charges are awaiting pricing.</p>}
    <table className="admin-table"><thead><tr><th>Charge</th><th>Quantity</th><th>Amount</th><th>Paid</th><th>Balance</th><th>Delivery</th></tr></thead>
      <tbody>{data.charges.map((c:any)=><tr key={c.id}><td>{c.label}
        {(c.items || []).map((item: any, i: number) => <div key={i}>{item.name} × {item.quantity} · {formatTsh(item.total)}</div>)}
      </td><td>{c.quantity}</td><td>{c.unit_price == null ? "Pending" : formatTsh(c.unit_price*c.quantity)}</td>
      <td>{formatTsh(c.paid)}</td><td>{c.balance == null ? "Pending" : formatTsh(c.balance)}</td>
      <td>{String(c.delivery_status || "recorded").replace(/_/g, " ")}</td></tr>)}</tbody>
    </table>
    {data.unallocated > 0 && <p>Some historical receipts are awaiting allocation.</p>}
    <VisitReceipts payments={data.payments} charges={data.charges} accountId={data.id} patientId={data.patient_id} balance={data.balance} />
  </div>;
  const rows: any[] = receipts ? (data as any[]).filter(b => b.paid > 0) : data;
  return <div className="admin-workspace">
    <h1>{receipts ? "My receipts" : "My bills"}</h1>
    <p><Link to="/my/bills">Bills</Link> · <Link to="/my/receipts">Receipts</Link> · <Link to="/appointments">Appointments</Link></p>
    {rows.length === 0 ? <p>{receipts ? "No payment receipts yet." : "No visit bills yet."}</p> : <table className="admin-table">
      <thead><tr><th>Visit</th><th>Total</th><th>Balance</th><th>Status</th><th></th></tr></thead>
      <tbody>{rows.map(b=><tr key={b.id}><td>{b.kind} #{b.admission_id ?? b.appointment_id}</td>
        <td>{formatTsh(b.total)}</td><td>{formatTsh(b.balance)}</td><td>{b.payment_status} · {b.percent}%</td>
        <td><Link to={"/my/bills/"+b.id}>{receipts ? "View receipts" : "View bill"}</Link></td></tr>)}</tbody>
    </table>}
  </div>;
}
