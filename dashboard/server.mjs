// Live benchmark dashboard.
//
//   DASHBOARD_HOST   address to listen on        (default 127.0.0.1; keep it behind a reverse proxy)
//   DASHBOARD_PORT   port                        (default 9999)
//   DASHBOARD_KEY    access key for Start/Stop   (default: a random key, printed at startup)
//   DASHBOARD_MAX_VUS  lower the virtual-user limit (default and hard limit: 256; it can never be raised)
//
// Anyone who can open the page can watch. Starting and stopping a run needs
// the access key. Only one benchmark runs at a time: while it runs, everyone
// else watches it live. The last 10 finished runs are kept in results/history.
//
// Data sources: results/live/status.json (written by bench.sh), the k6 REST API
// on 127.0.0.1:6565 (polled once a second), and a `docker stats` stream.
import { spawn, execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { readFileSync, readdirSync, existsSync, rmSync, writeFileSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const HOST = process.env.DASHBOARD_HOST ?? '127.0.0.1';
const PORT = parseInt(process.env.DASHBOARD_PORT ?? '9999', 10);
const KEY = process.env.DASHBOARD_KEY || randomBytes(18).toString('base64url');
const LIVE = join(ROOT, 'results/live');
const STATUS_FILE = join(LIVE, 'status.json');
const SERIES_FILE = join(LIVE, 'series.json');
const VISITORS_FILE = join(LIVE, 'visitors.json');
const RAW = join(ROOT, 'results/raw');
const HISTORY = join(ROOT, 'results/history');
const KEEP_HISTORY = 10;
// Hard limit, fixed in code: the environment can only lower it, never raise it.
const HARD_MAX_VUS = 256;
const MAX_VUS = Math.min(HARD_MAX_VUS, Math.max(1, parseInt(process.env.DASHBOARD_MAX_VUS ?? '', 10) || HARD_MAX_VUS));
const APPS = ['laravel-php', 'laravel-rust', 'laravel-go', 'nestjs'];
const ENDPOINTS = ['ping', 'json', 'chirps', 'chirp', 'mixed'];
const ACTIVE = new Set(['building', 'starting', 'warmup', 'run']);

mkdirSync(LIVE, { recursive: true });
mkdirSync(HISTORY, { recursive: true });

const clients = new Set();
const log = [];
let runner = null; // bench.sh started from this page
let stats = {}; // container name -> { cpu, mem }
let series = load(SERIES_FILE, {}); // "app/endpoint" -> [{ t, rps, ... }]
let currentKey = null;
let lastCount = null;
let lastTime = null;
let seriesDirty = false;
let machine = null;
let lastPhase = readStatus().phase; // to notice when a run ends
let history = listHistory();
const stack = readStack();

// ---------- helpers ----------

function load(file, fallback) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function saveJSON(file, data) {
  writeFileSync(file + '.tmp', JSON.stringify(data));
  renameSync(file + '.tmp', file);
}

function readStatus() {
  const s = load(STATUS_FILE, { phase: 'idle' });
  if (ACTIVE.has(s.phase) && !alive(s.pid)) s.phase = 'stopped';
  return s;
}

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function readResults(sinceMs = 0) {
  if (!existsSync(RAW)) return [];
  const out = [];
  for (const f of readdirSync(RAW)) {
    if (!f.endsWith('.json') || f.startsWith('warmup-')) continue;
    if (sinceMs && statSync(join(RAW, f)).mtimeMs < sinceMs) continue;
    const r = load(join(RAW, f), null);
    if (r) out.push(r);
  }
  return out;
}

// ---------- history: the last 10 finished runs ----------

function listHistory() {
  return readdirSync(HISTORY)
    .filter((f) => /^[\w-]+\.json$/.test(f))
    .sort()
    .reverse()
    .map((f) => load(join(HISTORY, f), null))
    .filter(Boolean)
    .map(({ id, by, started, finished, phase, opts, results }) => ({
      id, by, started, finished, phase, opts,
      count: results.filter((r) => r.rps != null).length,
    }));
}

function archive(status) {
  const started = (status.started ?? status.since) * 1000;
  // Only what this run measured: files written since it started.
  const results = readResults(started - 2000).filter((r) => (status.apps ?? []).includes(r.app));
  if (!results.some((r) => r.rps != null)) return; // nothing measured, nothing to keep
  const keys = new Set(results.filter((r) => r.endpoint).map((r) => `${r.app}/${r.endpoint}`));
  const id = new Date(started).toISOString().replace(/[:.]/g, '-');
  saveJSON(join(HISTORY, `${id}.json`), {
    id,
    by: status.by || 'terminal',
    started,
    finished: Date.now(),
    phase: status.phase,
    opts: { apps: status.apps, endpoints: status.endpoints, vus: status.vus, duration: status.duration, warmup: status.warmup },
    results,
    series: Object.fromEntries(Object.entries(series).filter(([k]) => keys.has(k))),
    machine,
  });
  const files = readdirSync(HISTORY).filter((f) => f.endsWith('.json')).sort();
  for (const f of files.slice(0, Math.max(0, files.length - KEEP_HISTORY))) rmSync(join(HISTORY, f));
  history = listHistory();
}

function pushLog(text) {
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').trimEnd();
    // Skip docker build/compose chatter; keep what a person wants to read.
    if (!line || /^#\d|^\s*(Container|Network|Volume|Image)\b|^ ?[✔✓]|resolve|sha256|DONE \d/.test(line)) continue;
    log.push(line.replaceAll(ROOT, '.'));
  }
  if (log.length > 300) log.splice(0, log.length - 300);
}

const clean = (s, n = 40) => String(s ?? '').replace(/[^\p{L}\p{N} ._@'-]/gu, '').trim().slice(0, n);

function validOpts(o = {}) {
  const apps = (Array.isArray(o.apps) ? o.apps : APPS).filter((a) => APPS.includes(a));
  const endpoints = (Array.isArray(o.endpoints) ? o.endpoints : ENDPOINTS).filter((e) => ENDPOINTS.includes(e));
  const time = (v, d, max) => {
    const m = /^(\d+)([sm])$/.exec(String(v ?? ''));
    const s = m ? +m[1] * (m[2] === 'm' ? 60 : 1) : d;
    return `${Math.min(max, Math.max(1, s))}s`;
  };
  return {
    apps: APPS.filter((a) => apps.includes(a)),
    endpoints: ENDPOINTS.filter((e) => endpoints.includes(e)),
    vus: Math.max(1, parseInt(o.vus, 10) || 64),
    duration: time(o.duration, 30, 600),
    warmup: time(o.warmup, 10, 120),
    fresh: !!o.fresh,
  };
}

// ---------- tech stack (read from lockfiles and Dockerfiles, not typed by hand) ----------

function readStack() {
  const text = (p) => {
    try {
      return readFileSync(join(ROOT, p), 'utf8');
    } catch {
      return '';
    }
  };
  const from = (p) => (text(p).match(/^FROM\s+(\S+)/m) || [])[1] || '?';
  const composer = load(join(ROOT, 'laravel-php/composer.lock'), { packages: [] }).packages;
  const php = (n) => composer.find((p) => p.name === n)?.version?.replace(/^v/, '') ?? '?';
  const npm = load(join(ROOT, 'nestjs/package-lock.json'), { packages: {} }).packages;
  const node = (n) => npm[`node_modules/${n}`]?.version ?? '?';
  const cargo = (text('laravel-rust/Cargo.lock').match(/name = "laravel-rust"\nversion = "([^"]+)"/) || [])[1] || '?';
  const gomod = (text('laravel-go/go.mod').match(/go\.laravel\.com v(\S+)/) || [])[1] || '?';
  return {
    'laravel-php': [
      ['Language', `PHP — image ${from('laravel-php/Dockerfile')}`],
      ['Framework', `Laravel ${php('laravel/framework')}`],
      ['HTTP server', `Octane ${php('laravel/octane')} on FrankenPHP (Caddy), 4 workers`],
      ['ORM', 'Eloquent'],
      ['DB pool', '1 connection per worker'],
    ],
    'laravel-rust': [
      ['Language', `Rust — image ${from('laravel-rust/Dockerfile')}`],
      ['Framework', `Laravel Rust ${cargo} (beta)`],
      ['HTTP server', 'Built in (async, Tokio), mimalloc'],
      ['ORM', 'Laravel Rust models (#[model])'],
      ['Build', 'release, thin LTO, codegen-units=1'],
      ['DB pool', '20 connections'],
    ],
    'laravel-go': [
      ['Language', `Go — image ${from('laravel-go/Dockerfile')}`],
      ['Framework', `Laravel Go ${gomod} (beta)`],
      ['HTTP server', 'Built in (net/http)'],
      ['ORM', 'Laravel Go models (model.Query)'],
      ['Build', 'CGO_ENABLED=0, -trimpath, stripped'],
      ['DB pool', '20 connections'],
    ],
    nestjs: [
      ['Language', `TypeScript on Node — image ${from('nestjs/Dockerfile')}`],
      ['Framework', `NestJS ${node('@nestjs/core')}`],
      ['HTTP server', `Fastify ${node('fastify')} (@nestjs/platform-fastify)`],
      ['ORM', `TypeORM ${node('typeorm')}, pg ${node('pg')}`],
      ['DB pool', '20 connections'],
    ],
  };
}

function readMachine() {
  execFile('docker', ['info', '--format', '{{json .}}'], { maxBuffer: 4 << 20 }, (err, out) => {
    if (err) return;
    try {
      const i = JSON.parse(out);
      machine = { cpus: i.NCPU, memGiB: +(i.MemTotal / 2 ** 30).toFixed(1), os: i.OperatingSystem, arch: i.Architecture, docker: i.ServerVersion };
    } catch {}
  });
}

// ---------- docker stats stream ----------

function pct(s) {
  return s ? parseFloat(s) : null;
}

function mib(s) {
  const m = s?.split(' / ')[0].match(/([\d.]+)\s*([KMG]i?B|B)/);
  if (!m) return null;
  const n = parseFloat(m[1]);
  return { G: n * 1024, K: n / 1024, B: n / 1048576 }[m[2][0]] ?? n;
}

function watchDockerStats() {
  const p = spawn('docker', ['stats', '--format', '{{json .}}']);
  let buf = '';
  p.stdout.on('data', (d) => {
    buf += d.toString();
    const lines = buf.split('\n');
    buf = lines.pop();
    for (const raw of lines) {
      const line = raw.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').trim();
      if (!line.startsWith('{')) continue;
      try {
        const s = JSON.parse(line);
        stats[s.Name] = { cpu: pct(s.CPUPerc), mem: mib(s.MemUsage) };
      } catch {}
    }
  });
  p.on('exit', () => setTimeout(watchDockerStats, 2000));
}

const findStat = (pred) => {
  const name = Object.keys(stats).find(pred);
  return name ? stats[name] : null;
};

// ---------- k6 ----------

async function k6Metrics() {
  try {
    const res = await fetch('http://127.0.0.1:6565/v1/metrics', { signal: AbortSignal.timeout(800) });
    const { data } = await res.json();
    const get = (id) => data.find((m) => m.id === id)?.attributes.sample;
    return { reqs: get('http_reqs'), dur: get('http_req_duration'), failed: get('http_req_failed'), vus: get('vus') };
  } catch {
    return null;
  }
}

// ---------- 1 s tick ----------

let ticking = false;
async function tick() {
  if (ticking) return; // never overlap two polls
  ticking = true;
  try {
    await poll();
  } finally {
    ticking = false;
  }
}

async function poll() {
  const status = readStatus();
  let live = null;

  if (status.phase === 'warmup' || status.phase === 'run') {
    const key = `${status.app}/${status.endpoint}/${status.phase}`;
    if (key !== currentKey) {
      currentKey = key;
      lastCount = null;
      if (status.phase === 'run') series[`${status.app}/${status.endpoint}`] = [];
    }
    const m = await k6Metrics();
    const now = Date.now(); // after the fetch, so the count and the time match
    if (m?.reqs) {
      const rps = lastCount === null ? m.reqs.rate : ((m.reqs.count - lastCount) * 1000) / (now - lastTime);
      lastCount = m.reqs.count;
      lastTime = now;
      const app = findStat((n) => n === `laravel-bench-${status.app}-1`);
      const db = findStat((n) => n === 'laravel-bench-postgres-1');
      const k6 = findStat((n) => n.startsWith('laravel-bench-k6-run'));
      live = {
        rps,
        total: m.reqs.count,
        p50: m.dur?.med,
        p90: m.dur?.['p(90)'],
        p95: m.dur?.['p(95)'],
        err: m.failed?.rate ?? 0,
        vus: m.vus?.value,
        cpu: app?.cpu ?? null,
        mem: app?.mem ?? null,
        dbCpu: db?.cpu ?? null,
        k6Cpu: k6?.cpu ?? null,
      };
      if (status.phase === 'run') {
        const s = series[`${status.app}/${status.endpoint}`];
        s.push({ t: s.length, ...live });
        seriesDirty = true;
      }
    }
  } else {
    currentKey = null;
  }

  // Persist charts every few seconds, so a restart or a late visitor still sees them.
  if (seriesDirty && (Date.now() / 1000) % 5 < 1) {
    saveJSON(SERIES_FILE, series);
    seriesDirty = false;
  }

  // A run just ended (finished, stopped or failed): keep it in history.
  if (ACTIVE.has(lastPhase) && !ACTIVE.has(status.phase)) {
    if (seriesDirty) saveJSON(SERIES_FILE, series), (seriesDirty = false);
    archive(status);
  }
  lastPhase = status.phase;

  broadcast(status, live);
}

function broadcast(status, live) {
  const payload = JSON.stringify({
    status,
    live,
    series,
    results: readResults(),
    log: log.slice(-80),
    runner: runner ? 'page' : ACTIVE.has(status.phase) ? 'terminal' : null,
    history,
    viewers: clients.size,
    stack,
    machine,
    maxVus: MAX_VUS,
    now: Date.now(),
  });
  for (const res of clients) res.write(`data: ${payload}\n\n`);
}

// ---------- visitor names: Nagorik-01, Nagorik-02, … ----------

function nextName() {
  const v = load(VISITORS_FILE, { next: 1 });
  const name = `Nagorik-${String(v.next).padStart(2, '0')}`;
  saveJSON(VISITORS_FILE, { next: v.next + 1 });
  return name;
}

// ---------- start / stop ----------

function launch(job) {
  const { opts, by } = job;
  if (opts.fresh) {
    rmSync(RAW, { recursive: true, force: true });
    series = {};
    saveJSON(SERIES_FILE, series);
  }
  pushLog(`── ${by} started: VUS=${opts.vus} DURATION=${opts.duration} WARMUP=${opts.warmup} ENDPOINTS="${opts.endpoints.join(' ')}" ./bench.sh ${opts.apps.join(' ')}`);
  runner = spawn(join(ROOT, 'bench.sh'), opts.apps, {
    cwd: ROOT,
    detached: true, // own process group, so Stop ends bash and its children together
    env: {
      ...process.env,
      VUS: String(opts.vus),
      DURATION: opts.duration,
      WARMUP: opts.warmup,
      ENDPOINTS: opts.endpoints.join(' '),
      RUN_BY: by,
    },
  });
  runner.stdout.on('data', (d) => pushLog(d.toString()));
  runner.stderr.on('data', (d) => pushLog(d.toString()));
  runner.on('exit', (code) => {
    pushLog(`── bench.sh exited with code ${code}`);
    runner = null;
  });
}

function start(body) {
  const opts = validOpts(body);
  const by = clean(body.by) || nextName();
  if (!opts.apps.length || !opts.endpoints.length) return { status: 400, error: 'Pick at least one framework and one endpoint.' };
  if (opts.vus > MAX_VUS) return { status: 400, error: `At most ${MAX_VUS} virtual users per run on this server.` };
  const s = readStatus();
  if (runner || ACTIVE.has(s.phase)) {
    return { status: 409, error: `${s.by || 'Someone'} is running a benchmark. Watch it live; you can start yours when it finishes.` };
  }
  launch({ by, opts });
  return { status: 200, started: true };
}

function stop(by) {
  const s = readStatus();
  if (runner) {
    try {
      process.kill(-runner.pid, 'SIGTERM');
    } catch {}
  } else if (s.pid && alive(s.pid)) {
    try {
      process.kill(s.pid, 'SIGTERM');
    } catch {}
  }
  // The k6 container outlives a killed `docker compose run`; end it too.
  execFile('sh', ['-c', 'ids=$(docker ps -q --filter label=com.docker.compose.service=k6); [ -z "$ids" ] || docker kill $ids'], () => {});
  pushLog(`── Stopped by ${by}.`);
}

// ---------- auth ----------

const keyHash = createHash('sha256').update(KEY).digest();
let failures = []; // timestamps of wrong keys, across all clients

function authorized(req) {
  const given = String(req.headers['x-dashboard-key'] ?? '');
  const ok = timingSafeEqual(createHash('sha256').update(given).digest(), keyHash);
  if (!ok) failures.push(Date.now());
  return ok;
}

function lockedOut() {
  const minute = Date.now() - 60_000;
  failures = failures.filter((t) => t > minute);
  return failures.length >= 10;
}

// ---------- http ----------

function body(req) {
  return new Promise((resolve) => {
    let b = '';
    req.on('data', (d) => {
      b += d;
      if (b.length > 10_000) req.destroy();
    });
    req.on('end', () => resolve(safeParse(b)));
  });
}

function safeParse(b) {
  try {
    return JSON.parse(b || '{}');
  } catch {
    return {};
  }
}

function send(res, code, data, type = 'application/json') {
  res.writeHead(code, {
    'Content-Type': type,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'",
  });
  res.end(type === 'application/json' ? JSON.stringify(data) : data);
}

const server = createServer(async (req, res) => {
  const url = req.url.split('?')[0];

  if (req.method === 'GET' && (url === '/' || url === '/index.html')) {
    return send(res, 200, readFileSync(join(ROOT, 'dashboard/index.html')), 'text/html; charset=utf-8');
  }
  if (req.method === 'GET' && url === '/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no', // nginx: don't buffer the stream
    });
    res.write('retry: 3000\n\n');
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }

  if (req.method === 'POST' && url === '/whoami') {
    return send(res, 200, { name: nextName() });
  }

  if (req.method === 'GET' && url.startsWith('/history/')) {
    const id = url.slice('/history/'.length);
    const file = join(HISTORY, `${id}.json`);
    if (!/^[\w-]+$/.test(id) || !existsSync(file)) return send(res, 404, { error: 'Not found' });
    return send(res, 200, readFileSync(file, 'utf8'), 'application/json; charset=utf-8');
  }

  if (req.method === 'POST' && ['/start', '/stop', '/auth'].includes(url)) {
    if (lockedOut()) return send(res, 429, { error: 'Too many wrong keys. Wait a minute.' });
    if (!authorized(req)) return send(res, 401, { error: 'Wrong or missing access key.' });
    const b = await body(req);
    if (url === '/auth') return send(res, 200, { ok: true });
    if (url === '/start') {
      const r = start(b);
      return send(res, r.status, r);
    }
    if (url === '/stop') {
      stop(clean(b.by) || 'someone');
      return send(res, 200, {});
    }
  }
  send(res, 404, { error: 'Not found' });
});

readMachine();
watchDockerStats();
setInterval(tick, 1000);
server.listen(PORT, HOST, () => {
  console.log(`Dashboard: http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  if (!process.env.DASHBOARD_KEY) {
    console.log(`Access key (for Start/Stop): ${KEY}`);
    console.log(`One-click link for you:      http://localhost:${PORT}/#key=${KEY}`);
    console.log('Set DASHBOARD_KEY to keep the same key across restarts.');
  }
});
