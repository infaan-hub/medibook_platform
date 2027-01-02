/**
 * MediBook root (PHASE 5 - React Authentication).
 * Providers -> routes. Guest-only screens render without the app shell;
 * every app screen sits behind RequireSession (+ RequireRole/RequirePatient
 * for finer role slices). Guests never reach the shell without a login.
 * The Splash hides once the boot probe resolves.
 * PHASE 18: React.lazy + Suspense for code splitting.
 * PHASE 21: Onboarding shown only on first visit; auto-login on return.
 */

import { Suspense, lazy, useEffect, useState } from "react";
import { BrowserRouter, Navigate, Outlet, Route, Routes } from "react-router-dom";
import "./i18n";
import { registerServiceWorker } from "./lib/pwa";
import { isStandalonePWA } from "./lib/platform";
import { AppShell } from "./components/AppShell";
import { DashboardRoute } from "./components/DashboardRoute";
import { RequireGuest, RequirePatient, RequireRole, RequireSession, launchPath } from "./components/guards";
import { SplashScreen, UpdatePrompt } from "./components/Splash";
import { Spinner } from "./components/ui";
import { ToastViewport } from "./components/ToastViewport";
import {
  ForgotPasswordScreen,
  LoginScreen,
  OnboardingScreen,
  RegisterScreen,
  ResetPasswordScreen,
  WelcomeScreen,
} from "./screens/auth";
import { SettingsScreen } from "./screens/patient";
import { ProfileScreen } from "./screens/profile";
import { SessionProvider, ToastProvider, useSession } from "./state/app-context";
import { RealtimeProvider } from "./realtime/RealtimeProvider";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { NotificationGate } from "./components/NotificationGate";

const CHUNK_RECOVERY_PARAM = "__chunk_recovery";

function clearChunkRecoveryMarker(): void {
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has(CHUNK_RECOVERY_PARAM)) return;
    url.searchParams.delete(CHUNK_RECOVERY_PARAM);
    window.history.replaceState(window.history.state, "", url.toString());
  } catch {
    // Recovery is best-effort; the app should still render if URL state is unavailable.
  }
}

/** Reload the current route once with a fresh document URL after stale chunks. */
function reloadOnceForChunkError(): boolean {
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has(CHUNK_RECOVERY_PARAM)) return false;
    url.searchParams.set(CHUNK_RECOVERY_PARAM, String(Date.now()));
    window.location.replace(url.toString());
    return true;
  } catch {
    return false;
  }
}

/**
 * Lazy load with retry on ChunkLoadError.
 * Retries up to 3 times with exponential backoff.
 */
function lazyWithRetry<T extends React.ComponentType<any>>(
  importFn: () => Promise<{ default: T }>,
  maxRetries = 3
) {
  return lazy(async () => {
    let lastError: Error;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const module = await importFn();
        clearChunkRecoveryMarker();
        return module;
      } catch (error) {
        lastError = error as Error;
        // Check if it's a chunk load error
        const isChunkError = error instanceof Error && 
          (error.name === 'ChunkLoadError' || 
           error.message.includes('ChunkLoadError') ||
           error.message.includes('Loading chunk') ||
           error.message.includes('chunk') && error.message.includes('failed'));
        
        if (!isChunkError) {
          throw error;
        }
        if (attempt === maxRetries) {
          reloadOnceForChunkError();
          throw error;
        }
        // Wait before retry with exponential backoff
        await new Promise(resolve => setTimeout(resolve, 1000 * Math.pow(2, attempt)));
      }
    }
    throw lastError!;
  });
}

/* ---- Lazy-loaded page groups (PHASE 18 code splitting) ---- */

const HomeScreen = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.HomeScreen })));
const NotFoundPage = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.NotFoundPage })));
const DoctorsPage = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.DoctorsPage })));
const ListDoctorsPage = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.ListDoctorsPage })));
const DoctorProfileScreen = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.DoctorProfileScreen })));
const BookingScreen = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.BookingScreen })));
const BookingSuccessScreen = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.BookingSuccessScreen })));
const RescheduleScreen = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.RescheduleScreen })));
const AppointmentsListScreen = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.AppointmentsListScreen })));
const AppointmentDetailScreen = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.AppointmentDetailScreen })));
const DoctorDashboardScreen = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.DoctorDashboardScreen })));
const DoctorAppointmentsScreen = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.DoctorAppointmentsScreen })));
const DoctorHomeVisitProcedureScreen = lazyWithRetry(() => import("./screens/doctor-home-visit-procedure").then((m) => ({ default: m.DoctorHomeVisitProcedureScreen })));
const DoctorAppointmentCompletionScreen = lazyWithRetry(() => import("./screens/doctor-appointment-completion").then((m) => ({ default: m.DoctorAppointmentCompletionScreen })));
const DoctorMedicalTreatmentScreen = lazyWithRetry(() => import("./screens/doctor-medical-treatment").then((m) => ({ default: m.DoctorMedicalTreatmentScreen })));
const DoctorAvailabilityScreen = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.DoctorAvailabilityScreen })));
const DoctorPersonalScreen = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.DoctorPersonalScreen })));
const DoctorPersonalSpecialtiesScreen = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.DoctorPersonalSpecialtiesScreen })));
const DoctorOnboardingScreen = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.DoctorOnboardingScreen })));
const NotificationsScreen = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.NotificationsScreen })));
const CoordinatorScreen = lazyWithRetry(() => import("./screens/coordinator").then((m) => ({ default: m.CoordinatorScreen })));
const CoordinatorStaffScreen = lazyWithRetry(() => import("./screens/coordinator-staff").then((m) => ({ default: m.CoordinatorStaffScreen })));
const ReceptionDashboardScreen = lazyWithRetry(() => import("./screens/reception-dashboard").then((m) => ({ default: m.ReceptionDashboardScreen })));
const ReceptionQueueDetailScreen = lazyWithRetry(() => import("./screens/reception-dashboard").then((m) => ({ default: m.ReceptionQueueDetailScreen })));
const ReceptionIpdScreen = lazyWithRetry(() => import("./screens/ipd").then((m) => ({ default: m.ReceptionIpdScreen })));
const IpdAdmissionListScreen = lazyWithRetry(() => import("./screens/ipd").then((m) => ({ default: m.IpdAdmissionListScreen })));
const IpdAdmitFormScreen = lazyWithRetry(() => import("./screens/ipd").then((m) => ({ default: m.IpdAdmitFormScreen })));
const IpdPatientNewScreen = lazyWithRetry(() => import("./screens/ipd").then((m) => ({ default: m.IpdPatientNewScreen })));
const IpdDoctorPatientDetailScreen = lazyWithRetry(() => import("./screens/ipd-doctor").then((m) => ({ default: m.IpdDoctorPatientDetailScreen })));
const IpdResultsScreen = lazyWithRetry(() => import("./screens/ipd-doctor").then((m) => ({ default: m.IpdResultsScreen })));
const IpdNursePatientDetailScreen = lazyWithRetry(() => import("./screens/ipd-nurse").then((m) => ({ default: m.IpdNursePatientDetailScreen })));
const IpdAdmissionActionScreen = lazyWithRetry(() => import("./screens/ipd-appointment").then((m) => ({ default: m.IpdAdmissionActionScreen })));
const NurseTasksScreen = lazyWithRetry(() => import("./screens/nurse-worklist").then((m) => ({ default: m.NurseTasksScreen })));
const NurseNotesScreen = lazyWithRetry(() => import("./screens/nurse-notes").then((m) => ({ default: m.NurseNotesScreen })));
const NurseProcedureScreen = lazyWithRetry(() => import("./screens/nurse-procedure").then((m) => ({ default: m.NurseProcedureScreen })));
const NurseProcedureDetailScreen = lazyWithRetry(() => import("./screens/nurse-procedure").then((m) => ({ default: m.NurseProcedureDetailScreen })));
const NurseProcedureRequestScreen = lazyWithRetry(() => import("./screens/nurse-procedure").then((m) => ({ default: m.NurseProcedureRequestScreen })));

const NurseTreatmentTaskScreen = lazyWithRetry(() => import("./screens/nurse-treatment-task").then((m) => ({ default: m.NurseTreatmentTaskScreen })));
const NurseVitalTaskScreen = lazyWithRetry(() => import("./screens/nurse-vital-task").then((m) => ({ default: m.NurseVitalTaskScreen })));
const NurseTreatmentAssessScreen = lazyWithRetry(() => import("./screens/nurse-treatment-task").then((m) => ({ default: m.NurseTreatmentAssessScreen })));
const PharmacyScreen = lazyWithRetry(() => import("./screens/pharmacy").then((m) => ({ default: m.PharmacyScreen })));
const VisitBillingScreen = lazyWithRetry(() => import("./screens/visit-billing").then((m) => ({ default: m.VisitBillingScreen })));
const ReceptionPharmacyBillingScreen = lazyWithRetry(() => import("./screens/reception-pharmacy-billing").then((m) => ({ default: m.ReceptionPharmacyBillingScreen })));
const ReceptionDischargeSummaryScreen = lazyWithRetry(() => import("./screens/reception-discharge-summary").then((m) => ({ default: m.ReceptionDischargeSummaryScreen })));
const ReceptionInsuranceBillsScreen = lazyWithRetry(() => import("./screens/reception-insurance-bills").then((m) => ({ default: m.ReceptionInsuranceBillsScreen })));
const ReceptionInsuranceBillDetailScreen = lazyWithRetry(() => import("./screens/reception-insurance-bills").then((m) => ({ default: m.ReceptionInsuranceBillDetailScreen })));
const ReceptionInsuranceScreen = lazyWithRetry(() => import("./screens/reception-insurance").then((m) => ({ default: m.ReceptionInsuranceScreen })));
const MyVisitBillsScreen = lazyWithRetry(() => import("./screens/my-visit-bills").then(m => ({ default: m.MyVisitBillsScreen })));
const PatientInsuranceScreen = lazyWithRetry(() => import("./screens/patient-insurance").then(m => ({ default: m.PatientInsuranceScreen })));
const ProviderPickerScreen = lazyWithRetry(() => import("./screens/provider-picker").then((m) => ({ default: m.ProviderPickerScreen })));
const VisitWorkspaceScreen = lazyWithRetry(() => import("./screens/visit-workspace").then(m => ({ default: m.VisitWorkspaceScreen })));
const AppointmentCheckInScreen = lazyWithRetry(() => import("./screens/visit-workspace").then(m => ({ default: m.AppointmentCheckInScreen })));
const PharmacyBillingDetailScreen = lazyWithRetry(() => import("./screens/pharmacy").then((m) => ({ default: m.PharmacyBillingDetailScreen })));
const MedicinesListScreen = lazyWithRetry(() => import("./screens/medicines").then((m) => ({ default: m.MedicinesListScreen })));
const MedicineNewScreen = lazyWithRetry(() => import("./screens/medicines").then((m) => ({ default: m.MedicineNewScreen })));
const GenericPickerScreen = lazyWithRetry(() => import("./screens/medicines").then((m) => ({ default: m.GenericPickerScreen })));
const MedicineDetailScreen = lazyWithRetry(() => import("./screens/medicines").then((m) => ({ default: m.MedicineDetailScreen })));
const StockScreen = lazyWithRetry(() => import("./screens/medicines").then((m) => ({ default: m.StockScreen })));
const CheckoutScreen = lazyWithRetry(() => import("./screens/medicines").then((m) => ({ default: m.CheckoutScreen })));
const MedicinePickerScreen = lazyWithRetry(() => import("./screens/medicines").then((m) => ({ default: m.MedicinePickerScreen })));
const EquipmentListScreen = lazyWithRetry(() => import("./screens/equipment").then((m) => ({ default: m.EquipmentListScreen })));
const EquipmentDetailScreen = lazyWithRetry(() => import("./screens/equipment").then((m) => ({ default: m.EquipmentDetailScreen })));
const IpdDoctorTreatmentNewScreen = lazyWithRetry(() => import("./screens/ipd-doctor").then((m) => ({ default: m.IpdDoctorTreatmentNewScreen })));
const IpdDoctorMedicalTreatmentScreen = lazyWithRetry(() => import("./screens/ipd-doctor").then((m) => ({ default: m.IpdDoctorMedicalTreatmentScreen })));
const IpdDoctorHistoryScreen = lazyWithRetry(() => import("./screens/ipd-doctor").then((m) => ({ default: m.IpdDoctorHistoryScreen })));
const NurseDashboardScreen = lazyWithRetry(() => import("./screens/nurse-dashboard").then((m) => ({ default: m.NurseDashboardScreen })));
const LabDashboardScreen = lazyWithRetry(() => import("./screens/lab-dashboard").then((m) => ({ default: m.LabDashboardScreen })));
const LabOrderDetailScreen = lazyWithRetry(() => import("./screens/lab-order-detail").then((m) => ({ default: m.LabOrderDetailScreen })));
const LabOrderEquipScreen = lazyWithRetry(() => import("./screens/lab-order-equip").then((m) => ({ default: m.LabOrderEquipScreen })));
const PsychotherapyScreen = lazyWithRetry(() => import("./screens/psychotherapy").then((m) => ({ default: m.PsychotherapyScreen })));
const PsychotherapyRequestScreen = lazyWithRetry(() => import("./screens/psychotherapy-request").then((m) => ({ default: m.PsychotherapyRequestScreen })));
const PsychotherapySuccessScreen = lazyWithRetry(() => import("./screens/psychotherapy-success").then((m) => ({ default: m.PsychotherapySuccessScreen })));
const CoordinatorPsychotherapyScreen = lazyWithRetry(() => import("./screens/coordinator-psychotherapy").then((m) => ({ default: m.CoordinatorPsychotherapyScreen })));
const DoctorPsychotherapyScreen = lazyWithRetry(() => import("./screens/doctor-psychotherapy").then((m) => ({ default: m.DoctorPsychotherapyScreen })));
const AdminDashboardScreen = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.AdminDashboardScreen })));
const AdminUsersScreen = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.AdminUsersScreen })));
const AdminDoctorsScreen = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.AdminDoctorsScreen })));
const AdminDoctorDetailScreen = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.AdminDoctorDetailScreen })));
const AdminCreateUserScreen = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.AdminCreateUserScreen })));
const AdminCreateDoctorScreen = lazyWithRetry(() => import("./screens/admin-dashboard").then((m) => ({ default: m.AdminCreateDoctorScreen as any })));
const AdminAuditScreen = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.AdminAuditScreen })));
const AdminAppointmentsScreen = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.AdminAppointmentsScreen })));
const AdminPsychotherapyScreen = lazyWithRetry(() => import("./screens/admin-psychotherapy").then((m) => ({ default: m.AdminPsychotherapyScreen })));
const MchClinicScreen = lazyWithRetry(() => import("./screens/mch-clinic").then((m) => ({ default: m.MchClinicScreen })));
const RchEntryRedirect = lazyWithRetry(() => import("./screens/rch-clinic").then((m) => ({ default: m.RchEntryRedirect })));
const RchClinicListScreen = lazyWithRetry(() => import("./screens/rch-clinic").then((m) => ({ default: m.RchClinicListScreen })));
const RchClinicDetailScreen = lazyWithRetry(() => import("./screens/rch-clinic").then((m) => ({ default: m.RchClinicDetailScreen })));
const RchClinicRecordDetailsScreen = lazyWithRetry(() => import("./screens/rch-clinic").then((m) => ({ default: m.RchClinicRecordDetailsScreen })));
const RchClinicSectionScreen = lazyWithRetry(() => import("./screens/rch-clinic").then((m) => ({ default: m.RchClinicSectionScreen })));
const RchClinicAncScreen = lazyWithRetry(() => import("./screens/rch-clinic").then((m) => ({ default: m.RchClinicAncScreen })));
const RchClinicCardScreen = lazyWithRetry(() => import("./screens/rch-clinic").then((m) => ({ default: m.RchClinicCardScreen })));
const RchClinicMaternityScreen = lazyWithRetry(() => import("./screens/rch-clinic").then((m) => ({ default: m.RchClinicMaternityScreen })));
const ReceptionMaternityScreen = lazyWithRetry(() => import("./screens/reception-maternity").then((m) => ({ default: m.ReceptionMaternityScreen })));
const RchRegisterScreen = lazyWithRetry(() => import("./screens/rch-register").then((m) => ({ default: m.RchRegisterScreen })));
const PhysiotherapyListScreen = lazyWithRetry(() => import("./screens/physiotherapy").then((m) => ({ default: m.PhysiotherapyListScreen })));
const PhysiotherapyDetailScreen = lazyWithRetry(() => import("./screens/physiotherapy").then((m) => ({ default: m.PhysiotherapyDetailScreen })));
const PhysiotherapyInfoScreen = lazyWithRetry(() => import("./screens/physiotherapy").then((m) => ({ default: m.PhysiotherapyInfoScreen })));
const PhysiotherapySubScreen = lazyWithRetry(() => import("./screens/physiotherapy").then((m) => ({ default: m.PhysiotherapySubScreen })));
const PhysiotherapyRegisterScreen = lazyWithRetry(() => import("./screens/physiotherapy").then((m) => ({ default: m.PhysiotherapyRegisterScreen })));
const PhysiotherapyPatientScreen = lazyWithRetry(() => import("./screens/physiotherapy").then((m) => ({ default: m.PhysiotherapyPatientScreen })));
const SpecialtyListPage = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.SpecialtyListPage })));
const SpecialtyDetailPage = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.SpecialtyDetailPage })));
const HospitalListPage = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.HospitalListPage })));
const HospitalDetailPage = lazyWithRetry(() => import("./screens").then((m) => ({ default: m.HospitalDetailPage })));
const VisitHistoryPage = lazyWithRetry(() => import("./screens/visit-history").then((m) => ({ default: m.default })));
const PatientEmergencyScreen = lazyWithRetry(() => import("./screens/emergency").then((m) => ({ default: m.PatientEmergencyScreen })));
const DoctorEmergencyScreen = lazyWithRetry(() => import("./screens/emergency").then((m) => ({ default: m.DoctorEmergencyScreen })));

function PageFallback() {
  return (
    <div className="page" style={{ display: "grid", placeItems: "center", minHeight: "40vh" }}>
      <Spinner size={32} label="Loading page" />
    </div>
  );
}

/**
 * First-run flag (Ã‚Â§21 onboarding). Written by `OnboardingScreen` when the
 * carousel is finished or skipped, and deliberately kept across logout so a
 * returning visitor lands on /login instead of the carousel again.
 */
const ONBOARDED_KEY = "medibook_onboarding_completed";

function hasOnboarded(): boolean {
  try {
    return localStorage.getItem(ONBOARDED_KEY) === "1";
  } catch {
    // Storage unavailable (private mode) - never block the sign-in screen.
    return true;
  }
}

/**
 * The root route is deliberately unguarded.  It resolves the launch destination
 * before a guest can reach RequireSession (which would otherwise redirect to login).
 *
 *   already signed in       -> that role's home (no onboarding, no welcome)
 *   first ever visit        -> /onboarding -> /onboarding/welcome (sign up / sign in)
 *   signed out, seen before -> /login
 */
function LaunchRoute() {
  const { status, user } = useSession();
  // In a web browser (not installed PWA), guests land on the home screen
  // instead of being pushed to login. Installed apps keep the original flow.
  if (!isStandalonePWA() && status === "guest") {
    return <Navigate to="/dashboard" replace />;
  }
  const destination = launchPath(status, user, hasOnboarded());
  if (!destination) return null;
  return <Navigate to={destination} replace />;
}

/** Keep the splash visible until both its minimum duration and session restore finish. */
function LaunchSplash({ timerComplete }: { timerComplete: boolean }) {
  const { status } = useSession();
  return <SplashScreen hidden={timerComplete && status !== "booting"} />;
}

/**
 * Blocking notification prompt on first load (Phase 2). Mounted once at the
 * app root so guests never see it and it never stacks on a screen's own UI.
 */
function NotificationGateRoot() {
  const { status, user } = useSession();
  return <NotificationGate userId={status === "authed" && user ? user.id : null} />;
}

const CoordinatorPharmacyHomeScreen = lazyWithRetry(() => import("./screens/coordinator-pharmacy").then((m) => ({ default: m.CoordinatorPharmacyHomeScreen })));
const CoordinatorPharmacyStocksScreen = lazyWithRetry(() => import("./screens/coordinator-pharmacy").then((m) => ({ default: m.CoordinatorPharmacyStocksScreen })));
const CoordinatorPharmacyBillsScreen = lazyWithRetry(() => import("./screens/coordinator-pharmacy").then((m) => ({ default: m.CoordinatorPharmacyBillsScreen })));
const CoordinatorPharmacyBillDetailScreen = lazyWithRetry(() => import("./screens/coordinator-pharmacy").then((m) => ({ default: m.CoordinatorPharmacyBillDetailScreen })));
const CoordinatorPharmacyReportsScreen = lazyWithRetry(() => import("./screens/coordinator-pharmacy").then((m) => ({ default: m.CoordinatorPharmacyReportsScreen })));
const CoordinatorIpdbillingListScreen = lazyWithRetry(() => import("./screens/coordinator-ipd-billing").then((m) => ({ default: m.CoordinatorIpdbillingListScreen })));
const CoordinatorIpdbillingDetailScreen = lazyWithRetry(() => import("./screens/coordinator-ipd-billing").then((m) => ({ default: m.CoordinatorIpdbillingDetailScreen })));
const AdminRoleAccountsScreen = lazyWithRetry(() => import("./screens/admin-accounts").then((m) => ({ default: m.AdminRoleAccountsScreen })));
const AdminAccountDetailScreen = lazyWithRetry(() => import("./screens/admin-accounts").then((m) => ({ default: m.AdminAccountDetailScreen })));
const AdminChargesHomeScreen = lazyWithRetry(() => import("./screens/admin-charges").then((m) => ({ default: m.AdminChargesHomeScreen })));
const AdminConsultChargeScreen = lazyWithRetry(() => import("./screens/admin-charges").then((m) => ({ default: m.AdminConsultChargeScreen })));
const AdminConsultChargeDetailScreen = lazyWithRetry(() => import("./screens/admin-charges").then((m) => ({ default: m.AdminConsultChargeDetailScreen })));
const AdminStayChargeScreen = lazyWithRetry(() => import("./screens/admin-charges").then((m) => ({ default: m.AdminStayChargeScreen })));
const AdminMedicineChargesScreen = lazyWithRetry(() => import("./screens/admin-charges").then((m) => ({ default: m.AdminMedicineChargesScreen })));
const AdminMedicineChargeDetailScreen = lazyWithRetry(() => import("./screens/admin-charges").then((m) => ({ default: m.AdminMedicineChargeDetailScreen })));
const AdminProcedureEquipChargesScreen = lazyWithRetry(() => import("./screens/admin-charges").then((m) => ({ default: m.AdminProcedureEquipChargesScreen })));
const AdminProcedureEquipChargeDetailScreen = lazyWithRetry(() => import("./screens/admin-charges").then((m) => ({ default: m.AdminProcedureEquipChargeDetailScreen })));
const AdminTestVitalChargesScreen = lazyWithRetry(() => import("./screens/admin-charges").then((m) => ({ default: m.AdminTestVitalChargesScreen })));
const AdminHomeServiceChargeScreen = lazyWithRetry(() => import("./screens/admin-charges").then((m) => ({ default: m.AdminHomeServiceChargeScreen })));
const AdminRchChargeScreen = lazyWithRetry(() => import("./screens/admin-charges").then((m) => ({ default: m.AdminRchChargeScreen })));
const AdminPsychologicalChargeScreen = lazyWithRetry(() => import("./screens/admin-charges").then((m) => ({ default: m.AdminPsychologicalChargeScreen })));
const AdminPhysiotherapyChargeScreen = lazyWithRetry(() => import("./screens/admin-charges").then((m) => ({ default: m.AdminPhysiotherapyChargeScreen })));
const AdminEmergencyChargeScreen = lazyWithRetry(() => import("./screens/admin-charges").then((m) => ({ default: m.AdminEmergencyChargeScreen })));

export default function App() {
  const [booted, setBooted] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setBooted(true), 5000);
    registerServiceWorker();
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <ErrorBoundary>
    <BrowserRouter>
      <SessionProvider>
        <ToastProvider>
          <RealtimeProvider>
          <LaunchSplash timerComplete={booted} />
          <Suspense fallback={<PageFallback />}>
            <Routes>
              <Route path="/" element={<LaunchRoute />} />
              <Route path="/dashboard" element={<DashboardRoute><HomeScreen /></DashboardRoute>} />
              {/* Guest-only screens (no app shell). Signed-in users bounce to
                  their own home, so /onboarding and /onboarding/welcome stay
                  first-run only. */}
              <Route
                path="/onboarding"
                element={
                  <RequireGuest>
                    <OnboardingScreen />
                  </RequireGuest>
                }
              />
              {/* Welcome (sign up / sign in) lives inside the onboarding flow. */}
              <Route
                path="/onboarding/welcome"
                element={
                  <RequireGuest>
                    <WelcomeScreen />
                  </RequireGuest>
                }
              />
              {/* Legacy /welcome bookmark -> the onboarding flow. */}
              <Route
                path="/welcome"
                element={<Navigate to="/onboarding/welcome" replace />}
              />
              <Route
                path="/login"
                element={
                  <RequireGuest>
                    <LoginScreen />
                  </RequireGuest>
                }
              />
              {/* /signin is the canonical sign-out landing: always guest-only. */}
              <Route
                path="/signin"
                element={
                  <RequireGuest>
                    <LoginScreen />
                  </RequireGuest>
                }
              />
              <Route
                path="/register"
                element={
                  <RequireGuest>
                    <RegisterScreen />
                  </RequireGuest>
                }
              />
              <Route
                path="/forgot-password"
                element={
                  <RequireGuest>
                    <ForgotPasswordScreen />
                  </RequireGuest>
                }
              />
              <Route
                path="/reset-password"
                element={
                  <RequireGuest>
                    <ResetPasswordScreen />
                  </RequireGuest>
                }
              />
              {/* Authenticated app screens (inside the shell).
                  RequireSession: must be signed in AND allowed on this path
                  prefix - roles stay independent on refresh and deep links. */}
              <Route
                element={
                  <RequireSession>
                    <AppShell>
                      <Outlet />
                    </AppShell>
                  </RequireSession>
                }
              >
                <Route path="/doctors" element={<RequirePatient><DoctorsPage /></RequirePatient>} />
                <Route path="/list-doctors" element={<RequirePatient><ListDoctorsPage /></RequirePatient>} />
                <Route path="/home-visit/doctor" element={<RequirePatient><DoctorsPage /></RequirePatient>} />
                <Route path="/home-visit/doctors/:id" element={<RequirePatient><DoctorProfileScreen /></RequirePatient>} />
                <Route path="/home-visit/booking/:id" element={<RequirePatient><BookingScreen /></RequirePatient>} />
                <Route path="/home-visit/success" element={<RequirePatient><BookingSuccessScreen /></RequirePatient>} />
                <Route path="/doctors/:id" element={<RequirePatient><DoctorProfileScreen /></RequirePatient>} />
                <Route path="/booking/:id" element={<RequirePatient><BookingScreen /></RequirePatient>} />
                <Route path="/booking/success" element={<RequirePatient><BookingSuccessScreen /></RequirePatient>} />
                <Route path="/appointments" element={<RequirePatient><AppointmentsListScreen /></RequirePatient>} /><Route path="/psychotherapy" element={<RequirePatient><PsychotherapyScreen /></RequirePatient>} />
<Route path="/psychotherapy/request" element={<RequirePatient><PsychotherapyRequestScreen /></RequirePatient>} />
<Route path="/psychotherapy/success" element={<RequirePatient><PsychotherapySuccessScreen /></RequirePatient>} />
{/* MCH Clinic screens are shared: patients request for themselves, and
    staff (doctor, coordinator, admin) register a request for a chosen
    patient via the request form's patient picker. */}
<Route path="/mch-clinic" element={<MchClinicScreen />} />
{/* Registration happens at the clinic (doctor/coordinator); the old
    self-request screens now return to the patient's MCH Clinic view. */}
<Route path="/mch-clinic/request" element={<Navigate to="/mch-clinic" replace />} />
<Route path="/mch-clinic/success" element={<Navigate to="/mch-clinic" replace />} />
{/* /rch â†’ the user's RCH home (the clinic list lives under each staff
    role path); /rch/new/* â†’ the 4-step ANC-RCH4 registration wizard. The
    record itself is maintained on the clinic pages under each role. */}
<Route path="/rch" element={<RchEntryRedirect />} />
<Route path="/rch/new/*" element={<RchRegisterScreen />} />
{/* Physiotherapy Clinic: the child reads its own records at
    /physiotherapy; staff register and maintain them under their role path. */}
<Route path="/physiotherapy" element={<PhysiotherapyPatientScreen />} />
<Route path="/physiotherapy/new" element={<PhysiotherapyRegisterScreen />} />
{/* The child's own record: view only. */}
<Route path="/physiotherapy/:id/info" element={<PhysiotherapyInfoScreen basePath="/physiotherapy" readOnly />} />
<Route path="/physiotherapy/:id/:kind" element={<PhysiotherapySubScreen basePath="/physiotherapy" readOnly />} />
                <Route path="/appointments/:id" element={<AppointmentDetailScreen />} />
                <Route path="/appointments/:id/reschedule" element={<RequirePatient><RescheduleScreen /></RequirePatient>} />
                {/* First-login setup: gates every other /doctor/* route until
                    the server has verified notifications, location, photo and
                    My Doctor information. Reachable while incomplete, and only
                    from this role. */}
                <Route path="/doctor/onboarding" element={<RequireRole role="doctor"><DoctorOnboardingScreen /></RequireRole>} />
                <Route path="/doctor/dashboard" element={<RequireRole role="doctor"><DoctorDashboardScreen /></RequireRole>} />
                <Route path="/doctor/personal" element={<RequireRole role="doctor"><DoctorPersonalScreen /></RequireRole>} />
                <Route path="/doctor/personal/specialties" element={<RequireRole role="doctor"><DoctorPersonalSpecialtiesScreen /></RequireRole>} />
                <Route path="/doctor/appointments/:id/completion" element={<RequireRole role="doctor"><DoctorAppointmentCompletionScreen /></RequireRole>} />
                <Route path="/doctor/appointments" element={<RequireRole role="doctor"><DoctorAppointmentsScreen /></RequireRole>} />
                <Route path="/doctor/appointments/:id" element={<RequireRole role="doctor"><AppointmentDetailScreen /></RequireRole>} />
                <Route path="/doctor/work/visits" element={<RequireRole role="doctor"><VisitWorkspaceScreen /></RequireRole>} />
                <Route path="/doctor/prescriptions" element={<RequireRole role="doctor"><PharmacyScreen section="doctor-prescriptions" /></RequireRole>} />
                <Route path="/doctor/prescriptions/:id" element={<RequireRole role="doctor"><PharmacyScreen section="doctor-prescription-detail" /></RequireRole>} />
                <Route path="/doctor/medicine-availability" element={<RequireRole role="doctor"><PharmacyScreen section="catalogue" /></RequireRole>} />
                <Route path="/doctor/medicine-availability/:id" element={<RequireRole role="doctor"><MedicineDetailScreen /></RequireRole>} />
                <Route path="/doctor/notifications" element={<RequireRole role="doctor"><NotificationsScreen /></RequireRole>} />
                <Route path="/doctor/profile" element={<RequireRole role="doctor"><ProfileScreen /></RequireRole>} />
                <Route path="/doctor/home-visit/:id/procedure" element={<RequireRole role="doctor"><DoctorHomeVisitProcedureScreen /></RequireRole>} />
                <Route path="/doctor/home-visit/:id/completion" element={<RequireRole role="doctor"><DoctorAppointmentCompletionScreen /></RequireRole>} />
                <Route path="/doctor/home-visit" element={<RequireRole role="doctor"><DoctorAppointmentsScreen /></RequireRole>} />
                <Route path="/doctor/medical-treatment/new/set-medic" element={<RequireRole role="doctor"><MedicinePickerScreen /></RequireRole>} />
            <Route path="/doctor/medical-treatment/new" element={<RequireRole role="doctor"><DoctorMedicalTreatmentScreen mode="new" /></RequireRole>} />
                <Route path="/doctor/medical-treatment" element={<RequireRole role="doctor"><DoctorMedicalTreatmentScreen /></RequireRole>} />
                <Route path="/doctor/medical-treatment/emergency" element={<RequireRole role="doctor"><DoctorMedicalTreatmentScreen /></RequireRole>} />
                <Route path="/doctor/visit-history/:patientId" element={<RequireRole role="doctor"><VisitHistoryPage /></RequireRole>} />
                <Route path="/doctor/availability" element={<RequireRole role="doctor"><DoctorAvailabilityScreen /></RequireRole>} />
          <Route path="/doctor/emergency" element={<RequireRole role="doctor"><DoctorEmergencyScreen /></RequireRole>} /><Route path="/doctor/psychotherapy" element={<RequireRole role="doctor"><DoctorPsychotherapyScreen /></RequireRole>} />
<Route path="/doctor/rch" element={<RequireRole role="doctor"><RchClinicListScreen basePath="/doctor/rch" /></RequireRole>} />
<Route path="/doctor/rch/clinic/:id/mchdetail" element={<RequireRole role="doctor"><RchClinicRecordDetailsScreen basePath="/doctor/rch" /></RequireRole>} />
<Route path="/doctor/rch/clinic/:id/anc/:visitId" element={<RequireRole role="doctor"><RchClinicAncScreen basePath="/doctor/rch" /></RequireRole>} />
              <Route path="/doctor/rch/clinic/:id/card" element={<RequireRole role="doctor"><RchClinicCardScreen basePath="/doctor/rch" /></RequireRole>} />
              <Route path="/doctor/rch/clinic/:id/maternity" element={<RequireRole role="doctor"><RchClinicMaternityScreen basePath="/doctor/rch" /></RequireRole>} />
<Route path="/doctor/rch/clinic/:id/:section" element={<RequireRole role="doctor"><RchClinicSectionScreen basePath="/doctor/rch" /></RequireRole>} />
<Route path="/doctor/rch/clinic/:id" element={<RequireRole role="doctor"><RchClinicDetailScreen basePath="/doctor/rch" /></RequireRole>} />
<Route path="/doctor/physiotherapy" element={<RequireRole role="doctor"><PhysiotherapyListScreen basePath="/doctor/physiotherapy" /></RequireRole>} />
<Route path="/doctor/physiotherapy/:id/info" element={<RequireRole role="doctor"><PhysiotherapyInfoScreen basePath="/doctor/physiotherapy" /></RequireRole>} />
<Route path="/doctor/physiotherapy/:id/:kind" element={<RequireRole role="doctor"><PhysiotherapySubScreen basePath="/doctor/physiotherapy" /></RequireRole>} />
<Route path="/doctor/physiotherapy/:id" element={<RequireRole role="doctor"><PhysiotherapyDetailScreen basePath="/doctor/physiotherapy" /></RequireRole>} />
                <Route path="/notifications" element={<NotificationsScreen />} />
          <Route path="/emergency" element={<RequirePatient><PatientEmergencyScreen /></RequirePatient>} />
                <Route path="/profile" element={<ProfileScreen />} />
                <Route
                  path="/settings"
                  element={
                    <RequirePatient>
                      <SettingsScreen />
                    </RequirePatient>
                  }
                />
                <Route path="/coordinator/dashboard" element={<RequireRole role="coordinator"><CoordinatorScreen /></RequireRole>} />
                <Route path="/coordinator/doctors" element={<RequireRole role="coordinator"><CoordinatorScreen /></RequireRole>} />
                <Route path="/coordinator/staff" element={<RequireRole role="coordinator"><CoordinatorStaffScreen /></RequireRole>} />
                <Route path="/reception" element={<Navigate to="/reception/dashboard" replace />} />
                <Route path="/reception/dashboard" element={<RequireRole role="reception"><ReceptionDashboardScreen section="dashboard" /></RequireRole>} />
                <Route path="/reception/quick" element={<RequireRole role="reception"><ReceptionDashboardScreen section="quick" /></RequireRole>} />
                <Route path="/reception/quick/new" element={<RequireRole role="reception"><ReceptionDashboardScreen section="quick-new" /></RequireRole>} />
                <Route path="/reception/walk-in" element={<RequireRole role="reception"><ReceptionDashboardScreen section="walk-in" /></RequireRole>} />
                <Route path="/reception/walk-in/doctor" element={<RequireRole role="reception"><ReceptionDashboardScreen section="walk-in-doctor" /></RequireRole>} />
                <Route path="/reception/queue" element={<RequireRole role="reception"><ReceptionDashboardScreen section="queue" /></RequireRole>} />
                <Route path="/reception/queue/:id" element={<RequireRole role="reception"><ReceptionQueueDetailScreen /></RequireRole>} />
                <Route path="/reception/billing/visits" element={<RequireRole role="reception"><VisitBillingScreen basePath="/reception/billing/visits" /></RequireRole>} />
                <Route path="/reception/billing/visits/:id" element={<RequireRole role="reception"><VisitBillingScreen basePath="/reception/billing/visits" /></RequireRole>} />
                <Route path="/reception/insurance-bills" element={<RequireRole role="reception"><ReceptionInsuranceBillsScreen /></RequireRole>} />
                <Route path="/reception/insurance-bills/new" element={<RequireRole role="reception"><ReceptionInsuranceScreen mode="new" /></RequireRole>} />
                <Route path="/reception/insurance-bills/patient/:patientId" element={<RequireRole role="reception"><ReceptionInsuranceScreen mode="patient" /></RequireRole>} />
                <Route path="/reception/insurance-bills/:id" element={<RequireRole role="reception"><ReceptionInsuranceBillDetailScreen /></RequireRole>} />
                <Route path="/reception/maternity" element={<RequireRole role="reception"><ReceptionMaternityScreen /></RequireRole>} />
                <Route path="/reception/maternity/:id" element={<RequireRole role="reception"><RchClinicMaternityScreen basePath="/reception/maternity" directRecord /></RequireRole>} />
                <Route path="/reception/discharge/:id" element={<RequireRole role="reception"><ReceptionDischargeSummaryScreen /></RequireRole>} />
            <Route path="/reception/ipd/billing" element={<RequireRole role="reception"><CoordinatorIpdbillingListScreen basePath="/reception/ipd/billing" eyebrow="Reception" visitBillingBase="/reception/billing/visits" /></RequireRole>} />
            <Route path="/reception/ipd/billing/:id" element={<RequireRole role="reception"><CoordinatorIpdbillingDetailScreen basePath="/reception/ipd/billing" eyebrow="Reception" visitBillingBase="/reception/billing/visits" /></RequireRole>} />
            <Route path="/reception/ipd/:id" element={<RequireRole role="reception"><IpdNursePatientDetailScreen /></RequireRole>} />
            <Route path="/reception/ipd/:id/appointment" element={<RequireRole role="reception"><IpdAdmissionActionScreen /></RequireRole>} />
            <Route path="/reception/ipd" element={<RequireRole role="reception"><ReceptionIpdScreen /></RequireRole>} />
                <Route path="/ipd/admission" element={<RequireRole role="reception"><IpdAdmissionListScreen /></RequireRole>} />
                <Route path="/ipd/admission/new" element={<RequireRole role="reception"><IpdAdmitFormScreen /></RequireRole>} />
                <Route path="/ipd/admission/patient-new" element={<RequireRole role="reception"><IpdPatientNewScreen /></RequireRole>} />
                <Route path="/nurse" element={<Navigate to="/nurse/dashboard" replace />} />
                <Route path="/nurse/dashboard" element={<RequireRole role="nurse"><NurseDashboardScreen section="dashboard" /></RequireRole>} />
                <Route path="/nurse/triage" element={<RequireRole role="nurse"><NurseDashboardScreen section="triage" /></RequireRole>} />
                    <Route path="/nurse/ipd" element={<RequireRole role="nurse"><ReceptionIpdScreen /></RequireRole>} />
            <Route path="/nurse/ipd/:id" element={<RequireRole role="nurse"><IpdNursePatientDetailScreen /></RequireRole>} />
            <Route path="/nurse/ipd/:id/results" element={<RequireRole role="nurse"><IpdResultsScreen /></RequireRole>} />
            <Route path="/nurse/procedure/:id/request" element={<RequireRole role="nurse"><NurseProcedureRequestScreen /></RequireRole>} />
            <Route path="/nurse/procedure/:id" element={<RequireRole role="nurse"><NurseProcedureDetailScreen /></RequireRole>} />
            <Route path="/nurse/procedure" element={<RequireRole role="nurse"><NurseProcedureScreen /></RequireRole>} />
            <Route path="/nurse/tasks" element={<RequireRole role="nurse"><NurseTasksScreen /></RequireRole>} />
            <Route path="/nursing/vital-task/:id" element={<RequireRole role="nurse"><NurseVitalTaskScreen /></RequireRole>} />
            <Route path="/nurse/vital-tasks/:id" element={<RequireRole role="nurse"><NurseVitalTaskScreen /></RequireRole>} />
            <Route path="/nurse/notes" element={<RequireRole role="nurse"><NurseNotesScreen /></RequireRole>} />
            <Route path="/nurse/treatment-tasks/:id" element={<RequireRole role="nurse"><NurseTreatmentTaskScreen /></RequireRole>} />
            <Route path="/nurse/treatment-tasks/:id/assess" element={<RequireRole role="nurse"><NurseTreatmentAssessScreen /></RequireRole>} />
                <Route path="/lab" element={<Navigate to="/lab/dashboard" replace />} />
                <Route path="/lab/dashboard" element={<RequireRole role="lab_technician"><LabDashboardScreen section="dashboard" /></RequireRole>} />
                <Route path="/lab/orders/:id/equip" element={<RequireRole role="lab_technician"><LabOrderEquipScreen /></RequireRole>} />
            <Route path="/lab/orders/:id" element={<RequireRole role="lab_technician"><LabOrderDetailScreen /></RequireRole>} />
                <Route path="/lab/orders" element={<RequireRole role="lab_technician"><LabDashboardScreen section="orders" /></RequireRole>} />
                <Route path="/lab/results" element={<RequireRole role="lab_technician"><LabDashboardScreen section="results" /></RequireRole>} />
            <Route path="/pharmacy/dashboard" element={<RequireRole roles={["pharmacist","admin"]}><PharmacyScreen section="dashboard" /></RequireRole>} />
            <Route path="/pharmacy/equip" element={<RequireRole roles={["pharmacist","admin","nurse","lab_technician","doctor"]}><EquipmentListScreen /></RequireRole>} />
            <Route path="/pharmacy/equip/:id" element={<RequireRole roles={["pharmacist","admin","nurse","lab_technician","doctor"]}><EquipmentDetailScreen /></RequireRole>} />
            <Route path="/pharmacy/eqiup" element={<Navigate to="/pharmacy/equip" replace />} />
            <Route path="/pharmacy/eqiup/:id" element={<Navigate to="/pharmacy/equip" replace />} />
            <Route path="/pharmacy/categories" element={<RequireRole roles={["pharmacist"]}><PharmacyScreen section="categories" /></RequireRole>} />
            <Route path="/pharmacy/catalogue" element={<RequireRole roles={["pharmacist","admin"]}><PharmacyScreen section="catalogue" /></RequireRole>} />
            <Route path="/pharmacy/catalogue/new/generic" element={<RequireRole roles={["pharmacist"]}><GenericPickerScreen /></RequireRole>} />
            <Route path="/pharmacy/catalogue/new" element={<RequireRole roles={["pharmacist"]}><MedicineNewScreen /></RequireRole>} />
            <Route path="/pharmacy/catalogue/:id" element={<RequireRole roles={["pharmacist","admin"]}><MedicineDetailScreen /></RequireRole>} />
            <Route path="/pharmacy/inventory" element={<RequireRole roles={["pharmacist"]}><PharmacyScreen section="inventory" /></RequireRole>} />
            <Route path="/pharmacy/inventory/new" element={<RequireRole roles={["pharmacist"]}><PharmacyScreen section="inventory-new" /></RequireRole>} />
            <Route path="/pharmacy/prescriptions" element={<RequireRole roles={["pharmacist","doctor","nurse"]}><PharmacyScreen section="prescriptions" /></RequireRole>} />
            <Route path="/pharmacy/ipd/billing" element={<RequireRole roles={["pharmacist"]}><CoordinatorIpdbillingListScreen basePath="/pharmacy/ipd/billing" eyebrow="Pharmacy" visitBillingBase="/billing/visits" /></RequireRole>} />
            <Route path="/pharmacy/ipd/billing/:id" element={<RequireRole roles={["pharmacist"]}><CoordinatorIpdbillingDetailScreen basePath="/pharmacy/ipd/billing" eyebrow="Pharmacy" visitBillingBase="/billing/visits" /></RequireRole>} />
            <Route path="/pharmacy/billing/opd" element={<RequireRole roles={["pharmacist","reception","admin"]}><PharmacyScreen section="billing-opd" /></RequireRole>} />
            <Route path="/pharmacy/expiry" element={<RequireRole roles={["pharmacist"]}><PharmacyScreen section="expiry" /></RequireRole>} />
            <Route path="/pharmacy/billing" element={<RequireRole roles={["pharmacist","reception","admin"]}><ReceptionPharmacyBillingScreen /></RequireRole>} />
            <Route path="/billing/visits" element={<RequireRole roles={["pharmacist","coordinator"]}><VisitBillingScreen basePath="/billing/visits" /></RequireRole>} />
            <Route path="/insurance" element={<RequireRole role="patient"><PatientInsuranceScreen /></RequireRole>} />
            <Route path="/insurance/new" element={<RequireRole role="patient"><PatientInsuranceScreen newForm /></RequireRole>} />
            <Route path="/provider" element={<RequireRole role="patient"><ProviderPickerScreen /></RequireRole>} />
            <Route path="/provider/" element={<RequireRole role="patient"><ProviderPickerScreen /></RequireRole>} />
            <Route path="/my/bills" element={<RequireRole role="patient"><MyVisitBillsScreen /></RequireRole>} />
            <Route path="/my/bills/:id" element={<RequireRole role="patient"><MyVisitBillsScreen /></RequireRole>} />
            <Route path="/my/receipts" element={<RequireRole role="patient"><MyVisitBillsScreen receipts /></RequireRole>} />
            <Route path="/work/visits" element={<RequireRole roles={["doctor","nurse","lab_technician","pharmacist","reception","coordinator","admin"]}><VisitWorkspaceScreen /></RequireRole>} />
            <Route path="/reception/check-in" element={<RequireRole roles={["reception","admin"]}><AppointmentCheckInScreen /></RequireRole>} />
            <Route path="/billing/visits/:id" element={<RequireRole roles={["pharmacist","coordinator"]}><VisitBillingScreen basePath="/billing/visits" /></RequireRole>} />
            <Route path="/pharmacy/billing/medicine" element={<RequireRole roles={["pharmacist","reception","admin"]}><ReceptionPharmacyBillingScreen category="medicine" /></RequireRole>} />
            <Route path="/pharmacy/billing/medicine/:id" element={<RequireRole roles={["pharmacist","reception","admin"]}><PharmacyBillingDetailScreen /></RequireRole>} />
            <Route path="/pharmacy/billing/procedures" element={<RequireRole roles={["pharmacist","reception","admin"]}><ReceptionPharmacyBillingScreen category="procedure" /></RequireRole>} />
            <Route path="/pharmacy/billing/procedures/:id" element={<RequireRole roles={["pharmacist","reception","admin"]}><PharmacyBillingDetailScreen /></RequireRole>} />
            <Route path="/reception/pharmacy-billing/medicine" element={<RequireRole roles={["reception","admin","pharmacist"]}><ReceptionPharmacyBillingScreen category="medicine" /></RequireRole>} />
            <Route path="/reception/pharmacy-billing/medicine/:id" element={<RequireRole roles={["reception","admin","pharmacist"]}><PharmacyBillingDetailScreen /></RequireRole>} />
            <Route path="/reception/pharmacy-billing/procedures" element={<RequireRole roles={["reception","admin","pharmacist"]}><ReceptionPharmacyBillingScreen category="procedure" /></RequireRole>} />
            <Route path="/reception/pharmacy-billing/procedures/:id" element={<RequireRole roles={["reception","admin","pharmacist"]}><PharmacyBillingDetailScreen /></RequireRole>} />
<Route path="/pharmacy/billing/:id" element={<RequireRole roles={["pharmacist","reception","admin"]}><PharmacyBillingDetailScreen /></RequireRole>} />
            <Route path="/pharmacy/reports" element={<RequireRole roles={["pharmacist"]}><PharmacyScreen section="reports" /></RequireRole>} />
            <Route path="/pharmacy/audit" element={<RequireRole roles={["pharmacist"]}><PharmacyScreen section="audit" /></RequireRole>} />
            <Route path="/medicines" element={<RequireSession><MedicinesListScreen /></RequireSession>} />
            <Route path="/medicines/new/generic" element={<RequireSession><GenericPickerScreen /></RequireSession>} />
            <Route path="/medicines/new" element={<RequireSession><MedicineNewScreen /></RequireSession>} />
            <Route path="/medicines/:id" element={<RequireSession><MedicineDetailScreen /></RequireSession>} />
            <Route path="/stock" element={<RequireSession><StockScreen /></RequireSession>} />
            <Route path="/checkout" element={<RequireSession><CheckoutScreen /></RequireSession>} />
                <Route path="/doctor/lab-results/:id" element={<RequireRole role="doctor"><LabOrderDetailScreen /></RequireRole>} />
                <Route path="/doctor/ipd" element={<RequireRole role="doctor"><ReceptionIpdScreen /></RequireRole>} />
                <Route path="/doctor/ipd/:id" element={<RequireRole role="doctor"><IpdDoctorPatientDetailScreen /></RequireRole>} />
                <Route path="/doctor/ipd/:id/medical-treatment" element={<RequireRole role="doctor"><IpdDoctorMedicalTreatmentScreen /></RequireRole>} />
                <Route path="/doctor/ipd/:id/new/set-medic" element={<RequireRole role="doctor"><MedicinePickerScreen /></RequireRole>} />
            <Route path="/doctor/ipd/:id/new" element={<RequireRole role="doctor"><IpdDoctorTreatmentNewScreen /></RequireRole>} />
                <Route path="/doctor/ipd/:id/history" element={<RequireRole role="doctor"><IpdDoctorHistoryScreen /></RequireRole>} />
            <Route path="/doctor/ipd/:id/results" element={<RequireRole role="doctor"><IpdResultsScreen /></RequireRole>} />
                <Route path="/coordinator/appointment" element={<RequireRole role="coordinator"><CoordinatorScreen /></RequireRole>} />
                <Route path="/coordinator/emergency" element={<RequireRole role="coordinator"><CoordinatorScreen /></RequireRole>} />
                <Route path="/coordinator/patient" element={<RequireRole role="coordinator"><CoordinatorScreen /></RequireRole>} /><Route path="/coordinator/psychotherapy" element={<RequireRole role="coordinator"><CoordinatorPsychotherapyScreen /></RequireRole>} />
<Route path="/coordinator/rch" element={<RequireRole role="coordinator"><RchClinicListScreen basePath="/coordinator/rch" /></RequireRole>} />
<Route path="/coordinator/rch/clinic/:id/mchdetail" element={<RequireRole role="coordinator"><RchClinicRecordDetailsScreen basePath="/coordinator/rch" /></RequireRole>} />
<Route path="/coordinator/rch/clinic/:id/anc/:visitId" element={<RequireRole role="coordinator"><RchClinicAncScreen basePath="/coordinator/rch" /></RequireRole>} />
              <Route path="/coordinator/rch/clinic/:id/card" element={<RequireRole role="coordinator"><RchClinicCardScreen basePath="/coordinator/rch" /></RequireRole>} />
              <Route path="/coordinator/rch/clinic/:id/maternity" element={<RequireRole role="coordinator"><RchClinicMaternityScreen basePath="/coordinator/rch" /></RequireRole>} />
<Route path="/coordinator/rch/clinic/:id/:section" element={<RequireRole role="coordinator"><RchClinicSectionScreen basePath="/coordinator/rch" /></RequireRole>} />
<Route path="/coordinator/rch/clinic/:id" element={<RequireRole role="coordinator"><RchClinicDetailScreen basePath="/coordinator/rch" /></RequireRole>} />
<Route path="/coordinator/physiotherapy" element={<RequireRole role="coordinator"><PhysiotherapyListScreen basePath="/coordinator/physiotherapy" /></RequireRole>} />
<Route path="/coordinator/physiotherapy/:id/info" element={<RequireRole role="coordinator"><PhysiotherapyInfoScreen basePath="/coordinator/physiotherapy" /></RequireRole>} />
<Route path="/coordinator/physiotherapy/:id/:kind" element={<RequireRole role="coordinator"><PhysiotherapySubScreen basePath="/coordinator/physiotherapy" /></RequireRole>} />
<Route path="/coordinator/physiotherapy/:id" element={<RequireRole role="coordinator"><PhysiotherapyDetailScreen basePath="/coordinator/physiotherapy" /></RequireRole>} />
                <Route path="/coordinator/lab/:id" element={<RequireRole role="coordinator"><LabOrderDetailScreen /></RequireRole>} />
            <Route path="/coordinator/lab" element={<RequireRole role="coordinator"><LabDashboardScreen section="all" /></RequireRole>} />
            <Route path="/coordinator/pharmacy/stocks" element={<RequireRole role="coordinator"><CoordinatorPharmacyStocksScreen /></RequireRole>} />
            <Route path="/coordinator/pharmacy/bills/:id" element={<RequireRole role="coordinator"><CoordinatorPharmacyBillDetailScreen /></RequireRole>} />
            <Route path="/coordinator/pharmacy/bills" element={<RequireRole role="coordinator"><CoordinatorPharmacyBillsScreen /></RequireRole>} />
            <Route path="/coordinator/pharmacy/reports" element={<RequireRole role="coordinator"><CoordinatorPharmacyReportsScreen /></RequireRole>} />
            <Route path="/coordinator/pharmacy" element={<RequireRole role="coordinator"><CoordinatorPharmacyHomeScreen /></RequireRole>} />
            <Route path="/coordinator/billing/visits" element={<RequireRole role="coordinator"><VisitBillingScreen basePath="/coordinator/billing/visits" /></RequireRole>} />
            <Route path="/coordinator/billing/visits/:id" element={<RequireRole role="coordinator"><VisitBillingScreen basePath="/coordinator/billing/visits" /></RequireRole>} />
            <Route path="/coordinator/insurance-bills" element={<RequireRole role="coordinator"><ReceptionInsuranceBillsScreen /></RequireRole>} />
            <Route path="/coordinator/insurance-bills/new" element={<RequireRole role="coordinator"><ReceptionInsuranceScreen mode="new" /></RequireRole>} />
            <Route path="/coordinator/insurance-bills/patient/:patientId" element={<RequireRole role="coordinator"><ReceptionInsuranceScreen mode="patient" /></RequireRole>} />
            <Route path="/coordinator/insurance-bills/:id" element={<RequireRole role="coordinator"><ReceptionInsuranceBillDetailScreen /></RequireRole>} />
            <Route path="/coordinator/ipd/billing" element={<RequireRole role="coordinator"><CoordinatorIpdbillingListScreen /></RequireRole>} />
            <Route path="/coordinator/ipd/billing/:id" element={<RequireRole role="coordinator"><CoordinatorIpdbillingDetailScreen /></RequireRole>} />
<Route path="/admin" element={<RequireRole role="admin"><AdminDashboardScreen /></RequireRole>} />
                <Route path="/admin/users" element={<RequireRole role="admin"><AdminUsersScreen /></RequireRole>} />
                <Route path="/admin/doctors" element={<RequireRole role="admin"><AdminDoctorsScreen /></RequireRole>} />
                <Route path="/admin/doctors/:id" element={<RequireRole role="admin"><AdminDoctorDetailScreen /></RequireRole>} />
                <Route path="/admin/patient" element={<RequireRole role="admin"><AdminRoleAccountsScreen role="patient" title="Patients" singular="Patient" basePath="/admin/patient" /></RequireRole>} />
                <Route path="/admin/patient/:id" element={<RequireRole role="admin"><AdminAccountDetailScreen role="patient" title="Patients" singular="Patient" basePath="/admin/patient" /></RequireRole>} />
                <Route path="/admin/nurse" element={<RequireRole role="admin"><AdminRoleAccountsScreen role="nurse" title="Nurses" singular="Nurse" basePath="/admin/nurse" /></RequireRole>} />
                <Route path="/admin/nurse/:id" element={<RequireRole role="admin"><AdminAccountDetailScreen role="nurse" title="Nurses" singular="Nurse" basePath="/admin/nurse" /></RequireRole>} />
                <Route path="/admin/lab" element={<RequireRole role="admin"><AdminRoleAccountsScreen role="lab_technician" title="Lab Technicians" singular="Lab technician" basePath="/admin/lab" /></RequireRole>} />
                <Route path="/admin/lab/:id" element={<RequireRole role="admin"><AdminAccountDetailScreen role="lab_technician" title="Lab Technicians" singular="Lab technician" basePath="/admin/lab" /></RequireRole>} />
                <Route path="/admin/coordinator" element={<RequireRole role="admin"><AdminRoleAccountsScreen role="coordinator" title="Coordinators" singular="Coordinator" basePath="/admin/coordinator" /></RequireRole>} />
                <Route path="/admin/coordinator/:id" element={<RequireRole role="admin"><AdminAccountDetailScreen role="coordinator" title="Coordinators" singular="Coordinator" basePath="/admin/coordinator" /></RequireRole>} />
                <Route path="/admin/reception" element={<RequireRole role="admin"><AdminRoleAccountsScreen role="reception" title="Receptionists" singular="Receptionist" basePath="/admin/reception" /></RequireRole>} />
                <Route path="/admin/reception/:id" element={<RequireRole role="admin"><AdminAccountDetailScreen role="reception" title="Receptionists" singular="Receptionist" basePath="/admin/reception" /></RequireRole>} />
                <Route path="/admin/pharmacy/accounts" element={<RequireRole role="admin"><AdminRoleAccountsScreen role="pharmacist" title="Pharmacy accounts" singular="Pharmacist" basePath="/admin/pharmacy/accounts" /></RequireRole>} />
                <Route path="/admin/pharmacy/accounts/:id" element={<RequireRole role="admin"><AdminAccountDetailScreen role="pharmacist" title="Pharmacy accounts" singular="Pharmacist" basePath="/admin/pharmacy/accounts" /></RequireRole>} />
                <Route path="/admin/users/new" element={<RequireRole role="admin"><AdminCreateUserScreen /></RequireRole>} />
                <Route path="/admin/audit" element={<RequireRole role="admin"><AdminAuditScreen /></RequireRole>} />
                <Route path="/admin/pharmacy/stocks" element={<RequireRole role="admin"><CoordinatorPharmacyStocksScreen basePath="/admin/pharmacy" eyebrow="Admin" /></RequireRole>} />
                <Route path="/admin/pharmacy/bills/:id" element={<RequireRole role="admin"><CoordinatorPharmacyBillDetailScreen basePath="/admin/pharmacy" eyebrow="Admin" /></RequireRole>} />
                <Route path="/admin/pharmacy/bills" element={<RequireRole role="admin"><CoordinatorPharmacyBillsScreen basePath="/admin/pharmacy" eyebrow="Admin" /></RequireRole>} />
                <Route path="/admin/pharmacy/reports" element={<RequireRole role="admin"><CoordinatorPharmacyReportsScreen basePath="/admin/pharmacy" eyebrow="Admin" /></RequireRole>} />
                <Route path="/admin/pharmacy" element={<RequireRole role="admin"><CoordinatorPharmacyHomeScreen basePath="/admin/pharmacy" eyebrow="Admin" /></RequireRole>} />

                <Route path="/admin/charges" element={<RequireRole role="admin"><AdminChargesHomeScreen /></RequireRole>} />
                <Route path="/admin/charges/consult" element={<RequireRole role="admin"><AdminConsultChargeScreen /></RequireRole>} />
                <Route path="/admin/charges/consult/:id" element={<RequireRole role="admin"><AdminConsultChargeDetailScreen /></RequireRole>} />
                <Route path="/admin/charges/home-service" element={<RequireRole role="admin"><AdminHomeServiceChargeScreen /></RequireRole>} />
                <Route path="/admin/charges/rch" element={<RequireRole role="admin"><AdminRchChargeScreen /></RequireRole>} />
                <Route path="/admin/charges/psychological" element={<RequireRole role="admin"><AdminPsychologicalChargeScreen /></RequireRole>} />
                <Route path="/admin/charges/physiotherapy" element={<RequireRole role="admin"><AdminPhysiotherapyChargeScreen /></RequireRole>} />
                <Route path="/admin/charges/emergency" element={<RequireRole role="admin"><AdminEmergencyChargeScreen /></RequireRole>} />
                <Route path="/admin/charges/stay" element={<RequireRole role="admin"><AdminStayChargeScreen /></RequireRole>} />
                <Route path="/admin/charges/medicine" element={<RequireRole role="admin"><AdminMedicineChargesScreen /></RequireRole>} />
                <Route path="/admin/charges/medicine/:id" element={<RequireRole role="admin"><AdminMedicineChargeDetailScreen /></RequireRole>} />
                <Route path="/admin/charges/procedure/equip" element={<RequireRole role="admin"><AdminProcedureEquipChargesScreen /></RequireRole>} />
                <Route path="/admin/charges/procedure/equip/:id" element={<RequireRole role="admin"><AdminProcedureEquipChargeDetailScreen /></RequireRole>} />
                <Route path="/admin/charges/tests" element={<RequireRole role="admin"><AdminTestVitalChargesScreen /></RequireRole>} />
                <Route path="/admin/billing/visits" element={<RequireRole role="admin"><VisitBillingScreen basePath="/admin/billing/visits" /></RequireRole>} />
                <Route path="/admin/billing/visits/:id" element={<RequireRole role="admin"><VisitBillingScreen basePath="/admin/billing/visits" /></RequireRole>} />
                <Route path="/admin/insurance-bills" element={<RequireRole role="admin"><ReceptionInsuranceBillsScreen /></RequireRole>} />
                <Route path="/admin/insurance-bills/new" element={<RequireRole role="admin"><ReceptionInsuranceScreen mode="new" /></RequireRole>} />
                <Route path="/admin/insurance-bills/patient/:patientId" element={<RequireRole role="admin"><ReceptionInsuranceScreen mode="patient" /></RequireRole>} />
                <Route path="/admin/insurance-bills/:id" element={<RequireRole role="admin"><ReceptionInsuranceBillDetailScreen /></RequireRole>} />
                <Route path="/admin/ipd/billing" element={<RequireRole role="admin"><CoordinatorIpdbillingListScreen basePath="/admin/ipd/billing" eyebrow="Admin" visitBillingBase="/admin/billing/visits" /></RequireRole>} />
                <Route path="/admin/ipd/billing/:id" element={<RequireRole role="admin"><CoordinatorIpdbillingDetailScreen basePath="/admin/ipd/billing" eyebrow="Admin" visitBillingBase="/admin/billing/visits" /></RequireRole>} />
                <Route path="/admin/psychotherapy" element={<RequireRole role="admin"><AdminPsychotherapyScreen /></RequireRole>} />
                <Route path="/admin/rch/:id/mchdetail" element={<RequireRole role="admin"><RchClinicRecordDetailsScreen basePath="/admin/rch" directRecord /></RequireRole>} />
                <Route path="/admin/rch/:id/anc/:visitId" element={<RequireRole role="admin"><RchClinicAncScreen basePath="/admin/rch" directRecord /></RequireRole>} />
                <Route path="/admin/rch/:id/card" element={<RequireRole role="admin"><RchClinicCardScreen basePath="/admin/rch" directRecord /></RequireRole>} />
                <Route path="/admin/rch/:id/maternity" element={<RequireRole role="admin"><RchClinicMaternityScreen basePath="/admin/rch" directRecord /></RequireRole>} />
                <Route path="/admin/rch/:id/:section" element={<RequireRole role="admin"><RchClinicSectionScreen basePath="/admin/rch" directRecord /></RequireRole>} />
                <Route path="/admin/rch/:id" element={<RequireRole role="admin"><RchClinicDetailScreen basePath="/admin/rch" directRecord /></RequireRole>} />
                <Route path="/admin/physiotherapy" element={<RequireRole role="admin"><PhysiotherapyListScreen basePath="/admin/physiotherapy" /></RequireRole>} />
                <Route path="/admin/physiotherapy/:id/info" element={<RequireRole role="admin"><PhysiotherapyInfoScreen basePath="/admin/physiotherapy" /></RequireRole>} />
                <Route path="/admin/physiotherapy/:id/:kind" element={<RequireRole role="admin"><PhysiotherapySubScreen basePath="/admin/physiotherapy" /></RequireRole>} />
                <Route path="/admin/physiotherapy/:id" element={<RequireRole role="admin"><PhysiotherapyDetailScreen basePath="/admin/physiotherapy" /></RequireRole>} />
                <Route path="/admin/appointments" element={<RequireRole role="admin"><AdminAppointmentsScreen /></RequireRole>} />
                <Route path="/admin/home-visit" element={<RequireRole role="admin"><AdminAppointmentsScreen /></RequireRole>} />
                <Route path="/specialties" element={<SpecialtyListPage />} />
                <Route path="/specialties/:id" element={<SpecialtyDetailPage />} />
                <Route path="/hospitals" element={<HospitalListPage />} />
                <Route path="/hospitals/:id" element={<HospitalDetailPage />} />
                <Route path="*" element={<NotFoundPage />} />
              </Route>
            </Routes>
          </Suspense>
          {/* PWA banners (Ã‚Â§18) live at app level; the stack keeps them clear of
              each other and of the guest screens (which have no bottom nav). */}
          <div className="prompt-stack">
            <UpdatePrompt />
          </div>
          <NotificationGateRoot />
          <ToastViewport />
          </RealtimeProvider>
        </ToastProvider>
      </SessionProvider>
    </BrowserRouter>
    </ErrorBoundary>
  );
}
