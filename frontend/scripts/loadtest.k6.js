import http from "k6/http";
import { check, sleep } from "k6";

export const options = {
  stages: [
    { duration: "30s", target: 20 },
    { duration: "1m", target: 50 },
    { duration: "30s", target: 100 },
    { duration: "30s", target: 0 },
  ],
  thresholds: {
    http_req_failed: ["rate<0.02"],
    http_req_duration: ["p(95)<1500"],
  },
};

const BASE = __ENV.BASE_URL || "https://medibookplatform.vercel.app";
const TOKEN = __ENV.ACCESS_TOKEN || "";

export default function () {
  const headers = TOKEN ? { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" } : { "Content-Type": "application/json" };
  const res = http.get(`${BASE}/api/visit-billing/`, { headers });
  check(res, { "status 200/401/403": (r) => [200, 401, 403].includes(r.status) });
  sleep(1);
}
