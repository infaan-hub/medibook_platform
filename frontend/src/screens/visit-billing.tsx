import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useDebouncedValue } from "../lib/use-debounced-value";
import { Link, useNavigate, useParams } from "react-router-dom";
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
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user } = useSession();
  const { notify } = useToast();
  const base = basePath || "/reception/billing/visits";
  const cashier = ["reception", "admin"].includes(String(user?.role ?? ""));
  const [data, setData] = useState<any>(null);
  const [tariffs, setTariffs] = useState<any[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState("");
  const dq = useDebouncedValue(q, 250);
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
    } catch (e: any) { setError(e.message || t("visitBilling.couldNotLoad")); }
  }, [id, user?.role, t]);

  useEffect(() => { setData(null); void load(); }, [load]);

  // Charges can arrive from clinical, lab, pharmacy, or bed workflows while
  // reception is looking at an open visit. Refresh the ledger automatically.
  useEffect(() => {
    if (!id || data?.status !== "open") return;
    const timer = window.setInterval(() => { void load(); }, 5000);
    return () => window.clearInterval(timer);
  }, [id, data?.status, load]);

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
      notify("error", t("visitBilling.selectInsuranceProfile"));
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
    if (ok) notify("success", t("visitBilling.payerInsuranceSaved"));
  }

  async function submit(body: any) {
    if (busy) return false;
    setBusy(true);
    try {
      await action({ id: Number(id), ...body });
      notify("success", t("visitBilling.billingUpdated"));
      await load();
      return true;
    } catch (e: any) { notify("error", e.message || t("visitBilling.billingUpdateFailed")); return false; }
    finally { setBusy(false); }
  }

  if (error) return <div className="admin-workspace"><ErrorState message={error} onRetry={() => void load()} /></div>;
  if (!data) return <div className="admin-workspace"><Skeleton lines={6} /></div>;

  if (!id) {
    const term = q.trim().toLowerCase();
    const rows = (Array.isArray(data) ? data : []).filter((b: any) => {
      if (!term) return true;
      const hay = `${b.patient_name || ""} ${b.kind} ${b.patient_id} ${b.admission_id ?? ""} ${b.appointment_id ?? ""} ${b.payment_status} ${b.id}`.toLowerCase();
      return hay.includes(term);
    }).sort((a: any, b: any) => Number(b.id) - Number(a.id));
    return (
      <div className="admin-workspace">
        <div className="admin-page-header">
          <div>
            <p className="admin-eyebrow">{t("visitBilling.eyebrowBilling")}</p>
            <h1>{t("visitBilling.title")}</h1>
            <p>{t("visitBilling.listSubtitle")}</p>
          </div>
        </div>

        <Card className="admin-table-card">
          <div className="admin-card-heading">
            <div>
              <h2>{t("visitBilling.title")}</h2>
              <p>Choose a visit to review its charges, fees, payments, and receipt history.</p>
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("visitBilling.searchPatientPh")} style={{ padding: "10px 12px", border: "1px solid #dbe3ef", borderRadius: 10, width: "min(220px,100%)" }} />
            </div>
          </div>
          {rows.length === 0 ? <EmptyState icon={<Receipt size={28} />} title={t("visitBilling.noPatientsFound")} description={q ? t("visitBilling.tryDifferentSearch") : t("visitBilling.emptyListDesc")} /> : (
            <div className="admin-table-wrap">
              <table className="admin-table doctor-prescription-list__table">
                <thead><tr><th>Visit / bill</th><th>{t("visitBilling.colPatient")}</th><th>{t("visitBilling.colGrossCharges")}</th><th>{t("visitBilling.colAdjustments")}</th><th>{t("visitBilling.colPatientPayments")}</th><th>{t("visitBilling.colInsurerReceivable")}</th><th>{t("visitBilling.colPatientBalance")}</th><th>{t("visitBilling.colStatus")}</th></tr></thead>
                <tbody>
                  {rows.map((b: any) => {
                    const billPath = `${base}/${b.id}`;
                    return (
                      <tr
                        key={b.id}
                        className="doctor-prescription-list__row"
                        role="link"
                        tabIndex={0}
                        onClick={() => navigate(billPath)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            navigate(billPath);
                          }
                        }}
                      >
                        <td>{b.kind}{b.admission_id ? ` · Admission #${b.admission_id}` : b.appointment_id ? ` · Appointment #${b.appointment_id}` : ""} · Bill #{b.id}</td>
                        <td>{b.patient_name || `Patient #${b.patient_id}`} <span style={{ color: "#64748b" }}>#{b.patient_id}</span></td>
                        <td>{tsh(Number(b.gross_total ?? b.total ?? 0))}{Number(b.pending || 0) > 0 && <div style={{ color: "#b45309", fontSize: 12 }}>{b.pending} charge(s) pending price</div>}</td>
                        <td>{tsh(Number(b.adjustments || 0))}</td><td>{tsh(Number(b.patient_paid || 0))}</td><td>{tsh(Number(b.insurer_receivable || 0))}</td><td>{tsh(Number(b.balance || 0))}</td>
                        <td style={{ textTransform: "capitalize" }}>{String(b.payment_status || b.status || "-").replace(/_/g, " ")}</td>
                      </tr>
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
                <h2>{t("visitBilling.tariffs")}</h2>
                <p>{t("visitBilling.tariffsHint")}</p>
              </div>
            </div>
            <form onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget); void submit({ action: "tariff", code: f.get("code"), label: f.get("label"), unit_price: Number(f.get("price")) }); }} style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
              <input name="code" placeholder={t("visitBilling.tariffCodePh")} required className="field__input" style={{ maxWidth: 220 }} />
              <input name="label" placeholder={t("visitBilling.labelPh")} required className="field__input" style={{ maxWidth: 260 }} />
              <input name="price" type="number" min="0" step="1" placeholder="TSh" required className="field__input" style={{ maxWidth: 160 }} />
              <button className="admin-primary-button" disabled={busy}>{t("visitBilling.saveTariff")}</button>
            </form>
            {tariffs.length > 0 && (
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead><tr><th>{t("visitBilling.colCode")}</th><th>{t("visitBilling.colLabel")}</th><th>{t("visitBilling.colPrice")}</th></tr></thead>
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
          <p className="admin-eyebrow">{t("visitBilling.eyebrowBilling")}</p>
          <h1>{t("visitBilling.billHeading", { kind: data.kind, id: data.id })}</h1>
          <p>{[data.patient?.first_name, data.patient?.last_name].filter(Boolean).join(" ") || data.patient?.username} · {data.admission_id ? t("visitBilling.admissionNo", { id: data.admission_id }) : t("visitBilling.appointmentNo", { id: data.appointment_id })} · {data.status}</p>
        </div>
        <div className="admin-header-actions">
          <Link className="treat-back-btn" to={base}><ArrowLeft size={16} /> {t("visitBilling.backToBilling")}</Link>
        </div>
      </div>

      <div className="admin-metrics">
        <Card className="admin-metric"><span className="admin-metric__icon admin-metric__icon--teal"><Receipt size={19} /></span><span className="admin-metric__label">{t("visitBilling.metricGross")}</span><strong>{tsh(Number(data.gross_total ?? data.total))}</strong></Card>
        <Card className="admin-metric"><span className="admin-metric__icon admin-metric__icon--amber"><ClipboardList size={19} /></span><span className="admin-metric__label">{t("visitBilling.metricAdjustments")}</span><strong>{tsh(Number(data.adjustments || 0))}</strong></Card>
        <Card className="admin-metric"><span className="admin-metric__icon admin-metric__icon--teal"><Receipt size={19} /></span><span className="admin-metric__label">{t("visitBilling.metricNet")}</span><strong>{tsh(data.total)}</strong></Card>
        <Card className="admin-metric"><span className="admin-metric__icon admin-metric__icon--blue"><CreditCard size={19} /></span><span className="admin-metric__label">{t("visitBilling.metricPatientPayments")}</span><strong>{tsh(Number(data.patient_paid ?? data.paid))}</strong></Card>
        <Card className="admin-metric"><span className="admin-metric__icon admin-metric__icon--blue"><CreditCard size={19} /></span><span className="admin-metric__label">{t("visitBilling.metricInsurerPayments")}</span><strong>{tsh(Number(data.insurer_paid || 0))}</strong></Card>
        <Card className="admin-metric"><span className="admin-metric__icon admin-metric__icon--amber"><ClipboardList size={19} /></span><span className="admin-metric__label">{t("visitBilling.metricInsurerReceivable")}</span><strong>{tsh(Number(data.insurer_receivable || 0))}</strong></Card>
        <Card className="admin-metric"><span className="admin-metric__icon admin-metric__icon--amber"><ClipboardList size={19} /></span><span className="admin-metric__label">{t("visitBilling.metricPatientBalance")}</span><strong>{tsh(data.balance)}</strong></Card>
      </div>

      {(() => {
        const insured = data.payer_type === "insurance" || data.payer_type === "mixed";
        const infoRows: Array<[string, string]> = [
          [t("visitBilling.infoPayerType"), String(data.payer_type || "cash").charAt(0).toUpperCase() + String(data.payer_type || "cash").slice(1)],
          [t("visitBilling.infoInsuranceStatus"), String(data.insurance_status || "not_required").replace(/_/g, " ")],
          [t("visitBilling.infoInsurer"), data.insurance_provider || "-"],
          [t("visitBilling.infoScheme"), data.insurance_scheme || "-"],
          [t("visitBilling.infoMemberNo"), data.insurance_member_no || "-"],
          [t("visitBilling.infoPolicyNo"), data.insurance_policy_no || "-"],
          [t("visitBilling.infoRelationship"), data.insurance_relationship || "-"],
          [t("visitBilling.infoEmployer"), data.insurance_employer || "-"],
          [t("visitBilling.infoAuth"), data.insurance_auth_no || "-"],
          [t("visitBilling.infoValidPeriod"), data.insurance_valid_from || data.insurance_valid_to ? t("visitBilling.validPeriodValue", { from: data.insurance_valid_from || "-", to: data.insurance_valid_to || "-" }) : "-"],
          [t("visitBilling.infoCopay"), `${Number(data.copay_percent ?? data.insurance_copay_percent ?? 0)}%`],
          [t("visitBilling.infoCovered"), tsh(Number(data.covered_amount || 0))],
          [t("visitBilling.infoPatientDue"), tsh(Number(data.patient_due_amount || 0))],
          [t("visitBilling.infoAdjustments"), tsh(Number(data.adjustments || 0))],
          [t("visitBilling.infoPatientPaid"), tsh(Number(data.patient_paid ?? data.paid ?? 0))],
          [t("visitBilling.infoInsurerPaid"), tsh(Number(data.insurer_paid || 0))],
          [t("visitBilling.infoInsurerReceivable"), tsh(Number(data.insurer_receivable || 0))],
          [t("visitBilling.infoPatientBalance"), tsh(Number(data.balance || 0))],
        ];
        const evidence = Array.isArray(data.insurance_evidence) ? data.insurance_evidence : [];
        return (
          <Card className="admin-chart-card" style={{ marginBottom: 16 }}>
            <div className="admin-card-heading">
              <div>
                <h2>{t("visitBilling.payerInsuranceTitle")}</h2>
                <p>{t("visitBilling.payerInsuranceHint")}</p>
              </div>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                {["reception", "admin"].includes(String(user?.role || "")) && insured && (
                  <Link className="admin-outline-button" to={`${user?.role === "admin" ? "/admin" : "/reception"}/insurance-bills/${data.id}`}>{t("visitBilling.insuranceBillClaim")}</Link>
                )}
                {open && cashier && (
                  <button className="admin-primary-button" type="button" disabled={busy} onClick={() => void savePayerInsurance()}>
                    {busy ? t("visitBilling.saving") : t("visitBilling.savePayerInsurance")}
                  </button>
                )}
              </div>
            </div>

            {open && cashier ? (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12, marginBottom: 14 }}>
                <label className="admin-field">
                  <span>{t("visitBilling.infoPayerType")}</span>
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
                      <span>{t("visitBilling.fieldInsuranceProfile")}</span>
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
                        <option value="">{t("visitBilling.useExistingSnapshot")}</option>
                        {insProfiles.map((p) => (
                          <option key={p.id} value={String(p.id)}>
                            {p.provider} · {p.member_no}{p.scheme ? ` · ${p.scheme}` : ""}{p.is_default ? t("visitBilling.suffixDefault") : ""}{p.is_active === false ? t("visitBilling.suffixInactive") : ""}
                          </option>
                        ))}
                      </select>
                      {insProfiles.length === 0 && (
                        <span style={{ fontSize: 12, color: "#64748b" }}>
                          {t("visitBilling.noInsuranceProfiles")}
                        </span>
                      )}
                    </label>
                    <label className="admin-field">
                      <span>{t("visitBilling.fieldAuthCode")}</span>
                      <input
                        type="text"
                        value={insForm.insurance_auth_no}
                        onChange={(e) => setInsForm((f) => ({ ...f, insurance_auth_no: e.target.value }))}
                        placeholder={t("visitBilling.authNoPh")}
                      />
                    </label>
                    <label className="admin-field">
                      <span>{t("visitBilling.fieldCopay")}</span>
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
                      <span>{t("visitBilling.fieldCoverageNote")}</span>
                      <textarea
                        rows={2}
                        value={insForm.insurance_notes}
                        onChange={(e) => setInsForm((f) => ({ ...f, insurance_notes: e.target.value }))}
                        placeholder={t("visitBilling.coverageNotePh")}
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
                  <strong className="ipd-info-item__value" style={{ textTransform: label === t("visitBilling.infoInsuranceStatus") ? "capitalize" : undefined }}>{value}</strong>
                </div>
              ))}
            </div>
            {data.insurance_notes && (
              <p style={{ fontSize: 13, marginTop: 10, marginBottom: 0 }}><strong>{t("visitBilling.coverageNoteLabel")}</strong> {data.insurance_notes}</p>
            )}
            {insured && (
              <p style={{ fontSize: 12, marginTop: 8, marginBottom: 0, color: "#64748b" }}>
                {t("visitBilling.evidenceLabel")} {evidence.length > 0
                  ? evidence.map((ev: any) => `${ev.label || ev.kind || t("visitBilling.evidenceFallback")}: ${ev.filename || t("visitBilling.mediaNumber", { id: ev.media_id })}`).join(" · ")
                  : t("visitBilling.noEvidenceAttached")}
              </p>
            )}
          </Card>
        );
      })()}

      {open && cashier && data.appointment && String(data.appointment.status || "").toLowerCase() === "done" && !data.admission_id && (
        <Card style={{ borderLeft: "4px solid #2563eb", marginBottom: 16 }}>
          <p style={{ margin: 0 }}><strong>{t("visitBilling.appointmentCompletedTitle")}</strong> {t("visitBilling.appointmentCompletedBody")}</p>
        </Card>
      )}
      <Card className="admin-chart-card">
        <div className="admin-card-heading"><div><h2>{t("visitBilling.patientInfo")}</h2><p>{t("visitBilling.patientInfoSub")}</p></div></div>
        <div className="ipd-info-grid">
          <div className="ipd-info-item"><span className="ipd-info-item__label">{t("visitBilling.infoPatientName")}</span><strong className="ipd-info-item__value">{[data.patient?.first_name, data.patient?.last_name].filter(Boolean).join(" ") || data.patient?.username || "-"}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">{t("visitBilling.infoPatientId")}</span><strong className="ipd-info-item__value">{data.patient?.id ?? data.patient_id ?? "-"}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">{t("visitBilling.infoVisitType")}</span><strong className="ipd-info-item__value" style={{ textTransform: "capitalize" }}>{String(data.kind || "-").replace(/_/g, " ")}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">{t("visitBilling.infoDoctor")}</span><strong className="ipd-info-item__value">{data.doctor_name || "-"}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">{t("visitBilling.infoAppointment")}</span><strong className="ipd-info-item__value">{data.appointment_id ? `#${data.appointment_id}` : "-"}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">{t("visitBilling.infoAdmission")}</span><strong className="ipd-info-item__value">{data.admission_id ? `#${data.admission_id}` : "-"}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">{t("visitBilling.infoPhone")}</span><strong className="ipd-info-item__value">{data.patient?.phone || "-"}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">{t("visitBilling.infoEmail")}</span><strong className="ipd-info-item__value">{data.patient?.email || "-"}</strong></div>
        </div>
      </Card>

      <Card className="admin-chart-card" style={{ marginTop: 16 }}>
        <div className="admin-card-heading"><div><h2>{t("visitBilling.billSummary")}</h2><p>{t("visitBilling.billSummarySub")}</p></div></div>
        {(() => {
          const charges = Array.isArray(data.charges) ? data.charges : [];
          const isIpd = String(data.kind || "").toLowerCase() === "ipd" || String(data.kind || "").toLowerCase() === "admission" || !!data.admission_id;
          const rowDefs = [
            { key: "medicine", label: t("visitBilling.rowMedicine"), pred: (c: any) => c.category === "medicine" || /medicine|drug/i.test(String(c.label || "")) },
            { key: "procedure", label: t("visitBilling.rowProcedure"), pred: (c: any) => c.category === "procedure" || /procedure/i.test(String(c.label || "")) },
            { key: "consultation", label: t("visitBilling.rowConsultation"), pred: (c: any) => c.category === "consultation" || /consult/i.test(String(c.label || "")) },
            { key: "home_service", label: t("visitBilling.rowHomeService"), pred: (c: any) => c.category === "home_service" || /home service/i.test(String(c.label || "")) },
            { key: "rch", label: t("visitBilling.rowRch"), pred: (c: any) => c.category === "rch" || /^rch/i.test(String(c.label || "")) },
            { key: "psychological", label: t("visitBilling.rowPsychological"), pred: (c: any) => c.category === "psychological" || /psycholog/i.test(String(c.label || "")) },
            { key: "physiotherapy", label: t("visitBilling.rowPhysio"), pred: (c: any) => c.category === "physiotherapy" || /physiotherap/i.test(String(c.label || "")) },
            { key: "emergency", label: t("visitBilling.rowEmergency"), pred: (c: any) => c.category === "emergency" || /emergency/i.test(String(c.label || "")) },
            ...(isIpd ? [{ key: "bed", label: t("visitBilling.rowBed"), pred: (c: any) => c.category === "bed" || c.category === "ipd_bed" || /bed/i.test(String(c.label || "")) }] : []),
            { key: "lab", label: t("visitBilling.rowLab"), pred: (c: any) => c.category === "lab" || /test|lab/i.test(String(c.label || "")) },
            { key: "vital", label: t("visitBilling.rowVital"), pred: (c: any) => c.category === "vital" || /vital/i.test(String(c.label || "")) },
            { key: "other", label: t("visitBilling.rowOther"), pred: (c: any) => c.category === "other" },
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
                    <strong className="ipd-info-item__value">{r.unpriced > 0 ? t("visitBilling.pendingUnpriced", { count: r.unpriced }) : tsh(r.amount)}</strong>
                  </div>
                ))}
              </div>

              <div style={{ marginTop: 14, paddingTop: 12, borderTop: "1px solid #e5edf5", display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
                <div>
                  <div className="ipd-info-item__label">{t("visitBilling.netBillAfterAdjustments")}</div>
                  <div style={{ fontSize: 18, fontWeight: 700, color: "#0f172a" }}>{tsh(Number(data.total || 0))}</div>
                  {insured && (
                    <div style={{ fontSize: 12, color: "#334155" }}>
                      {t("visitBilling.coveredByInsurance")} <strong>{tsh(Number(data.covered_amount || 0))}</strong> · {t("visitBilling.patientDueCopay")} <strong>{tsh(Number(data.patient_due_amount || 0))}</strong>
                    </div>
                  )}
                  {data.pending > 0 && <div style={{ fontSize: 12, color: "#b45309" }}>{t("visitBilling.totalExcludesPending", { count: data.pending })}</div>}
                  <div style={{ fontSize: 12, color: Number(data.balance || 0) > 0 ? "#b45309" : "#047857" }}>
                    {Number(data.balance || 0) > 0
                      ? `${insured ? t("visitBilling.metricPatientBalance") : t("visitBilling.balance")}: ${tsh(Number(data.balance || 0))}`
                      : insured ? t("visitBilling.patientShareSettled") : t("visitBilling.paidInFull")}
                  </div>
                </div>
                <div>
                  {open && cashier && Number(data.balance || 0) > 0 ? (
                    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                      <select className="field__input" value={payMethod} onChange={(e) => setPayMethod(e.target.value)} style={{ width: 160 }}>
                        {["cash", "mobile_money", "card", "bank"].map((m) => <option key={m} value={m}>{m.replace("_", " ")}</option>)}
                      </select>
                      <button className="admin-primary-button" type="button" disabled={busy} onClick={async () => {
                        const dueLines = (Array.isArray(data.charges) ? data.charges : [])
                          .map((c: any) => ({ label: c.label || `Charge #${c.id}`, due: Number(insured ? c.patient_balance : c.balance) || 0 }))
                          .filter((c: any) => c.due > 0)
                          .map((c: any) => `• ${c.label}: ${tsh(c.due)}`);
                        const pendingCount = Number(data.pending || 0);
                        const detail = dueLines.length ? `\n\nVisit charges:\n${dueLines.join("\n")}` : "";
                        const pending = pendingCount ? `\n\n${pendingCount} charge(s) still need pricing and are excluded from this payment.` : "";
                        if (!window.confirm(t("visitBilling.confirmPaymentMessage", { amount: tsh(Number(data.balance || 0)), id: data.id, kind: data.kind, method: payMethod.replace("_", " ") }) + detail + pending)) return;
                        const ok = await submit({ action: "payment", amount: Number(data.balance || 0), method: payMethod, request_key: newKey() });
                        if (ok) notify("success", t("visitBilling.paymentRecorded", { id: data.id }));
                      }}>{busy ? t("visitBilling.saving") : t("visitBilling.confirmPaymentBtn", { id: data.id })}</button>
                    </div>
                  ) : open && cashier && paidInFull ? (
                    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                      <button className="admin-primary-button" type="button" disabled={busy} onClick={async () => {
                        if (!window.confirm(t("visitBilling.confirmFinalize"))) return;
                        await submit({ action: "close" });
                      }}>{busy ? t("visitBilling.saving") : t("visitBilling.finalizeBill")}</button>
                      {user?.role === "reception" && <Link className="admin-outline-button" to={`/reception/discharge/${data.id}`}>{t("visitBilling.dischargeSummary")}</Link>}
                    </div>
                  ) : !open ? (
                    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                      <span className="admin-status-pill is-confirmed">{t("visitBilling.billClosed")}</span>
                      {Number(data.insurer_receivable || 0) > 0 && <span>{t("visitBilling.insurerReceivableInline")} {tsh(Number(data.insurer_receivable))}</span>}
                      {user?.role === "reception" && <Link className="admin-outline-button" to={`/reception/discharge/${data.id}`}>{t("visitBilling.dischargeSummary")}</Link>}
                    </div>
                  ) : (
                    <span style={{ fontSize: 13, color: "#64748b" }}>{t("visitBilling.noBillAction")}</span>
                  )}
                </div>
              </div>
            </>
          );
        })()}
      </Card>

      {data.kind === "IPD" && (user?.role === "reception" || user?.role === "coordinator" || user?.role === "admin") && (
        <Card><p style={{ margin: 0 }}>{open ? t("visitBilling.settleBeforeDischarge") : t("visitBilling.billClosedInline")} <Link to={user?.role === "reception" ? "/reception/ipd" : user?.role === "admin" ? "/admin/ipd/billing" : "/coordinator/ipd/billing"}>{t("visitBilling.openIpdAdmissions")}</Link></p></Card>
      )}

      {data.pending > 0 && <Card style={{ borderLeft: "4px solid #f59e0b" }}><p style={{ margin: 0 }}>{t("visitBilling.pendingRequiresPricing", { count: data.pending })}</p></Card>}

      <Card className="admin-table-card visit-bill-charges-card">
        <div className="admin-card-heading">
          <div>
            <h2>{t("visitBilling.charges")}</h2>
            <p>{t("visitBilling.chargesSub")}</p>
          </div>
        </div>
        <div className="admin-table-wrap">
          <table className="admin-table visit-bill-charges-table">
            <thead><tr><th>{t("visitBilling.colCharge")}</th><th>{t("visitBilling.colCategory")}</th><th>{t("visitBilling.colQty")}</th><th>{t("visitBilling.colUnitPrice")}</th><th>{t("visitBilling.colGross")}</th><th>{t("visitBilling.colAdjustment")}</th>{insured && <><th>{t("visitBilling.colCovered")}</th><th>{t("visitBilling.colPatientDue")}</th></>}<th>{t("visitBilling.colPaid")}</th><th>{t("visitBilling.colBalance")}</th><th>{t("visitBilling.colDelivery")}</th><th>{t("visitBilling.colAction")}</th></tr></thead>
            <tbody>
              {(Array.isArray(data.charges) ? data.charges : []).map((c: any) => (
                <tr key={c.id}>
                  <td>{c.label}<div style={{ fontSize: 12 }}>{c.source_key}</div></td>
                  <td>{c.category}</td>
                  <td>{c.quantity}</td>
                  <td>{c.unit_price == null ? t("visitBilling.pending") : tsh(c.unit_price)}</td>
                  <td>{c.unit_price == null ? t("visitBilling.pending") : tsh(c.unit_price * c.quantity)}</td>
                  <td>{tsh(Number(c.adjustment_amount || 0))}{c.adjustment_reason && <div style={{ fontSize: 12 }}>{c.adjustment_reason}</div>}</td>
                  {insured && <td>{c.total == null ? t("visitBilling.pending") : tsh(Number(c.insurance_covered || 0))}</td>}
                  {insured && <td>{c.total == null ? t("visitBilling.pending") : tsh(Number(c.patient_due ?? c.total ?? 0))}</td>}
                  <td>{tsh(insured ? Number(c.patient_paid || 0) : Number(c.paid || 0))}</td>
                  <td>{insured ? (c.total == null ? t("visitBilling.pending") : tsh(Number(c.patient_balance || 0))) : (c.balance == null ? t("visitBilling.pending") : tsh(c.balance))}</td>
                  <td>{String(c.delivery_status || "recorded").replace(/_/g, " ")}
                    {(c.items || []).map((item: any, i: number) => <div key={i}>{item.name} × {item.quantity} · {tsh(item.total)}</div>)}
                  </td>
                  <td>
                    {open && cashier && c.unit_price == null && !["vital", "lab"].includes(String(c.category || "")) && (
                      <form className="visit-bill-price-form" onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget); void submit({ action: "price", charge_id: c.id, unit_price: Number(f.get("price")) }); }}>
                        <input name="price" type="number" min="0" step="1" required placeholder="TSh" className="field__input visit-bill-price-form__input" />
                        <button className="admin-primary-button visit-bill-price-form__btn" disabled={busy}>{t("visitBilling.setPrice")}</button>
                      </form>
                    )}
                    {open && user?.role === "admin" && !data.payments.length && Number(c.adjustment_amount || 0) === 0 && !String(c.label || "").startsWith("Voided:") && typeof c.source_key === "string" && !c.source_key.startsWith("pharmacy_bill:") && (
                      <button className="admin-outline-button" disabled={busy} onClick={() => { const reason = window.prompt(t("visitBilling.voidReasonPrompt")); if (reason) void submit({ action: "void", charge_id: c.id, reason }); }}>{t("visitBilling.voidBtn")}</button>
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
            <div className="admin-card-heading"><div><h2>{t("visitBilling.applyServiceCharge")}</h2><p>{t("visitBilling.applyServiceChargeSub")}</p></div></div>
            <form style={{ display: "grid", gap: 10 }} onSubmit={e => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const tariff = String(f.get("tariff") || "");
              const svc = tariffs.find((x: any) => x.code === tariff);
              if (!svc) { notify("error", t("visitBilling.selectConfiguredFee")); return; }
              const categoryMap: Record<string, string> = { consultation: "consultation", bed_day: "bed", bed_hour: "bed", home_service: "home_service", home_service_day: "home_service", home_service_hour: "home_service", rch: "rch", rch_visit: "rch", psychological: "psychological", psychological_session: "psychological", physiotherapy: "physiotherapy", physiotherapy_visit: "physiotherapy", emergency: "emergency" };
              const category = categoryMap[tariff] || (tariff.startsWith("lab:") ? "lab" : tariff.startsWith("vital") ? "vital" : "other");
              const label = String(svc.label || tariff);
              const key = `svc-${tariff}-${Date.now()}`;
              void submit({ action: "charge", category, label, unit_price: Number(svc.unit_price || 0), tariff, request_key: key }).then(ok => { if (ok) (e.target as HTMLFormElement).reset(); });
            }}>
              <label className="admin-field"><span>{t("visitBilling.configuredFee")}</span>
                <select name="tariff" required defaultValue="">
                  <option value="">{t("visitBilling.selectFeePh")}</option>
                  {tariffs.filter((t:any)=>t?.active !== false).map((t:any) => <option key={t.code} value={t.code}>{t.label || t.code} — {tsh(t.unit_price)}</option>)}
                </select>
              </label>
              <div><button className="admin-primary-button" disabled={busy}>{t("visitBilling.applyCharge")}</button></div>
            </form>
          </Card>


        </div>
      )}

      <VisitReceipts payments={Array.isArray(data.payments) ? data.payments : []} charges={data.charges} accountId={data.id} patientId={data.patient_id} balance={data.balance} />
    </div>
  );
}

