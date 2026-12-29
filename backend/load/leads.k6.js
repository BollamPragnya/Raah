// k6 load test for request capture at production scale (run from a load-test machine, against staging):
//   k6 run -e API=https://staging.example.com/api/v1 load/leads.k6.js
// 50 new requests a second for 10 minutes, with 10% double submits; fails if p95 > 300 ms or any request errors.
// Then verify in the database (see scripts/load-test-leads.mjs for the queries): saved = customers, none assigned twice.
import http from 'k6/http';
import { check } from 'k6';

export const options = {
  scenarios: {
    burst: { executor: 'constant-arrival-rate', rate: 50, timeUnit: '1s', duration: '10m', preAllocatedVUs: 200, maxVUs: 1000 },
  },
  thresholds: { http_req_duration: ['p(95)<300'], http_req_failed: ['rate<0.001'] },
};

const API = __ENV.API || 'http://localhost:8000/api/v1';
const DESTS = ['Goa', 'Kerala', 'Bali', 'Ladakh', 'Kashmir', 'Dubai', 'Maldives', 'Singapore'];

export default function () {
  const n = __VU * 1_000_000 + __ITER;
  const body = JSON.stringify({ phone: `7${String(n).padStart(9, '0').slice(-9)}`, name: `k6 ${n}`, source: 'CALLBACK', destinationInterest: DESTS[n % DESTS.length], consent: true, idempotencyKey: `k6-${__VU}-${__ITER}-${Date.now()}`, notes: 'k6 load test' });
  const params = { headers: { 'content-type': 'application/json' } };
  const r = http.post(`${API}/leads`, body, params);
  check(r, { accepted: (res) => res.status === 202 });
  if (n % 10 === 0) http.post(`${API}/leads`, body, params); // the double click: must not create a second request
}
