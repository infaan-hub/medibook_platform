/**
 * /lab/orders/:id - one lab order's professional detail view.
 *
 * Shows exactly what the doctor ordered (test, patient, ordering doctor,
 * visit, due date, reference range, notes), then lets the MLT enter the
 * result for THIS order and run the "Confirm result" flow that marks it
 * resulted. Vitals Panel orders get numeric inputs tailored to their
 * measurement; all orders share the same order-specific confirmation flow.
 */
import {
  useCallback,
  useEffect,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { Link, useParams } from "react-router-dom";
import { useSession } from "../state/app-context";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Clock3,
  FileText,
  FlaskConical,
  Lock,
  Pencil,
  Phone,
  Printer,
  User as UserIcon,
} from "lucide-react";
import {
  getLabOrder,
  updateLabOrder,
  type LabOrder,
  type LabResultFlag,
} from "../api/lab-orders";
import { Card, ErrorState, Skeleton } from "../components/ui";
import { useToast } from "../state/app-context";
import { useRealtimeSync } from "../realtime/socket";
import {
  flagText,
  isResultEditableToday,
  previewResultFlag,
  referenceLabel,
  resultLabel,
  statusLabel,
  vitalsTestHint,
} from "../lib/lab-orders";

const FLAG_TONES = new Set(["low", "normal", "high", "unknown"]);

function flagTone(flag: LabResultFlag | null | undefined): string {
  return flag && FLAG_TONES.has(flag) ? flag : "unknown";
}

function fmtDateTime(value?: string | null): string {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function fmtDate(value?: string | null): string {
  if (!value) return "-";
  const date = new Date(value.length <= 10 ? `${value}T00:00:00` : value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function referenceSummary(order: LabOrder): string {
  if (order.reference_min == null && order.reference_max == null) {
    return "No reference range";
  }
  return referenceLabel(order);
}

function printReport(order: LabOrder): void {
  const w = window.open("", "_blank", "width=720,height=820");
  if (!w) return;
  const patient = order.patient_name || `Patient #${order.patient}`;
  const reference = referenceSummary(order);
  const flag = flagText(order.flag) ?? "Pending";
  const orderedBy = order.ordered_by ? `Dr. ${order.ordered_by}` : `Doctor #${order.doctor}`;
  const appointment = order.appointment
    ? `Visit #${order.appointment}${order.appointment_date ? ` (${fmtDate(order.appointment_date)})` : ""}`
    : "Not linked to a visit";
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>MediBook Lab Report #${escapeHtml(order.id)}</title></head><body style="font-family:Arial,Helvetica,sans-serif;padding:28px;color:#102c3c">
<h2 style="margin:0 0 4px">MediBook Lab Report</h2>
<p style="margin:0 0 18px;color:#64748b;font-size:12px">Lab order #${escapeHtml(order.id)} &middot; ${escapeHtml(order.test_name)}</p>
<table style="width:100%;border-collapse:collapse;font-size:13px">
<tr><td style="padding:6px 0;color:#64748b">Patient</td><td style="padding:6px 0"><b>${escapeHtml(patient)}</b></td></tr>
<tr><td style="padding:6px 0;color:#64748b">Ordered by</td><td style="padding:6px 0">${escapeHtml(orderedBy)}</td></tr>
<tr><td style="padding:6px 0;color:#64748b">Ordered at</td><td style="padding:6px 0">${escapeHtml(fmtDateTime(order.ordered_at))}</td></tr>
<tr><td style="padding:6px 0;color:#64748b">Visit</td><td style="padding:6px 0">${escapeHtml(appointment)}</td></tr>
<tr><td style="padding:6px 0;color:#64748b">Status</td><td style="padding:6px 0">${escapeHtml(statusLabel(order.status))}</td></tr>
<tr><td style="padding:6px 0;color:#64748b">Result</td><td style="padding:6px 0"><b>${escapeHtml(order.result_value ? resultLabel(order) : "Pending")}</b></td></tr>
<tr><td style="padding:6px 0;color:#64748b">Reference range</td><td style="padding:6px 0">${escapeHtml(reference)}</td></tr>
<tr><td style="padding:6px 0;color:#64748b">Flag</td><td style="padding:6px 0">${escapeHtml(flag)}</td></tr>
<tr><td style="padding:6px 0;color:#64748b">Result confirmed</td><td style="padding:6px 0">${escapeHtml(fmtDateTime(order.resulted_at))}</td></tr>
<tr><td style="padding:6px 0;color:#64748b">Result notes</td><td style="padding:6px 0">${escapeHtml(order.result_notes || "-")}</td></tr>
<tr><td style="padding:6px 0;color:#64748b">Order notes</td><td style="padding:6px 0">${escapeHtml(order.notes || "-")}</td></tr>
</table>
<p style="margin-top:26px;color:#94a3b8;font-size:11px">Printed ${escapeHtml(new Date().toLocaleString())}</p>
<script>window.print()</script></body></html>`);
  w.document.close();
}

function DetailItem({
  icon,
  label,
  value,
  sub,
  tone,
}: {
  icon: ReactNode;
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  tone?: "warn";
}) {
  return (
    <div className={`lab-detail-item${tone === "warn" ? " lab-detail-item--warn" : ""}`}>
      <span className="lab-detail-item__icon">{icon}</span>
      <div className="lab-detail-item__body">
        <span className="lab-detail-item__label">{label}</span>
        <div className="lab-detail-item__value">{value}</div>
        {sub ? <div className="lab-detail-item__sub">{sub}</div> : null}
      </div>
    </div>
  );
}

export function LabOrderDetailScreen() {
  const { id } = useParams<{ id: string }>();
  const orderId = Number(id);
  const validId = Number.isInteger(orderId) && orderId > 0;
  const { notify } = useToast();
  const { user } = useSession();
  const isCoordinator = user?.role === "coordinator";
  const ordersPath = isCoordinator ? "/coordinator/lab" : "/lab/orders";
  const canManageLab = user?.role === "lab_technician";

  const [order, setOrder] = useState<LabOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [resultValue, setResultValue] = useState("");
  const [resultNotes, setResultNotes] = useState("");
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState<"progress" | "confirm" | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const syncForm = useCallback((next: LabOrder) => {
    setResultValue(next.result_value || "");
    setResultNotes(next.result_notes || "");
  }, []);

  const load = useCallback(
    async (syncFields: boolean) => {
      if (!validId) {
        setOrder(null);
        setError("Invalid lab order reference.");
        setLoading(false);
        return;
      }
      try {
        const res = await getLabOrder(orderId);
        if (!res.data) {
          setOrder(null);
          setError(res.message || "Lab order not found.");
        } else {
          setOrder(res.data);
          if (syncFields) syncForm(res.data);
          setError(null);
        }
      } catch (e: any) {
        setError(e?.message ?? "Failed to load this lab order.");
      } finally {
        setLoading(false);
      }
    },
    [orderId, validId, syncForm]
  );

  useEffect(() => {
    setLoading(true);
    setOrder(null);
    setError(null);
    setEditing(false);
    setConfirming(false);
    setFormError(null);
    void load(true);
  }, [load]);

  // Live updates from the doctor/patient side never clobber an unsaved form.
  useRealtimeSync({
    refresh: () => {
      void load(false);
    },
    events: ["platform.data.updated", "appointment.updated"],
  });

  if (loading) {
    return (
      <div className="admin-workspace">
        <Link to={ordersPath} className="lab-back-link">
          <ArrowLeft size={16} /> Back to lab orders
        </Link>
        <Skeleton lines={8} />
      </div>
    );
  }

  if (!order) {
    return (
      <div className="admin-workspace">
        <Link to={ordersPath} className="lab-back-link">
          <ArrowLeft size={16} /> Back to lab orders
        </Link>
        <div className="admin-page-header">
          <div>
            <p className="admin-eyebrow">Medical Laboratory (MLT)</p>
            <h1>Lab order</h1>
            <p>The requested lab order could not be opened.</p>
          </div>
        </div>
        <ErrorState
          message={error || "Lab order not found."}
          onRetry={validId ? () => { setLoading(true); void load(true); } : undefined}
        />
        <div>
          <Link to={ordersPath} className="admin-outline-button">
            <ArrowLeft size={16} /> Back to orders
          </Link>
        </div>
      </div>
    );
  }

  const patientLabel = order.patient_name || `Patient #${order.patient}`;
  const patientSubParts = [
    order.patient_username ? `@${order.patient_username}` : "",
    order.patient_phone ? order.patient_phone : "",
  ].filter(Boolean);
  const orderedByLabel = order.ordered_by ? `Dr. ${order.ordered_by}` : `Doctor #${order.doctor}`;
  const visitSub = order.appointment
    ? [
        order.appointment_date ? fmtDate(order.appointment_date) : "",
        order.appointment_start_time
          ? `${order.appointment_start_time.slice(0, 5)}${order.appointment_end_time ? `-${order.appointment_end_time.slice(0, 5)}` : ""}`
          : "",
      ]
        .filter(Boolean)
        .join(" · ")
    : "";
  const vitalHint = vitalsTestHint(order.test_name);
  const isCancelled = order.status === "cancelled";
  const isResulted = order.status === "resulted";
  const isResultLocked = isResulted && !isResultEditableToday(order);
  const isOverdue =
    !isCancelled &&
    !isResulted &&
    Boolean(order.result_due_date) &&
    (order.result_due_date as string) < todayIso();
  const previewFlag = previewResultFlag(resultValue, order.reference_min, order.reference_max);
  const previewFlagText = flagText(previewFlag);
  const savedFlagText = flagText(order.flag);
  const statusClass = `lab-status lab-status--${order.status}`;
  const hasDraftInput = resultValue.trim() !== "" || resultNotes.trim() !== "";

  function startEdit() {
    if (!order) return;
    if (isResulted && !isResultEditableToday(order)) {
      setFormError("Lab results can only be amended on the day they were confirmed.");
      setEditing(false);
      return;
    }
    syncForm(order);
    setFormError(null);
    setConfirming(false);
    setEditing(true);
  }

  function cancelEdit() {
    if (!order) return;
    syncForm(order);
    setFormError(null);
    setConfirming(false);
    setEditing(false);
  }

  async function saveProgress() {
    if (!order || saving !== null) return;
    if (!hasDraftInput && order.status !== "ordered") {
      setFormError("Enter a result value or a note before saving progress.");
      return;
    }
    setFormError(null);
    setSaving("progress");
    try {
      const res = await updateLabOrder(order.id, {
        status: "in_progress",
        result_value: resultValue.trim(),
        result_notes: resultNotes.trim(),
      });
      if (res.data) {
        setOrder(res.data);
        syncForm(res.data);
      } else {
        await load(true);
      }
      notify(
        "success",
        hasDraftInput
          ? "Result draft saved - this order is in progress."
          : "Sample received - this order is in progress."
      );
    } catch (e: any) {
      notify("error", e?.message ?? "Could not save progress for this order.");
    } finally {
      setSaving(null);
    }
  }

  function askConfirm(e: FormEvent) {
    e.preventDefault();
    if (saving !== null) return;
    if (!resultValue.trim()) {
      setFormError("Enter the result value before confirming this result.");
      setConfirming(false);
      return;
    }
    setFormError(null);
    setConfirming(true);
  }

  async function confirmResult() {
    if (!order || saving !== null) return;
    if (!resultValue.trim()) {
      setConfirming(false);
      setFormError("Enter the result value before confirming this result.");
      return;
    }
    if (isResulted && !isResultEditableToday(order)) {
      setConfirming(false);
      setEditing(false);
      setFormError("Lab results can only be amended on the day they were confirmed.");
      notify("error", "This result is locked - it can only be amended on the day it was confirmed.");
      return;
    }
    setSaving("confirm");
    try {
      const res = await updateLabOrder(order.id, {
        status: "resulted",
        result_value: resultValue.trim(),
        result_notes: resultNotes.trim(),
      });
      if (res.data) {
        setOrder(res.data);
        syncForm(res.data);
      } else {
        await load(true);
      }
      setConfirming(false);
      setEditing(false);
      notify("success", "Result confirmed and saved to this lab order.");
    } catch (e: any) {
      notify("error", e?.message ?? "Could not confirm this result.");
    } finally {
      setSaving(null);
    }
  }

  const showResultForm = !isCancelled && (!isResulted || editing);
  const progressLabel =
    order.status === "ordered" && !hasDraftInput ? "Mark sample received" : "Save progress";

  return (
    <div className="admin-workspace">
      <Link to={ordersPath} className="lab-back-link">
        <ArrowLeft size={16} /> Back to lab orders
      </Link>

      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">Medical Laboratory (MLT) · Lab order #{order.id}</p>
          <h1>{order.test_name}</h1>
          <p>Review what was ordered, then enter and confirm the result for this specific order.</p>
        </div>
        <div className="admin-header-actions">
           {canManageLab ? <Link to={`/lab/orders/${id}/equip`} className="admin-outline-button">Request equipments</Link> : null}
          <button
            type="button"
            className="admin-outline-button"
            onClick={() => printReport(order)}
          >
            <Printer size={16} /> Print report
          </button>
          <Link to="/lab/results" className="admin-primary-button">
            <FlaskConical size={16} /> Results
          </Link>
        </div>
      </div>

      <div className="lab-detail-chips">
        <span className={statusClass}>{statusLabel(order.status)}</span>
        {savedFlagText && order.result_value ? (
          <span className={`lab-flag lab-flag--${flagTone(order.flag)}`}>{savedFlagText}</span>
        ) : null}
        {vitalHint ? (
          <span className="lab-chip lab-chip--vitals">
            <Activity size={13} /> Vitals Panel test
          </span>
        ) : (
          <span className="lab-chip">
            <FlaskConical size={13} /> Laboratory test
          </span>
        )}
        {isOverdue ? (
          <span className="lab-chip lab-chip--alert">
            <AlertTriangle size={13} /> Past due
          </span>
        ) : null}
      </div>

      <Card className="lab-detail-card">
        <div className="lab-card-heading">
          <div className="lab-card-heading__main">
            <span className="lab-card-heading__icon">
              <ClipboardList size={20} />
            </span>
            <div>
              <h2>Order details</h2>
              <p>What the doctor ordered for this specific lab order.</p>
            </div>
          </div>
        </div>

        <div className="lab-detail-grid">
          <DetailItem
            icon={<UserIcon size={17} />}
            label="Patient"
            value={patientLabel}
            sub={patientSubParts.length ? patientSubParts.join(" · ") : `Patient #${order.patient}`}
          />
          <DetailItem
            icon={<FileText size={17} />}
            label="Ordered by"
            value={orderedByLabel}
            sub={`Ordered ${fmtDateTime(order.ordered_at)}`}
          />
          <DetailItem
            icon={<CalendarDays size={17} />}
            label="Results required by"
            value={order.result_due_date ? fmtDate(order.result_due_date) : "No due date"}
            sub={isOverdue ? "Deadline has passed" : undefined}
            tone={isOverdue ? "warn" : undefined}
          />
          <DetailItem
            icon={<Clock3 size={17} />}
            label="Visit / appointment"
            value={order.appointment ? `Visit #${order.appointment}` : "Not linked to a visit"}
            sub={visitSub || undefined}
          />
          <DetailItem
            icon={<FlaskConical size={17} />}
            label="Reference range"
            value={referenceSummary(order)}
            sub={order.unit ? `Unit: ${order.unit}` : "No unit recorded"}
          />
          <DetailItem
            icon={<CheckCircle2 size={17} />}
            label="Result status"
            value={<span className={statusClass}>{statusLabel(order.status)}</span>}
            sub={
              order.resulted_at
                ? `Result confirmed ${fmtDateTime(order.resulted_at)}`
                : "Awaiting result confirmation"
            }
          />
        </div>

        {order.notes ? (
          <div className="lab-detail-note">
            <span>Order notes from the doctor</span>
            <p>{order.notes}</p>
          </div>
        ) : null}
      </Card>

      <Card className="lab-detail-card lab-result-card">
        <div className="lab-card-heading">
          <div className="lab-card-heading__main">
            <span className="lab-card-heading__icon lab-card-heading__icon--result">
              {isResulted && !editing ? <CheckCircle2 size={20} /> : <FlaskConical size={20} />}
            </span>
            <div>
              <div id="result" />
              <h2>
                {isCancelled
                  ? "Order cancelled"
                  : isResulted && !editing
                    ? "Confirmed result"
                    : editing
                      ? "Amend confirmed result"
                      : "Enter result data"}
              </h2>
              <p>
                {isCancelled
                  ? "This lab order was cancelled and cannot be resulted."
                  : isResulted && !editing
                    ? "This result is saved on the order and visible to the doctor and patient."
                    : vitalHint
                      ? `Fill the ${vitalHint.name.toLowerCase()} measurement for this vitals order and confirm the result.`
                      : "Fill in the lab result for this order and confirm it when ready."}
              </p>
            </div>
          </div>
          <span className={statusClass}>{statusLabel(order.status)}</span>
        </div>

        {isCancelled ? (
          <div className="lab-notice lab-notice--danger">
            <AlertTriangle size={18} />
            <div>
              <strong>No result can be confirmed for a cancelled order</strong>
              <p>
                The ordering doctor cancelled lab order #{order.id}
                {order.ordered_by ? ` (${orderedByLabel})` : ""}. Ask the doctor to place a new lab
                order if the test is still needed.
              </p>
            </div>
          </div>
        ) : showResultForm ? (
          <form className="lab-result-panel" onSubmit={askConfirm} noValidate>
            <div className="lab-result-fields">
              {editing ? (
                <div className="lab-notice lab-notice--info">
                  <Pencil size={16} />
                  <div>
                    <strong>Amending a confirmed result</strong>
                    <p>
                      The original confirmation time is kept when you confirm the updated result.
                    </p>
                  </div>
                </div>
              ) : null}

              <label className="admin-field lab-result-field">
                <span>
                  Result value
                  {order.unit ? <em> ({order.unit})</em> : null}
                  <b className="lab-required">Required</b>
                </span>
                <div className="lab-input-with-unit">
                  <input
                    id="lab-result-value"
                    type={vitalHint ? "number" : "text"}
                    inputMode={vitalHint?.inputMode}
                    step={vitalHint ? vitalHint.step ?? "any" : undefined}
                    value={resultValue}
                    onChange={(e) => {
                      setResultValue(e.target.value);
                      if (formError) setFormError(null);
                    }}
                    placeholder={
                      vitalHint
                        ? vitalHint.placeholder
                        : order.unit
                          ? `Enter result in ${order.unit}`
                          : "Enter the measured result"
                    }
                    autoComplete="off"
                  />
                  {order.unit ? <span className="lab-input-unit">{order.unit}</span> : null}
                </div>
              </label>

              <label className="admin-field lab-result-field">
                <span>
                  Result notes / interpretation <small>Optional</small>
                </span>
                <textarea
                  rows={3}
                  value={resultNotes}
                  onChange={(e) => setResultNotes(e.target.value)}
                  placeholder="e.g. Sample slightly haemolysed; repeat in one week."
                />
              </label>

              {formError ? (
                <p className="lab-form-error" role="alert">
                  <AlertTriangle size={14} /> {formError}
                </p>
              ) : null}
            </div>

            <aside className="lab-result-preview">
              <span className="lab-result-preview__eyebrow">Result summary</span>
              <div className="lab-preview-row">
                <span>Patient</span>
                <b>{patientLabel}</b>
              </div>
              <div className="lab-preview-row">
                <span>Test</span>
                <b>{order.test_name}</b>
              </div>
              <div className="lab-preview-row">
                <span>Reference range</span>
                <b>{referenceSummary(order)}</b>
              </div>
              <div className="lab-preview-row">
                <span>Result</span>
                <b>{resultValue.trim() ? `${resultValue.trim()}${order.unit ? ` ${order.unit}` : ""}` : "Not entered"}</b>
              </div>
              <div className="lab-preview-row lab-preview-row--flag">
                <span>Flag preview</span>
                {previewFlagText ? (
                  <span className={`lab-flag lab-flag--${flagTone(previewFlag)}`}>
                    {previewFlagText}
                  </span>
                ) : (
                  <span className="lab-preview-muted">Enter a value</span>
                )}
              </div>
              {order.result_due_date ? (
                <p className="lab-preview-due">
                  <CalendarDays size={13} /> Required by {fmtDate(order.result_due_date)}
                </p>
              ) : null}
              <p className="lab-preview-hint">
                Confirming marks this order as <b>Resulted</b> and saves the value{order.unit ? ` in ${order.unit}` : ""} to the
                patient&apos;s record.
              </p>
            </aside>

            {confirming ? (
              <div className="lab-confirm-panel" role="dialog" aria-label="Confirm lab result">
                <span className="lab-confirm-panel__icon">
                  <CheckCircle2 size={22} />
                </span>
                <div className="lab-confirm-panel__body">
                  <strong>{isResulted ? "Update this confirmed result?" : "Confirm this result?"}</strong>
                  <p>
                    {order.test_name} for <b>{patientLabel}</b> will be saved as{" "}
                    <b>
                      {resultValue.trim()}
                      {order.unit ? ` ${order.unit}` : ""}
                    </b>
                    {previewFlagText ? (
                      <>
                        {" "}
                        <span className={`lab-flag lab-flag--${flagTone(previewFlag)}`}>
                          {previewFlagText}
                        </span>
                      </>
                    ) : null}
                    .
                  </p>
                  <p className="lab-confirm-panel__hint">
                    Lab order #{order.id} will be marked <b>Resulted</b> and the confirmed
                    result will be visible to {orderedByLabel} and the patient.
                  </p>
                  <div className="lab-result-actions">
                    <button
                      type="button"
                      className="admin-primary-button"
                      disabled={saving !== null}
                      onClick={() => void confirmResult()}
                    >
                      <CheckCircle2 size={16} />
                      {saving === "confirm" ? "Confirming..." : "Yes, confirm result"}
                    </button>
                    <button
                      type="button"
                      className="admin-outline-button"
                      disabled={saving !== null}
                      onClick={() => setConfirming(false)}
                    >
                      Back
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="lab-result-actions lab-result-actions--form">
                <button
                  type="submit"
                  className="admin-primary-button"
                  disabled={saving !== null}
                >
                  <CheckCircle2 size={16} />
                  {isResulted ? "Confirm updated result" : "Confirm result"}
                </button>
                {!isResulted ? (
                  <button
                    type="button"
                    className="admin-outline-button"
                    disabled={saving !== null}
                    onClick={() => void saveProgress()}
                  >
                    <Clock3 size={15} />
                    {saving === "progress" ? "Saving..." : progressLabel}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="admin-outline-button"
                    disabled={saving !== null}
                    onClick={cancelEdit}
                  >
                    Cancel
                  </button>
                )}
              </div>
            )}
          </form>
        ) : (
          <div className="lab-confirmed">
            <div className="lab-confirmed__banner">
              <span className="lab-confirmed__check">
                <CheckCircle2 size={20} />
              </span>
              <div>
                <strong>Result confirmed</strong>
                <p>
                  Lab order #{order.id} was resulted
                  {order.resulted_at ? ` on ${fmtDateTime(order.resulted_at)}` : ""}.
                </p>
              </div>
              <span className={`lab-flag lab-flag--${flagTone(order.flag)}`}>
                {savedFlagText ?? "Recorded"}
              </span>
            </div>

            <div className="lab-confirmed__grid">
              <div>
                <span>Result value</span>
                <strong>{resultLabel(order)}</strong>
              </div>
              <div>
                <span>Reference range</span>
                <strong>{referenceSummary(order)}</strong>
              </div>
              <div className="lab-confirmed__notes">
                <span>Result notes</span>
                <p>{order.result_notes || "No result notes recorded."}</p>
              </div>
            </div>

            {isResultLocked ? (
              <div className="lab-notice lab-notice--locked" role="note">
                <Lock size={16} />
                <div>
                  <strong>Result locked</strong>
                  <p>
                    This result was confirmed on {fmtDateTime(order.resulted_at)}. Lab results can
                    only be amended on the day they were confirmed, and that day has passed.
                  </p>
                </div>
              </div>
            ) : null}

            <div className="lab-result-actions">
              {!isResultLocked ? (
                <button type="button" className="admin-outline-button" onClick={startEdit}>
                  <Pencil size={15} /> Amend result
                </button>
              ) : null}
              <button
                type="button"
                className="admin-outline-button"
                onClick={() => printReport(order)}
              >
                <Printer size={15} /> Print report
              </button>
            </div>
          </div>
        )}
      </Card>

      <div className="lab-detail-footnote">
        <Phone size={14} />
        <span>
          Order #{order.id} · {orderedByLabel}
          {order.patient_phone ? ` · Patient contact ${order.patient_phone}` : ""}
        </span>
      </div>
    </div>
  );
}
