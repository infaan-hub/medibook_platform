/**
 * Shared RCH clinic pages, mounted under each staff role's RCH path:
 *  - /doctor/rch, /coordinator/rch
 *                    every patient registered in the ANC clinic with a
 *                    Register patient button;
 *  - .../clinic/:id  one request's clinic page: minimized record details link,
 *                    the RCH4 record editor and the accept/complete/card actions;
 *  - .../clinic/:id/mchdetail  the full Record details for one record;
 *  - .../clinic/:id/:section   one RCH4 section form (initial, pregnancy,
 *                    exam, labs, medi, visits, plan, danger); personal
 *                    information is edited from the mchdetail mother card,
 *                    and obstetric history lives in the initial record.
 *
 * /rch itself only routes the signed-in user to their role's RCH home.
 * Staff only; patients are sent to their own MCH Clinic screens.
 */
import { useCallback, useEffect, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowLeft, ChevronRight, FileText, Search, UserPlus } from "lucide-react";
import { apiGet, apiPost, http } from "../api/client";
import { getCoordinatorDoctors } from "../api/coordinator";
import { Card, EmptyState, ErrorState, Skeleton, Button } from "../components/ui";
import { useSession, useToast } from "../state/app-context";
import { useRealtimeSync } from "../realtime/socket";
import { RchRecordDetails, RchRequestCard, type StaffRole } from "./rch-staff";
import {
  RCH_RECORD_SECTIONS,
  RchAncVisitRecord,
  RchClinicalRecordForm,
  RchInitialAntenatalForm,
  RchMotherInformationCard,
  RchRecordEditor,
  rchPatientName,
  rchSectionLabel,
  rchStatusLabel,
  rchStatusMeta,
  rchVisitLabel,
} from "./rch-shared";

function staffRoleOf(role: string | undefined): StaffRole {
  if (role === "admin") return "admin";
  if (role === "coordinator") return "coordinator";
  return "doctor";
}

/* -------------------------------- /rch entry ------------------------------ */

/** /rch → the signed-in user's RCH home. */
export function RchEntryRedirect() {
  const { user } = useSession();
  // RequireSession already sends guests to /login.
  if (!user) return null;
  if (user.role === "patient") return <Navigate to="/mch-clinic" replace />;
  if (user.role === "coordinator") return <Navigate to="/coordinator/rch" replace />;
  if (user.role === "admin") return <Navigate to="/admin/rch" replace />;
  if (user.role === "doctor") return <Navigate to="/doctor/rch" replace />;
  return <Navigate to="/dashboard" replace />;
}

/* ---------------------------- RCH clinic list ----------------------------- */

export function RchClinicListScreen({
  basePath,
  directRecord,
}: {
  basePath: string;
  /** Link to `basePath/:id` instead of `basePath/clinic/:id`. */
  directRecord?: boolean;
}) {
  const { t } = useTranslation();
  const { user } = useSession();
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setError("");
      try {
        const res = await apiGet<any[]>("/rch/");
        setItems(res.data ?? []);
      } catch (e: any) {
        setError(e?.message || t("rch.unableToLoadRecords"));
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [t]
  );

  useEffect(() => {
    // Staff clinic: patients use /mch-clinic, so don't fetch for them.
    if (user?.role === "patient") return;
    void load();
  }, [load, user?.role]);

  useRealtimeSync({
    refresh: () => {
      void load(true);
    },
    events: ["platform.data.updated"],
    resources: ["rch"],
  });

  if (user?.role === "patient") return <Navigate to="/mch-clinic" replace />;
  if (user?.role === "reception") { /* read-only view allowed */ }
  if (loading) {
    return (
      <div className="page admin-form-page">
        <div style={{ marginBottom: 8 }}><Link to="/" className="treat-back-btn"><ArrowLeft size={16} /> Back</Link></div>
        <Skeleton lines={6} />
      </div>
    );
  }
  if (error) {
    return (
      <div className="page admin-form-page">
        <ErrorState message={error} onRetry={() => void load()} />
      </div>
    );
  }

  const query = search.trim().toLowerCase();
  const filtered = query
    ? items.filter((r) =>
        [
          String(r.id),
          rchPatientName(r),
          String(r.record?.anc_number ?? ""),
          String(r.preferred_clinic ?? ""),
          String(r.patient?.phone ?? ""),
          String(r.phone ?? ""),
        ]
          .join(" ")
          .toLowerCase()
          .includes(query)
      )
    : items;

  return (
    <div className="page admin-form-page">
      <div className="doctor-page-header">
        <div>
          <p className="doctor-eyebrow">{t("rch.eyebrow")}</p>
          <h1>{t("rch.clinicTitle")}</h1>
          <p>{t("rch.clinicDesc")}</p>
        </div>
        <div className="doctor-header-actions">
          <Link to="/rch/new" className="doctor-primary-button">
            <UserPlus size={16} /> {t("rch.registerPatient")}
          </Link>
        </div>
      </div>

      <Card className="admin-table-card rch-toolbar-card">
        <div className="admin-table-toolbar rch-toolbar">
          <div className="admin-search">
            <Search size={16} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("rch.searchPlaceholder")}
              aria-label={t("rch.searchPlaceholder")}
            />
          </div>
          <span className="rch-hint">{t("rch.clinicCount", { count: filtered.length })}</span>
        </div>
      </Card>

      {filtered.length === 0 ? (
        <Card className="admin-table-card">
          <EmptyState
            title={items.length === 0 ? t("rch.emptyTitle") : t("rch.noResultsTitle")}
            description={items.length === 0 ? t("rch.emptyDesc") : t("rch.noResultsDesc")}
          />
        </Card>
      ) : (
        <div className="rch-clinic-list">
          {filtered.map((r) => {
            const meta = rchStatusMeta(r.status);
            return (
              <Link key={r.id} to={recordBaseOf(basePath, r.id, directRecord)} className="rch-clinic-row">
                <div className="rch-clinic-row__main">
                  <strong>{rchPatientName(r)}</strong>
                  <small>
                    {t("rch.caseNumber", { id: r.id })} · {t("rch.fields.anc_number")}:{" "}
                    {r.record?.anc_number || t("rch.notRecorded")}
                    {r.preferred_clinic ? ` · ${r.preferred_clinic}` : ""}
                  </small>
                </div>
                <span className={`psych-case-status psych-case-status--${meta.tone}`}>
                  {rchStatusLabel(r.status, t)}
                </span>
                <ChevronRight size={16} />
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ------------------------------ clinic/:id -------------------------------- */

/**
 * The record's base path: `.../clinic/:id` for doctors and coordinators, or
 * `.../:id` directly under the RCH home for admin (`/admin/rch/:id`).
 */
function recordBaseOf(basePath: string, id: number, directRecord?: boolean): string {
  return directRecord ? `${basePath}/${id}` : `${basePath}/clinic/${id}`;
}

export function RchClinicDetailScreen({
  basePath,
  directRecord,
}: {
  basePath: string;
  /** Link to `basePath/:id` instead of `basePath/clinic/:id`. */
  directRecord?: boolean;
}) {
  const { t } = useTranslation();
  const params = useParams();
  const navigate = useNavigate();
  const { user } = useSession();
  const requestId = Number(params.id);

  const [request, setRequest] = useState<any>(null);
  const [doctors, setDoctors] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const role = staffRoleOf(user?.role);

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setError("");
      try {
        const res = await apiGet<any>("/rch/", { id: String(requestId) });
        setRequest(res.data);
        if (user?.role === "coordinator") {
          try {
            const roster = await getCoordinatorDoctors(new Date().toISOString().slice(0, 10));
            setDoctors(roster.data ?? []);
          } catch {
            setDoctors([]);
          }
        }
      } catch (e: any) {
        // A just-deleted request sends the user back to the clinic list.
        if (e?.status === 404) navigate(basePath, { replace: true });
        else setError(e?.message || t("rch.recordLoadError"));
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [requestId, navigate, basePath, t, user?.role]
  );

  useEffect(() => {
    void load();
  }, [load]);

  if (user?.role === "patient") return <Navigate to="/mch-clinic" replace />;
  if (!Number.isInteger(requestId) || requestId <= 0) return <Navigate to="/rch" replace />;
  if (loading) {
    return (
      <div className="page admin-form-page">
        <Skeleton lines={6} />
      </div>
    );
  }
  if (error || !request) {
    return (
      <div className="page admin-form-page">
        <ErrorState message={error || t("rch.recordLoadError")} onRetry={() => void load()} />
      </div>
    );
  }

  return (
    <div className="page admin-form-page">
      <div className="doctor-page-header">
        <div>
          <p className="doctor-eyebrow">{t("rch.eyebrow")}</p>
          <h1>{t("rch.caseNumber", { id: request.id })}</h1>
          <p>{t("rch.clinicDetailDesc")}</p>
        </div>
        <div className="doctor-header-actions">
          <Link to={basePath} className="doctor-outline-button">
            <ArrowLeft size={16} /> {t("rch.backToClinic")}
          </Link>
        </div>
      </div>

      <RchRequestCard
        r={request}
        role={role}
        doctors={doctors.filter((doctor: any) => doctor.is_available)}
        onChanged={() => void load(true)}
        detailsHref={`${recordBaseOf(basePath, request.id, directRecord)}/mchdetail`}
        sectionsBase={recordBaseOf(basePath, request.id, directRecord)}
      />
    </div>
  );
}

/* ------------------------- clinic/:id/mchdetail --------------------------- */

export function RchClinicRecordDetailsScreen({
  basePath,
  directRecord,
}: {
  basePath: string;
  /** Link to `basePath/:id` instead of `basePath/clinic/:id`. */
  directRecord?: boolean;
}) {
  const { t } = useTranslation();
  const params = useParams();
  const navigate = useNavigate();
  const { user } = useSession();
  const requestId = Number(params.id);

  const [request, setRequest] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setError("");
      try {
        const res = await apiGet<any>("/rch/", { id: String(requestId) });
        setRequest(res.data);
      } catch (e: any) {
        // A just-deleted record sends the user back to the clinic list.
        if (e?.status === 404) navigate(basePath, { replace: true });
        else setError(e?.message || t("rch.recordLoadError"));
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [requestId, navigate, basePath, t]
  );

  useEffect(() => {
    void load();
  }, [load]);

  if (user?.role === "patient") return <Navigate to="/mch-clinic" replace />;
  if (!Number.isInteger(requestId) || requestId <= 0) return <Navigate to="/rch" replace />;
  if (loading) {
    return (
      <div className="page admin-form-page">
        <Skeleton lines={6} />
      </div>
    );
  }
  if (error || !request) {
    return (
      <div className="page admin-form-page">
        <ErrorState message={error || t("rch.recordLoadError")} onRetry={() => void load()} />
      </div>
    );
  }

  return (
    <div className="page admin-form-page">
      <div className="doctor-page-header">
        <div>
          <p className="doctor-eyebrow">{t("rch.caseNumber", { id: request.id })}</p>
          <h1>{t("rch.requestDetails")}</h1>
          <p>{rchPatientName(request)}</p>
        </div>
        <div className="doctor-header-actions">
          <Link to={user?.role === "reception" ? basePath : recordBaseOf(basePath, request.id, directRecord)} className="doctor-outline-button">
            <ArrowLeft size={16} /> {user?.role === "reception" ? "Back to Maternity" : t("rch.backToRecord")}
          </Link>
        </div>
      </div>

      <RchRecordDetails r={request} />

      <Card className="admin-table-card">
        <RchMotherInformationCard
          request={request}
          editing={editing}
          onToggleEdit={() => setEditing((value) => !value)}
          onChanged={() => {
            setEditing(false);
            void load(true);
          }}
        />
      </Card>
    </div>
  );
}

/* ----------------------- clinic/:id/:section form -------------------------- */

export function RchClinicSectionScreen({
  basePath,
  directRecord,
}: {
  basePath: string;
  /** Link to `basePath/:id` instead of `basePath/clinic/:id`. */
  directRecord?: boolean;
}) {
  const { t } = useTranslation();
  const params = useParams();
  const navigate = useNavigate();
  const { user } = useSession();
  const requestId = Number(params.id);
  const sectionDef = RCH_RECORD_SECTIONS.find((item) => item.slug === params.section);

  const [request, setRequest] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(
    async (silent = false) => {
      if (!sectionDef) return;
      if (!silent) setLoading(true);
      setError("");
      try {
        const res = await apiGet<any>("/rch/", { id: String(requestId) });
        setRequest(res.data);
      } catch (e: any) {
        // A just-deleted record sends the user back to the clinic list.
        if (e?.status === 404) navigate(basePath, { replace: true });
        else setError(e?.message || t("rch.recordLoadError"));
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [requestId, navigate, basePath, t, sectionDef]
  );

  useEffect(() => {
    void load();
  }, [load]);

  if (user?.role === "patient") return <Navigate to="/mch-clinic" replace />;
  if (!Number.isInteger(requestId) || requestId <= 0) return <Navigate to="/rch" replace />;
  if (!sectionDef) {
    // The personal form now lives in the mother-information card on mchdetail
    // and the obstetric history lives in the initial antenatal record.
    const target =
      params.section === "personal"
        ? `${recordBaseOf(basePath, requestId, directRecord)}/mchdetail`
        : params.section === "history"
          ? `${recordBaseOf(basePath, requestId, directRecord)}/initial`
          : recordBaseOf(basePath, requestId, directRecord);
    return <Navigate to={target} replace />;
  }
  if (loading) {
    return (
      <div className="page admin-form-page">
        <Skeleton lines={6} />
      </div>
    );
  }
  if (error || !request) {
    return (
      <div className="page admin-form-page">
        <ErrorState message={error || t("rch.recordLoadError")} onRetry={() => void load()} />
      </div>
    );
  }

  return (
    <div className="page admin-form-page">
      <div className="doctor-page-header">
        <div>
          <p className="doctor-eyebrow">{t("rch.caseNumber", { id: request.id })}</p>
          <h1>{rchSectionLabel(sectionDef, t)}</h1>
          <p>{rchPatientName(request)}</p>
        </div>
        <div className="doctor-header-actions">
          <Link to={recordBaseOf(basePath, request.id, directRecord)} className="doctor-outline-button">
            <ArrowLeft size={16} /> {t("rch.backToRecord")}
          </Link>
        </div>
      </div>

      <Card className="admin-table-card">
        {sectionDef.slug === "initial" ? (
          <RchInitialAntenatalForm request={request} onChanged={() => void load(true)} />
        ) : sectionDef.slug === "clinical" ? (
          <RchClinicalRecordForm request={request} onChanged={() => void load(true)} />
        ) : (
          <RchRecordEditor
            key={sectionDef.tab}
            request={request}
            onChanged={() => void load(true)}
            onlyTab={sectionDef.tab}
            blankForm
          />
        )}
      </Card>
    </div>
  );
}

/* ----------------------- clinic/:id/anc/:visitId record -------------------- */

/** One ANC visit record, reached from the ANC visit rows on the record page. */
export function RchClinicAncScreen({
  basePath,
  directRecord,
}: {
  basePath: string;
  /** Link to `basePath/:id` instead of `basePath/clinic/:id`. */
  directRecord?: boolean;
}) {
  const { t } = useTranslation();
  const params = useParams();
  const navigate = useNavigate();
  const { user } = useSession();
  const requestId = Number(params.id);
  const visitId = Number(params.visitId);

  const [request, setRequest] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setError("");
      try {
        const res = await apiGet<any>("/rch/", { id: String(requestId) });
        setRequest(res.data);
      } catch (e: any) {
        // A just-deleted record sends the user back to the clinic list.
        if (e?.status === 404) navigate(basePath, { replace: true });
        else setError(e?.message || t("rch.recordLoadError"));
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [requestId, navigate, basePath, t]
  );

  useEffect(() => {
    void load();
  }, [load]);

  if (user?.role === "patient") return <Navigate to="/mch-clinic" replace />;
  if (!Number.isInteger(requestId) || requestId <= 0) return <Navigate to="/rch" replace />;
  if (loading) {
    return (
      <div className="page admin-form-page">
        <Skeleton lines={6} />
      </div>
    );
  }
  if (error || !request) {
    return (
      <div className="page admin-form-page">
        <ErrorState message={error || t("rch.recordLoadError")} onRetry={() => void load()} />
      </div>
    );
  }

  const visits: any[] = [...(request.record?.visits ?? [])].sort(
    (a: any, b: any) => a.visit_number - b.visit_number
  );
  const visit = visits.find((item: any) => item.id === visitId);
  if (!visit) return <Navigate to={recordBaseOf(basePath, request.id, directRecord)} replace />;

  return (
    <div className="page admin-form-page">
      <div className="doctor-page-header">
        <div>
          <p className="doctor-eyebrow">{t("rch.caseNumber", { id: request.id })}</p>
          <h1>{rchVisitLabel(visit.visit_number, t)}</h1>
          <p>{rchPatientName(request)}</p>
        </div>
        <div className="doctor-header-actions">
          <Link to={recordBaseOf(basePath, request.id, directRecord)} className="doctor-outline-button">
            <ArrowLeft size={16} /> {t("rch.backToRecord")}
          </Link>
        </div>
      </div>

      <Card className="admin-table-card">
        <RchAncVisitRecord
          request={request}
          visit={visit}
          isInitial={visit.id === visits[0]?.id}
          onChanged={() => void load(true)}
        />
      </Card>
    </div>
  );
}

/* ----------------------- clinic/:id/card (RCH4 card view) ------------------- */

/** In-page RCH4 card viewer (PDF) for a clinic record. */
export function RchClinicCardScreen({
  basePath,
  directRecord,
}: {
  basePath: string;
  /** Link to `basePath/:id` instead of `basePath/clinic/:id`. */
  directRecord?: boolean;
}) {
  const { t } = useTranslation();
  const params = useParams();
  const { user } = useSession();
  const requestId = Number(params.id);
  const [src, setSrc] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!Number.isInteger(requestId) || requestId <= 0) return;
    let url = "";
    void (async () => {
      setLoading(true);
      setError("");
      try {
        const res = await http.get("/reports/rch/", { params: { id: requestId }, responseType: "blob" });
        const blob = res.data instanceof Blob ? res.data : new Blob([res.data], { type: "application/pdf" });
        url = URL.createObjectURL(blob);
        setSrc(url);
      } catch (e: any) {
        setError(e?.message || t("rch.cardOpenError"));
      } finally {
        setLoading(false);
      }
    })();
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [requestId, t]);

  if (user?.role === "patient") return <Navigate to="/mch-clinic" replace />;
  if (!Number.isInteger(requestId) || requestId <= 0) return <Navigate to="/rch" replace />;

  return (
    <div className="page admin-form-page">
      <div className="doctor-page-header">
        <div>
          <p className="doctor-eyebrow">{t("rch.eyebrow")}</p>
          <h1>{t("rch.viewCard")}</h1>
          <p>{t("rch.caseNumber", { id: requestId })}</p>
        </div>
        <div className="doctor-header-actions">
          <Link to={recordBaseOf(basePath, requestId, directRecord)} className="doctor-outline-button">
            <ArrowLeft size={16} /> {t("rch.backToRecord")}
          </Link>
        </div>
      </div>

      <Card className="admin-table-card">
        {loading ? (
          <Skeleton lines={6} />
        ) : error ? (
          <ErrorState message={error} />
        ) : (
          <iframe
            title={t("rch.viewCard")}
            src={src}
            style={{ width: "100%", minHeight: "80vh", border: "1px solid #e5e7eb", borderRadius: 8, background: "#fff" }}
          />
        )}
      </Card>
    </div>
  );
}

/* --------------------------- clinic/:id/maternity -------------------------- */

type MaternityForm = {
  status: string;
  admitted_at: string;
  delivery_date: string;
  delivery_time: string;
  delivery_place: string;
  delivery_mode: string;
  pregnancy_outcome: string;
  complications: string;
  blood_loss_ml: string;
  provider_name: string;
  provider_role: string;
  mother_condition: string;
  discharge_date: string;
  discharge_time: string;
  newborn_sex: string;
  birth_weight_kg: string;
  apgar_score_1min: string;
  apgar_score_5min: string;
  newborn_condition: string;
  newborn_notes: string;
  pnc_visit_date: string;
  pnc_mother_condition: string;
  pnc_baby_condition: string;
  family_planning_counseling: string;
  next_pnc_date: string;
  notes: string;
};

function matDay(v: unknown): string {
  if (!v) return "";
  const s = String(v);
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : "";
}

function maternityToForm(m: any): MaternityForm {
  return {
    status: m?.status || "admitted",
    admitted_at: matDay(m?.admitted_at),
    delivery_date: matDay(m?.delivery_date),
    delivery_time: m?.delivery_time ?? "",
    delivery_place: m?.delivery_place ?? "",
    delivery_mode: m?.delivery_mode ?? "",
    pregnancy_outcome: m?.pregnancy_outcome ?? "",
    complications: m?.complications ?? "",
    blood_loss_ml: m?.blood_loss_ml == null ? "" : String(m.blood_loss_ml),
    provider_name: m?.provider_name ?? "",
    provider_role: m?.provider_role ?? "",
    mother_condition: m?.mother_condition ?? "",
    discharge_date: matDay(m?.discharge_date),
    discharge_time: m?.discharge_time ?? "",
    newborn_sex: m?.newborn_sex ?? "",
    birth_weight_kg: m?.birth_weight_kg == null ? "" : String(m.birth_weight_kg),
    apgar_score_1min: m?.apgar_score_1min == null ? "" : String(m.apgar_score_1min),
    apgar_score_5min: m?.apgar_score_5min == null ? "" : String(m.apgar_score_5min),
    newborn_condition: m?.newborn_condition ?? "",
    newborn_notes: m?.newborn_notes ?? "",
    pnc_visit_date: matDay(m?.pnc_visit_date),
    pnc_mother_condition: m?.pnc_mother_condition ?? "",
    pnc_baby_condition: m?.pnc_baby_condition ?? "",
    family_planning_counseling: m?.family_planning_counseling ?? "",
    next_pnc_date: matDay(m?.next_pnc_date),
    notes: m?.notes ?? "",
  };
}

function MatField({ label, children, wide = false }: { label: string; children: any; wide?: boolean }) {
  return (
    <label className={`admin-field${wide ? " admin-field--wide" : ""}`} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <span style={{ fontSize: 13, fontWeight: 600, color: "#475569" }}>{label}</span>
      {children}
    </label>
  );
}

function MatSection({ title, subtitle, children }: { title: string; subtitle?: string; children: any }) {
  return (
    <div style={{ marginTop: 22, paddingTop: 20, borderTop: "1px solid #e8eef4" }}>
      <div style={{ marginBottom: 14 }}>
        <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: "#102033" }}>{title}</h3>
        {subtitle ? <p style={{ margin: "4px 0 0", fontSize: 14, color: "#6b7f91" }}>{subtitle}</p> : null}
      </div>
      {children}
    </div>
  );
}

export function RchClinicMaternityScreen({
  basePath,
  directRecord,
}: {
  basePath: string;
  directRecord?: boolean;
}) {
  const { t } = useTranslation();
  const params = useParams();
  const navigate = useNavigate();
  const { user } = useSession();
  const { notify } = useToast();
  const requestId = Number(params.id);

  const [request, setRequest] = useState<any>(null);
  const [form, setForm] = useState<MaternityForm>(maternityToForm(null));
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError("");
    try {
      const res = await apiGet<any>("/rch/", { id: String(requestId) });
      setRequest(res.data);
      setForm(maternityToForm(res.data?.maternity));
    } catch (e: any) {
      if (e?.status === 404) navigate(basePath, { replace: true });
      else setError(e?.message || t("rch.recordLoadError"));
    } finally {
      if (!silent) setLoading(false);
    }
  }, [requestId, navigate, basePath, t]);

  useEffect(() => { void load(); }, [load]);

  if (user?.role === "patient") return <Navigate to="/mch-clinic" replace />;
  if (!Number.isInteger(requestId) || requestId <= 0) return <Navigate to="/rch" replace />;
  if (loading) return <div className="page admin-form-page"><Skeleton lines={6} /></div>;
  if (error || !request) return <div className="page admin-form-page"><ErrorState message={error || t("rch.recordLoadError")} onRetry={() => void load()} /></div>;

  const maternity = request.maternity;
  const locked = maternity?.status === "completed";
  const isStaff = ["doctor","coordinator","admin"].includes(user?.role || "");
  const canManage = isStaff && (request.status === "accepted" || request.status === "completed");
  const readOnly = !isStaff || locked;

  function set<K extends keyof MaternityForm>(key: K, value: string) {
    setForm((c) => ({ ...c, [key]: value }));
  }

  async function save() {
    setSaving(true);
    try {
      const payload: any = { id: requestId, ...form };
      // normalize empty numeric fields
      ["blood_loss_ml","apgar_score_1min","apgar_score_5min"].forEach((k) => { if (payload[k] === "") payload[k] = null; });
      if (payload.birth_weight_kg === "") payload.birth_weight_kg = null;
      const res = await apiPost<any>("/rch/?action=save_maternity", payload);
      setRequest(res.data);
      setForm(maternityToForm(res.data?.maternity));
      notify("success", "Maternity service saved.");
    } catch (e: any) {
      notify("error", e?.message || "Unable to save maternity service.");
    } finally {
      setSaving(false);
    }
  }

  async function complete() {
    if (!window.confirm("Mark this maternity service as completed?")) return;
    setCompleting(true);
    try {
      const res = await apiPost<any>("/rch/?action=complete_maternity", { id: requestId });
      setRequest(res.data);
      setForm(maternityToForm(res.data?.maternity));
      notify("success", "Maternity service completed.");
    } catch (e: any) {
      notify("error", e?.message || "Unable to complete maternity service.");
    } finally {
      setCompleting(false);
    }
  }

  const statusTone = maternity?.status === 'completed' ? 'success' : maternity?.status === 'delivered' ? 'info' : maternity?.status === 'discharged' ? 'warning' : 'info';
  const statusLabel = String(maternity?.status || 'not started').replace('_', ' ');

  return (
    <div className="page admin-form-page">
      <div className="doctor-page-header">
        <div>
          <p className="doctor-eyebrow">{t("rch.caseNumber", { id: request.id })}</p>
          <h1>Maternity service</h1>
          <p>{rchPatientName(request)}</p>
        </div>
        <div className="doctor-header-actions">
          <Link to={recordBaseOf(basePath, request.id, directRecord)} className="doctor-outline-button">
            <ArrowLeft size={16} /> {t("rch.backToRecord")}
          </Link>
        </div>
      </div>

      {!canManage && (
        <Card className="admin-table-card">
          <div className="rch-empty-note">Accept the RCH record before starting maternity service.</div>
        </Card>
      )}

      {canManage && (
        <>
          <Card className="admin-table-card" style={{ padding: 24 }}>
            <div className="psych-section-heading" style={{ marginBottom: 0 }}>
              <span><FileText size={18} /></span>
              <div>
                <h3 style={{ margin: 0 }}>Delivery & maternity record</h3>
                <p style={{ margin: "4px 0 0" }}>Record admission, delivery, newborn and postnatal details for this mother.</p>
              </div>
              <span className={`psych-case-status psych-case-status--${statusTone}`}>{statusLabel}</span>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 12, marginTop: 20 }}>
              <div style={{ background: "#f8fafc", border: "1px solid #e8eef4", borderRadius: 14, padding: "14px 16px" }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: "#6b7f91", textTransform: "uppercase", letterSpacing: ".04em" }}>Status</div>
                <div style={{ marginTop: 6, fontSize: 18, fontWeight: 700, color: "#102033", textTransform: "capitalize" }}>{statusLabel}</div>
              </div>
              <div style={{ background: "#f8fafc", border: "1px solid #e8eef4", borderRadius: 14, padding: "14px 16px" }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: "#6b7f91", textTransform: "uppercase", letterSpacing: ".04em" }}>Admission</div>
                <div style={{ marginTop: 6, fontSize: 18, fontWeight: 700, color: "#102033" }}>{matDay(maternity?.admitted_at) || "—"}</div>
              </div>
              <div style={{ background: "#f8fafc", border: "1px solid #e8eef4", borderRadius: 14, padding: "14px 16px" }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: "#6b7f91", textTransform: "uppercase", letterSpacing: ".04em" }}>Delivery</div>
                <div style={{ marginTop: 6, fontSize: 18, fontWeight: 700, color: "#102033" }}>{matDay(maternity?.delivery_date) || "—"}</div>
              </div>
              <div style={{ background: "#f8fafc", border: "1px solid #e8eef4", borderRadius: 14, padding: "14px 16px" }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: "#6b7f91", textTransform: "uppercase", letterSpacing: ".04em" }}>Outcome</div>
                <div style={{ marginTop: 6, fontSize: 18, fontWeight: 700, color: "#102033", textTransform: "capitalize" }}>{(maternity?.pregnancy_outcome || "—").replace("_", " ")}</div>
              </div>
            </div>
          </Card>

          <Card className="admin-table-card" style={{ padding: 24 }}>
            <MatSection title="Admission & delivery" subtitle="Delivery details, provider, and mother's condition.">
              <div className="rch-form-grid">
                <MatField label="Status">
                  <select className="admin-form-input" value={form.status} disabled={readOnly} onChange={(e) => set("status", e.target.value)}>
                    <option value="admitted">Admitted</option>
                    <option value="delivered">Delivered</option>
                    <option value="discharged">Discharged</option>
                    <option value="completed">Completed</option>
                  </select>
                </MatField>
                <MatField label="Admission date"><input className="admin-form-input" type="date" value={form.admitted_at} disabled={readOnly} onChange={(e)=>set("admitted_at",e.target.value)} /></MatField>
                <MatField label="Delivery date"><input className="admin-form-input" type="date" value={form.delivery_date} disabled={readOnly} onChange={(e)=>set("delivery_date",e.target.value)} /></MatField>
                <MatField label="Delivery time"><input className="admin-form-input" type="time" value={form.delivery_time} disabled={readOnly} onChange={(e)=>set("delivery_time",e.target.value)} /></MatField>
                <MatField label="Delivery place"><input className="admin-form-input" value={form.delivery_place} disabled={readOnly} onChange={(e)=>set("delivery_place",e.target.value)} placeholder="Facility / ward" /></MatField>
                <MatField label="Delivery mode">
                  <select className="admin-form-input" value={form.delivery_mode} disabled={readOnly} onChange={(e)=>set("delivery_mode",e.target.value)}>
                    <option value="">Select</option>
                    <option value="svd">Spontaneous vaginal delivery (SVD)</option>
                    <option value="assisted">Assisted delivery</option>
                    <option value="cesarean">Cesarean section</option>
                    <option value="other">Other</option>
                  </select>
                </MatField>
                <MatField label="Pregnancy outcome">
                  <select className="admin-form-input" value={form.pregnancy_outcome} disabled={readOnly} onChange={(e)=>set("pregnancy_outcome",e.target.value)}>
                    <option value="">Select</option>
                    <option value="live_birth">Live birth</option>
                    <option value="stillbirth">Stillbirth</option>
                    <option value="miscarriage">Miscarriage</option>
                    <option value="other">Other</option>
                  </select>
                </MatField>
                <MatField label="Blood loss (ml)"><input className="admin-form-input" type="number" min="0" value={form.blood_loss_ml} disabled={readOnly} onChange={(e)=>set("blood_loss_ml",e.target.value)} placeholder="e.g. 300" /></MatField>
                <MatField label="Provider name"><input className="admin-form-input" value={form.provider_name} disabled={readOnly} onChange={(e)=>set("provider_name",e.target.value)} placeholder="Doctor / midwife name" /></MatField>
                <MatField label="Provider role"><input className="admin-form-input" value={form.provider_role} disabled={readOnly} onChange={(e)=>set("provider_role",e.target.value)} placeholder="e.g. Doctor, Midwife" /></MatField>
                <MatField label="Mother condition"><input className="admin-form-input" value={form.mother_condition} disabled={readOnly} onChange={(e)=>set("mother_condition",e.target.value)} placeholder="Stable / needs follow-up" /></MatField>
                <MatField label="Discharge date"><input className="admin-form-input" type="date" value={form.discharge_date} disabled={readOnly} onChange={(e)=>set("discharge_date",e.target.value)} /></MatField>
                <MatField label="Discharge time"><input className="admin-form-input" type="time" value={form.discharge_time} disabled={readOnly} onChange={(e)=>set("discharge_time",e.target.value)} /></MatField>
                <MatField label="Complications / notes" wide><textarea className="admin-form-input" rows={3} value={form.complications} disabled={readOnly} onChange={(e)=>set("complications",e.target.value)} placeholder="Complications, interventions, important notes" /></MatField>
              </div>
            </MatSection>

            <MatSection title="Newborn" subtitle="Baby details recorded at delivery.">
              <div className="rch-form-grid">
                <MatField label="Newborn sex">
                  <select className="admin-form-input" value={form.newborn_sex} disabled={readOnly} onChange={(e)=>set("newborn_sex",e.target.value)}>
                    <option value="">Select</option>
                    <option value="male">Male</option>
                    <option value="female">Female</option>
                    <option value="other">Other</option>
                  </select>
                </MatField>
                <MatField label="Birth weight (kg)"><input className="admin-form-input" type="number" step="0.01" min="0" value={form.birth_weight_kg} disabled={readOnly} onChange={(e)=>set("birth_weight_kg",e.target.value)} placeholder="e.g. 3.2" /></MatField>
                <MatField label="Apgar score (1 min)"><input className="admin-form-input" type="number" min="0" max="10" value={form.apgar_score_1min} disabled={readOnly} onChange={(e)=>set("apgar_score_1min",e.target.value)} /></MatField>
                <MatField label="Apgar score (5 min)"><input className="admin-form-input" type="number" min="0" max="10" value={form.apgar_score_5min} disabled={readOnly} onChange={(e)=>set("apgar_score_5min",e.target.value)} /></MatField>
                <MatField label="Newborn condition"><input className="admin-form-input" value={form.newborn_condition} disabled={readOnly} onChange={(e)=>set("newborn_condition",e.target.value)} placeholder="Stable / needs observation" /></MatField>
                <MatField label="Newborn notes" wide><textarea className="admin-form-input" rows={2} value={form.newborn_notes} disabled={readOnly} onChange={(e)=>set("newborn_notes",e.target.value)} placeholder="Resuscitation, referral, special care notes" /></MatField>
              </div>
            </MatSection>

            <MatSection title="Postnatal (PNC)" subtitle="Postnatal follow-up for mother and baby.">
              <div className="rch-form-grid">
                <MatField label="PNC visit date"><input className="admin-form-input" type="date" value={form.pnc_visit_date} disabled={readOnly} onChange={(e)=>set("pnc_visit_date",e.target.value)} /></MatField>
                <MatField label="Next PNC date"><input className="admin-form-input" type="date" value={form.next_pnc_date} disabled={readOnly} onChange={(e)=>set("next_pnc_date",e.target.value)} /></MatField>
                <MatField label="Mother condition (PNC)"><input className="admin-form-input" value={form.pnc_mother_condition} disabled={readOnly} onChange={(e)=>set("pnc_mother_condition",e.target.value)} /></MatField>
                <MatField label="Baby condition (PNC)"><input className="admin-form-input" value={form.pnc_baby_condition} disabled={readOnly} onChange={(e)=>set("pnc_baby_condition",e.target.value)} /></MatField>
                <MatField label="Family planning counseling" wide><input className="admin-form-input" value={form.family_planning_counseling} disabled={readOnly} onChange={(e)=>set("family_planning_counseling",e.target.value)} placeholder="Counseling given / method discussed" /></MatField>
                <MatField label="Additional notes" wide><textarea className="admin-form-input" rows={3} value={form.notes} disabled={readOnly} onChange={(e)=>set("notes",e.target.value)} placeholder="General maternity notes" /></MatField>
              </div>
            </MatSection>

            {!locked && (
              <div className="rch-actions" style={{ marginTop: 24, paddingTop: 20, borderTop: "1px solid #e8eef4" }}>
                <Button loading={saving} onClick={() => void save()}>Save maternity service</Button>
                {maternity && <Button variant="secondary" loading={completing} onClick={() => void complete()}>Complete maternity service</Button>}
              </div>
            )}
            {locked && (
              <div style={{ marginTop: 20, padding: "14px 16px", borderRadius: 12, background: "#ecfdf5", color: "#166534", fontWeight: 600 }}>
                This maternity service is completed and locked.
              </div>
            )}
            {!locked && !isStaff && (
              <div style={{ marginTop: 20, padding: "14px 16px", borderRadius: 12, background: "#f8fafc", color: "#475569", fontWeight: 600 }}>
                Read-only view.
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
