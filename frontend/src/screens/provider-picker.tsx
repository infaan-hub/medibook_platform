import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, Check, Search, Shield } from "lucide-react";
import { INSURANCE_PROVIDERS } from "../api/insurance";
import { Card } from "../components/ui";

function safeReturnTo(value: string | null): string {
  if (!value) return "/insurance/new";
  if (!value.startsWith("/") || value.startsWith("//")) return "/insurance/new";
  return value;
}

export function ProviderPickerScreen() {
  const [sp] = useSearchParams();
  const navigate = useNavigate();
  const returnTo = safeReturnTo(sp.get("returnTo"));
  const current = (sp.get("current") || "").trim().toLowerCase();
  const [q, setQ] = useState("");

  const items = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return [...INSURANCE_PROVIDERS];
    return INSURANCE_PROVIDERS.filter((p) => p.toLowerCase().includes(needle));
  }, [q]);

  function choose(provider: string) {
    const url = new URL(returnTo, window.location.origin);
    url.searchParams.set("provider", provider);
    navigate(`${url.pathname}${url.search}${url.hash}`, { replace: true });
  }

  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">Patient</p>
          <h1>Insurer / provider</h1>
          <p>Select an insurer or provider. Your choice will be applied automatically.</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <Link to={returnTo} className="treat-back-btn"><ArrowLeft size={16} /> Back</Link>
        </div>
      </div>

      <Card className="admin-table-card">
        <div className="admin-card-heading">
          <div>
            <h2 style={{ display: "flex", alignItems: "center", gap: 8 }}><Shield size={18} /> All insurers / providers</h2>
            <p>Tap a provider to select it.</p>
          </div>
        </div>

        <label className="field" style={{ marginBottom: 12 }}>
          <span className="field__label">Search provider</span>
          <div style={{ display: "flex", alignItems: "center", gap: 8, border: "1px solid #dbe3ef", borderRadius: 10, padding: "10px 12px", background: "#fff" }}>
            <Search size={16} color="#64748b" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search insurer/provider..."
              style={{ border: "none", outline: "none", width: "100%", background: "transparent" }}
            />
          </div>
        </label>

        <div style={{ display: "grid", gap: 8 }}>
          {items.map((provider) => {
            const selected = current === provider.toLowerCase();
            return (
              <button
                key={provider}
                type="button"
                onClick={() => choose(provider)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                  width: "100%",
                  textAlign: "left",
                  padding: "12px 14px",
                  borderRadius: 10,
                  border: selected ? "1px solid #09A99E" : "1px solid #e2e8f0",
                  background: selected ? "#f0fdfa" : "#fff",
                  color: "#0f172a",
                  cursor: "pointer",
                }}
              >
                <span style={{ fontWeight: selected ? 700 : 500 }}>{provider}</span>
                {selected ? <Check size={16} color="#09A99E" /> : null}
              </button>
            );
          })}
          {items.length === 0 && <p style={{ color: "#64748b", margin: 0 }}>No provider found.</p>}
        </div>
      </Card>
    </div>
  );
}
