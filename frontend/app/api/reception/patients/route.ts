import { badRequest, forbidden } from "@/lib/errors";
import { created, handler, ok } from "@/lib/route";
import { requireAuth } from "@/lib/auth";
import * as reception from "@/services/reception.service";

async function requireReception(req: Request) {
  const actor = await requireAuth(req);
  if (!["reception", "coordinator", "admin"].includes(actor.role)) throw forbidden("Reception access required.");
  return actor;
}

export const GET = handler(async ({ req }) => {
  await requireReception(req);
  const q = new URL(req.url).searchParams.get("q") ?? "";
  return ok(await reception.listPatients(req, q));
});

export const POST = handler(async ({ req }) => {
  const actor = await requireReception(req);
  const body = await req.json().catch(() => { throw badRequest("Malformed JSON body."); });
  const user = await reception.createWalkInPatient(req, actor, body);
  return created(user, "Patient registered.");
});
