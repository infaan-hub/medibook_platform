/** Content repository — specialty/hospital catalogs. */
import { prisma } from "@/lib/db";

/* --------------------------- Specialties / hospitals ----------------------- */

export const countSpecialties = () => prisma.specialty.count();

export const listSpecialties = (skip: number, take: number) =>
  prisma.specialty.findMany({ orderBy: { name: "asc" }, skip, take });

export const findSpecialty = (id: number) => prisma.specialty.findUnique({ where: { id } });

export const findSpecialtyByNameExact = (name: string) =>
  prisma.specialty.findUnique({ where: { name } });

export const createSpecialty = (data: Record<string, unknown>) =>
  prisma.specialty.create({ data: data as never });

export const updateSpecialty = (id: number, data: Record<string, unknown>) =>
  prisma.specialty.update({ where: { id }, data: data as never });

export const deleteSpecialty = (id: number) => prisma.specialty.delete({ where: { id } });

export const countHospitals = (city?: string) =>
  prisma.hospital.count({ where: city ? { city: { contains: city, mode: "insensitive" } } : undefined });

export const listHospitals = (city: string | undefined, skip: number, take: number) =>
  prisma.hospital.findMany({
    where: city ? { city: { contains: city, mode: "insensitive" } } : undefined,
    orderBy: { name: "asc" },
    skip,
    take,
  });

export const findHospital = (id: number) => prisma.hospital.findUnique({ where: { id } });

export const createHospital = (data: Record<string, unknown>) =>
  prisma.hospital.create({ data: data as never });

export const updateHospital = (id: number, data: Record<string, unknown>) =>
  prisma.hospital.update({ where: { id }, data: data as never });

export const deleteHospital = (id: number) => prisma.hospital.delete({ where: { id } });
