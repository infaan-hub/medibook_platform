import { badRequest, handler, ok } from "@/lib/route";
import { unauthorized } from "@/lib/errors";
import * as billing from "@/services/visit-billing.service";

function idOf(value: unknown) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) throw badRequest("Invalid bill ID.");
  return id;
}

export const GET = handler(async ({ req, user }) => {
  if (!user) throw unauthorized();
  const query = new URL(req.url).searchParams;
  return ok(await billing.dischargeSummary(user, idOf(query.get("id"))));
});
