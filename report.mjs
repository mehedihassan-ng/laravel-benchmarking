// Turns results/raw/*.json into results/summary.md (and prints it).
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const RAW = 'results/raw';
const APPS = ['laravel-php', 'laravel-rust', 'laravel-go', 'nestjs'];
const ENDPOINTS = {
  ping: 'GET /api/v1/ping (hello-world JSON)',
  json: 'GET /api/v1/json (50 objects, no DB)',
  chirps: 'GET /api/v1/chirps?page=N (paginated + author)',
  chirp: 'GET /api/v1/chirps/{id} (single row + author)',
  mixed: "Mixed (Laravel's official 50/20/10/20 mix)",
};

const runs = [];
const memory = {};
const images = {};
for (const file of readdirSync(RAW)) {
  const data = JSON.parse(readFileSync(`${RAW}/${file}`, 'utf8'));
  if (file.endsWith('-memory.json')) memory[data.app] = data.mem.split(' / ')[0];
  else if (file.endsWith('-image.json')) images[data.app] = `${(data.image_bytes / 1e6).toFixed(0)} MB`;
  else runs.push(data);
}

const apps = APPS.filter((a) => runs.some((r) => r.app === a));
const find = (app, ep) => runs.find((r) => r.app === app && r.endpoint === ep);
const fmt = (n) => Math.round(n).toLocaleString('en-US');

let md = '# Benchmark results\n\n';
const sample = runs[0];
if (sample) {
  md += `Each app: 1 vCPU, 1 GiB, same Postgres 17. k6 closed loop, ${sample.vus} VUs, ${sample.duration} per endpoint after warm-up.\n\n`;
}

md += '## Requests per second (higher is better)\n\n';
md += `| Endpoint | ${apps.join(' | ')} |\n|---|${apps.map(() => '---:').join('|')}|\n`;
for (const [ep, label] of Object.entries(ENDPOINTS)) {
  const base = find('laravel-php', ep)?.rps;
  const cells = apps.map((a) => {
    const r = find(a, ep);
    if (!r) return '—';
    const x = base && a !== 'laravel-php' ? ` (${(r.rps / base).toFixed(1)}x)` : '';
    const err = r.error_rate > 0 ? ` ⚠ ${(r.error_rate * 100).toFixed(1)}% err` : '';
    return `${fmt(r.rps)}${x}${err}`;
  });
  md += `| ${label} | ${cells.join(' | ')} |\n`;
}
md += '\n(Nx) = multiple of Laravel PHP on the same endpoint.\n\n';

md += '## Latency p50 / p99 in ms (lower is better)\n\n';
md += `| Endpoint | ${apps.join(' | ')} |\n|---|${apps.map(() => '---:').join('|')}|\n`;
for (const [ep, label] of Object.entries(ENDPOINTS)) {
  const cells = apps.map((a) => {
    const r = find(a, ep);
    return r ? `${r.latency_ms.p50.toFixed(1)} / ${r.latency_ms.p99.toFixed(1)}` : '—';
  });
  md += `| ${label} | ${cells.join(' | ')} |\n`;
}

md += '\n## Footprint\n\n';
md += `| | ${apps.join(' | ')} |\n|---|${apps.map(() => '---:').join('|')}|\n`;
md += `| Memory after load | ${apps.map((a) => memory[a] ?? '—').join(' | ')} |\n`;
md += `| Docker image size | ${apps.map((a) => images[a] ?? '—').join(' | ')} |\n`;

writeFileSync('results/summary.md', md);
console.log(md);
