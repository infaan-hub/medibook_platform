/**
 * Same-day amendment window for confirmed lab results.
 *
 * A confirmed (resulted) lab order may only be amended on the calendar day it
 * was confirmed. Both the API and the browser use this module so "today" means
 * the same day on the server and on every device.
 *
 * The platform's laboratory calendar uses East Africa Time
 * (`Africa/Dar_es_Salaam`, UTC+3, no daylight saving), independent of:
 *  - where the serverless function happens to run (usually UTC), and
 *  - the viewer's device timezone.
 */
export const LAB_RESULT_TIME_ZONE = "Africa/Dar_es_Salaam";

export type LabResultDate = Date | string | null | undefined;

/** "YYYY-MM-DD" for an instant as seen in `timeZone`; null when invalid/blank. */
export function labCalendarDay(
  value: LabResultDate,
  timeZone: string = LAB_RESULT_TIME_ZONE
): string | null {
  if (value === null || value === undefined || value === "") return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(date);
    const part = (type: Intl.DateTimeFormatPartTypes) =>
      parts.find((item) => item.type === type)?.value;
    const year = part("year");
    const month = part("month");
    const day = part("day");
    return year && month && day ? `${year}-${month}-${day}` : null;
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

/** Whether two instants fall on the same lab calendar day. */
export function isSameLabCalendarDay(
  first: LabResultDate,
  second: LabResultDate,
  timeZone: string = LAB_RESULT_TIME_ZONE
): boolean {
  const left = labCalendarDay(first, timeZone);
  const right = labCalendarDay(second, timeZone);
  return left !== null && right !== null && left === right;
}

/**
 * True only while `resultedAt` is on today's lab calendar day (in `timeZone`).
 * A missing or unparsable confirmation timestamp is never editable.
 */
export function isLabResultEditable(
  resultedAt: LabResultDate,
  now: Date = new Date(),
  timeZone: string = LAB_RESULT_TIME_ZONE
): boolean {
  return isSameLabCalendarDay(resultedAt, now, timeZone);
}
