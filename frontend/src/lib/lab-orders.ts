/**
 * Shared lab-order display helpers (phase 3) - status/flag labels and the
 * reference-range caption rendered on the doctor's chart and the patient's
 * own results list.
 */
import type { LabOrder, LabOrderStatus, LabResultFlag } from "../api/lab-orders";
import { isLabResultEditable } from "../../lib/lab-result-window";

export function statusLabel(status: LabOrderStatus): string {
  switch (status) {
    case "in_progress":
      return "In progress";
    case "resulted":
      return "Resulted";
    case "cancelled":
      return "Cancelled";
    default:
      return "Ordered";
  }
}

export interface VitalsTestHint {
  prefix: string;
  name: string;
  placeholder: string;
  step?: string;
  inputMode?: "numeric" | "decimal";
}

/**
 * How an MLT result input should be presented for a Vitals Panel test order.
 * The doctor's "Vitals Panel (for MLT)" catalog stores the unit in the test
 * name (e.g. "Systolic (mmHg)", "Temperature (°C)"), so prefix matching keeps
 * the input numeric with a sensible placeholder while still supporting custom
 * vitals labels.
 */
export const VITALS_TEST_HINTS: VitalsTestHint[] = [
  { prefix: "systolic", name: "Systolic blood pressure", placeholder: "e.g. 118", inputMode: "numeric" },
  { prefix: "diastolic", name: "Diastolic blood pressure", placeholder: "e.g. 78", inputMode: "numeric" },
  { prefix: "pulse", name: "Pulse rate", placeholder: "e.g. 72", inputMode: "numeric" },
  { prefix: "temperature", name: "Body temperature", placeholder: "e.g. 36.8", step: "0.1", inputMode: "decimal" },
  { prefix: "spo2", name: "Oxygen saturation (SpO₂)", placeholder: "e.g. 98", inputMode: "numeric" },
  { prefix: "spo₂", name: "Oxygen saturation (SpO₂)", placeholder: "e.g. 98", inputMode: "numeric" },
  { prefix: "glucose", name: "Blood glucose", placeholder: "e.g. 95", inputMode: "numeric" },
  { prefix: "weight", name: "Weight", placeholder: "e.g. 70.5", step: "0.1", inputMode: "decimal" },
  { prefix: "height", name: "Height", placeholder: "e.g. 172", step: "0.1", inputMode: "decimal" },
];

export function vitalsTestHint(testName: string): VitalsTestHint | null {
  const normalized = testName.trim().toLowerCase();
  return VITALS_TEST_HINTS.find((hint) => normalized.startsWith(hint.prefix)) ?? null;
}

export function isVitalsPanelTest(testName: string): boolean {
  return vitalsTestHint(testName) !== null;
}

/**
 * Patient-facing label for the nature of an appointment. Reception treats every
 * non-walk-in appointment as an "Online appointment"; keep the same wording on
 * the nurse worklist so doctor-ordered vitals match what the patient booked.
 */
export function appointmentNatureLabel(
  appointmentType: string | null | undefined
): string | null {
  const type = String(appointmentType ?? "").trim().toUpperCase();
  if (!type) return null;
  if (type === "NORMAL") return "Online appointment";
  if (type === "WALK_IN") return "Walk-in";
  if (type === "EMERGENCY") return "Emergency";
  if (type === "HOME_SERVICE") return "Home service";
  return type
    .toLowerCase()
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

/** "High" / "Normal" / … for a flag value - null when nothing is reported. */
export function flagText(flag: LabResultFlag | null | undefined): string | null {
  if (flag === "low") return "Low";
  if (flag === "high") return "High";
  if (flag === "normal") return "Normal";
  if (flag === "unknown") return "Reported";
  return null;
}

/** Flag badge text ("High", "Normal", …) - null when nothing is reported. */
export function flagLabel(order: LabOrder): string | null {
  return flagText(order.flag);
}

/**
 * Live flag preview while the lab types a result (mirrors labResultFlag on the
 * server): blank -> null, non-numeric -> unknown, otherwise compare to range.
 */
export function previewResultFlag(
  resultValue: string | null | undefined,
  min: number | null | undefined,
  max: number | null | undefined
): LabResultFlag {
  if (!resultValue || resultValue.trim() === "") return null;
  const parsed = Number.parseFloat(resultValue);
  if (Number.isNaN(parsed)) return "unknown";
  const hasMin = min !== null && min !== undefined;
  const hasMax = max !== null && max !== undefined;
  if (hasMin && parsed < (min as number)) return "low";
  if (hasMax && parsed > (max as number)) return "high";
  if (!hasMin && !hasMax) return "unknown";
  return "normal";
}

/** "4.0 - 5.5 mmol/L" (or whichever bound is known), "-" when unset. */
export function referenceLabel(order: LabOrder): string {
  const { reference_min: min, reference_max: max } = order;
  if (min === null && max === null) return "-";
  const bounds =
    min !== null && max !== null
      ? `${min} - ${max}`
      : min !== null
        ? `≥ ${min}`
        : `≤ ${max}`;
  return order.unit ? `${bounds} ${order.unit}` : bounds;
}

/**
 * Whether a confirmed result may still be amended. Only results confirmed
 * today (in the platform's lab calendar, Africa/Dar_es_Salaam) are editable;
 * once the confirmation date has passed the result is locked for everyone.
 * The API enforces the same rule independently of this helper.
 */
export function isResultEditableToday(
  order: Pick<LabOrder, "status" | "resulted_at">,
  now: Date = new Date()
): boolean {
  return order.status === "resulted" && isLabResultEditable(order.resulted_at, now);
}

/** The reported value with its unit ("13.8 g/dL"). */
export function resultLabel(order: LabOrder): string {
  if (!order.result_value) return "-";
  return order.unit && !order.result_value.includes(order.unit)
    ? `${order.result_value} ${order.unit}`
    : order.result_value;
}
