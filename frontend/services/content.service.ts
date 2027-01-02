/**
 * Content service - specialty/hospital catalogs.
 */
import { notFound, ValidationError } from "@/lib/errors";
import { hospitalDto, specialtyDto } from "@/lib/serializers";
import { hospitalWriteSchema, specialtyWriteSchema } from "@/validators/more";
import { parse } from "@/validators/base";
import * as content from "@/repositories/content.repo";
import { cacheDelPrefix, cacheKey, cacheWrap } from "@/lib/cache";

const CATALOG_TTL_SECONDS = 300;

/* --------------------------- Specialties / hospitals ----------------------- */

export const listSpecialtyPage = (skip: number, take: number) =>
  cacheWrap(cacheKey(["specialties", "page", skip, take]), CATALOG_TTL_SECONDS, () =>
    content.listSpecialties(skip, take)
  );
export const countSpecialtyRows = () =>
  cacheWrap(cacheKey(["specialties", "count"]), CATALOG_TTL_SECONDS, () => content.countSpecialties());

export async function retrieveSpecialty(id: number) {
  const row = await content.findSpecialty(id);
  if (!row) throw notFound();
  return specialtyDto(row);
}

export async function createSpecialty(body: unknown) {
  const input = parse(specialtyWriteSchema, body);
  if (await content.findSpecialtyByNameExact(input.name)) {
    throw new ValidationError({ name: ["specialty specialty with this name already exists."] });
  }
  const row = await content.createSpecialty({
    name: input.name,
    patient_friendly_name: input.patient_friendly_name ?? "",
    description: input.description ?? "",
    what_to_expect: input.what_to_expect ?? "",
    icon_url: input.icon_url ?? "",
  });
  await cacheDelPrefix("mb:specialties:");
  return specialtyDto(row);
}

export async function updateSpecialty(id: number, body: unknown, full: boolean) {
  const existing = await content.findSpecialty(id);
  if (!existing) throw notFound();
  const schema = full ? specialtyWriteSchema : specialtyWriteSchema.partial();
  const input = parse(schema, body);
  const row = await content.updateSpecialty(id, { ...(input as Record<string, unknown>) });
  await cacheDelPrefix("mb:specialties:");
  return specialtyDto(row);
}

export async function destroySpecialty(id: number): Promise<void> {
  if (!(await content.findSpecialty(id))) throw notFound();
  await content.deleteSpecialty(id);
  await cacheDelPrefix("mb:specialties:");
}

export const listHospitalPage = (city: string | undefined, skip: number, take: number) =>
  cacheWrap(cacheKey(["hospitals", "page", city ?? "", skip, take]), CATALOG_TTL_SECONDS, () =>
    content.listHospitals(city, skip, take)
  );
export const countHospitalRows = (city?: string) =>
  cacheWrap(cacheKey(["hospitals", "count", city ?? ""]), CATALOG_TTL_SECONDS, () =>
    content.countHospitals(city)
  );

export async function retrieveHospital(id: number) {
  const row = await content.findHospital(id);
  if (!row) throw notFound();
  return hospitalDto(row);
}

export async function createHospital(body: unknown) {
  const input = parse(hospitalWriteSchema, body);
  const row = await content.createHospital({
    name: input.name,
    city: input.city,
    address: input.address ?? "",
    phone: input.phone ?? "",
    email: input.email ?? "",
    location_details: input.location_details ?? {},
  });
  await cacheDelPrefix("mb:hospitals:");
  return hospitalDto(row);
}

export async function updateHospital(id: number, body: unknown, full: boolean) {
  const existing = await content.findHospital(id);
  if (!existing) throw notFound();
  const schema = full ? hospitalWriteSchema : hospitalWriteSchema.partial();
  const input = parse(schema, body);
  const row = await content.updateHospital(id, { ...(input as Record<string, unknown>) });
  await cacheDelPrefix("mb:hospitals:");
  return hospitalDto(row);
}

export async function destroyHospital(id: number): Promise<void> {
  if (!(await content.findHospital(id))) throw notFound();
  await content.deleteHospital(id);
  await cacheDelPrefix("mb:hospitals:");
}

