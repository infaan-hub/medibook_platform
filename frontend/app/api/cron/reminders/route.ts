/** POST /api/cron/reminders/ - idempotent reminder + purge run for external schedulers. */
import { handler, ok, forbidden } from "@/lib/route";
import { sendDueReminders } from "@/lib/reminders";
import { purgeExpiredAppointments } from "@/services/emergency.service";

// Web-push attempts are awaited (each capped at 4s) so the instance is not
// frozen mid-delivery; give a batch enough room to finish.
export const maxDuration = 60;

export const POST = handler(async ({ req }) => {
  const secret = process.env.CRON_SECRET ?? "";
  const header =
    req.headers.get("x-cron-secret") ??
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ??
    "";
  if (!secret || header !== secret) {
    throw forbidden();
  }
  const result = await sendDueReminders();
  const purged = await purgeExpiredAppointments();
  console.log(
    `[cron/reminders] sent=${result.sent} skipped=${result.skipped} failed=${result.failed} purged=${purged}`
  );
  return ok({ ...result, purged }, "Reminders processed.");
}, { skipAuth: true });

/** Allow GET for platforms that only support GET cron URLs (still requires secret). */
export const GET = POST;
