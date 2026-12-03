// Closed-loop load test: VUS virtual users hammer one endpoint for DURATION.
// Reports requests/sec, latency percentiles and error rate.
//
//   ENDPOINT = ping | json | chirps | chirp | mixed
//   mixed mirrors Laravel's official benchmark mix:
//     50% feed page 1, 20% page 2, 10% page 3, 20% single chirp.
import http from 'k6/http';
import { check } from 'k6';

const BASE = __ENV.BASE_URL;
const ENDPOINT = __ENV.ENDPOINT || 'ping';
const NAME = __ENV.NAME || 'app';

export const options = {
  vus: parseInt(__ENV.VUS || '64', 10),
  duration: __ENV.DURATION || '30s',
  discardResponseBodies: true,
  summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
  noConnectionReuse: false,
};

const params = { headers: { Accept: 'application/json' }, timeout: '10s' };

function pick() {
  switch (ENDPOINT) {
    case 'ping':
      return '/api/v1/ping';
    case 'json':
      return '/api/v1/json';
    case 'chirps':
      return `/api/v1/chirps?page=${1 + (__ITER % 4)}`;
    case 'chirp':
      return `/api/v1/chirps/${1 + Math.floor(Math.random() * 200)}`;
    case 'mixed': {
      const r = Math.random();
      if (r < 0.5) return '/api/v1/chirps?page=1';
      if (r < 0.7) return '/api/v1/chirps?page=2';
      if (r < 0.8) return '/api/v1/chirps?page=3';
      return `/api/v1/chirps/${1 + Math.floor(Math.random() * 200)}`;
    }
    default:
      throw new Error(`unknown ENDPOINT ${ENDPOINT}`);
  }
}

export default function () {
  const res = http.get(BASE + pick(), params);
  check(res, { 'status 200': (r) => r.status === 200 });
}

export function handleSummary(data) {
  const m = data.metrics;
  const d = m.http_req_duration.values;
  const out = {
    app: NAME,
    endpoint: ENDPOINT,
    vus: options.vus,
    duration: options.duration,
    requests: m.http_reqs.values.count,
    rps: m.http_reqs.values.rate,
    error_rate: m.http_req_failed.values.rate,
    latency_ms: { avg: d.avg, p50: d.med, p90: d['p(90)'], p95: d['p(95)'], p99: d['p(99)'], max: d.max },
  };
  const line = `${NAME.padEnd(13)} ${ENDPOINT.padEnd(7)} ${out.rps.toFixed(0).padStart(7)} req/s  p50 ${d.med.toFixed(2)}ms  p99 ${d['p(99)'].toFixed(2)}ms  errors ${(out.error_rate * 100).toFixed(2)}%\n`;
  return {
    stdout: line,
    [`/results/raw/${NAME}-${ENDPOINT}.json`]: JSON.stringify(out, null, 2),
  };
}
