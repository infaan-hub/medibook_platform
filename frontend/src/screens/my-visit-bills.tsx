import { useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { apiGet } from "../api/client";
import { VisitReceipts, formatTsh } from "../components/VisitReceipts";
import { billingDetail, billingList } from "../lib/visit-billing-view";
import { Card, EmptyState, ErrorState, Skeleton } from "../components/ui";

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

  if (error) return <div className="admin-workspace"><ErrorState message={error} /></div>;
  if (!data) return <div className="admin-workspace"><Skeleton lines={6} /></div>;

  if (id) {
    const charges = Array.isArray(data.charges) ? data.charges : [];
    return <div className="admin-workspace">
      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">Patient</p>
          <h1>{data.kind} bill #{data.id}</h1>
          <p>{data.admission_id ? `Admission #${data.admission_id}` : `Appointment #${data.appointment_id}`}</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><Link to="/my/bills" className="treat-back-btn"><ArrowLeft size={16} /> Back to my bills</Link></div>
      </div>

      <div className="admin-dashboard-grid">
        <Card className="admin-metric"><span className="admin-metric__label">Total</span><strong style={{ fontSize: "1.1rem" }}>{formatTsh(data.total)}</strong></Card>
        <Card className="admin-metric"><span className="admin-metric__label">Paid</span><strong style={{ fontSize: "1.1rem" }}>{formatTsh(data.paid)}</strong></Card>
        <Card className="admin-metric"><span className="admin-metric__label">Balance</span><strong style={{ fontSize: "1.1rem" }}>{formatTsh(data.balance)}</strong></Card>
        <Card className="admin-metric"><span className="admin-metric__label">Status</span><strong style={{ fontSize: "1.1rem" }}>{data.payment_status} - {data.percent}%</strong></Card>
      </div>

      {data.pending > 0 && <Card style={{ borderLeft: "4px solid #f59e0b", marginTop: 16 }}><p style={{ margin: 0 }}>{data.pending} charge(s) are awaiting pricing.</p></Card>}

      <Card className="admin-table-card" style={{ marginTop: 16 }}>
        <div className="admin-card-heading"><div><h2>Charges</h2><p>Charge details for this bill.</p></div></div>
        {charges.length === 0 ? <EmptyState title="No charges" description="No charges recorded yet." /> : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead><tr><th>Charge</th><th>Category</th><th>Qty</th><th>Amount</th><th>Paid</th><th>Balance</th><th>Status</th></tr></thead>
              <tbody>{charges.map((c:any)=> (
                <tr key={c.id}>
                  <td>{c.label}{(c.items || []).map((item: any, i: number) => <div key={i} style={{ fontSize: 12, color: "#64748b" }}>{item.name} x {item.quantity} - {formatTsh(item.total)}</div>)}</td>
                  <td>{c.category || "-"}</td>
                  <td>{c.quantity}</td>
                  <td>{c.unit_price == null ? "Pending" : formatTsh(c.unit_price * c.quantity)}</td>
                  <td>{formatTsh(c.paid)}</td>
                  <td>{c.balance == null ? "Pending" : formatTsh(c.balance)}</td>
                  <td style={{ textTransform: "capitalize" }}>{String(c.delivery_status || "recorded").replace(/_/g, " ")}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </Card>

      <div style={{ marginTop: 16 }}>
        <VisitReceipts payments={Array.isArray(data.payments) ? data.payments : []} charges={data.charges} accountId={data.id} patientId={data.patient_id} balance={data.balance} />
      </div>
    </div>;
  }

  const rows: any[] = receipts ? (data as any[]).filter(b => b.paid > 0) : data;
  return <div className="admin-workspace">
    <div className="admin-page-header">
      <div>
        <p className="admin-eyebrow">Patient</p>
        <h1>{receipts ? "My receipts" : "My bills"}</h1>
        <p>View your visit bills and payment status.</p>
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <Link to="/my/bills" className={!receipts ? "admin-primary-button" : "admin-outline-button"}>Bills</Link>
        <Link to="/my/receipts" className={receipts ? "admin-primary-button" : "admin-outline-button"}>Receipts</Link>
        <Link to="/appointments" className="admin-outline-button">Appointments</Link>
      </div>
    </div>
    <Card className="admin-table-card">
      <div className="admin-card-heading"><div><h2>{receipts ? "Receipts" : "Bills"}</h2><p>{receipts ? "Bills with recorded payments." : "Your visit bills."}</p></div></div>
      {rows.length === 0 ? <EmptyState title={receipts ? "No receipts yet" : "No bills yet"} description={receipts ? "Payment receipts will appear here." : "Your visit bills will appear here."} /> : (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>Visit</th><th>Total</th><th>Paid</th><th>Balance</th><th>Status</th><th></th></tr></thead>
            <tbody>{rows.map(b=> (
              <tr key={b.id}>
                <td>{b.kind} #{b.admission_id ?? b.appointment_id}</td>
                <td>{formatTsh(b.total)}</td>
                <td>{formatTsh(b.paid)}</td>
                <td>{formatTsh(b.balance)}</td>
                <td style={{ textTransform: "capitalize" }}>{String(b.payment_status || "-").replace(/_/g, " ")} - {b.percent}%</td>
                <td><Link to={"/my/bills/"+b.id} className="admin-outline-button">{receipts ? "View receipts" : "View bill"}</Link></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </Card>
  </div>;
}
