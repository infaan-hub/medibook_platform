/**
 * Patient insurance section (Settings / Medical details).
 *
 * Supports multiple insurance profiles per patient with exactly one default
 * (auto-filled into new visits). Evidence files (card front/back, authorization
 * letter) upload as multipart to /api/patients/insurance.
 */
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import {
  deleteInsuranceProfile,
  INSURANCE_PROVIDERS,
  listInsuranceProfiles,
  saveInsuranceProfile,
  type PatientInsuranceProfile,
} from "../api/insurance";
import { Button, Card, EmptyState, Skeleton } from "./ui";
import { useToast } from "../state/app-context";
import { downloadMediaFile, openMediaFile } from "../lib/files";
import { Download, Edit3, ExternalLink, Plus, Shield, Star, Trash2, X } from "lucide-react";

interface FormState {
  id: number | null;
  provider: string;
  scheme: string;
  member_no: string;
  policy_no: string;
  relationship: string;
  employer: string;
  valid_from: string;
  valid_to: string;
  auth_no: string;
  notes: string;
  is_default: boolean;
  is_active: boolean;
  card_front: File | null;
  card_back: File | null;
  auth_letter: File | null;
  remove_card_front: boolean;
  remove_card_back: boolean;
  remove_auth_letter: boolean;
}

const EMPTY_FORM: FormState = {
  id: null,
  provider: "",
  scheme: "",
  member_no: "",
  policy_no: "",
  relationship: "self",
  employer: "",
  valid_from: "",
  valid_to: "",
  auth_no: "",
  notes: "",
  is_default: true,
  is_active: true,
  card_front: null,
  card_back: null,
  auth_letter: null,
  remove_card_front: false,
  remove_card_back: false,
  remove_auth_letter: false,
};

function fmtDate(v: string | null | undefined): string {
  if (!v) return "-";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString();
}

export function PatientInsuranceSettings({
  autoAdd = false,
  onSaved,
  patientId,
}: {
  autoAdd?: boolean;
  onSaved?: () => void;
  patientId?: number;
}) {
  const { notify } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [rows, setRows] = useState<PatientInsuranceProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [autoOpened, setAutoOpened] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await listInsuranceProfiles(patientId);
      setRows(Array.isArray(res.data) ? res.data : []);
      setError(null);
    } catch (e: any) {
      setError(e?.message || "Could not load insurance profiles.");
    } finally {
      setLoading(false);
    }
  }, [patientId]);

  useEffect(() => {
    void load();
  }, [load]);

  function startAdd() {
    setForm({ ...EMPTY_FORM, is_default: rows.length === 0 });
  }

  useEffect(() => {
    if (autoAdd && !autoOpened && !loading) {
      setAutoOpened(true);
      setForm((current) => current ?? { ...EMPTY_FORM, is_default: rows.length === 0 });
    }
  }, [autoAdd, autoOpened, loading, rows.length]);

  useEffect(() => {
    const picked = searchParams.get("provider");
    if (!picked) return;
    setForm((prev) => ({ ...(prev ?? { ...EMPTY_FORM, is_default: rows.length === 0 }), provider: picked }));
    const next = new URLSearchParams(searchParams);
    next.delete("provider");
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams, rows.length]);

  function startEdit(p: PatientInsuranceProfile) {
    setForm({
      id: p.id,
      provider: p.provider || "",
      scheme: p.scheme || "",
      member_no: p.member_no || "",
      policy_no: p.policy_no || "",
      relationship: p.relationship || "self",
      employer: p.employer || "",
      valid_from: p.valid_from || "",
      valid_to: p.valid_to || "",
      auth_no: p.auth_no || "",
      notes: p.notes || "",
      is_default: Boolean(p.is_default),
      is_active: p.is_active !== false,
      card_front: null,
      card_back: null,
      auth_letter: null,
      remove_card_front: false,
      remove_card_back: false,
      remove_auth_letter: false,
    });
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!form || saving) return;
    if (!form.provider.trim() || !form.member_no.trim()) {
      notify("error", "Insurer and member number are required.");
      return;
    }
    setSaving(true);
    try {
      const fd = new FormData();
      if (form.id) fd.append("id", String(form.id));
      if (patientId) fd.append("patient_id", String(patientId));
      fd.append("provider", form.provider.trim());
      fd.append("scheme", form.scheme.trim());
      fd.append("member_no", form.member_no.trim());
      fd.append("policy_no", form.policy_no.trim());
      fd.append("relationship", form.relationship);
      fd.append("employer", form.employer.trim());
      fd.append("valid_from", form.valid_from);
      fd.append("valid_to", form.valid_to);
      fd.append("auth_no", form.auth_no.trim());
      fd.append("notes", form.notes.trim());
      fd.append("is_default", form.is_default ? "true" : "false");
      fd.append("is_active", form.is_active ? "true" : "false");
      if (form.card_front) fd.append("card_front", form.card_front);
      if (form.card_back) fd.append("card_back", form.card_back);
      if (form.auth_letter) fd.append("auth_letter", form.auth_letter);
      if (form.remove_card_front) fd.append("remove_card_front", "true");
      if (form.remove_card_back) fd.append("remove_card_back", "true");
      if (form.remove_auth_letter) fd.append("remove_auth_letter", "true");
      await saveInsuranceProfile(fd);
      notify("success", form.id ? "Insurance profile updated." : "Insurance profile added.");
      setForm(null);
      await load();
      onSaved?.();
    } catch (err: any) {
      notify("error", err?.message || "Could not save insurance profile.");
    } finally {
      setSaving(false);
    }
  }

  async function onMakeDefault(p: PatientInsuranceProfile) {
    if (busyId) return;
    setBusyId(p.id);
    try {
      await saveInsuranceProfile({ id: p.id, is_default: true, is_active: true });
      notify("success", `${p.provider} is now your default insurer.`);
      await load();
    } catch (e: any) {
      notify("error", e?.message || "Could not update default insurer.");
    } finally {
      setBusyId(null);
    }
  }

  async function onDelete(p: PatientInsuranceProfile) {
    if (busyId) return;
    if (!window.confirm(`Remove ${p.provider} (${p.member_no}) from your insurance profiles?`)) return;
    setBusyId(p.id);
    try {
      await deleteInsuranceProfile(p.id);
      notify("success", "Insurance profile removed.");
      await load();
    } catch (e: any) {
      notify("error", e?.message || "Could not remove insurance profile.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Card className="card--fit">
      <div className="med-detail__header">
        <div className="med-detail__title-row">
          <div className="med-detail__avatar">
            <Shield size={24} />
          </div>
          <div>
            <h2 className="med-detail__title">Insurance</h2>
            <p className="med-detail__subtitle">
              Your insurance cover - auto-filled into visits and bills. Add a card, policy or authorization letter as evidence.
            </p>
          </div>
        </div>
        {!form && (
          <Button variant="secondary" onClick={startAdd}>
            <Plus size={14} /> Add insurance
          </Button>
        )}
      </div>

      {error && <p className="form-note form-note--error">{error}</p>}

      {form && (
        <form onSubmit={onSubmit} className="visit-record-form">
          <div className="form__row">
            <div className="field">
              <label className="field__label" htmlFor="ins-provider">Insurer / provider *</label>
              {location.pathname.startsWith("/insurance") ? (
                <>
                  <button
                    id="ins-provider"
                    type="button"
                    className="field__input"
                    style={{ textAlign: "left", cursor: "pointer", background: "#fff" }}
                    onClick={() => {
                      const returnTo = `${location.pathname}${location.search}`;
                      const params = new URLSearchParams();
                      params.set("returnTo", returnTo);
                      if (form.provider) params.set("current", form.provider);
                      navigate(`/provider/?${params.toString()}`);
                    }}
                  >
                    <span style={{ color: form.provider ? "#0f172a" : "#64748b" }}>
                      {form.provider || "Select insurer / provider"}
                    </span>
                  </button>
                  <input type="hidden" value={form.provider} readOnly />
                </>
              ) : (
                <>
                  <input
                    id="ins-provider"
                    className="field__input"
                    type="text"
                    list="insurance-provider-options"
                    value={form.provider}
                    onChange={(e) => setForm({ ...form, provider: e.target.value })}
                    placeholder="e.g. NHIF, AAR, Jubilee"
                    required
                  />
                  <datalist id="insurance-provider-options">
                    {INSURANCE_PROVIDERS.map((provider) => (
                      <option key={provider} value={provider} />
                    ))}
                  </datalist>
                </>
              )}
            </div>
            <div className="field">
              <label className="field__label" htmlFor="ins-scheme">Scheme / plan</label>
              <input
                id="ins-scheme"
                className="field__input"
                type="text"
                value={form.scheme}
                onChange={(e) => setForm({ ...form, scheme: e.target.value })}
                placeholder="e.g. Family cover, Gold plan"
              />
            </div>
          </div>

          <div className="form__row">
            <div className="field">
              <label className="field__label" htmlFor="ins-member">Member / policy holder number *</label>
              <input
                id="ins-member"
                className="field__input"
                type="text"
                value={form.member_no}
                onChange={(e) => setForm({ ...form, member_no: e.target.value })}
                required
              />
            </div>
            <div className="field">
              <label className="field__label" htmlFor="ins-policy">Policy number</label>
              <input
                id="ins-policy"
                className="field__input"
                type="text"
                value={form.policy_no}
                onChange={(e) => setForm({ ...form, policy_no: e.target.value })}
              />
            </div>
          </div>

          <div className="form__row">
            <div className="field">
              <label className="field__label" htmlFor="ins-relationship">Relationship</label>
              <select
                id="ins-relationship"
                className="field__input"
                value={form.relationship}
                onChange={(e) => setForm({ ...form, relationship: e.target.value })}
              >
                <option value="self">Self</option>
                <option value="dependent">Dependent</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div className="field">
              <label className="field__label" htmlFor="ins-employer">Employer / sponsor</label>
              <input
                id="ins-employer"
                className="field__input"
                type="text"
                value={form.employer}
                onChange={(e) => setForm({ ...form, employer: e.target.value })}
              />
            </div>
          </div>

          <div className="form__row">
            <div className="field">
              <label className="field__label" htmlFor="ins-valid-from">Valid from</label>
              <input
                id="ins-valid-from"
                className="field__input"
                type="date"
                value={form.valid_from}
                onChange={(e) => setForm({ ...form, valid_from: e.target.value })}
              />
            </div>
            <div className="field">
              <label className="field__label" htmlFor="ins-valid-to">Valid to</label>
              <input
                id="ins-valid-to"
                className="field__input"
                type="date"
                value={form.valid_to}
                onChange={(e) => setForm({ ...form, valid_to: e.target.value })}
              />
            </div>
          </div>

          <div className="form__row">
            <div className="field">
              <label className="field__label" htmlFor="ins-auth">Authorization / pre-approval no. (optional)</label>
              <input
                id="ins-auth"
                className="field__input"
                type="text"
                value={form.auth_no}
                onChange={(e) => setForm({ ...form, auth_no: e.target.value })}
              />
            </div>
            <div className="field">
              <label className="field__label" htmlFor="ins-status">Status</label>
              <select
                id="ins-status"
                className="field__input"
                value={form.is_active ? "active" : "inactive"}
                onChange={(e) => setForm({ ...form, is_active: e.target.value === "active" })}
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
          </div>

          <div className="field">
            <label className="field__label" htmlFor="ins-notes">Coverage notes</label>
            <textarea
              id="ins-notes"
              className="field__input"
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Optional notes about coverage, exclusions or dependants"
            />
          </div>

          <div className="form__row">
            <div className="field">
              <label className="field__label" htmlFor="ins-card-front">Insurance card - front (JPG, PNG or PDF)</label>
              <input
                id="ins-card-front"
                className="field__input"
                type="file"
                accept="image/*,application/pdf"
                onChange={(e) => setForm({ ...form, card_front: e.target.files?.[0] ?? null, remove_card_front: false })}
              />
              {form.id && rows.find((r) => r.id === form.id)?.card_front_id ? (
                <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12, marginTop: 4 }}>
                  <input
                    type="checkbox"
                    checked={form.remove_card_front}
                    onChange={(e) => setForm({ ...form, remove_card_front: e.target.checked })}
                  />
                  Remove current front card
                </label>
              ) : null}
            </div>
            <div className="field">
              <label className="field__label" htmlFor="ins-card-back">Insurance card - back (JPG, PNG or PDF)</label>
              <input
                id="ins-card-back"
                className="field__input"
                type="file"
                accept="image/*,application/pdf"
                onChange={(e) => setForm({ ...form, card_back: e.target.files?.[0] ?? null, remove_card_back: false })}
              />
              {form.id && rows.find((r) => r.id === form.id)?.card_back_id ? (
                <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12, marginTop: 4 }}>
                  <input
                    type="checkbox"
                    checked={form.remove_card_back}
                    onChange={(e) => setForm({ ...form, remove_card_back: e.target.checked })}
                  />
                  Remove current back card
                </label>
              ) : null}
            </div>
          </div>

          <div className="field">
            <label className="field__label" htmlFor="ins-auth-letter">Authorization / pre-approval letter (optional)</label>
            <input
              id="ins-auth-letter"
              className="field__input"
              type="file"
              accept="image/*,application/pdf"
              onChange={(e) => setForm({ ...form, auth_letter: e.target.files?.[0] ?? null, remove_auth_letter: false })}
            />
            {form.id && rows.find((r) => r.id === form.id)?.auth_letter_id ? (
              <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12, marginTop: 4 }}>
                <input
                  type="checkbox"
                  checked={form.remove_auth_letter}
                  onChange={(e) => setForm({ ...form, remove_auth_letter: e.target.checked })}
                />
                Remove current authorization letter
              </label>
            ) : null}
          </div>

          <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
            <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13 }}>
              <input
                type="checkbox"
                checked={form.is_default}
                onChange={(e) => setForm({ ...form, is_default: e.target.checked })}
              />
              Use as default insurance for new visits
            </label>
          </div>

          <div className="med-edit-actions">
            <Button type="submit" loading={saving}>
              <Shield size={14} /> {form.id ? "Save changes" : "Add insurance"}
            </Button>
            <Button type="button" variant="secondary" onClick={() => setForm(null)} disabled={saving}>
              <X size={14} /> Cancel
            </Button>
          </div>
        </form>
      )}

      {loading ? (
        <Skeleton lines={3} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={<Shield size={28} />}
          title="No insurance saved yet"
          description="Add your insurer and member number so visits and bills can be prepared for insurance payment."
        />
      ) : (
        <div className="health-records-list">
          {rows.map((p) => (
            <div key={p.id} className="health-record-item">
              <div className="health-record-item__info">
                <span className="health-record-item__type">
                  {p.provider}
                  {p.is_default && (
                    <span className="admin-status-pill is-confirmed" style={{ marginLeft: 8 }}>
                      <Star size={11} /> Default
                    </span>
                  )}
                  {p.is_active === false && (
                    <span className="admin-status-pill" style={{ marginLeft: 8 }}>Inactive</span>
                  )}
                </span>
                <span className="health-record-item__title">
                  {[p.scheme, p.member_no ? `Member ${p.member_no}` : "", p.policy_no ? `Policy ${p.policy_no}` : ""]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                <span className="health-record-item__meta">
                  {[
                    `Relationship: ${p.relationship}`,
                    p.employer ? `Employer: ${p.employer}` : "",
                    p.valid_to ? `Valid until ${fmtDate(p.valid_to)}` : "",
                    p.auth_no ? `Auth: ${p.auth_no}` : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                {p.notes && <span className="health-record-item__desc">{p.notes}</span>}
                {p.evidence.length > 0 && (
                  <span className="health-record-item__meta" style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                    {p.evidence.map((ev) => (
                      <button
                        key={ev.media_id}
                        type="button"
                        className="btn btn--ghost btn--sm"
                        onClick={() => void openMediaFile(ev.url, ev.filename, (m) => notify("error", m))}
                        title={`View ${ev.label}`}
                      >
                        <ExternalLink size={12} /> {ev.label}
                      </button>
                    ))}
                  </span>
                )}
              </div>
              <div className="health-record-item__actions" style={{ flexWrap: "wrap" }}>
                {!p.is_default && p.is_active !== false && (
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    disabled={busyId === p.id}
                    onClick={() => void onMakeDefault(p)}
                  >
                    <Star size={14} /> Make default
                  </button>
                )}
                {p.evidence.map((ev) => (
                  <button
                    key={`dl-${ev.media_id}`}
                    type="button"
                    className="btn btn--ghost btn--sm"
                    title={`Download ${ev.label}`}
                    onClick={() => void downloadMediaFile(ev.url, ev.filename, (m) => notify("error", m))}
                  >
                    <Download size={14} />
                  </button>
                ))}
                <button type="button" className="btn btn--ghost btn--sm" onClick={() => startEdit(p)}>
                  <Edit3 size={14} /> Edit
                </button>
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  disabled={busyId === p.id}
                  onClick={() => void onDelete(p)}
                >
                  <Trash2 size={14} /> Remove
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
