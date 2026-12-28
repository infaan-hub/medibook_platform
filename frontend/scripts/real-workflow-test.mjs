#!/usr/bin/env node
/**
 * Real workflow smoke test (API-level).
 *
 * Required env:
 *   BASE_URL=https://medibookplatform.vercel.app
 *   ADMIN_EMAIL=... ADMIN_PASSWORD=...
 *   DOCTOR_EMAIL=... DOCTOR_PASSWORD=...
 *   RECEPTION_EMAIL=... RECEPTION_PASSWORD=...
 *   NURSE_EMAIL=... NURSE_PASSWORD=...
 *   LAB_EMAIL=... LAB_PASSWORD=...
 *   PHARMACIST_EMAIL=... PHARMACIST_PASSWORD=...
 *   COORDINATOR_EMAIL=... COORDINATOR_PASSWORD=...
 *   PATIENT_A_EMAIL=... PATIENT_A_PASSWORD=...
 *   PATIENT_B_EMAIL=... PATIENT_B_PASSWORD=...
 *
 * Optional:
 *   DOCTOR_ID=... (if omitted, script picks first doctor from /api/doctors/)
 */

const BASE_URL = (process.env.BASE_URL || "https://medibookplatform.vercel.app").replace(/\/$/, "");

function reqEnv(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env: ${name}`);
  return v;
}

async function api(path, { method = "GET", token, body } = {}) {
  const res = await fetch(`${BASE_URL}${path.startsWith("/") ? "" : "/"}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body == null ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    const msg = data?.error?.message || data?.message || data?.detail || `HTTP ${res.status}`;
    const err = new Error(`${method} ${path} failed: ${msg}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

async function login(email, password) {
  const data = await api("/api/auth/login", { method: "POST", body: { email, password } });
  const access = data?.data?.access || data?.access;
  const user = data?.data?.user || data?.user;
  if (!access) throw new Error(`Login missing access token for ${email}`);
  return { access, user };
}

function logStep(ok, name, extra = "") {
  const mark = ok ? "PASS" : "FAIL";
  console.log(`${mark} - ${name}${extra ? ` (${extra})` : ""}`);
}

async function main() {
  const creds = {
    admin: [reqEnv("ADMIN_EMAIL"), reqEnv("ADMIN_PASSWORD")],
    doctor: [reqEnv("DOCTOR_EMAIL"), reqEnv("DOCTOR_PASSWORD")],
    reception: [reqEnv("RECEPTION_EMAIL"), reqEnv("RECEPTION_PASSWORD")],
    nurse: [reqEnv("NURSE_EMAIL"), reqEnv("NURSE_PASSWORD")],
    lab: [reqEnv("LAB_EMAIL"), reqEnv("LAB_PASSWORD")],
    pharmacist: [reqEnv("PHARMACIST_EMAIL"), reqEnv("PHARMACIST_PASSWORD")],
    coordinator: [reqEnv("COORDINATOR_EMAIL"), reqEnv("COORDINATOR_PASSWORD")],
    patientA: [reqEnv("PATIENT_A_EMAIL"), reqEnv("PATIENT_A_PASSWORD")],
    patientB: [reqEnv("PATIENT_B_EMAIL"), reqEnv("PATIENT_B_PASSWORD")],
  };

  const sessions = {};
  for (const [name, [email, password]] of Object.entries(creds)) {
    try {
      sessions[name] = await login(email, password);
      logStep(true, `login ${name}`, sessions[name].user?.role || "");
    } catch (e) {
      logStep(false, `login ${name}`, e.message);
      throw e;
    }
  }

  // Pick doctor
  let doctorId = process.env.DOCTOR_ID ? Number(process.env.DOCTOR_ID) : null;
  if (!doctorId) {
    const docs = await api("/api/doctors/?page_size=20");
    const list = docs?.data?.results || docs?.data || [];
    doctorId = list[0]?.id;
  }
  if (!doctorId) throw new Error("No doctor found");
  logStep(true, "doctor selected", `id=${doctorId}`);

  // OPD: Patient A books appointment
  const today = new Date().toISOString().slice(0, 10);
  const book = await api("/api/appointments/", {
    method: "POST",
    token: sessions.patientA.access,
    body: { doctor: doctorId, appointment_date: today, start_time: "09:00", end_time: "09:15", reason: "OPD workflow test", appointment_type: "OPD" },
  });
  const apptId = book?.data?.id || book?.id;
  logStep(true, "Patient A booked appointment", `id=${apptId}`);

  // Doctor accepts
  await api(`/api/appointments/${apptId}/confirm/`, { method: "POST", token: sessions.doctor.access, body: {} });
  logStep(true, "Doctor accepted appointment");

  // Check in (reception)
  await api(`/api/queue/check-in/`, { method: "POST", token: sessions.reception.access, body: { appointment_id: apptId } });
  logStep(true, "Reception checked in appointment (bill opened)");

  // Start consultation (doctor)
  await api(`/api/queue/${apptId}/start/`, { method: "POST", token: sessions.doctor.access, body: {} });
  logStep(true, "Doctor started consultation");

  // Create lab order (doctor) - may fail if no active context
  try {
    const lab = await api("/api/lab-orders/", { method: "POST", token: sessions.doctor.access, body: { patient: sessions.patientA.user.id, appointment: apptId, test_name: "Malaria test" } });
    const labId = lab?.data?.id || lab?.id;
    logStep(true, "Doctor created lab order", `id=${labId}`);
    await api(`/api/lab-orders/${labId}/`, { method: "PATCH", token: sessions.lab.access, body: { status: "resulted", result_value: "Negative", result_notes: "E2E test" } });
    logStep(true, "Lab tech recorded result");
  } catch (e) {
    logStep(false, "Lab order/result step", e.message);
  }

  // Complete appointment (doctor)
  await api(`/api/appointments/${apptId}/complete/`, { method: "POST", token: sessions.doctor.access, body: {} });
  logStep(true, "Doctor completed appointment");

  // Billing for Patient A (reception): find bill and confirm+finalize
  const bills = await api("/api/visit-billing/", { token: sessions.reception.access });
  const list = bills?.data || [];
  const billA = list.find((b) => Number(b.appointment_id) === Number(apptId)) || list.find((b) => Number(b.patient_id) === Number(sessions.patientA.user.id) && b.status === "open");
  if (!billA) throw new Error("No bill found for Patient A");
  const detail = await api(`/api/visit-billing/?id=${billA.id}`, { token: sessions.reception.access });
  const d = detail?.data;
  const balance = Number(d?.balance || 0);
  if (balance > 0) {
    await api("/api/visit-billing/", { method: "POST", token: sessions.reception.access, body: { action: "payment", id: d.id, amount: balance, method: "cash", request_key: `e2e-${Date.now()}-pay` } });
    logStep(true, "Reception confirmed full payment", `bill=${d.id} amount=${balance}`);
  } else {
    logStep(true, "No balance due for Patient A bill", `bill=${d.id}`);
  }
  const detail2 = await api(`/api/visit-billing/?id=${billA.id}`, { token: sessions.reception.access });
  if (detail2?.data?.status === "open") {
    await api("/api/visit-billing/", { method: "POST", token: sessions.reception.access, body: { action: "close", id: billA.id } });
    logStep(true, "Reception finalized bill");
  } else {
    logStep(true, "Bill already closed");
  }

  // Patient A verifies bills
  const mine = await api("/api/visit-billing/?scope=mine", { token: sessions.patientA.access });
  const mineList = mine?.data || [];
  logStep(mineList.length > 0, "Patient A can view my bills", `count=${mineList.length}`);

  // IPD: admit Patient B
  const admit = await api("/api/ipd/admissions/", { method: "POST", token: sessions.reception.access, body: { patient_id: sessions.patientB.user.id, admission_date: today, admission_type: "walk_in", status: "admitted", bed: "Bed-1", room: "Ward-A" } });
  const admissionId = admit?.data?.id || admit?.id;
  logStep(true, "Reception admitted Patient B (IPD)", `id=${admissionId}`);

  // Find IPD bill and settle
  const bills2 = await api("/api/visit-billing/?scope=all", { token: sessions.admin.access });
  const billB = (bills2?.data || []).find((b) => Number(b.admission_id) === Number(admissionId));
  if (!billB) throw new Error("No IPD bill found for Patient B");
  const ipdDetail = await api(`/api/visit-billing/?id=${billB.id}`, { token: sessions.admin.access });
  const balB = Number(ipdDetail?.data?.balance || 0);
  if (balB > 0) {
    await api("/api/visit-billing/", { method: "POST", token: sessions.admin.access, body: { action: "payment", id: billB.id, amount: balB, method: "cash", request_key: `e2e-${Date.now()}-ipd-pay` } });
    logStep(true, "Admin confirmed IPD full payment", `bill=${billB.id} amount=${balB}`);
  } else {
    logStep(true, "No IPD balance due", `bill=${billB.id}`);
  }
  const ipdDetail2 = await api(`/api/visit-billing/?id=${billB.id}`, { token: sessions.admin.access });
  if (ipdDetail2?.data?.status === "open") {
    await api("/api/visit-billing/", { method: "POST", token: sessions.admin.access, body: { action: "close", id: billB.id } });
    logStep(true, "Admin finalized IPD bill");
  } else {
    logStep(true, "IPD bill already closed");
  }

  // Discharge
  await api(`/api/ipd/admissions/${admissionId}/discharge/`, { method: "POST", token: sessions.reception.access, body: {} });
  logStep(true, "Reception discharged Patient B");

  // Patient B verifies bills
  const mineB = await api("/api/visit-billing/?scope=mine", { token: sessions.patientB.access });
  const mineBList = mineB?.data || [];
  logStep(mineBList.some((b) => Number(b.admission_id) === Number(admissionId)), "Patient B can view IPD bill", `count=${mineBList.length}`);

  console.log("DONE - real workflow smoke test completed.");
}

main().catch((e) => {
  console.error("FATAL:", e.message);
  if (e.data) console.error(JSON.stringify(e.data).slice(0, 1000));
  process.exit(1);
});
