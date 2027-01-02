import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { useDebouncedValue } from "../lib/use-debounced-value";
import { Link, useLocation, useParams } from "react-router-dom";
import { apiGet, apiPost } from "../api/client";
import { useSession, useToast } from "../state/app-context";
import { VisitReceipts } from "../components/VisitReceipts";
import { billingDetail, billingList } from "../lib/visit-billing-view";
import { listInsuranceProfiles, PAYER_TYPE_OPTIONS, type PatientInsuranceProfile } from "../api/insurance";
import { Card, EmptyState, ErrorState, Skeleton } from "../components/ui";
import { ArrowLeft, ClipboardList, CreditCard, Printer, Receipt } from "lucide-react";

const tsh = (v: number) => "TSh " + Number(v || 0).toLocaleString();
const fetchBill = (id?: string) => apiGet<any>("/visit-billing/" + (id ? "?id=" + encodeURIComponent(id) : "?scope=all"));
const action = (body: any) => apiPost<any>("/visit-billing/", body);
const newKey = () => crypto.randomUUID();

export function VisitBillingScreen({ basePath }: { basePath?: string }) {
  const { id } = useParams();
  return <VisitBillingContent key={id ?? "list"} id={id} basePath={basePath} />;
}

function VisitBillingContent({ id, basePath }: { id?: string; basePath?: string }) {
  const location = useLocation();
  const { user } = useSession();
  const { notify } = useToast();
  const base = basePath || "/billing/visits";
  const backTo = (location.state as any)?.from || base;
  const cashier = ["reception", "admin"].includes(String(user?.role ?? ""));
  const [data, setData] = useState<any>(null);
  const [tariffs, setTariffs] = useState<any[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState("");
  const [expandedPatientKey, setExpandedPatientKey] = useState<string | null>(null);
  const dq = useDebouncedValue(q, 250);
  const paymentKey = useRef("");
  const [chargeCategory, setChargeCategory] = useState<string | null>(null);
  const [chargeLabel, setChargeLabel] = useState("");
  const [chargeAmount, setChargeAmount] = useState("");
  const [savingCharge, setSavingCharge] = useState(false);
  const [payMethod, setPayMethod] = useState("cash");
  const [insProfiles, setInsProfiles] = useState<PatientInsuranceProfile[]>([]);
  const [insForm, setInsForm] = useState({
    payer_type: "cash",
    insurance_profile_id: "",
    insurance_auth_no: "",
    insurance_copay_percent: "0",
    insurance_notes: "",
  });

  const load = useCallback(async () => {
    try {
      const res = await fetchBill(id);
      const bill = id ? billingDetail(res.data) : billingList(res.data);
      if (user?.role === "admin" || user?.role === "reception") {
        try {
          const value = (await apiGet<any>("/visit-billing/?scope=tariffs")).data;
          if (Array.isArray(value)) setTariffs(value.filter((t: any) => t && typeof t.code === "string"));
        } catch {}
      }
      setData(bill);
      setError("");
    } catch (e: any) { setError(e.message || "Could not load visit bills."); }
  }, [id, user?.role]);

  useEffect(() => { setData(null); void load(); }, [load]);

  // Keep the payer/insurance editor in sync with the loaded bill.
  useEffect(() => {
    if (!id || !data || Array.isArray(data)) return;
    setInsForm({
      payer_type: String(data.payer_type || "cash"),
      insurance_profile_id: data.insurance_profile_id ? String(data.insurance_profile_id) : "",
      insurance_auth_no: data.insurance_auth_no || "",
      insurance_copay_percent: String(data.insurance_copay_percent ?? data.copay_percent ?? 0),
      insurance_notes: data.insurance_notes || "",
    });
  }, [id, data?.id, data?.insurance_updated_at]);

  // Patient's insurance profiles for the auto-fill selector.
  useEffect(() => {
    const pid = data && !Array.isArray(data) ? Number(data.patient_id) : 0;
    if (!pid) { setInsProfiles([]); return; }
    let active = true;
    listInsuranceProfiles(pid)
      .then((res) => { if (active) setInsProfiles(Array.isArray(res.data) ? res.data : []); })
      .catch(() => { if (active) setInsProfiles([]); });
    return () => { active = false; };
  }, [data && !Array.isArray(data) ? data.patient_id : null]);

  async function savePayerInsurance() {
    if (!data) return;
    if (insForm.payer_type !== "cash" && !insForm.insurance_profile_id && !data.insurance_profile_id && !data.insurance_member_no) {
      notify("error", "Select an insurance profile for this patient.");
      return;
    }
    const ok = await submit({
      action: "insurance",
      payer_type: insForm.payer_type,
      insurance_profile_id: insForm.insurance_profile_id ? Number(insForm.insurance_profile_id) : undefined,
      insurance_auth_no: insForm.insurance_auth_no,
      insurance_copay_percent: Number(insForm.insurance_copay_percent || 0),
      insurance_notes: insForm.insurance_notes,
    });
    if (ok) notify("success", "Payer and insurance saved.");
  }

  async function submit(body: any) {
    if (busy) return false;
    setBusy(true);
    try {
      await action({ id: Number(id), ...body });
      notify("success", "Billing updated.");
      await load();
      return true;
    } catch (e: any) { notify("error", e.message || "Billing update failed."); return false; }
    finally { setBusy(false); }
  }

  if (error) return <div className="admin-workspace"><ErrorState message={error} onRetry={() => void load()} /></div>;
  if (!data) return <div className="admin-workspace"><Skeleton lines={6} /></div>;

  if (!id) {
    const term = q.trim().toLowerCase();
    const sourceRows = (Array.isArray(data) ? data : []).filter((b: any) => {
      if (!term) return true;
      const hay = `${b.patient_name || ""} ${b.kind} ${b.patient_id} ${b.admission_id ?? ""} ${b.appointment_id ?? ""} ${b.payment_status} ${b.id}`.toLowerCase();
      return hay.includes(term);
    });
    const grouped = Array.from(sourceRows.reduce((map: Map<string, any>, bill: any) => {
      const key = String(bill.patient_id ?? bill.id);
      let patient = map.get(key);
      if (!patient) {
        patient = {
          key,
          patient_id: bill.patient_id,
          patient_name: bill.patient_name || `Patient #${bill.patient_id ?? "-"}`,
          bills: [],
          gross_total: 0,
          total: 0,
          adjustments: 0,
          patient_paid: 0,
          insurer_paid: 0,
          insurer_receivable: 0,
          balance: 0,
          pending: 0,
        };
        map.set(key, patient);
      }
      patient.bills.push(bill);
      patient.gross_total += Number(bill.gross_total ?? bill.total ?? 0);
      patient.total += Number(bill.total || 0);
      patient.adjustments += Number(bill.adjustments || 0);
      patient.patient_paid += Number(bill.patient_paid || 0);
      patient.insurer_paid += Number(bill.insurer_paid || 0);
      patient.insurer_receivable += Number(bill.insurer_receivable || 0);
      patient.balance += Number(bill.balance || 0);
      patient.pending += Number(bill.pending || 0);
      return map;
    }, new Map<string, any>()).values())
      .map((patient: any) => ({
        ...patient,
        percent: patient.total > 0
          ? Math.min(100, Math.round(((patient.patient_paid + patient.insurer_paid) / patient.total) * 100))
          : 0,
        status: patient.pending > 0
          ? "pricing pending"
          : patient.balance > 0
            ? patient.patient_paid > 0 ? "partial" : "unpaid"
            : patient.insurer_receivable > 0 ? "insurer receivable" : "settled",
      }))
      .sort((a: any, b: any) => String(a.patient_name).localeCompare(String(b.patient_name)));
    return (
      <div className="admin-workspace">
        <div className="admin-page-header">
          <div>
            <p className="admin-eyebrow">Billing</p>
            <h1>Visit billing</h1>
            <p>OPD, walk-in and IPD bills grouped by patient, with each encounter shown separately.</p>
          </div>
        </div>

        <Card className="admin-table-card">
          <div className="admin-card-heading">
            <div>
              <h2>Patients</h2>
              <p>Expand a patient to open a specific encounter bill. Patient payments stay attached to that bill.</p>
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search patient..." style={{ padding: "10px 12px", border: "1px solid #dbe3ef", borderRadius: 10, width: "min(220px,100%)" }} />
            </div>
          </div>
          {grouped.length === 0 ? <EmptyState icon={<Receipt size={28} />} title="No patients found" description={q ? "Try a different search." : "Visit bills will appear here."} /> : (
            <div className="admin-table-wrap">
              <table className="admin-table doctor-prescription-list__table">
                <thead><tr><th>Patient</th><th>Bills</th><th>Gross charges</th><th>Adjustments / write-offs</th><th>Patient payments</th><th>Insurer paid</th><th>Insurer receivable</th><th>Patient balance</th><th>Status</th></tr></thead>
                <tbody>
                  {grouped.map((b: any) => {
                    const expanded = expandedPatientKey === b.key;
                    return (
                      <Fragment key={b.key}>
                        <tr className="doctor-prescription-list__row">
                          <td>
                            <button className="admin-outline-button" type="button" aria-expanded={expanded}
                              onClick={() => setExpandedPatientKey(expanded ? null : b.key)}>
                              {expanded ? "Hide bills" : "View bills"}
                            </button>{" "}
                            {b.patient_name} <span style={{ color: "#64748b" }}>#{b.patient_id}</span>
                          </td>
                          <td>{b.bills.length}</td>
                          <td>{tsh(b.gross_total)}</td>
                          <td>{tsh(b.adjustments)}</td>
                          <td>{tsh(b.patient_paid)}</td>
                          <td>{tsh(b.insurer_paid)}</td>
                          <td>{tsh(b.insurer_receivable)}</td>
                          <td>{tsh(b.balance)}</td>
                          <td style={{ textTransform: "capitalize" }}>{b.status} · {b.percent}% collected</td>
                        </tr>
                        {expanded && (
                          <tr key={`${b.key}-bills`}>
                            <td colSpan={9} style={{ padding: 0 }}>
                              <div className="admin-table-wrap">
                                <table className="admin-table">
                                  <thead><tr><th>Bill</th><th>Encounter</th><th>Gross</th><th>Adjustment</th><th>Patient paid</th><th>Insurer paid</th><th>Insurer receivable</th><th>Patient balance</th><th>Status</th></tr></thead>
                                  <tbody>{b.bills.map((bill: any) => (
                                    <tr key={bill.id}>
                                      <td><Link to={`${base}/${bill.id}`}>Bill #{bill.id}</Link></td>
                                      <td>{bill.kind}{bill.admission_id ? ` · Admission #${bill.admission_id}` : bill.appointment_id ? ` · Appointment #${bill.appointment_id}` : ""}</td>
                                      <td>{tsh(Number(bill.gross_total ?? bill.total ?? 0))}</td>
                                      <td>{tsh(Number(bill.adjustments || 0))}</td>
                                      <td>{tsh(Number(bill.patient_paid || 0))}</td>
                                      <td>{tsh(Number(bill.insurer_paid || 0))}</td>
                                      <td>{tsh(Number(bill.insurer_receivable || 0))}</td>
                                      <td>{tsh(Number(bill.balance || 0))}</td>
                                      <td style={{ textTransform: "capitalize" }}>{String(bill.payment_status || bill.status || "-").replace(/_/g, " ")}</td>
                                    </tr>
                                  ))}</tbody>
                                </table>
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        {user?.role === "admin" && (
          <Card className="admin-table-card">
            <div className="admin-card-heading">
              <div>
                <h2>Tariffs</h2>
                <p>Use consultation, bed_day or lab: followed by the normalized test name.</p>
              </div>
            </div>
            <form onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget); void submit({ action: "tariff", code: f.get("code"), label: f.get("label"), unit_price: Number(f.get("price")) }); }} style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
              <input name="code" placeholder="Tariff code" required className="field__input" style={{ maxWidth: 220 }} />
              <input name="label" placeholder="Label" required className="field__input" style={{ maxWidth: 260 }} />
              <input name="price" type="number" min="0" step="1" placeholder="TSh" required className="field__input" style={{ maxWidth: 160 }} />
              <button className="admin-primary-button" disabled={busy}>Save tariff</button>
            </form>
            {tariffs.length > 0 && (
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead><tr><th>Code</th><th>Label</th><th>Price</th></tr></thead>
                  <tbody>{tariffs.map((t: any) => <tr key={t.code}><td>{t.code}</td><td>{t.label}</td><td>{tsh(t.unit_price)}</td></tr>)}</tbody>
                </table>
              </div>
            )}
          </Card>
        )}
      </div>
    );
  }

  const open = data.status === "open";
  const insured = data.payer_type === "insurance" || data.payer_type === "mixed";
  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">Billing</p>
          <h1>{data.kind} bill #{data.id}</h1>
          <p>{[data.patient?.first_name, data.patient?.last_name].filter(Boolean).join(" ") || data.patient?.username} · {data.admission_id ? "Admission #" + data.admission_id : "Appointment #" + data.appointment_id} · {data.status}</p>
        </div>
        <div className="admin-header-actions">
          <Link className="treat-back-btn" to={base}><ArrowLeft size={16} /> Back to visit billing</Link>
        </div>
      </div>

      <div className="admin-metrics">
        <Card className="admin-metric"><span className="admin-metric__icon admin-metric__icon--teal"><Receipt size={19} /></span><span className="admin-metric__label">Gross charges</span><strong>{tsh(Number(data.gross_total ?? data.total))}</strong></Card>
        <Card className="admin-metric"><span className="admin-metric__icon admin-metric__icon--amber"><ClipboardList size={19} /></span><span className="admin-metric__label">Adjustments / write-offs</span><strong>{tsh(Number(data.adjustments || 0))}</strong></Card>
        <Card className="admin-metric"><span className="admin-metric__icon admin-metric__icon--teal"><Receipt size={19} /></span><span className="admin-metric__label">Net charges</span><strong>{tsh(data.total)}</strong></Card>
        <Card className="admin-metric"><span className="admin-metric__icon admin-metric__icon--blue"><CreditCard size={19} /></span><span className="admin-metric__label">Patient payments</span><strong>{tsh(Number(data.patient_paid ?? data.paid))}</strong></Card>
        <Card className="admin-metric"><span className="admin-metric__icon admin-metric__icon--blue"><CreditCard size={19} /></span><span className="admin-metric__label">Insurer payments</span><strong>{tsh(Number(data.insurer_paid || 0))}</strong></Card>
        <Card className="admin-metric"><span className="admin-metric__icon admin-metric__icon--amber"><ClipboardList size={19} /></span><span className="admin-metric__label">Insurer receivable</span><strong>{tsh(Number(data.insurer_receivable || 0))}</strong></Card>
        <Card className="admin-metric"><span className="admin-metric__icon admin-metric__icon--amber"><ClipboardList size={19} /></span><span className="admin-metric__label">Patient balance</span><strong>{tsh(data.balance)}</strong></Card>
      </div>

      {(() => {
        const insured = data.payer_type === "insurance" || data.payer_type === "mixed";
        const infoRows: Array<[string, string]> = [
          ["Payer type", String(data.payer_type || "cash").charAt(0).toUpperCase() + String(data.payer_type || "cash").slice(1)],
          ["Insurance status", String(data.insurance_status || "not_required").replace(/_/g, " ")],
          ["Insurer / provider", data.insurance_provider || "-"],
          ["Scheme / plan", data.insurance_scheme || "-"],
          ["Member number", data.insurance_member_no || "-"],
          ["Policy number", data.insurance_policy_no || "-"],
          ["Relationship", data.insurance_relationship || "-"],
          ["Employer / sponsor", data.insurance_employer || "-"],
          ["Authorization / pre-approval", data.insurance_auth_no || "-"],
          ["Valid period", data.insurance_valid_from || data.insurance_valid_to ? `${data.insurance_valid_from || "-"} to ${data.insurance_valid_to || "-"}` : "-"],
          ["Copay", `${Number(data.copay_percent ?? data.insurance_copay_percent ?? 0)}%`],
          ["Covered by insurance", tsh(Number(data.covered_amount || 0))],
          ["Patient due (copay)", tsh(Number(data.patient_due_amount || 0))],
          ["Adjustments / write-offs", tsh(Number(data.adjustments || 0))],
          ["Patient paid", tsh(Number(data.patient_paid ?? data.paid ?? 0))],
          ["Insurer paid", tsh(Number(data.insurer_paid || 0))],
          ["Insurer receivable", tsh(Number(data.insurer_receivable || 0))],
          ["Patient balance", tsh(Number(data.balance || 0))],
        ];
        const evidence = Array.isArray(data.insurance_evidence) ? data.insurance_evidence : [];
        return (
          <Card className="admin-chart-card" style={{ marginBottom: 16 }}>
            <div className="admin-card-heading">
              <div>
                <h2>Payer &amp; insurance</h2>
                <p>Cash, insurance or mixed. Insurance details are snapshotted on this bill so later profile edits never change old bills.</p>
              </div>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                {["reception", "admin"].includes(String(user?.role || "")) && insured && (
                  <Link className="admin-outline-button" to={`${user?.role === "admin" ? "/admin" : "/reception"}/insurance-bills/${data.id}`}>Insurance bill / claim</Link>
                )}
                {open && cashier && (
                  <button className="admin-primary-button" type="button" disabled={busy} onClick={() => void savePayerInsurance()}>
                    {busy ? "Saving..." : "Save payer & insurance"}
                  </button>
                )}
              </div>
            </div>

            {open && cashier ? (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12, marginBottom: 14 }}>
                <label className="admin-field">
                  <span>Payer type</span>
                  <select
                    value={insForm.payer_type}
                    onChange={(e) => setInsForm((f) => ({ ...f, payer_type: e.target.value }))}
                  >
                    {PAYER_TYPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </label>
                {insForm.payer_type !== "cash" && (
                  <>
                    <label className="admin-field">
                      <span>Insurance profile (auto-fill)</span>
                      <select
                        value={insForm.insurance_profile_id}
                        onChange={(e) => {
                          const pid = e.target.value;
                          const picked = insProfiles.find((p) => String(p.id) === pid);
                          setInsForm((f) => ({
                            ...f,
                            insurance_profile_id: pid,
                            insurance_auth_no: picked?.auth_no && !f.insurance_auth_no ? picked.auth_no : f.insurance_auth_no,
                          }));
                        }}
                      >
                        <option value="">Use existing snapshot / default</option>
                        {insProfiles.map((p) => (
                          <option key={p.id} value={String(p.id)}>
                            {p.provider} · {p.member_no}{p.scheme ? ` · ${p.scheme}` : ""}{p.is_default ? " (default)" : ""}{p.is_active === false ? " (inactive)" : ""}
                          </option>
                        ))}
                      </select>
                      {insProfiles.length === 0 && (
                        <span style={{ fontSize: 12, color: "#64748b" }}>
                          No insurance profiles saved for this patient yet. Ask the patient to add one under Settings → Insurance.
                        </span>
                      )}
                    </label>
                    <label className="admin-field">
                      <span>Authorization code / reference</span>
                      <input
                        type="text"
                        value={insForm.insurance_auth_no}
                        onChange={(e) => setInsForm((f) => ({ ...f, insurance_auth_no: e.target.value }))}
                        placeholder="Pre-approval / auth no."
                      />
                    </label>
                    <label className="admin-field">
                      <span>Copay % (patient share)</span>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step={1}
                        value={insForm.insurance_copay_percent}
                        onChange={(e) => setInsForm((f) => ({ ...f, insurance_copay_percent: e.target.value }))}
                      />
                    </label>
                    <label className="admin-field" style={{ gridColumn: "1 / -1" }}>
                      <span>Coverage note</span>
                      <textarea
                        rows={2}
                        value={insForm.insurance_notes}
                        onChange={(e) => setInsForm((f) => ({ ...f, insurance_notes: e.target.value }))}
                        placeholder="Optional coverage note for this visit"
                      />
                    </label>
                  </>
                )}
              </div>
            ) : null}

            <div className="ipd-info-grid">
              {infoRows.map(([label, value]) => (
                <div key={label} className="ipd-info-item">
                  <span className="ipd-info-item__label">{label}</span>
                  <strong className="ipd-info-item__value" style={{ textTransform: label === "Insurance status" ? "capitalize" : undefined }}>{value}</strong>
                </div>
              ))}
            </div>
            {data.insurance_notes && (
              <p style={{ fontSize: 13, marginTop: 10, marginBottom: 0 }}><strong>Coverage note:</strong> {data.insurance_notes}</p>
            )}
            {insured && (
              <p style={{ fontSize: 12, marginTop: 8, marginBottom: 0, color: "#64748b" }}>
                Evidence: {evidence.length > 0
                  ? evidence.map((ev: any) => `${ev.label || ev.kind || "Evidence"}: ${ev.filename || `media #${ev.media_id}`}`).join(" · ")
                  : "No evidence attached"}
              </p>
            )}
          </Card>
        );
      })()}

      {open && cashier && data.appointment && String(data.appointment.status || "").toLowerCase() === "done" && !data.admission_id && (
        <Card style={{ borderLeft: "4px solid #2563eb", marginBottom: 16 }}>
          <p style={{ margin: 0 }}><strong>Appointment completed.</strong> Review this encounter bill, confirm its outstanding patient payment, then open the discharge summary.</p>
        </Card>
      )}
      <Card className="admin-chart-card">
        <div className="admin-card-heading"><div><h2>Patient information</h2><p>Visit and patient details.</p></div></div>
        <div className="ipd-info-grid">
          <div className="ipd-info-item"><span className="ipd-info-item__label">Patient name</span><strong className="ipd-info-item__value">{[data.patient?.first_name, data.patient?.last_name].filter(Boolean).join(" ") || data.patient?.username || "-"}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">Patient ID</span><strong className="ipd-info-item__value">{data.patient?.id ?? data.patient_id ?? "-"}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">Visit type</span><strong className="ipd-info-item__value" style={{ textTransform: "capitalize" }}>{String(data.kind || "-").replace(/_/g, " ")}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">Doctor</span><strong className="ipd-info-item__value">{data.doctor_name || "-"}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">Appointment</span><strong className="ipd-info-item__value">{data.appointment_id ? `#${data.appointment_id}` : "-"}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">Admission</span><strong className="ipd-info-item__value">{data.admission_id ? `#${data.admission_id}` : "-"}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">Phone</span><strong className="ipd-info-item__value">{data.patient?.phone || "-"}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">Email</span><strong className="ipd-info-item__value">{data.patient?.email || "-"}</strong></div>
        </div>
      </Card>

      <Card className="admin-chart-card" style={{ marginTop: 16 }}>
        <div className="admin-card-heading"><div><h2>Bill summary</h2><p>Charges by category.</p></div></div>
        {(() => {
          const charges = Array.isArray(data.charges) ? data.charges : [];
          const isIpd = String(data.kind || "").toLowerCase() === "ipd" || String(data.kind || "").toLowerCase() === "admission" || !!data.admission_id;
          const rowDefs = [
            { key: "medicine", label: "Total medical bill", pred: (c: any) => c.category === "medicine" || /medicine|drug/i.test(String(c.label || "")) },
            { key: "procedure", label: "Total medical procedure", pred: (c: any) => c.category === "procedure" || /procedure/i.test(String(c.label || "")) },
            { key: "consultation", label: "Total consultation fee", pred: (c: any) => c.category === "consultation" || /consult/i.test(String(c.label || "")) },
            { key: "home_service", label: "Home service fee", pred: (c: any) => c.category === "home_service" || /home service/i.test(String(c.label || "")) },
            { key: "rch", label: "RCH fee", pred: (c: any) => c.category === "rch" || /^rch/i.test(String(c.label || "")) },
            { key: "psychological", label: "Psychological fee", pred: (c: any) => c.category === "psychological" || /psycholog/i.test(String(c.label || "")) },
            { key: "physiotherapy", label: "Physiotherapy fee", pred: (c: any) => c.category === "physiotherapy" || /physiotherap/i.test(String(c.label || "")) },
            { key: "emergency", label: "Emergency fee", pred: (c: any) => c.category === "emergency" || /emergency/i.test(String(c.label || "")) },
            ...(isIpd ? [{ key: "bed", label: "Total bed/stay fee", pred: (c: any) => c.category === "bed" || c.category === "ipd_bed" || /bed/i.test(String(c.label || "")) }] : []),
            { key: "lab", label: "Tests fee", pred: (c: any) => c.category === "lab" || /test|lab/i.test(String(c.label || "")) },
            { key: "vital", label: "Vital fee", pred: (c: any) => c.category === "vital" || /vital/i.test(String(c.label || "")) },
            { key: "other", label: "Other charges", pred: (c: any) => c.category === "other" },
          ];
          const rows = rowDefs
            .filter((r) => !isIpd || r.key !== "bed")
            .map((r) => {
              const matched = charges.filter(r.pred);
              const unpriced = matched.filter((c: any) => c.unit_price == null).length;
              const amount = matched.reduce((n: number, c: any) => n + (c.total != null ? Number(c.total) : 0), 0);
              return { key: r.key, label: r.label, amount, unpriced };
            });
          const paidInFull = Number(data.balance || 0) <= 0;
          return (
            <>
              <div style={{ display: "grid", gap: 10 }}>
                {rows.map((r) => (
                  <div key={r.key} style={{ border: "1px solid #e5edf5", borderRadius: 10, padding: "10px 12px", background: "#fbfdff" }}>
                    <div className="ipd-info-item__label">{r.label}</div>
                    <strong className="ipd-info-item__value">{r.unpriced > 0 ? `Pending (${r.unpriced} unpriced)` : tsh(r.amount)}</strong>
                  </div>
                ))}
              </div>

              <div style={{ marginTop: 14, paddingTop: 12, borderTop: "1px solid #e5edf5", display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
                <div>
                  <div className="ipd-info-item__label">Net bill after adjustments</div>
                  <div style={{ fontSize: 18, fontWeight: 700, color: "#0f172a" }}>{tsh(Number(data.total || 0))}</div>
                  {insured && (
                    <div style={{ fontSize: 12, color: "#334155" }}>
                      Covered by insurance: <strong>{tsh(Number(data.covered_amount || 0))}</strong> · Patient due (copay): <strong>{tsh(Number(data.patient_due_amount || 0))}</strong>
                    </div>
                  )}
                  {data.pending > 0 && <div style={{ fontSize: 12, color: "#b45309" }}>Total excludes {data.pending} pending charge(s).</div>}
                  <div style={{ fontSize: 12, color: Number(data.balance || 0) > 0 ? "#b45309" : "#047857" }}>
                    {Number(data.balance || 0) > 0
                      ? `${insured ? "Patient balance" : "Balance"}: ${tsh(Number(data.balance || 0))}`
                      : insured ? "Patient share settled" : "Paid in full"}
                  </div>
                </div>
                <div>
                  {open && cashier && Number(data.balance || 0) > 0 ? (
                    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                      <select className="field__input" value={payMethod} onChange={(e) => setPayMethod(e.target.value)} style={{ width: 160 }}>
                        {["cash", "mobile_money", "card", "bank"].map((m) => <option key={m} value={m}>{m.replace("_", " ")}</option>)}
                      </select>
                      <button className="admin-primary-button" type="button" disabled={busy} onClick={async () => {
                        if (!window.confirm(`Confirm receiving ${tsh(Number(data.balance || 0))} for bill #${data.id} (${data.kind}) by ${payMethod.replace("_", " ")}?`)) return;
                        const ok = await submit({ action: "payment", amount: Number(data.balance || 0), method: payMethod, request_key: newKey() });
                        if (ok) notify("success", `Payment recorded for bill #${data.id}.`);
                      }}>{busy ? "Saving..." : `Confirm payment for bill #${data.id}`}</button>
                    </div>
                  ) : open && cashier && paidInFull ? (
                    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                      <button className="admin-primary-button" type="button" disabled={busy} onClick={async () => {
                        if (!window.confirm("Finalize this bill?")) return;
                        await submit({ action: "close" });
                      }}>{busy ? "Saving..." : "Finalize bill"}</button>
                      {user?.role === "reception" && <Link className="admin-outline-button" to={`/reception/discharge/${data.id}`}>Discharge summary</Link>}
                    </div>
                  ) : !open ? (
                    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                      <span className="admin-status-pill is-confirmed">Bill closed</span>
                      {Number(data.insurer_receivable || 0) > 0 && <span>Insurer receivable: {tsh(Number(data.insurer_receivable))}</span>}
                      {user?.role === "reception" && <Link className="admin-outline-button" to={`/reception/discharge/${data.id}`}>Discharge summary</Link>}
                    </div>
                  ) : (
                    <span style={{ fontSize: 13, color: "#64748b" }}>No bill action available</span>
                  )}
                </div>
              </div>
            </>
          );
        })()}
      </Card>

      {data.kind === "IPD" && (user?.role === "reception" || user?.role === "coordinator" || user?.role === "admin") && (
        <Card><p style={{ margin: 0 }}>{open ? "Settle and close this bill before discharge. " : "Bill closed. "}<Link to={user?.role === "reception" ? "/reception/ipd" : user?.role === "admin" ? "/admin/ipd/billing" : "/coordinator/ipd/billing"}>Open IPD admissions</Link></p></Card>
      )}

      {data.pending > 0 && <Card style={{ borderLeft: "4px solid #f59e0b" }}><p style={{ margin: 0 }}>{data.pending} charge(s) require pricing before closure.</p></Card>}

      <Card className="admin-table-card visit-bill-charges-card">
        <div className="admin-card-heading">
          <div>
            <h2>Charges</h2>
            <p>Visit charges and pricing actions.</p>
          </div>
        </div>
        <div className="admin-table-wrap">
          <table className="admin-table visit-bill-charges-table">
            <thead><tr><th>Charge</th><th>Category</th><th>Qty</th><th>Unit price</th><th>Gross</th><th>Adjustment</th>{insured && <><th>Covered</th><th>Patient due</th></>}<th>Paid</th><th>Balance</th><th>Delivery</th><th>Action</th></tr></thead>
            <tbody>
              {(Array.isArray(data.charges) ? data.charges : []).map((c: any) => (
                <tr key={c.id}>
                  <td>{c.label}<div style={{ fontSize: 12 }}>{c.source_key}</div></td>
                  <td>{c.category}</td>
                  <td>{c.quantity}</td>
                  <td>{c.unit_price == null ? "Pending" : tsh(c.unit_price)}</td>
                  <td>{c.unit_price == null ? "Pending" : tsh(c.unit_price * c.quantity)}</td>
                  <td>{tsh(Number(c.adjustment_amount || 0))}{c.adjustment_reason && <div style={{ fontSize: 12 }}>{c.adjustment_reason}</div>}</td>
                  {insured && <td>{c.total == null ? "Pending" : tsh(Number(c.insurance_covered || 0))}</td>}
                  {insured && <td>{c.total == null ? "Pending" : tsh(Number(c.patient_due ?? c.total ?? 0))}</td>}
                  <td>{tsh(insured ? Number(c.patient_paid || 0) : Number(c.paid || 0))}</td>
                  <td>{insured ? (c.total == null ? "Pending" : tsh(Number(c.patient_balance || 0))) : (c.balance == null ? "Pending" : tsh(c.balance))}</td>
                  <td>{String(c.delivery_status || "recorded").replace(/_/g, " ")}
                    {(c.items || []).map((item: any, i: number) => <div key={i}>{item.name} × {item.quantity} · {tsh(item.total)}</div>)}
                  </td>
                  <td>
                    {open && cashier && c.unit_price == null && !["vital", "lab"].includes(String(c.category || "")) && (
                      <form className="visit-bill-price-form" onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget); void submit({ action: "price", charge_id: c.id, unit_price: Number(f.get("price")) }); }}>
                        <input name="price" type="number" min="0" step="1" required placeholder="TSh" className="field__input visit-bill-price-form__input" />
                        <button className="admin-primary-button visit-bill-price-form__btn" disabled={busy}>Set price</button>
                      </form>
                    )}
                    {open && user?.role === "admin" && !data.payments.length && Number(c.adjustment_amount || 0) === 0 && !String(c.label || "").startsWith("Voided:") && typeof c.source_key === "string" && !c.source_key.startsWith("pharmacy_bill:") && (
                      <button className="admin-outline-button" disabled={busy} onClick={() => { const reason = window.prompt("Reason for voiding charge"); if (reason) void submit({ action: "void", charge_id: c.id, reason }); }}>Void</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {open && cashier && (
        <div className="admin-dashboard-grid">
          <Card className="admin-chart-card">
            <div className="admin-card-heading"><div><h2>Apply service charge</h2><p>Apply a configured fee to this bill (shown in bill summary).</p></div></div>
            <form style={{ display: "grid", gap: 10 }} onSubmit={e => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const tariff = String(f.get("tariff") || "");
              const t = tariffs.find((x: any) => x.code === tariff);
              if (!t) { notify("error", "Select a configured fee."); return; }
              const categoryMap: Record<string, string> = { consultation: "consultation", bed_day: "bed", bed_hour: "bed", home_service: "home_service", home_service_day: "home_service", home_service_hour: "home_service", rch: "rch", rch_visit: "rch", psychological: "psychological", psychological_session: "psychological", physiotherapy: "physiotherapy", physiotherapy_visit: "physiotherapy", emergency: "emergency" };
              const category = categoryMap[tariff] || (tariff.startsWith("lab:") ? "lab" : tariff.startsWith("vital") ? "vital" : "other");
              const label = String(t.label || tariff);
              const key = `svc-${tariff}-${Date.now()}`;
              void submit({ action: "charge", category, label, unit_price: Number(t.unit_price || 0), tariff, request_key: key }).then(ok => { if (ok) (e.target as HTMLFormElement).reset(); });
            }}>
              <label className="admin-field"><span>Configured fee</span>
                <select name="tariff" required defaultValue="">
                  <option value="">Select fee...</option>
                  {tariffs.filter((t:any)=>t?.active !== false).map((t:any) => <option key={t.code} value={t.code}>{t.label || t.code} — {tsh(t.unit_price)}</option>)}
                </select>
              </label>
              <div><button className="admin-primary-button" disabled={busy}>Apply charge</button></div>
            </form>
          </Card>


        </div>
      )}

      <VisitReceipts payments={Array.isArray(data.payments) ? data.payments : []} charges={data.charges} accountId={data.id} patientId={data.patient_id} balance={data.balance} />
    </div>
  );
}

