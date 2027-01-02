import { handler, ok } from "@/lib/route";
import { prisma } from "@/lib/db";
import { DOCTOR_INCLUDE } from "@/repositories/doctors.repo";
import { withAvailableToday } from "@/services/doctor.service";
import { cacheKey, cacheWrap } from "@/lib/cache";
import { todayIso } from "@/lib/dates";

/**
 * GET /api/doctors/top/ - the four doctors with the most appointments.
 *
 * Optimized: orders by appointment count in the database (instead of loading
 * every doctor into memory) and caches the result briefly.
 */
export const GET = handler(async ({ req }) => {
  const today = todayIso();
  const key = cacheKey(["doctors", "top", today]);

  const dtos = await cacheWrap(key, 60, async () => {
    const rows = await prisma.doctor.findMany({
      where: { user: { is_active: true } },
      include: DOCTOR_INCLUDE,
      orderBy: [{ appointments: { _count: "desc" } }, { average_rating: "desc" }],
      take: 4,
    });
    return withAvailableToday(req, rows);
  });

  const res = ok(dtos.filter(Boolean));
  res.headers.set("Cache-Control", "private, max-age=30, stale-while-revalidate=120");
  return res;
});
