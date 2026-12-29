/**
 * Automatic expiry for planned psychology-service sessions.
 */
import { prisma } from "@/lib/db";
import { notify, broadcastPlatformDataUpdated } from "@/lib/notify";

export interface SessionExpiryResult {
  psychotherapy_sessions: number;
  psychotherapy_requests: number;
}

function emptyResult(): SessionExpiryResult {
  return { psychotherapy_sessions: 0, psychotherapy_requests: 0 };
}

const PSYCHOTHERAPY_REQUEST_ACTIVE = [
  "pending",
  "assigned",
  "accepted",
  "in_progress",
  "follow_up",
] as const;

function sessionEndUtc(date: Date, endTime: string): Date {
  const [h, m] = endTime.split(":").map((v) => Number(v));
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), h || 0, m || 0, 0, 0));
}

async function expirePsychotherapySessions(now: Date, result: SessionExpiryResult): Promise<void> {
  const stale = await prisma.psychotherapySession.findMany({
    where: {
      status: "scheduled",
      request: { status: { in: [...PSYCHOTHERAPY_REQUEST_ACTIVE] } },
    },
    select: {
      id: true,
      psychotherapy_request_id: true,
      session_number: true,
      scheduled_date: true,
      end_time: true,
      request: { select: { patient_id: true } },
    },
  });

  for (const session of stale) {
    if (sessionEndUtc(session.scheduled_date, session.end_time) > now) continue;
    const changed = await prisma.psychotherapySession.updateMany({
      where: { id: session.id, status: "scheduled" },
      data: { status: "expired", expired_at: now },
    });
    if (changed.count === 0) continue;
    result.psychotherapy_sessions += changed.count;
  }

  const requests = await prisma.psychotherapyRequest.findMany({
    where: { status: { in: [...PSYCHOTHERAPY_REQUEST_ACTIVE] } },
    select: { id: true, patient_id: true, sessions: { select: { status: true } } },
  });

  for (const request of requests) {
    if (request.sessions.length === 0) continue;
    const allDone = request.sessions.every((s) => ["completed", "expired", "cancelled"].includes(s.status));
    const anyExpired = request.sessions.some((s) => s.status === "expired");
    const anyCompleted = request.sessions.some((s) => s.status === "completed");
    if (!allDone || !anyExpired || anyCompleted) continue;
    const changed = await prisma.psychotherapyRequest.updateMany({
      where: { id: request.id, status: { in: [...PSYCHOTHERAPY_REQUEST_ACTIVE] } },
      data: { status: "expired", expired_at: now },
    });
    if (changed.count === 0) continue;
    result.psychotherapy_requests += 1;
    await notify(
      request.patient_id,
      "system",
      "Your psychotherapy request has expired because sessions were not started in time. Please request a new session.",
      null,
      "Psychotherapy expired"
    ).catch((error) => console.error("[session-expiry] psychotherapy notification failed", error));
  }
}

export async function expireStaleSessions(now = new Date()): Promise<SessionExpiryResult> {
  const result = emptyResult();
  try {
    await expirePsychotherapySessions(now, result);
    if (result.psychotherapy_sessions > 0 || result.psychotherapy_requests > 0) {
      broadcastPlatformDataUpdated("psychotherapy");
    }
  } catch (error) {
    console.error("[session-expiry] failed", error);
  }
  return result;
}
