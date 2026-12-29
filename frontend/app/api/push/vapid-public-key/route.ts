/** GET /api/push/vapid-public-key/ - public VAPID key for Web Push subscribe. */
import { handler, ok, notFound } from "@/lib/route";
import { vapidPublicKey, vapidConfigured } from "@/lib/push";

// Public by design (the client and the service worker both need it, and the
// service worker has no access token). skipAuth keeps a stale/expired
// Authorization header from turning this into a 401 that breaks subscribe.
export const GET = handler(
  async () => {
    if (!vapidConfigured()) throw notFound();
    return ok({ publicKey: vapidPublicKey() }, "ok");
  },
  { skipAuth: true }
);
