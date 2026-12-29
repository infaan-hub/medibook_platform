import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Users } from "lucide-react";
import { apiGet } from "../api/client";
import { getIpdAdmission, listIpdAdmissions } from "../api/ipd";
import { Card, EmptyState, ErrorState, Skeleton } from "../components/ui";

const tsh = (v: number) => "TSh " + Number(v || 0).toLocaleString();

type Props = { basePath?: string; eyebrow?: string; visitBillingBase?: string };

export function CoordinatorIpdbillingListScreen({ basePath = "/coordinator/ipd/billing", eyebrow = "Coordinator" }: Props) {
  const navigate = useNavigate();
  const [rows, setRows] = useState<any[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await listIpdAdmissions({ status: "admitted" });
        if (alive) setRows((res.data ?? []) as any);
      } catch (e: any) { if (alive) setError(e?.message ?? "Failed to load IPD admissions."); }
    })();
    return () => { alive = false; };
  }, []);
  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">{eyebrow} / IPD billing</p>
          <h1>IPD patients</h1>
          <p>Patients currently in IPD. Open a patient to see their bills.</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><Link to={basePath.replace(/\/ipd\/billing$/, "/dashboard")} className="admin-outline-button"><ArrowLeft size={16} /> Back</Link></div>
      </div>
      <Card className="admin-table-card">
        <div className="admin-card-heading">
          <div>
            <h2>IPD patients</h2>
            <p>Patients with IPD admissions and their visit bills.</p>
          </div>
          <span className="admin-chart-caption"><Users size={15} /> {rows ? rows.length : "-"}</span>
        </div>
        {error ? <ErrorState message={error} /> : !rows ? <Skeleton lines={5} /> : rows.length === 0 ? (
          <EmptyState title="No IPD patients" description="No patients are currently in IPD." />
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table doctor-prescription-list__table">
              <thead><tr><th>Admission #</th><th>Patient</th><th>MRN</th><th>Ward/Room/Bed</th><th>Status</th></tr></thead>
              <tbody>
                {rows.map((r: any) => (
                  <tr key={r.id} className="doctor-prescription-list__row" role="link" tabIndex={0} onClick={() => navigate(`${basePath}/${r.id}`)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); navigate(`${basePath}/${r.id}`); } }}>
                    <td><b>{r.admission_number}</b></td>
                    <td>{r.patient_name || "-"}</td>
                    <td>{r.patient_mrn || "-"}</td>
                    <td>{[r.room, r.bed].filter(Boolean).join(" / ") || "-"}</td>
                    <td style={{ textTransform: "capitalize" }}>{String(r.status || "-").replace(/_/g, " ")}</td>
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

export function CoordinatorIpdbillingDetailScreen({ basePath = "/coordinator/ipd/billing", eyebrow = "Coordinator", visitBillingBase = "/coordinator/billing/visits" }: Props) {
  const { id } = useParams();
  const navigate = useNavigate();
  const [admission, setAdmission] = useState<any>(null);
  const [bills, setBills] = useState<any[] | null>(null);
  const [details, setDetails] = useState<Record<number, any>>({});
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const admRes = await getIpdAdmission(Number(id));
        const adm = admRes?.data ?? null;
        if (!adm) throw new Error("Admission not found.");
        const billRes = await apiGet<any>("/visit-billing/?scope=all");
        const all = Array.isArray(billRes?.data) ? billRes.data : [];
        const admissionBills = all.filter((b: any) => b.patient_id === adm.patient_id && Number(b.admission_id) === Number(adm.id));
        const detailPairs = await Promise.all(admissionBills.map(async (b: any) => {
          try { const r = await apiGet<any>("/visit-billing?id=" + b.id); return [b.id, r?.data ?? null] as const; } catch { return [b.id, null] as const; }
        }));
        const map: Record<number, any> = {};
        for (const [k,v] of detailPairs) map[Number(k)] = v;
        if (alive) { setAdmission(adm); setBills(admissionBills); setDetails(map); }
      } catch (e: any) { if (alive) setError(e?.message ?? "Failed to load IPD patient bills."); }
    })();
    return () => { alive = false; };
  }, [id]);
  if (error) return <div className="admin-workspace"><ErrorState message={error} /></div>;
  if (!admission || !bills) return <div className="admin-workspace"><Skeleton lines={6} /></div>;

  const allCharges = bills.flatMap((b: any) => ((details[b.id]?.charges || []) as any[]).map((c: any) => ({ ...c, __billId: b.id })));
  const isMed = (c: any) => String(c.source_key || "").startsWith("pharmacy:") || String(c.name || "").toLowerCase().includes("medicine");
  const isProc = (c: any) => String(c.source_key || "").startsWith("procedure:") || String(c.source_key || "").startsWith("equipment:") || String(c.kind || "").toLowerCase().includes("procedure");
  const isLab = (c: any) => String(c.source_key || "").startsWith("lab:") || String(c.kind || "").toLowerCase().includes("lab") || String(c.kind || "").toLowerCase().includes("test");
  const meds = allCharges.filter(isMed);
  const procs = allCharges.filter((c: any) => isProc(c) && !isMed(c));
  const labs = allCharges.filter((c: any) => isLab(c) && !isMed(c) && !isProc(c));
  const other = allCharges.filter((c: any) => !isMed(c) && !isProc(c) && !isLab(c));

  const renderChargeTable = (rows: any[], emptyTitle: string, emptyDesc: string) => rows.length === 0 ? <EmptyState title={emptyTitle} description={emptyDesc} /> : (
    <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Item</th><th>Qty</th><th>Unit price</th><th>Total</th><th>Status</th><th>Bill</th></tr></thead><tbody>
      {rows.map((c: any) => {
        const total = Number(c.quantity || 0) * Number(c.unit_price ?? 0);
        const paid = String(c.payment_status || "").toLowerCase() === "paid" || Number(c.amount_paid || 0) >= total;
        return <tr key={String(c.id) + "-" + String(c.__billId)}><td style={{ fontWeight: 600, color: "#0f172a" }}>{c.name || "-"}</td><td>{c.quantity ?? "-"}</td><td>{c.unit_price == null ? <span style={{ color: "#b45309", fontWeight: 700 }}>Not priced</span> : tsh(Number(c.unit_price))}</td><td>{c.unit_price == null ? "-" : tsh(total)}</td><td><span style={{ fontSize: 12, fontWeight: 700, color: paid ? "#166534" : "#92400e", background: paid ? "#dcfce7" : "#fef3c7", padding: "5px 10px", borderRadius: 999 }}>{paid ? "Paid" : "Unpaid"}</span></td><td>#{c.__billId}</td></tr>;
      })}
    </tbody></table></div>
  );

  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">{eyebrow} / IPD billing</p>
          <h1>{admission.patient_name || "IPD patient"}</h1>
          <p>{admission.admission_number} · Status: {String(admission.status || "-").replace(/_/g, " ")}</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><Link to={basePath} className="admin-outline-button"><ArrowLeft size={16} /> Back</Link></div>
      </div>
      <Card className="admin-chart-card">
        <div className="admin-card-heading"><div><h2>Patient information</h2></div></div>
        <div className="ipd-info-grid">
          <div className="ipd-info-item"><span className="ipd-info-item__label">Patient</span><strong className="ipd-info-item__value">{admission.patient_name || "-"}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">MRN</span><strong className="ipd-info-item__value">{admission.patient_mrn || "-"}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">Admission #</span><strong className="ipd-info-item__value">{admission.admission_number || "-"}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">Ward/Room/Bed</span><strong className="ipd-info-item__value">{[admission.room, admission.bed].filter(Boolean).join(" / ") || "-"}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">Status</span><strong className="ipd-info-item__value">{String(admission.status || "-").replace(/_/g, " ")}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">Admission date</span><strong className="ipd-info-item__value">{admission.admission_date || "-"}</strong></div>
        </div>
      </Card>

      <Card className="admin-table-card">
        <div className="admin-card-heading"><div><h2>IPD bills</h2><p>Visit bills recorded for this admission.</p></div></div>
        {bills.length === 0 ? <EmptyState title="No bills" description="No visit bills found for this patient." /> : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead><tr><th>Bill</th><th>Type</th><th>Total</th><th>Paid</th><th>Balance</th><th>Status</th></tr></thead>
              <tbody>
                {bills.map((b: any) => (
                  <tr key={b.id} className="doctor-prescription-list__row" role="link" tabIndex={0} onClick={() => navigate(`${visitBillingBase}/${b.id}`)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); navigate(`${visitBillingBase}/${b.id}`); } }}>
                    <td>#{b.id}</td>
                    <td>{String(b.kind || "-").replace(/_/g, " ")}</td>
                    <td>{tsh(Number(b.total || 0))}</td>
                    <td>{tsh(Number(b.paid || 0))}</td>
                    <td>{tsh(Number(b.balance || 0))}</td>
                    <td style={{ textTransform: "capitalize" }}>{String(b.status || b.payment_status || "-").replace(/_/g, " ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card className="admin-table-card">
        <div className="admin-card-heading"><div><h2>Medicines used</h2><p>Medicine charges/items used during this IPD admission.</p></div></div>
        {renderChargeTable(meds, "No medicines", "No medicine charges recorded for this IPD admission.")}
      </Card>

      <Card className="admin-table-card">
        <div className="admin-card-heading"><div><h2>Medical procedures / equipment used</h2><p>Procedures and medical equipment used during this IPD admission.</p></div></div>
        {renderChargeTable(procs, "No procedures", "No procedure or equipment charges recorded for this IPD admission.")}
      </Card>

      <Card className="admin-table-card">
        <div className="admin-card-heading"><div><h2>Tests / lab</h2><p>Lab tests and investigation charges attached to this IPD admission.</p></div></div>
        {renderChargeTable(labs, "No tests", "No lab/test charges recorded for this IPD admission.")}
      </Card>

      {other.length > 0 ? (
        <Card className="admin-table-card">
          <div className="admin-card-heading"><div><h2>Other charges</h2><p>Other charges attached to this IPD admission.</p></div></div>
          {renderChargeTable(other, "No other charges", "No other charges.")}
        </Card>
      ) : null}
    </div>
  );
}
