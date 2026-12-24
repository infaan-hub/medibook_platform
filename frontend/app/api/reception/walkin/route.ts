import { badRequest, forbidden } from "@/lib/errors";
import { created, handler, ok } from "@/lib/route";
import { requireAuth } from "@/lib/auth";
import * as reception from "@/services/reception.service";

async function requireReception(req: Request) {
  const actor = await requireAuth(req);
  if (!["reception", "nurse", "coordinator", "admin"].includes(actor.role)) throw forbidden("Staff access required.");
  return actor;
}

export const GET = handler(async ({ req }) => {
  await requireReception(req);
  return ok(await reception.listQueue(req));
});

export const POST = handler(async ({ req }) => {
  const actor = await requireReception(req);
  const body = await req.json().catch(() => { throw badRequest("Malformed JSON body."); });
  const appt = await reception.createWalkInAppointment(req, actor, body);
  return created(appt, "Walk-in checked in.");
});
