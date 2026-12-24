import { badRequest } from "@/lib/errors";
import { created, handler, ok } from "@/lib/route";
import { requireAuth } from "@/lib/auth";
import { forbidden } from "@/lib/errors";
import * as coordinator from "@/services/coordinator.service";

export const GET = handler(async ({ req }) => {
  const actor = await requireAuth(req);
  if (actor.role !== "coordinator" && actor.role !== "admin") throw forbidden("Coordinator access required.");
  const role = new URL(req.url).searchParams.get("role") ?? undefined;
  return ok(await coordinator.listStaff(role || undefined));
});

export const POST = handler(async ({ req }) => {
  const actor = await requireAuth(req);
  if (actor.role !== "coordinator" && actor.role !== "admin") throw forbidden("Coordinator access required.");
  const body = await req.json().catch(() => {
    throw badRequest("Malformed JSON body.");
  });
  const user = await coordinator.createStaff(req, actor, body);
  return created(user, "Staff account created.");
});
