import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, Search, Shield } from "lucide-react";
import { searchReceptionPatients } from "../api/reception";
import { PatientInsuranceSettings } from "../components/PatientInsuranceSettings";
import { Card, EmptyState } from "../components/ui";
import { useSession } from "../state/app-context";

function safeReturnTo(value: string | null): string | null {
  if (!value) return null;
  if (!value.startsWith("/") || value.startsWith("//")) return null;
  return value;
}

type PatientOption = { id: number; first_name?: string; last_name?: string; username?: string; phone?: string };

function patientLabel(p: PatientOption): string {
  const name = [p.first_name, p.last_name].filter(Boolean).join(" ").trim();
  return name || p.username || `Patient #${p.id}`;
}

function roleBase(role: string | undefined) {
  if (role === "admin" || role === "super_admin") return "/admin/insurance-bills";
  if (role === "coordinator") return "/coordinator/insurance-bills";
  return "/reception/insurance-bills";
}

export function ReceptionInsuranceScreen({ mode = "new" }: { mode?: "new" | "patient" }) {
  const { user } = useSession();
  const base = roleBase(String(user?.role || "reception"));
  const { patientId } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const returnTo = safeReturnTo(searchParams.get("returnTo")) || base;
  const qPatientId = Number(searchParams.get("patient") || 0) || undefined;
  const qName = searchParams.get("name") || "";

  const [patientQuery, setPatientQuery] = useState(qName);
  const [patientOptions, setPatientOptions] = useState<PatientOption[]>([]);
  const [selectedPatient, setSelectedPatient] = useState<PatientOption | null>(qPatientId ? { id: qPatientId, first_name: qName } : null);
  const [searching, setSearching] = useState(false);

  const routePatientId = Number(patientId);
  const targetId = mode === "patient" && Number.isFinite(routePatientId) && routePatientId > 0
    ? routePatientId
    : (selectedPatient?.id || qPatientId);
  const targetName = selectedPatient ? patientLabel(selectedPatient) : qName;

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

  const title = mode === "patient" ? "Patient insurance" : "Add patient insurance";
  const subtitle = mode === "patient"
    ? "View, edit or add insurance details for this patient."
    : "Add or update insurance details for a patient.";

  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">{String(user?.role || "reception").charAt(0).toUpperCase() + String(user?.role || "reception").slice(1)}</p>
          <h1>{title}</h1>
          <p>{subtitle}</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <Link to={returnTo} className="treat-back-btn">
            <ArrowLeft size={16} /> Back
          </Link>
        </div>
      </div>

      {mode === "new" && !targetId && (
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
      )}

      {targetId ? (
        <PatientInsuranceSettings
          patientId={targetId}
          autoAdd
          onSaved={() => navigate(returnTo)}
        />
      ) : mode === "patient" ? (
        <Card>
          <EmptyState title="Patient not found" description="The selected patient insurance record could not be opened." />
        </Card>
      ) : (
        <Card>
          <EmptyState title="Select a patient" description="Search and select a patient to add insurance." />
        </Card>
      )}
    </div>
  );
}
