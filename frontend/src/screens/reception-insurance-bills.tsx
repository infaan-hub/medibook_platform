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
import { Link, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Paperclip,
  Printer,
  Search,
  ShieldCheck,
  Upload,
} from "lucide-react";
import {
  CLAIM_STATUS_OPTIONS,
  downloadInsuranceBillCsv,
  downloadInsuranceBillPdf,
  getInsuranceBill,
  listInsuranceBills,
  logInsuranceClaimAction,
  updateInsuranceClaim,
  uploadInsuranceClaimEvidence,
  type ClaimStatus,
  type InsuranceBillDetail,
  type InsuranceBillListItem,
  type InsuranceEvidence,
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

function payerLabel(v: unknown): string {
  const p = String(v || "cash").toLowerCase();
  return p === "insurance" ? "Insurance" : p === "mixed" ? "Mixed (Insurance + Cash)" : "Cash";
}

function claimStatusLabel(v: unknown): string {
  const s = String(v || "pending").toLowerCase();
  return CLAIM_STATUS_OPTIONS.find((o) => o.value === s)?.label || s.charAt(0).toUpperCase() + s.slice(1);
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
    visitBill: (id) => `/billing/visits/${id}`,
    discharge: (id) => `/reception/discharge/${id}`,
  };
}

/* ------------------------------ list ------------------------------ */

export function ReceptionInsuranceBillsScreen() {
  const { user } = useSession();
  const base = roleBase(String(user?.role || "reception"));
  const [rows, setRows] = useState<InsuranceBillListItem[] | null>(null);
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const t = window.setTimeout(() => setSearch(q.trim()), 250);
    return () => window.clearTimeout(t);
  }, [q]);

  const load = useCallback(async () => {
    try {
      const res = await listInsuranceBills({ status: status || undefined, search: search || undefined });
      setRows(Array.isArray(res.data) ? res.data : []);
      setError("");
    } catch (e: any) {
      setError(e?.message || "Could not load insurance bills.");
    }
  }, [status, search]);

  useEffect(() => {
    void load();
  }, [load]);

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
          <h1>Insurance bills / claims</h1>
          <p>Insurance and mixed-payer visits. Review the autofilled claim form, attach evidence, print or download it, and track claim status.</p>
        </div>
        <div className="admin-header-actions">
          <Link className="treat-back-btn" to={base.dashboard}><ArrowLeft size={16} /> Back to dashboard</Link>
        </div>
      </div>

      <div className="admin-metrics">
        <Card className="admin-metric">
          <span className="admin-metric__icon admin-metric__icon--blue"><FileText size={19} /></span>
          <span className="admin-metric__label">Insurance bills</span>
          <strong>{totals.count}</strong>
        </Card>
        <Card className="admin-metric">
          <span className="admin-metric__icon admin-metric__icon--teal"><ShieldCheck size={19} /></span>
          <span className="admin-metric__label">Covered by insurers</span>
          <strong>{tsh(totals.covered)}</strong>
        </Card>
        <Card className="admin-metric">
          <span className="admin-metric__icon admin-metric__icon--amber"><Paperclip size={19} /></span>
          <span className="admin-metric__label">Patient due (copay)</span>
          <strong>{tsh(totals.patientDue)}</strong>
        </Card>
        <Card className="admin-metric">
          <span className="admin-metric__icon admin-metric__icon--violet"><FileSpreadsheet size={19} /></span>
          <span className="admin-metric__label">Open claims</span>
          <strong>{totals.openClaims}</strong>
        </Card>
      </div>

      <Card className="admin-table-card">
        <div className="admin-card-heading">
          <div>
            <h2>Claims queue</h2>
            <p>Filter by claim status or search patient, insurer, member/policy or claim number.</p>
          </div>
        </div>

        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 16, alignItems: "center" }}>
          <div style={{ position: "relative", flex: "1 1 260px", maxWidth: 420 }}>
            <Search size={15} style={{ position: "absolute", left: 11, top: "50%", transform: "translateY(-50%)", color: "#64748b" }} />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search patient, insurer, member no, claim no..."
              aria-label="Search insurance bills"
              style={{ padding: "10px 12px 10px 32px", border: "1px solid #dbe3ef", borderRadius: 10, width: "100%" }}
            />
          </div>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            aria-label="Filter by claim status"
            style={{ padding: "10px 12px", border: "1px solid #dbe3ef", borderRadius: 10 }}
          >
            <option value="">All statuses</option>
            {CLAIM_STATUS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
          <button type="button" className="admin-outline-button" onClick={() => void load()}>Refresh</button>
        </div>

        {error ? (
          <ErrorState message={error} onRetry={() => void load()} />
        ) : rows === null ? (
          <Skeleton lines={6} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={<ShieldCheck size={28} />}
            title="No insurance bills found"
            description={q || status ? "Try a different search or claim status." : "Visits set to Insurance or Mixed payer will appear here."}
          />
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Claim / bill</th>
                  <th>Patient</th>
                  <th>Insurer / member</th>
                  <th>Visit</th>
                  <th>Total</th>
                  <th>Insurer covered</th>
                  <th>Patient due</th>
                  <th>Claim status</th>
                  <th>Evidence</th>
                  <th>Updated</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <strong>{r.claim_no || `CLM-${r.id}`}</strong>
                      <div style={{ fontSize: 12, color: "#64748b" }}>Bill #{r.id}</div>
                    </td>
                    <td>
                      {r.patient_name}
                      <div style={{ fontSize: 12, color: "#64748b" }}>#{r.patient_id}{r.patient_phone ? ` · ${r.patient_phone}` : ""}</div>
                    </td>
                    <td>
                      {r.provider || "-"}
                      <div style={{ fontSize: 12, color: "#64748b" }}>
                        {[r.scheme, r.member_no ? `Member ${r.member_no}` : "", r.auth_no ? `Auth ${r.auth_no}` : ""].filter(Boolean).join(" · ") || "-"}
                      </div>
                    </td>
                    <td style={{ textTransform: "capitalize" }}>
                      {String(r.kind || "-").replace(/_/g, " ")}
                      <div style={{ fontSize: 12, color: "#64748b" }}>{r.payer_type === "mixed" ? "Mixed" : "Insurance"} · {r.status}</div>
                    </td>
                    <td>{tsh(r.total)}</td>
                    <td>{tsh(r.covered_amount)}</td>
                    <td>{tsh(r.patient_due_amount)}</td>
                    <td>
                      <span className={`admin-status-pill ${statusTone(r.claim_status)}`}>{r.claim_status_label || claimStatusLabel(r.claim_status)}</span>
                      {r.claim_reference && <div style={{ fontSize: 12, color: "#64748b" }}>Ref: {r.claim_reference}</div>}
                    </td>
                    <td>{Number(r.evidence_count || 0)}</td>
                    <td>{fmtDate(r.updated_at)}</td>
                    <td>
                      <Link className="admin-outline-button" to={`${base.prefix}/${r.id}`}>Open claim</Link>
                    </td>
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
      setError("Invalid insurance bill ID.");
      setLoading(false);
      return;
    }
    try {
      const res = await getInsuranceBill(accountId);
      setData(res.data);
      if (syncForm) applyForm(res.data);
      setError("");
    } catch (e: any) {
      if (syncForm) setError(e?.message || "Could not load the insurance bill.");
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
    logInsuranceClaimAction(loadedAccountId, "viewed", "Opened insurance bill / claim form.")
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
      notify("success", "Insurance claim updated.");
    } catch (err: any) {
      notify("error", err?.message || "Could not update the insurance claim.");
    } finally {
      setSaving(false);
    }
  }

  async function onUploadEvidence(e: FormEvent) {
    e.preventDefault();
    if (uploading) return;
    const file = fileRef.current?.files?.[0] || null;
    if (!file) {
      notify("error", "Choose a file to attach.");
      return;
    }
    setUploading(true);
    try {
      await uploadInsuranceClaimEvidence(accountId, file);
      if (fileRef.current) fileRef.current.value = "";
      notify("success", "Claim evidence attached.");
      await refresh(false);
    } catch (err: any) {
      notify("error", err?.message || "Could not attach claim evidence.");
    } finally {
      setUploading(false);
    }
  }

  async function onPrint() {
    try {
      const res = await logInsuranceClaimAction(accountId, "printed", "Printed insurance bill / claim form.");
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
      notify("success", `Downloaded ${r.filename}.`);
      await refresh(false);
    } catch (err: any) {
      notify("error", err?.message || "Could not download the insurance bill PDF.");
    } finally {
      setPdfBusy(false);
    }
  }

  async function onDownloadCsv() {
    if (csvBusy) return;
    setCsvBusy(true);
    try {
      const r = await downloadInsuranceBillCsv(accountId);
      notify("success", `Downloaded ${r.filename}.`);
      await refresh(false);
    } catch (err: any) {
      notify("error", err?.message || "Could not download the insurance bill CSV.");
    } finally {
      setCsvBusy(false);
    }
  }

  if (loading) return <div className="admin-workspace"><Skeleton lines={8} /></div>;
  if (error || !data) {
    return (
      <div className="admin-workspace">
        <ErrorState message={error || "Insurance bill not found."} onRetry={() => void refresh(true)} />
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
          <p className="admin-eyebrow">{String(user?.role || "reception").charAt(0).toUpperCase() + String(user?.role || "reception").slice(1)} · Insurance claims desk</p>
          <h1>Insurance bill / claim</h1>
          <p>{claim?.claim_no || `CLM-${account.id}`} · {fullName(patient)} · {ins.provider || "Insurer not set"}</p>
        </div>
        <div className="admin-header-actions" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Link className="treat-back-btn" to={base.prefix}><ArrowLeft size={16} /> Back to claims</Link>
          <Link className="admin-outline-button" to={base.visitBill(Number(account.id ?? accountId))}>Open visit bill</Link>
          {dischargePath && <Link className="admin-outline-button" to={dischargePath}>Discharge summary</Link>}
          <button className="admin-outline-button" type="button" onClick={() => void onDownloadPdf()} disabled={pdfBusy}>{pdfBusy ? "Preparing..." : "Download PDF"}</button>
          <button className="admin-outline-button" type="button" onClick={() => void onDownloadCsv()} disabled={csvBusy}>{csvBusy ? "Preparing..." : "Download CSV"}</button>
          <button className="admin-primary-button" type="button" onClick={() => void onPrint()}><Printer size={14} /> Print bill / claim</button>
        </div>
      </div>

      <div id="insurance-claim-print">
        <Card className="admin-chart-card">
          <div className="admin-card-heading">
            <div>
              <h2>MediBook Zanzibar - Insurance Bill / Claim Form</h2>
              <p>
                Claim <strong>{claim?.claim_no || `CLM-${account.id}`}</strong> · Visit bill <strong>#{account.id}</strong> ({String(account.kind || "-").replace(/_/g, " ")})
                {" · "}Status <strong>{claim?.status_label || claimStatusLabel(claim?.status)}</strong>
                {claim?.reference ? <> · Reference <strong>{claim.reference}</strong></> : null}
              </p>
              <p style={{ marginTop: 4 }}>Generated {fmtDateTime(data.generated_at)}</p>
            </div>
            <ShieldCheck size={22} />
          </div>
          <div className="ipd-info-grid">
            {([
              ["Payer type", payerLabel(ins.payer_type || account.payer_type)],
              ["Insurance status", String(ins.status || account.insurance_status || "-").replace(/_/g, " ")],
              ["Claim status", claim?.status_label || claimStatusLabel(claim?.status)],
              ["Claim number", claim?.claim_no || `CLM-${account.id}`],
              ["Claim reference", claim?.reference || "-"],
              ["Amount claimed", tsh(claim?.amount_claimed ?? covered)],
              ["Amount approved", tsh(claim?.amount_approved ?? 0)],
              ["Claim submitted", fmtDateTime(claim?.submitted_at)],
              ["Claim approved", fmtDateTime(claim?.approved_at)],
              ["Claim paid", fmtDateTime(claim?.paid_at)],
              ["Claim rejected", fmtDateTime(claim?.rejected_at)],
              ["Claim notes", claim?.notes || "-"],
            ] as [string, string][]).map(([label, value]) => (
              <div key={label} className="ipd-info-item">
                <span className="ipd-info-item__label">{label}</span>
                <strong className="ipd-info-item__value" style={{ textTransform: label === "Insurance status" ? "capitalize" : undefined }}>{value}</strong>
              </div>
            ))}
          </div>
        </Card>

        <div className="admin-dashboard-grid" style={{ marginTop: 16 }}>
          <Card className="admin-chart-card">
            <div className="admin-card-heading"><div><h2>Patient details</h2><p>Identity and contact.</p></div></div>
            <div className="medicine-detail-grid">
              {([
                ["Patient", fullName(patient)],
                ["Patient ID", String(patient.id ?? account.patient_id ?? "-")],
                ["Phone", patient.phone || "-"],
                ["Email", patient.email || "-"],
                ["Gender", patient.patient?.gender || "-"],
                ["Date of birth", fmtDate(patient.patient?.date_of_birth)],
                ["Blood group", patient.patient?.blood_group || "-"],
              ] as [string, string][]).map(([label, value]) => (
                <div key={label} className="medicine-detail-grid__item">
                  <span className="medicine-detail-grid__label">{label}</span>
                  <strong className="medicine-detail-grid__value">{value}</strong>
                </div>
              ))}
            </div>
          </Card>

          <Card className="admin-chart-card">
            <div className="admin-card-heading"><div><h2>Insurance details</h2><p>Snapshot stored on this visit.</p></div></div>
            <div className="medicine-detail-grid">
              {([
                ["Payer", payerLabel(ins.payer_type || account.payer_type)],
                ["Insurer / provider", ins.provider || "-"],
                ["Scheme / plan", ins.scheme || "-"],
                ["Member / policy holder no.", ins.member_no || "-"],
                ["Policy no.", ins.policy_no || "-"],
                ["Relationship", ins.relationship || "-"],
                ["Employer / sponsor", ins.employer || "-"],
                ["Valid from", fmtDate(ins.valid_from)],
                ["Valid to", fmtDate(ins.valid_to)],
                ["Authorization / pre-approval no.", ins.auth_no || "-"],
                ["Copay", `${Number(ins.copay_percent ?? 0)}%`],
                ["Coverage notes", ins.notes || "-"],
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
          <div className="admin-card-heading"><div><h2>Visit / admission details</h2><p>Encounter linked to this bill.</p></div></div>
          <div className="medicine-detail-grid">
            {([
              ["Visit bill", `#${account.id} (${account.kind || "-"})`],
              ["Visit status", account.status || "-"],
              ["Payment status", account.payment_status || "-"],
              ["Appointment", appointment ? `#${appointment.id} · ${appointment.appointment_type || ""} · ${fmtDate(appointment.appointment_date)} ${appointment.start_time || ""}` : "-"],
              ["Appointment status", appointment?.status || "-"],
              ["Doctor", appointment?.doctor?.user ? `Dr. ${fullName(appointment.doctor.user)}` : "-"],
              ["Reason", appointment?.reason || "-"],
              ["Admission", admission ? `#${admission.id} ${admission.admission_number || ""}` : "-"],
              ["Admission status", admission?.status || "-"],
              ["Ward / room / bed", admission ? [admission.room, admission.bed].filter(Boolean).join(" / ") || "-" : "-"],
              ["Admitted", fmtDateTime(admission?.admission_date)],
              ["Discharged", fmtDateTime(admission?.discharged_at)],
              ["Admission notes", admission?.notes || "-"],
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
              <h2>Charges and insurance split</h2>
              <p>Every VisitCharge item on this bill with the insurer share and patient (copay) share.</p>
            </div>
          </div>
          <div style={{ display: "flex", gap: 18, flexWrap: "wrap", marginBottom: 12 }}>
            <div><div className="medicine-detail-grid__label">Total charges</div><strong>{tsh(total)}</strong></div>
            <div><div className="medicine-detail-grid__label">Covered by insurance</div><strong>{tsh(covered)}</strong></div>
            <div><div className="medicine-detail-grid__label">Patient due (copay)</div><strong>{tsh(patientDue)}</strong></div>
            <div><div className="medicine-detail-grid__label">Patient paid</div><strong>{tsh(paid)}</strong></div>
            <div><div className="medicine-detail-grid__label">Patient balance</div><strong>{tsh(patientBalance)}</strong></div>
            {Number(account.pending || 0) > 0 && <div><div className="medicine-detail-grid__label">Pending priced charges</div><strong>{Number(account.pending)}</strong></div>}
          </div>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Description</th>
                  <th>Category</th>
                  <th>Qty</th>
                  <th>Unit price</th>
                  <th>Total</th>
                  <th>Insurer covered</th>
                  <th>Patient due</th>
                  <th>Patient paid</th>
                  <th>Patient balance</th>
                  <th>Delivery</th>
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
                    <td>{c.unit_price == null ? "Pending" : tsh(c.unit_price)}</td>
                    <td>{c.total == null ? "Pending" : tsh(c.total)}</td>
                    <td>{c.total == null ? "Pending" : tsh(c.insurance_covered ?? 0)}</td>
                    <td>{c.total == null ? "Pending" : tsh(c.patient_due ?? 0)}</td>
                    <td>{c.total == null ? "Pending" : tsh(c.patient_paid ?? 0)}</td>
                    <td>{c.total == null ? "Pending" : tsh(c.patient_balance ?? 0)}</td>
                    <td style={{ textTransform: "capitalize" }}>{String(c.delivery_status || "-").replace(/_/g, " ")}</td>
                  </tr>
                ))}
                {charges.length === 0 && (
                  <tr><td colSpan={11}>No charges recorded on this visit yet.</td></tr>
                )}
              </tbody>
              {charges.length > 0 && (
                <tfoot>
                  <tr>
                    <th colSpan={5}>Totals</th>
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
            <p style={{ fontSize: 12, color: "#b45309", marginTop: 8 }}>{Number(account.pending)} charge(s) are still pending pricing and are excluded from the totals.</p>
          )}
        </Card>

        <Card className="admin-chart-card" style={{ marginTop: 16 }}>
          <div className="admin-card-heading">
            <div>
              <h2>Evidence attachments</h2>
              <p>Insurance card, authorization letter and claim evidence. Reference: {ins.evidence_reference || "No evidence attached"}</p>
            </div>
            <Paperclip size={20} />
          </div>
          {evidence.length === 0 ? (
            <p style={{ fontSize: 13, color: "#64748b" }}>No evidence attached to this bill yet.</p>
          ) : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead><tr><th>Document</th><th>File</th><th>Source</th><th>Media</th><th>Actions</th></tr></thead>
                <tbody>
                  {evidence.map((ev) => (
                    <tr key={`${ev.source || "ev"}-${ev.media_id}`}>
                      <td>{ev.label || ev.kind || "Evidence"}</td>
                      <td>{ev.filename || "-"}</td>
                      <td style={{ textTransform: "capitalize" }}>{ev.source === "claim" ? "Claim evidence" : "Patient / visit profile"}</td>
                      <td>#{ev.media_id}</td>
                      <td>
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                          <button
                            type="button"
                            className="admin-outline-button"
                            onClick={() => void openMediaFile(ev.url, ev.filename, (m) => notify("error", m))}
                          >
                            <ExternalLink size={13} /> View
                          </button>
                          <button
                            type="button"
                            className="admin-outline-button"
                            onClick={() => void downloadMediaFile(ev.url, ev.filename, (m) => notify("error", m))}
                          >
                            <Download size={13} /> Download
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
              Claim evidence files: {claim.evidence.map((ev) => `${ev.filename || `media #${ev.media_id}`} (#${ev.media_id})`).join(" · ")}
            </p>
          )}
          <form onSubmit={onUploadEvidence} className="no-print" style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginTop: 14 }}>
            <input ref={fileRef} type="file" accept="image/*,application/pdf" aria-label="Attach claim evidence file" />
            <button type="submit" className="admin-primary-button" disabled={uploading}>
              <Upload size={14} /> {uploading ? "Uploading..." : "Attach claim evidence"}
            </button>
            <span style={{ fontSize: 12, color: "#64748b" }}>JPG, PNG or PDF. Attached files are stored privately for hospital staff.</span>
          </form>
        </Card>
      </div>

      <Card className="admin-chart-card no-print" style={{ marginTop: 16 }}>
        <div className="admin-card-heading">
          <div>
            <h2>Update claim status</h2>
            <p>Mark the claim as submitted, approved, paid or rejected with the insurer reference and evidence details.</p>
          </div>
        </div>
        <form onSubmit={onSaveClaim} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 }}>
          <label className="admin-field">
            <span>Claim status</span>
            <select value={status} onChange={(e) => setStatus(e.target.value as ClaimStatus)}>
              {CLAIM_STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>
          <label className="admin-field">
            <span>Claim number</span>
            <input type="text" value={claimNo} onChange={(e) => setClaimNo(e.target.value)} placeholder="e.g. CLM-12" />
          </label>
          <label className="admin-field">
            <span>Insurer reference / authorization</span>
            <input type="text" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Reference from insurer" />
          </label>
          <label className="admin-field">
            <span>Amount approved (TSh)</span>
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
            <span>Claim notes</span>
            <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notes about approval, rejection or shortfall" />
          </label>
          <label className="admin-field" style={{ gridColumn: "1 / -1" }}>
            <span>Audit note for this update (optional)</span>
            <input type="text" value={eventNote} onChange={(e) => setEventNote(e.target.value)} placeholder="Shown in the audit trail next to this change" />
          </label>
          <div style={{ gridColumn: "1 / -1", display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="submit" className="admin-primary-button" disabled={saving}>{saving ? "Saving..." : "Save claim update"}</button>
            <button type="button" className="admin-outline-button" disabled={saving} onClick={() => applyForm(data)}>Reset form</button>
          </div>
        </form>
      </Card>

      <Card className="admin-chart-card" style={{ marginTop: 16 }}>
        <div className="admin-card-heading">
          <div>
            <h2>Audit trail</h2>
            <p>Who submitted, approved, printed, downloaded or otherwise updated this insurance bill / claim.</p>
          </div>
          <FileText size={20} />
        </div>
        {events.length === 0 ? (
          <p style={{ fontSize: 13, color: "#64748b" }}>No activity has been recorded for this claim yet.</p>
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead><tr><th>When</th><th>Who</th><th>Role</th><th>Action</th><th>Status</th><th>Note</th></tr></thead>
              <tbody>
                {[...events].reverse().map((ev) => (
                  <tr key={ev.id}>
                    <td>{fmtDateTime(ev.created_at)}</td>
                    <td>{ev.actor_name || (ev.actor_id ? `User #${ev.actor_id}` : "System")}</td>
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
