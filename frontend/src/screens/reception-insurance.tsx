import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, Plus, Search, Shield } from "lucide-react";
import { listAllInsuranceProfiles, type PatientInsuranceProfile } from "../api/insurance";
import { searchReceptionPatients } from "../api/reception";
import { PatientInsuranceSettings } from "../components/PatientInsuranceSettings";
import { Card, EmptyState, ErrorState, Skeleton } from "../components/ui";

function safeReturnTo(value: string | null): string | null {
  if (!value) return null;
  if (!value.startsWith("/") || value.startsWith("//")) return null;
  return value;
}

function fmtDate(v: string | null | undefined): string {
  if (!v) return "-";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString();
}

type PatientOption = { id: number; first_name?: string; last_name?: string; username?: string; phone?: string };

function patientLabel(p: PatientOption): string {
  const name = [p.first_name, p.last_name].filter(Boolean).join(" ").trim();
  return name || p.username || `Patient #${p.id}`;
}

export function ReceptionInsuranceScreen({ mode = "list" }: { mode?: "list" | "new" }) {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const returnTo = safeReturnTo(searchParams.get("returnTo"));
  const qPatientId = Number(searchParams.get("patient") || 0) || undefined;
  const qName = searchParams.get("name") || "";

  const [rows, setRows] = useState<PatientInsuranceProfile[]>([]);
  const [loading, setLoading] = useState(mode === "list");
  const [error, setError] = useState<string | null>(null);

  const [patientQuery, setPatientQuery] = useState(qName);
  const [patientOptions, setPatientOptions] = useState<PatientOption[]>([]);
  const [selectedPatient, setSelectedPatient] = useState<PatientOption | null>(qPatientId ? { id: qPatientId, first_name: qName } : null);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    if (mode !== "list") return;
    let active = true;
    setLoading(true);
    listAllInsuranceProfiles()
      .then((res) => {
        if (!active) return;
        setRows(Array.isArray(res.data) ? res.data : []);
        setError(null);
      })
      .catch((e: any) => {
        if (active) setError(e?.message || "Could not load insurance profiles.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [mode]);

  async function doSearch() {
    const q = patientQuery.trim();
    if (!q) { setPatientOptions([]); return; }
    setSearching(true);
    try {
      const res = await searchReceptionPatients(q);
      setPatientOptions(Array.isArray(res.data) ? res.data : []);
    } catch {
      setPatientOptions([]);
    } finally {
      setSearching(false);
    }
  }

  const targetId = selectedPatient?.id || qPatientId;
  const targetName = selectedPatient ? patientLabel(selectedPatient) : qName;

  if (mode === "new") {
    return (
      <div className="admin-workspace">
        <div className="admin-page-header">
          <div>
            <p className="admin-eyebrow">Reception</p>
            <h1>Add patient insurance</h1>
            <p>Add or update insurance details for a patient.</p>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <Link to={returnTo || "/reception/insurance"} className="treat-back-btn">
              <ArrowLeft size={16} /> {returnTo ? "Back" : "Back to insurance"}
            </Link>
          </div>
        </div>

        <Card className="admin-chart-card" style={{ marginBottom: 16 }}>
          <div className="admin-card-heading">
            <div>
              <h2>Select patient</h2>
              <p>Search and select the patient whose insurance you want to add.</p>
            </div>
            <Search size={19} />
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-end" }}>
            <label className="admin-field" style={{ flex: "1 1 220px" }}>
              <span>Patient name / phone / username</span>
              <input
                value={patientQuery}
                onChange={(e) => setPatientQuery(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void doSearch(); } }}
                placeholder="Search patient..."
              />
            </label>
            <button type="button" className="admin-outline-button" onClick={() => void doSearch()} disabled={searching}>
              {searching ? "Searching..." : "Search"}
            </button>
          </div>
          {patientOptions.length > 0 && (
            <div style={{ display: "grid", gap: 8, marginTop: 12 }}>
              {patientOptions.slice(0, 8).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="admin-outline-button"
                  style={{ justifyContent: "space-between", textAlign: "left" }}
                  onClick={() => { setSelectedPatient(p); setPatientOptions([]); setPatientQuery(patientLabel(p)); }}
                >
                  <span>{patientLabel(p)}</span>
                  <span style={{ opacity: 0.7, fontSize: 12 }}>{p.phone || p.username || `#${p.id}`}</span>
                </button>
              ))}
            </div>
          )}
          {selectedPatient && (
            <p style={{ marginTop: 10, fontSize: 13 }}><strong>Selected:</strong> {patientLabel(selectedPatient)} (#{selectedPatient.id})</p>
          )}
        </Card>

        {targetId ? (
          <PatientInsuranceSettings
            patientId={targetId}
            autoAdd
            onSaved={returnTo ? () => navigate(returnTo) : undefined}
          />
        ) : (
          <Card>
            <EmptyState title="Select a patient" description="Search and select a patient to add insurance." />
          </Card>
        )}
      </div>
    );
  }

  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">Reception</p>
          <h1>Patient insurance</h1>
          <p>View patients with insurance and add insurance for a patient.</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <Link
            to="/reception/insurance/new"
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
        </div>
      </div>

      <Card className="admin-table-card">
        <div className="admin-card-heading">
          <div>
            <h2 style={{ display: "flex", alignItems: "center", gap: 8 }}><Shield size={18} /> Insured patients</h2>
            <p>Patients with saved insurance profiles.</p>
          </div>
        </div>

        {loading ? (
          <Skeleton lines={5} />
        ) : error ? (
          <ErrorState message={error} />
        ) : rows.length === 0 ? (
          <EmptyState title="No insurance profiles" description="No patient insurance profiles have been added yet." />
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
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => (
                  <tr key={p.id}>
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
                    <td>
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                        <Link className="admin-outline-button" to={`/reception/insurance/new?patient=${p.patient_id}&name=${encodeURIComponent(p.patient_name || `Patient #${p.patient_id}`)}`}>Edit/Add</Link>
                      </div>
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
