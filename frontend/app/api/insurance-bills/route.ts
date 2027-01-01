/**
 * /api/insurance-bills — reception insurance bills / claims desk.
 *
 * GET  ?account_id=<id>            → full claim/bill form payload
 * GET  ?status=&search=            → claim list (reception/admin/coordinator)
 * POST JSON { account_id, action? }:
 *        - default / action "update" → update claim status/reference/evidence
 *        - action "log" { event, note } → audit-only event (printed/viewed/…)
 * POST multipart { account_id, file } → attach claim evidence
 */
import { badRequest, handler, ok } from "@/lib/route";
import { unauthorized } from "@/lib/errors";
import * as insurance from "@/services/insurance.service";

function idOf(value: unknown): number {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) throw badRequest("Invalid visit bill ID.");
  return id;
}

export const GET = handler(async ({ req, user }) => {
  if (!user) throw unauthorized();
  const actor = user;
  const qs = new URL(req.url).searchParams;
  if (qs.has("account_id") || qs.has("id")) {
    return ok(await insurance.getInsuranceBill(actor, idOf(qs.get("account_id") ?? qs.get("id"))));
  }
  return ok(
    await insurance.listInsuranceBills(actor, {
      status: qs.get("status"),
      search: qs.get("search"),
    }),
  );
});

export const POST = handler(async ({ req, user }) => {
  if (!user) throw unauthorized();
  const actor = user;
  const contentType = req.headers.get("content-type") ?? "";

  if (contentType.includes("multipart/form-data")) {
    const form = await req.formData();
    const accountId = idOf(form.get("account_id") ?? form.get("id"));
    const raw = form.get("file");
    if (!(raw instanceof File)) throw badRequest("Choose a file to attach.");
    const item = await insurance.uploadClaimEvidence(actor, accountId, raw);
    return ok(item, "Claim evidence attached.");
  }

  const body = (await req.json().catch(() => {
    throw badRequest("Malformed JSON body.");
  })) as Record<string, unknown>;
  const accountId = idOf(body.account_id ?? body.id);

  if (body.action === "log") {
    const event = await insurance.logInsuranceClaimAction(
      actor,
      accountId,
      body.event ?? body.log_action,
      body.note,
    );
    return ok(event);
  }

  return ok(await insurance.updateInsuranceClaim(actor, accountId, body), "Insurance claim updated.");
});
