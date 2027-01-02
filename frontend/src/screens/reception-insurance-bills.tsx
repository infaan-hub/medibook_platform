/**
 * Reception insurance bills / claims desk.
 *
 * - `/reception/insurance-bills`: list of insurance / mixed visits with claim status.
 * - `/reception/insurance-bills/:id`: autofilled insurance bill / claim form with
 *   patient + insurance + visit details, every VisitCharge and its split, evidence
 *   attachments, print / PDF / CSV actions, claim status workflow and audit trail.
 *
 * Admin and coordinator routes reuse the same screens through `roleBase()`.
 */
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  ArrowLeft,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Paperclip,
  Plus,
  Printer,
  Search,
  Shield,
  ShieldCheck,
  Upload,
} from "lucide-react";
import {
  CLAIM_STATUS_OPTIONS,
  downloadInsuranceBillCsv,
  downloadInsuranceBillPdf,
  getInsuranceBill,
  listAllInsuranceProfiles,
  listInsuranceBills,
  logInsuranceClaimAction,
  updateInsuranceClaim,
  uploadInsuranceClaimEvidence,
  type ClaimStatus,
  type InsuranceBillDetail,
  type InsuranceBillListItem,
  type InsuranceEvidence,
  type PatientInsuranceProfile,
} from "../api/insurance";
import { Card, EmptyState, ErrorState, Skeleton } from "../components/ui";
import { useSession, useToast } from "../state/app-context";
import { downloadMediaFile, openMediaFile } from "../lib/files";

function tsh(v: unknown): string {
  const n = Number(v ?? 0);
  return "TSh " + (Number.isFinite(n) ? Math.round(n).toLocaleString() : "0");
}

function fmtDate(v: unknown): string {
  if (!v) return "-";
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

function fmtDateTime(v: unknown): string {
  if (!v) return "-";
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleString();
}

function fullName(p: any): string {
  return [p?.first_name, p?.last_name].filter(Boolean).join(" ") || p?.username || p?.name || "-";
}

type Tr = (key: string) => string;

function payerLabel(v: unknown, t: Tr): string {
  const p = String(v || "cash").toLowerCase();
  return p === "insurance"
    ? t("receptionInsuranceBills.payerInsurance")
    : p === "mixed"
      ? t("receptionInsuranceBills.payerMixed")
      : t("receptionInsuranceBills.payerCash");
}

function claimStatusKey(v: unknown): string {
  const s = String(v || "pending").toLowerCase();
  return CLAIM_STATUS_OPTIONS.some((o) => o.value === s) ? s : "";
}

function claimStatusLabel(v: unknown, t: Tr): string {
  const s = claimStatusKey(v);
  if (s) return t(`receptionInsuranceBills.status_${s}`);
  const raw = String(v || "pending").toLowerCase();
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

function statusTone(status: unknown): string {
  const s = String(status || "").toLowerCase();
  if (s === "paid" || s === "approved") return "is-confirmed";
  if (s === "rejected") return "is-cancelled";
  if (s === "submitted" || s === "pending") return "is-pending";
  return "";
}

function roleBase(role: string | undefined): { prefix: string; dashboard: string; visitBill: (id: number) => string; discharge: (id: number) => string | null } {
  if (role === "admin") {
    return {
      prefix: "/admin/insurance-bills",
      dashboard: "/admin",
      visitBill: (id) => `/admin/billing/visits/${id}`,
      discharge: () => null,
    };
  }
  if (role === "coordinator") {
    return {
      prefix: "/coordinator/insurance-bills",
      dashboard: "/coordinator/dashboard",
      visitBill: (id) => `/coordinator/billing/visits/${id}`,
      discharge: () => null,
    };
  }
  return {
    prefix: "/reception/insurance-bills",
    dashboard: "/reception/dashboard",
    visitBill: (id) => `/reception/billing/visits/${id}`,
    discharge: (id) => `/reception/discharge/${id}`,
  };
}

/* ------------------------------ list ------------------------------ */

export function ReceptionInsuranceBillsScreen() {
  const { t } = useTranslation();
  const { user } = useSession();
  const navigate = useNavigate();
  const base = roleBase(String(user?.role || "reception"));
  const [rows, setRows] = useState<InsuranceBillListItem[] | null>(null);
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [profiles, setProfiles] = useState<PatientInsuranceProfile[] | null>(null);
  const [profilesError, setProfilesError] = useState("");

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(q.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [q]);

  const load = useCallback(async () => {
    try {
      const res = await listInsuranceBills({ status: status || undefined, search: search || undefined });
      setRows(Array.isArray(res.data) ? res.data : []);
      setError("");
    } catch (e: any) {
      setError(e?.message || t("receptionInsuranceBills.failedLoadList"));
    }
  }, [status, search]);

  const loadProfiles = useCallback(async () => {
    try {
      const res = await listAllInsuranceProfiles();
      setProfiles(Array.isArray(res.data) ? res.data : []);
      setProfilesError("");
    } catch (e: any) {
      setProfilesError(e?.message || "Could not load patient insurance profiles.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    void loadProfiles();
  }, [loadProfiles]);

  const totals = (rows || []).reduce(
    (acc, r) => {
      acc.count += 1;
      acc.total += Number(r.total || 0);
      acc.covered += Number(r.covered_amount || 0);
      acc.patientDue += Number(r.patient_due_amount || 0);
      acc.openClaims += ["pending", "submitted"].includes(String(r.claim_status || "").toLowerCase()) ? 1 : 0;
      return acc;
    },
    { count: 0, total: 0, covered: 0, patientDue: 0, openClaims: 0 },
  );

  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">{String(user?.role || "reception").charAt(0).toUpperCase() + String(user?.role || "reception").slice(1)}</p>
          <h1>{t("receptionInsuranceBills.titleList")}</h1>
          <p>{t("receptionInsuranceBills.subtitleList")}</p>
        </div>
        <div className="admin-header-actions" style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <Link
            to={`${base.prefix}/new`}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              padding: "8px 12px",
              borderRadius: 8,
              background: "#09A99E",
              color: "#ffffff",
              fontSize: 12,
              fontWeight: 600,
              lineHeight: 1,
              whiteSpace: "nowrap",
              textDecoration: "none",
            }}
          >
            <Plus size={14} aria-hidden="true" />
            <span>Add insurance</span>
          </Link>
          <Link className="treat-back-btn" to={base.dashboard}><ArrowLeft size={16} /> {t("receptionInsuranceBills.backToDashboard")}</Link>
        </div>
      </div>

      <div className="admin-metrics">
        <Card className="admin-metric">
          <span className="admin-metric__icon admin-metric__icon--blue"><FileText size={19} /></span>
          <span className="admin-metric__label">{t("receptionInsuranceBills.metricBills")}</span>
          <strong>{totals.count}</strong>
        </Card>
        <Card className="admin-metric">
          <span className="admin-metric__icon admin-metric__icon--teal"><ShieldCheck size={19} /></span>
          <span className="admin-metric__label">{t("receptionInsuranceBills.metricCoveredByInsurers")}</span>
          <strong>{tsh(totals.covered)}</strong>
        </Card>
        <Card className="admin-metric">
          <span className="admin-metric__icon admin-metric__icon--amber"><Paperclip size={19} /></span>
          <span className="admin-metric__label">{t("receptionInsuranceBills.patientDueCopay")}</span>
          <strong>{tsh(totals.patientDue)}</strong>
        </Card>
        <Card className="admin-metric">
          <span className="admin-metric__icon admin-metric__icon--violet"><FileSpreadsheet size={19} /></span>
          <span className="admin-metric__label">{t("receptionInsuranceBills.metricOpenClaims")}</span>
          <strong>{totals.openClaims}</strong>
        </Card>
      </div>

      <Card className="admin-table-card">
        <div className="admin-card-heading">
          <div>
            <h2>{t("receptionInsuranceBills.queueTitle")}</h2>
            <p>{t("receptionInsuranceBills.queueSub")}</p>
          </div>
        </div>

        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 16, alignItems: "center" }}>
          <div style={{ position: "relative", flex: "1 1 260px", maxWidth: 420 }}>
            <Search size={15} style={{ position: "absolute", left: 11, top: "50%", transform: "translateY(-50%)", color: "#64748b" }} />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t("receptionInsuranceBills.searchPh")}
              aria-label={t("receptionInsuranceBills.searchAria")}
              style={{ padding: "10px 12px 10px 32px", border: "1px solid #dbe3ef", borderRadius: 10, width: "100%" }}
            />
          </div>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            aria-label={t("receptionInsuranceBills.filterStatusAria")}
            style={{ padding: "10px 12px", border: "1px solid #dbe3ef", borderRadius: 10 }}
          >
            <option value="">{t("receptionInsuranceBills.allStatuses")}</option>
            {CLAIM_STATUS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{t(`receptionInsuranceBills.status_${o.value}`)}</option>
            ))}
          </select>
          <button type="button" className="admin-outline-button" onClick={() => void load()}>{t("receptionInsuranceBills.refresh")}</button>
        </div>

        {error ? (
          <ErrorState message={error} onRetry={() => void load()} />
        ) : rows === null ? (
          <Skeleton lines={6} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={<ShieldCheck size={28} />}
            title={t("receptionInsuranceBills.noBills")}
            description={q || status ? t("receptionInsuranceBills.noBillsFiltered") : t("receptionInsuranceBills.noBillsDesc")}
          />
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>{t("receptionInsuranceBills.claimCol")}</th>
                  <th>{t("receptionInsuranceBills.patient")}</th>
                  <th>{t("receptionInsuranceBills.insurerMember")}</th>
                  <th>{t("receptionInsuranceBills.visit")}</th>
                  <th>{t("receptionInsuranceBills.total")}</th>
                  <th>{t("receptionInsuranceBills.insurerCovered")}</th>
                  <th>{t("receptionInsuranceBills.patientDue")}</th>
                  <th>{t("receptionInsuranceBills.claimStatus")}</th>
                  <th>{t("receptionInsuranceBills.evidence")}</th>
                  <th>{t("receptionInsuranceBills.updated")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr
                    key={r.id}
                    onClick={() => navigate(`${base.prefix}/${r.id}`)}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); navigate(`${base.prefix}/${r.id}`); } }}
                    tabIndex={0}
                    role="button"
                    style={{ cursor: "pointer" }}
                    title="Open claim"
                  >
                    <td>
                      <strong>{r.claim_no || `CLM-${r.id}`}</strong>
                      <div style={{ fontSize: 12, color: "#64748b" }}>{t("receptionInsuranceBills.billNo", { id: r.id })}</div>
                    </td>
                    <td>
                      {r.patient_name}
                      <div style={{ fontSize: 12, color: "#64748b" }}>#{r.patient_id}{r.patient_phone ? ` · ${r.patient_phone}` : ""}</div>
                    </td>
                    <td>
                      {r.provider || "-"}
                      <div style={{ fontSize: 12, color: "#64748b" }}>
                        {[r.scheme, r.member_no ? t("receptionInsuranceBills.memberNo", { no: r.member_no }) : "", r.auth_no ? t("receptionInsuranceBills.authNo", { no: r.auth_no }) : ""].filter(Boolean).join(" · ") || "-"}
                      </div>
                    </td>
                    <td style={{ textTransform: "capitalize" }}>
                      {String(r.kind || "-").replace(/_/g, " ")}
                      <div style={{ fontSize: 12, color: "#64748b" }}>{r.payer_type === "mixed" ? t("receptionInsuranceBills.shortMixed") : t("receptionInsuranceBills.payerInsurance")} · {r.status}</div>
                    </td>
                    <td>{tsh(r.total)}</td>
                    <td>{tsh(r.covered_amount)}</td>
                    <td>{tsh(r.patient_due_amount)}</td>
                    <td>
                      <span className={`admin-status-pill ${statusTone(r.claim_status)}`}>{r.claim_status_label || claimStatusLabel(r.claim_status, t)}</span>
                      {r.claim_reference && <div style={{ fontSize: 12, color: "#64748b" }}>{t("receptionInsuranceBills.claimRef", { ref: r.claim_reference })}</div>}
                    </td>
                    <td>{Number(r.evidence_count || 0)}</td>
                    <td>{fmtDate(r.updated_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card className="admin-table-card" style={{ marginTop: 16 }}>
        <div className="admin-card-heading">
          <div>
            <h2 style={{ display: "flex", alignItems: "center", gap: 8 }}><Shield size={18} /> Patient insurance</h2>
            <p>Patients with insurance. Tap a patient to view, edit or add insurance.</p>
          </div>
        </div>

        {profilesError ? (
          <ErrorState message={profilesError} onRetry={() => void loadProfiles()} />
        ) : profiles === null ? (
          <Skeleton lines={4} />
        ) : profiles.length === 0 ? (
          <EmptyState icon={<Shield size={28} />} title="No insured patients" description="No patient insurance profiles have been added yet." />
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Patient</th>
                  <th>Insurer</th>
                  <th>Member no.</th>
                  <th>Scheme</th>
                  <th>Valid to</th>
                  <th>Default</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {profiles.map((p) => (
                  <tr
                    key={p.id}
                    onClick={() => navigate(`${base.prefix}/patient/${p.patient_id}`)}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); navigate(`${base.prefix}/patient/${p.patient_id}`); } }}
                    tabIndex={0}
                    role="button"
                    style={{ cursor: "pointer" }}
                    title="Open patient insurance"
                  >
                    <td>
                      <div style={{ fontWeight: 600 }}>{p.patient_name || `Patient #${p.patient_id}`}</div>
                      <div style={{ fontSize: 12, color: "#64748b" }}>{p.patient_phone || p.patient_username || ""}</div>
                    </td>
                    <td>{p.provider || "-"}</td>
                    <td>{p.member_no || "-"}</td>
                    <td>{p.scheme || "-"}</td>
                    <td>{fmtDate(p.valid_to)}</td>
                    <td>{p.is_default ? "Yes" : "No"}</td>
                    <td>{p.is_active === false ? "Inactive" : "Active"}</td>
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

/* ------------------------------ detail ------------------------------ */

export function ReceptionInsuranceBillDetailScreen() {
  const { t } = useTranslation();
  const { id } = useParams();
  const accountId = Number(id);
  const { user } = useSession();
  const { notify } = useToast();
  const base = roleBase(String(user?.role || "reception"));

  const [data, setData] = useState<InsuranceBillDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [csvBusy, setCsvBusy] = useState(false);

  const [status, setStatus] = useState<ClaimStatus>("pending");
  const [claimNo, setClaimNo] = useState("");
  const [reference, setReference] = useState("");
  const [amountApproved, setAmountApproved] = useState("");
  const [notes, setNotes] = useState("");
  const [eventNote, setEventNote] = useState("");

  const fileRef = useRef<HTMLInputElement | null>(null);
  const viewedRef = useRef<number | null>(null);

  const applyForm = useCallback((d: InsuranceBillDetail) => {
    const c = d.claim;
    setStatus((c?.status || "pending") as ClaimStatus);
    setClaimNo(c?.claim_no || `CLM-${d.account?.id ?? accountId}`);
    setReference(c?.reference || "");
    setAmountApproved(Number(c?.amount_approved || 0) > 0 ? String(c.amount_approved) : "");
    setNotes(c?.notes || "");
    setEventNote("");
  }, [accountId]);

  const refresh = useCallback(async (syncForm = true) => {
    if (!Number.isSafeInteger(accountId) || accountId <= 0) {
      setError(t("receptionInsuranceBills.invalidId"));
      setLoading(false);
      return;
    }
    try {
      const res = await getInsuranceBill(accountId);
      setData(res.data);
      if (syncForm) applyForm(res.data);
      setError("");
    } catch (e: any) {
      if (syncForm) setError(e?.message || t("receptionInsuranceBills.failedLoadDetail"));
    } finally {
      if (syncForm) setLoading(false);
    }
  }, [accountId, applyForm]);

  useEffect(() => {
    setLoading(true);
    setData(null);
    void refresh(true);
  }, [refresh]);

  // Log the first view of each claim form (audit trail).
  const loadedAccountId = data?.account?.id;
  useEffect(() => {
    if (!loadedAccountId || viewedRef.current === loadedAccountId) return;
    viewedRef.current = loadedAccountId;
    logInsuranceClaimAction(loadedAccountId, "viewed", t("receptionInsuranceBills.auditViewed"))
      .then((res) => {
        const ev = res?.data;
        if (ev) setData((prev) => (prev ? { ...prev, events: [...(prev.events || []), ev] } : prev));
      })
      .catch(() => {});
  }, [loadedAccountId]);

  function appendEvent(ev: any) {
    if (!ev) return;
    setData((prev) => (prev ? { ...prev, events: [...(prev.events || []), ev] } : prev));
  }

  async function onSaveClaim(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        status,
        reference,
        claim_no: claimNo,
        notes,
      };
      if (amountApproved !== "") payload.amount_approved = Number(amountApproved);
      if (eventNote.trim()) payload.event_note = eventNote.trim();
      const res = await updateInsuranceClaim(accountId, payload);
      setData(res.data);
      applyForm(res.data);
      notify("success", t("receptionInsuranceBills.claimUpdated"));
    } catch (err: any) {
      notify("error", err?.message || t("receptionInsuranceBills.couldNotUpdate"));
    } finally {
      setSaving(false);
    }
  }

  async function onUploadEvidence(e: FormEvent) {
    e.preventDefault();
    if (uploading) return;
    const file = fileRef.current?.files?.[0] || null;
    if (!file) {
      notify("error", t("receptionInsuranceBills.chooseFile"));
      return;
    }
    setUploading(true);
    try {
      await uploadInsuranceClaimEvidence(accountId, file);
      if (fileRef.current) fileRef.current.value = "";
      notify("success", t("receptionInsuranceBills.evidenceAttached"));
      await refresh(false);
    } catch (err: any) {
      notify("error", err?.message || t("receptionInsuranceBills.couldNotAttach"));
    } finally {
      setUploading(false);
    }
  }

  async function onPrint() {
    try {
      const res = await logInsuranceClaimAction(accountId, "printed", t("receptionInsuranceBills.auditPrinted"));
      appendEvent(res?.data);
    } catch {
      // Printing should still work even if the audit event fails.
    }
    window.print();
  }

  async function onDownloadPdf() {
    if (pdfBusy) return;
    setPdfBusy(true);
    try {
      const r = await downloadInsuranceBillPdf(accountId);
      notify("success", t("receptionInsuranceBills.downloaded", { filename: r.filename }));
      await refresh(false);
    } catch (err: any) {
      notify("error", err?.message || t("receptionInsuranceBills.failedPdf"));
    } finally {
      setPdfBusy(false);
    }
  }

  async function onDownloadCsv() {
    if (csvBusy) return;
    setCsvBusy(true);
    try {
      const r = await downloadInsuranceBillCsv(accountId);
      notify("success", t("receptionInsuranceBills.downloaded", { filename: r.filename }));
      await refresh(false);
    } catch (err: any) {
      notify("error", err?.message || t("receptionInsuranceBills.failedCsv"));
    } finally {
      setCsvBusy(false);
    }
  }

  if (loading) return <div className="admin-workspace"><Skeleton lines={8} /></div>;
  if (error || !data) {
    return (
      <div className="admin-workspace">
        <ErrorState message={error || t("receptionInsuranceBills.notFound")} onRetry={() => void refresh(true)} />
      </div>
    );
  }

  const account = data.account || {};
  const patient = data.patient || {};
  const ins = data.insurance || ({} as InsuranceBillDetail["insurance"]);
  const claim = data.claim;
  const evidence: InsuranceEvidence[] = Array.isArray(data.evidence) ? data.evidence : [];
  const charges: any[] = Array.isArray(account.charges) ? account.charges : [];
  const events = Array.isArray(data.events) ? data.events : [];
  const appointment = data.appointment;
  const admission = data.admission;
  const total = Number(account.total ?? ins.total ?? 0);
  const covered = Number(ins.covered_amount ?? account.covered_amount ?? 0);
  const patientDue = Number(ins.patient_due_amount ?? account.patient_due_amount ?? 0);
  const paid = Number(ins.paid ?? account.paid ?? 0);
  const patientBalance = Number(ins.patient_balance ?? account.balance ?? 0);
  const dischargePath = base.discharge(account.id ?? accountId);

  return (
    <div className="admin-workspace">
      <div className="admin-page-header no-print">
        <div>
          <p className="admin-eyebrow">{String(user?.role || "reception").charAt(0).toUpperCase() + String(user?.role || "reception").slice(1)} · {t("receptionInsuranceBills.eyebrowDesk")}</p>
          <h1>{t("receptionInsuranceBills.titleDetail")}</h1>
          <p>{claim?.claim_no || `CLM-${account.id}`} · {fullName(patient)} · {ins.provider || t("receptionInsuranceBills.insurerNotSet")}</p>
        </div>
        <div className="admin-header-actions" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Link className="admin-outline-button" to={base.visitBill(Number(account.id ?? accountId))}>{t("receptionInsuranceBills.openVisitBill")}</Link>
          {dischargePath && <Link className="admin-outline-button" to={dischargePath}>{t("receptionInsuranceBills.dischargeSummary")}</Link>}
          <button className="admin-outline-button" type="button" onClick={() => void onDownloadPdf()} disabled={pdfBusy}>{pdfBusy ? t("receptionInsuranceBills.preparing") : t("receptionInsuranceBills.downloadPdf")}</button>
          <button className="admin-outline-button" type="button" onClick={() => void onDownloadCsv()} disabled={csvBusy}>{csvBusy ? t("receptionInsuranceBills.preparing") : t("receptionInsuranceBills.downloadCsv")}</button>
          <button className="admin-primary-button" type="button" onClick={() => void onPrint()}><Printer size={14} /> {t("receptionInsuranceBills.printBill")}</button>
          <Link className="treat-back-btn" to={base.prefix} style={{ border: "none", boxShadow: "none" }}><ArrowLeft size={16} /> {t("receptionInsuranceBills.backToClaims")}</Link>
        </div>
      </div>

      <div id="insurance-claim-print">
        <Card className="admin-chart-card">
          <div className="admin-card-heading">
            <div>
              <h2>{t("receptionInsuranceBills.formTitle")}</h2>
              <p>
                {t("receptionInsuranceBills.labelClaim")} <strong>{claim?.claim_no || `CLM-${account.id}`}</strong> · {t("receptionInsuranceBills.labelVisitBill")} <strong>#{account.id}</strong> ({String(account.kind || "-").replace(/_/g, " ")})
                {" · "}{t("receptionInsuranceBills.labelStatus")} <strong>{claim?.status_label || claimStatusLabel(claim?.status, t)}</strong>
                {claim?.reference ? <> · {t("receptionInsuranceBills.labelReference")} <strong>{claim.reference}</strong></> : null}
              </p>
              <p style={{ marginTop: 4 }}>{t("receptionInsuranceBills.generatedOn", { dt: fmtDateTime(data.generated_at) })}</p>
            </div>
            <ShieldCheck size={22} />
          </div>
          <div className="ipd-info-grid">
            {([
              [t("receptionInsuranceBills.payerType"), payerLabel(ins.payer_type || account.payer_type, t)],
              [t("receptionInsuranceBills.insuranceStatus"), String(ins.status || account.insurance_status || "-").replace(/_/g, " ")],
              [t("receptionInsuranceBills.claimStatus"), claim?.status_label || claimStatusLabel(claim?.status, t)],
              [t("receptionInsuranceBills.claimNumber"), claim?.claim_no || `CLM-${account.id}`],
              [t("receptionInsuranceBills.claimReference"), claim?.reference || "-"],
              [t("receptionInsuranceBills.amountClaimed"), tsh(claim?.amount_claimed ?? covered)],
              [t("receptionInsuranceBills.amountApproved"), tsh(claim?.amount_approved ?? 0)],
              [t("receptionInsuranceBills.claimSubmitted"), fmtDateTime(claim?.submitted_at)],
              [t("receptionInsuranceBills.claimApproved"), fmtDateTime(claim?.approved_at)],
              [t("receptionInsuranceBills.claimPaid"), fmtDateTime(claim?.paid_at)],
              [t("receptionInsuranceBills.claimRejected"), fmtDateTime(claim?.rejected_at)],
              [t("receptionInsuranceBills.claimNotes"), claim?.notes || "-"],
            ] as [string, string][]).map(([label, value]) => (
              <div key={label} className="ipd-info-item">
                <span className="ipd-info-item__label">{label}</span>
                <strong className="ipd-info-item__value" style={{ textTransform: label === t("receptionInsuranceBills.insuranceStatus") ? "capitalize" : undefined }}>{value}</strong>
              </div>
            ))}
          </div>
        </Card>

        <div className="admin-dashboard-grid" style={{ marginTop: 16 }}>
          <Card className="admin-chart-card">
            <div className="admin-card-heading"><div><h2>{t("receptionInsuranceBills.patientDetails")}</h2><p>{t("receptionInsuranceBills.patientDetailsSub")}</p></div></div>
            <div className="medicine-detail-grid">
              {([
                [t("receptionInsuranceBills.patient"), fullName(patient)],
                [t("receptionInsuranceBills.patientId"), String(patient.id ?? account.patient_id ?? "-")],
                [t("receptionInsuranceBills.phone"), patient.phone || "-"],
                [t("receptionInsuranceBills.email"), patient.email || "-"],
                [t("receptionInsuranceBills.gender"), patient.patient?.gender || "-"],
                [t("receptionInsuranceBills.dob"), fmtDate(patient.patient?.date_of_birth)],
                [t("receptionInsuranceBills.bloodGroup"), patient.patient?.blood_group || "-"],
              ] as [string, string][]).map(([label, value]) => (
                <div key={label} className="medicine-detail-grid__item">
                  <span className="medicine-detail-grid__label">{label}</span>
                  <strong className="medicine-detail-grid__value">{value}</strong>
                </div>
              ))}
            </div>
          </Card>

          <Card className="admin-chart-card">
            <div className="admin-card-heading"><div><h2>{t("receptionInsuranceBills.insuranceDetails")}</h2><p>{t("receptionInsuranceBills.insuranceDetailsSub")}</p></div></div>
            <div className="medicine-detail-grid">
              {([
                [t("receptionInsuranceBills.payer"), payerLabel(ins.payer_type || account.payer_type, t)],
                [t("receptionInsuranceBills.insurerProvider"), ins.provider || "-"],
                [t("receptionInsuranceBills.schemePlan"), ins.scheme || "-"],
                [t("receptionInsuranceBills.memberPolicyNo"), ins.member_no || "-"],
                [t("receptionInsuranceBills.policyNo"), ins.policy_no || "-"],
                [t("receptionInsuranceBills.relationship"), ins.relationship || "-"],
                [t("receptionInsuranceBills.employerSponsor"), ins.employer || "-"],
                [t("receptionInsuranceBills.validFrom"), fmtDate(ins.valid_from)],
                [t("receptionInsuranceBills.validTo"), fmtDate(ins.valid_to)],
                [t("receptionInsuranceBills.authNoLabel"), ins.auth_no || "-"],
                [t("receptionInsuranceBills.copay"), `${Number(ins.copay_percent ?? 0)}%`],
                [t("receptionInsuranceBills.coverageNotes"), ins.notes || "-"],
              ] as [string, string][]).map(([label, value]) => (
                <div key={label} className="medicine-detail-grid__item">
                  <span className="medicine-detail-grid__label">{label}</span>
                  <strong className="medicine-detail-grid__value">{value}</strong>
                </div>
              ))}
            </div>
          </Card>
        </div>

        <Card className="admin-chart-card" style={{ marginTop: 16 }}>
          <div className="admin-card-heading"><div><h2>{t("receptionInsuranceBills.visitAdmissionDetails")}</h2><p>{t("receptionInsuranceBills.visitAdmissionSub")}</p></div></div>
          <div className="medicine-detail-grid">
            {([
              [t("receptionInsuranceBills.visitBill"), `#${account.id} (${account.kind || "-"})`],
              [t("receptionInsuranceBills.visitStatus"), account.status || "-"],
              [t("receptionInsuranceBills.paymentStatus"), account.payment_status || "-"],
              [t("receptionInsuranceBills.appointment"), appointment ? `#${appointment.id} · ${appointment.appointment_type || ""} · ${fmtDate(appointment.appointment_date)} ${appointment.start_time || ""}` : "-"],
              [t("receptionInsuranceBills.appointmentStatus"), appointment?.status || "-"],
              [t("receptionInsuranceBills.doctor"), appointment?.doctor?.user ? `Dr. ${fullName(appointment.doctor.user)}` : "-"],
              [t("receptionInsuranceBills.reason"), appointment?.reason || "-"],
              [t("receptionInsuranceBills.admission"), admission ? `#${admission.id} ${admission.admission_number || ""}` : "-"],
              [t("receptionInsuranceBills.admissionStatus"), admission?.status || "-"],
              [t("receptionInsuranceBills.wardRoomBed"), admission ? [admission.room, admission.bed].filter(Boolean).join(" / ") || "-" : "-"],
              [t("receptionInsuranceBills.admitted"), fmtDateTime(admission?.admission_date)],
              [t("receptionInsuranceBills.discharged"), fmtDateTime(admission?.discharged_at)],
              [t("receptionInsuranceBills.admissionNotes"), admission?.notes || "-"],
            ] as [string, string][]).map(([label, value]) => (
              <div key={label} className="medicine-detail-grid__item">
                <span className="medicine-detail-grid__label">{label}</span>
                <strong className="medicine-detail-grid__value">{value}</strong>
              </div>
            ))}
          </div>
        </Card>

        <Card className="admin-chart-card" style={{ marginTop: 16 }}>
          <div className="admin-card-heading">
            <div>
              <h2>{t("receptionInsuranceBills.chargesTitle")}</h2>
              <p>{t("receptionInsuranceBills.chargesSub")}</p>
            </div>
          </div>
          <div style={{ display: "flex", gap: 18, flexWrap: "wrap", marginBottom: 12 }}>
            <div><div className="medicine-detail-grid__label">{t("receptionInsuranceBills.totalCharges")}</div><strong>{tsh(total)}</strong></div>
            <div><div className="medicine-detail-grid__label">{t("receptionInsuranceBills.coveredByInsurance")}</div><strong>{tsh(covered)}</strong></div>
            <div><div className="medicine-detail-grid__label">{t("receptionInsuranceBills.patientDueCopay")}</div><strong>{tsh(patientDue)}</strong></div>
            <div><div className="medicine-detail-grid__label">{t("receptionInsuranceBills.patientPaid")}</div><strong>{tsh(paid)}</strong></div>
            <div><div className="medicine-detail-grid__label">{t("receptionInsuranceBills.patientBalance")}</div><strong>{tsh(patientBalance)}</strong></div>
            {Number(account.pending || 0) > 0 && <div><div className="medicine-detail-grid__label">{t("receptionInsuranceBills.pendingPriced")}</div><strong>{Number(account.pending)}</strong></div>}
          </div>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>{t("receptionInsuranceBills.description")}</th>
                  <th>{t("receptionInsuranceBills.category")}</th>
                  <th>{t("receptionInsuranceBills.qty")}</th>
                  <th>{t("receptionInsuranceBills.unitPrice")}</th>
                  <th>{t("receptionInsuranceBills.total")}</th>
                  <th>{t("receptionInsuranceBills.insurerCovered")}</th>
                  <th>{t("receptionInsuranceBills.patientDue")}</th>
                  <th>{t("receptionInsuranceBills.patientPaid")}</th>
                  <th>{t("receptionInsuranceBills.patientBalance")}</th>
                  <th>{t("receptionInsuranceBills.delivery")}</th>
                </tr>
              </thead>
              <tbody>
                {charges.map((c: any) => (
                  <tr key={c.id}>
                    <td>{c.id}</td>
                    <td>
                      {c.label || "-"}
                      {c.source_key && <div style={{ fontSize: 12, color: "#64748b" }}>{c.source_key}</div>}
                    </td>
                    <td>{String(c.category || "-").replace(/_/g, " ")}</td>
                    <td>{c.quantity ?? "-"}</td>
                    <td>{c.unit_price == null ? t("receptionInsuranceBills.pending") : tsh(c.unit_price)}</td>
                    <td>{c.total == null ? t("receptionInsuranceBills.pending") : tsh(c.total)}</td>
                    <td>{c.total == null ? t("receptionInsuranceBills.pending") : tsh(c.insurance_covered ?? 0)}</td>
                    <td>{c.total == null ? t("receptionInsuranceBills.pending") : tsh(c.patient_due ?? 0)}</td>
                    <td>{c.total == null ? t("receptionInsuranceBills.pending") : tsh(c.patient_paid ?? 0)}</td>
                    <td>{c.total == null ? t("receptionInsuranceBills.pending") : tsh(c.patient_balance ?? 0)}</td>
                    <td style={{ textTransform: "capitalize" }}>{String(c.delivery_status || "-").replace(/_/g, " ")}</td>
                  </tr>
                ))}
                {charges.length === 0 && (
                  <tr><td colSpan={11}>{t("receptionInsuranceBills.noCharges")}</td></tr>
                )}
              </tbody>
              {charges.length > 0 && (
                <tfoot>
                  <tr>
                    <th colSpan={5}>{t("receptionInsuranceBills.totals")}</th>
                    <th>{tsh(total)}</th>
                    <th>{tsh(covered)}</th>
                    <th>{tsh(patientDue)}</th>
                    <th>{tsh(paid)}</th>
                    <th>{tsh(patientBalance)}</th>
                    <th></th>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
          {Number(account.pending || 0) > 0 && (
            <p style={{ fontSize: 12, color: "#b45309", marginTop: 8 }}>{t("receptionInsuranceBills.pendingChargesNote", { count: Number(account.pending) })}</p>
          )}
        </Card>

        <Card className="admin-chart-card" style={{ marginTop: 16 }}>
          <div className="admin-card-heading">
            <div>
              <h2>{t("receptionInsuranceBills.evidenceTitle")}</h2>
              <p>{t("receptionInsuranceBills.evidenceSub", { ref: ins.evidence_reference || t("receptionInsuranceBills.noEvidenceAttached") })}</p>
            </div>
            <Paperclip size={20} />
          </div>
          {evidence.length === 0 ? (
            <p style={{ fontSize: 13, color: "#64748b" }}>{t("receptionInsuranceBills.noEvidence")}</p>
          ) : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead><tr><th>{t("receptionInsuranceBills.document")}</th><th>{t("receptionInsuranceBills.file")}</th><th>{t("receptionInsuranceBills.source")}</th><th>{t("receptionInsuranceBills.media")}</th><th>{t("receptionInsuranceBills.actions")}</th></tr></thead>
                <tbody>
                  {evidence.map((ev) => (
                    <tr key={`${ev.source || "ev"}-${ev.media_id}`}>
                      <td>{ev.label || ev.kind || t("receptionInsuranceBills.evidenceFallback")}</td>
                      <td>{ev.filename || "-"}</td>
                      <td style={{ textTransform: "capitalize" }}>{ev.source === "claim" ? t("receptionInsuranceBills.claimEvidence") : t("receptionInsuranceBills.patientVisitProfile")}</td>
                      <td>#{ev.media_id}</td>
                      <td>
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                          <button
                            type="button"
                            className="admin-outline-button"
                            onClick={() => void openMediaFile(ev.url, ev.filename, (m) => notify("error", m))}
                          >
                            <ExternalLink size={13} /> {t("receptionInsuranceBills.view")}
                          </button>
                          <button
                            type="button"
                            className="admin-outline-button"
                            onClick={() => void downloadMediaFile(ev.url, ev.filename, (m) => notify("error", m))}
                          >
                            <Download size={13} /> {t("receptionInsuranceBills.download")}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {Number(claim?.evidence?.length || 0) > 0 && (
            <p style={{ fontSize: 12, color: "#64748b", marginTop: 8 }}>
              {t("receptionInsuranceBills.claimEvidenceFiles")} {claim.evidence.map((ev) => `${ev.filename || `media #${ev.media_id}`} (#${ev.media_id})`).join(" · ")}
            </p>
          )}
          <form onSubmit={onUploadEvidence} className="no-print" style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginTop: 14 }}>
            <input ref={fileRef} type="file" accept="image/*,application/pdf" aria-label={t("receptionInsuranceBills.attachFileAria")} />
            <button type="submit" className="admin-primary-button" disabled={uploading}>
              <Upload size={14} /> {uploading ? t("receptionInsuranceBills.uploading") : t("receptionInsuranceBills.attachEvidence")}
            </button>
            <span style={{ fontSize: 12, color: "#64748b" }}>{t("receptionInsuranceBills.attachHint")}</span>
          </form>
        </Card>
      </div>

      <Card className="admin-chart-card no-print" style={{ marginTop: 16 }}>
        <div className="admin-card-heading">
          <div>
            <h2>{t("receptionInsuranceBills.updateTitle")}</h2>
            <p>{t("receptionInsuranceBills.updateSub")}</p>
          </div>
        </div>
        <form onSubmit={onSaveClaim} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 }}>
          <label className="admin-field">
            <span>{t("receptionInsuranceBills.claimStatus")}</span>
            <select value={status} onChange={(e) => setStatus(e.target.value as ClaimStatus)}>
              {CLAIM_STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{t(`receptionInsuranceBills.status_${o.value}`)}</option>)}
            </select>
          </label>
          <label className="admin-field">
            <span>{t("receptionInsuranceBills.claimNumber")}</span>
            <input type="text" value={claimNo} onChange={(e) => setClaimNo(e.target.value)} placeholder={t("receptionInsuranceBills.claimNoPh")} />
          </label>
          <label className="admin-field">
            <span>{t("receptionInsuranceBills.insurerRefLabel")}</span>
            <input type="text" value={reference} onChange={(e) => setReference(e.target.value)} placeholder={t("receptionInsuranceBills.insurerRefPh")} />
          </label>
          <label className="admin-field">
            <span>{t("receptionInsuranceBills.amountApprovedTsh")}</span>
            <input
              type="number"
              min={0}
              step={1}
              value={amountApproved}
              onChange={(e) => setAmountApproved(e.target.value)}
              placeholder={covered ? String(covered) : "0"}
            />
          </label>
          <label className="admin-field" style={{ gridColumn: "1 / -1" }}>
            <span>{t("receptionInsuranceBills.claimNotes")}</span>
            <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t("receptionInsuranceBills.claimNotesPh")} />
          </label>
          <label className="admin-field" style={{ gridColumn: "1 / -1" }}>
            <span>{t("receptionInsuranceBills.auditNoteLabel")}</span>
            <input type="text" value={eventNote} onChange={(e) => setEventNote(e.target.value)} placeholder={t("receptionInsuranceBills.auditNotePh")} />
          </label>
          <div style={{ gridColumn: "1 / -1", display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="submit" className="admin-primary-button" disabled={saving}>{saving ? t("receptionInsuranceBills.saving") : t("receptionInsuranceBills.saveClaim")}</button>
            <button type="button" className="admin-outline-button" disabled={saving} onClick={() => applyForm(data)}>{t("receptionInsuranceBills.resetForm")}</button>
          </div>
        </form>
      </Card>

      <Card className="admin-chart-card" style={{ marginTop: 16 }}>
        <div className="admin-card-heading">
          <div>
            <h2>{t("receptionInsuranceBills.auditTitle")}</h2>
            <p>{t("receptionInsuranceBills.auditSub")}</p>
          </div>
          <FileText size={20} />
        </div>
        {events.length === 0 ? (
          <p style={{ fontSize: 13, color: "#64748b" }}>{t("receptionInsuranceBills.noActivity")}</p>
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead><tr><th>{t("receptionInsuranceBills.when")}</th><th>{t("receptionInsuranceBills.who")}</th><th>{t("receptionInsuranceBills.role")}</th><th>{t("receptionInsuranceBills.action")}</th><th>{t("receptionInsuranceBills.statusCol")}</th><th>{t("receptionInsuranceBills.note")}</th></tr></thead>
              <tbody>
                {[...events].reverse().map((ev) => (
                  <tr key={ev.id}>
                    <td>{fmtDateTime(ev.created_at)}</td>
                    <td>{ev.actor_name || (ev.actor_id ? t("receptionInsuranceBills.userNo", { id: ev.actor_id }) : t("receptionInsuranceBills.system"))}</td>
                    <td style={{ textTransform: "capitalize" }}>{String(ev.actor_role || "-").replace(/_/g, " ")}</td>
                    <td style={{ textTransform: "capitalize" }}>{String(ev.action || "-").replace(/_/g, " ")}</td>
                    <td style={{ textTransform: "capitalize" }}>{String(ev.status || "-").replace(/_/g, " ")}</td>
                    <td>{ev.note || "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <style>{`@media print { .no-print, .admin-header-actions, .admin-outline-button, .admin-primary-button { display: none !important; } .admin-workspace { padding: 0 !important; } body { background: #fff !important; } .admin-chart-card { box-shadow: none !important; break-inside: avoid; } }`}</style>
    </div>
  );
}
