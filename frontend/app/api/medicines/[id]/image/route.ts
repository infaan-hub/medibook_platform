/**
 * POST /api/medicines/{id}/image - upload a photo for a medicine (PNG/JPEG/WEBP/GIF, max 5 MB).
 */
import { handler, ok, notFound, intParam, readMultipart, badRequest } from "@/lib/route";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { badRequest as apiBadRequest } from "@/lib/errors";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

export const POST = handler(async (ctx) => {
  const user = await requireAuth(ctx.req);
  const id = intParam(ctx.params.id);
  if (id === null) throw notFound();
  const med = await prisma.medicine.findUnique({ where: { id } });
  if (!med) throw notFound();
  if (!["admin", "pharmacist"].includes(user.role)) throw apiBadRequest("Only pharmacy staff can manage medicines.");
  const multipart = await readMultipart(ctx.req);
  const file = multipart.file;
  if (!file) throw badRequest("No file provided.");
  const allowed = ["image/png", "image/jpeg", "image/webp", "image/gif"];
  if (!allowed.includes(file.type)) throw badRequest("Only PNG, JPEG, WEBP or GIF files are allowed.");
  if (file.size > 5 * 1024 * 1024) throw badRequest("File must be 5 MB or smaller.");
  const buffer = Buffer.from(await file.arrayBuffer());
  const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-80);
  const target = join(process.env.MEDIA_ROOT || "uploads", "medicines", String(id), safe);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, buffer);
  await prisma.medicine.update({ where: { id }, data: { photo: target } });
  return ok({ photo: target });
});
