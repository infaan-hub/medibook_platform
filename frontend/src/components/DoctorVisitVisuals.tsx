import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowRight, CalendarDays, CheckCircle2, Clock3 } from "lucide-react";
import { Card } from "./ui";
import "./DoctorVisitVisuals.css";

type Props = { today: number; pending: number; accepted: number; done: number; closed: number };

export function DoctorVisitVisuals({ today, pending, accepted, done, closed }: Props) {
  const { t } = useTranslation();
  const statuses = [
    { label: t("doctor.pendingLabel"), count: pending, color: "#d38a16" },
    { label: t("doctor.acceptedLabel"), count: accepted, color: "#168f86" },
    { label: t("doctor.done"), count: done, color: "#4979d4" },
    { label: t("doctor.closed"), count: closed, color: "#a0adba" },
  ];
  const total = statuses.reduce((sum, s) => sum + s.count, 0);
  let position = 0;
  const segments = statuses.map(s => {
    const start = position;
    position += total ? s.count / total * 100 : 0;
    return `${s.color} ${start}% ${position}%`;
  });
  const steps = [
    { label: t("doctor.pendingRequests"), count: pending, icon: Clock3, tone: "pending", tab: "pending" },
    { label: t("doctor.accepted"), count: accepted, icon: CalendarDays, tone: "accepted", tab: "accepted" },
    { label: t("doctor.visitsDone"), count: done, icon: CheckCircle2, tone: "done", tab: "done" },
  ];
  return <div className="doctor-visual-grid">
    <Card className="doctor-visual-card">
      <div className="doctor-visual-heading">
        <div><h2>{t("doctor.appointmentOverview")}</h2><p>{t("doctor.statusDistributionScope", { defaultValue: "Appointment status distribution" })}</p></div>
      </div>
      <div className="doctor-visual-distribution">
        <div className="doctor-visual-ring" role="img"
          aria-label={statuses.map(s => `${s.label}: ${s.count}`).join(", ")}
          style={{ background: total ? `conic-gradient(${segments.join(", ")})` : "#e8eef2" }}>
          <div><strong>{total}</strong><span>{t("doctor.totalVisits")}</span></div>
        </div>
        <div className="doctor-visual-legend">
          {statuses.map(s => <div key={s.label}>
            <i style={{ background: s.color }} /><span>{s.label}</span><b>{s.count}</b>
          </div>)}
        </div>
      </div>
    </Card>
    <Card className="doctor-visual-card">
      <div className="doctor-visual-heading">
        <div><h2>{t("doctor.visitFlow", { defaultValue: "Visit workflow" })}</h2><p>{t("doctor.visitFlowDescription", { defaultValue: "Requests, accepted appointments and completed visits" })}</p></div>
        <Link to="/doctor/appointments" className="doctor-visual-link">{t("doctor.viewAll")} <ArrowRight size={14} /></Link>
      </div>
      <div className="doctor-visual-steps">
        {steps.map(({ label, count, icon: Icon, tone, tab }, index) => <div className="doctor-visual-step-wrap" key={tab}>
          {index > 0 && <ArrowRight className="doctor-visual-arrow" size={18} aria-hidden="true" />}
          <Link className={`doctor-visual-step doctor-visual-step--${tone}`} to={`/doctor/appointments?tab=${tab}`}>
            <Icon size={20} /><strong>{count}</strong><span>{label}</span>
          </Link>
        </div>)}
      </div>
      <div className="doctor-visual-today"><CalendarDays size={17} /><span>{t("doctor.todaysVisits")}</span><b>{today}</b></div>
    </Card>
  </div>;
}
