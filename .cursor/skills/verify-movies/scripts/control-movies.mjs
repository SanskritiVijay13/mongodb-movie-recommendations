#!/usr/bin/env node
import { spawn, execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  unlinkSync,
  rmSync,
  openSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import dotenv from 'dotenv';
import { chromium } from 'playwright';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SKILL_ROOT = resolve(__dirname, '..');
const REPO_ROOT = resolve(SKILL_ROOT, '../../..');
const RUN_DIR = join(SKILL_ROOT, '.run');
const STATE_PATH = join(RUN_DIR, 'state.json');
const BROWSER_PATH = join(RUN_DIR, 'browser.json');
const ARTIFACTS_DIR = join(SKILL_ROOT, 'artifacts');
const FRONTEND_URL = 'http://127.0.0.1:5173';
const BACKEND_URL = 'http://127.0.0.1:3000';
const BACKEND_PORT = 3000;
const FRONTEND_PORT = 5173;
const CDP_PORT = 9222;

dotenv.config({ path: join(REPO_ROOT, '.env') });
dotenv.config({ path: join(REPO_ROOT, 'frontend', '.env') });

function secret() {
  return process.env.SECRET || process.env.VITE_SECRET || 'secret123';
}

function usage(code = 1) {
  process.stderr.write(`control-movies — drive Movie Recommendations for verification

Usage:
  control-movies launch
  control-movies doctor
  control-movies cleanup
  control-movies api health
  control-movies api find-by-plot --plot <text> [--out <path>]
  control-movies api recommendation --customer <id> [--out <path>]
  control-movies api because-you-watched [--customer <id>] [--movie <id>] [--out <path>]
  control-movies api viewing --customer <id> --movie <id> [--rating -1|0|1] [--completed true|false] [--out <path>]
  control-movies browser ensure
  control-movies browser goto
  control-movies browser click --text <label> [--exact]
  control-movies browser fill --placeholder <text> --value <value>
  control-movies browser fill --label <text> --value <value>
  control-movies browser wait --text <text> [--timeout <ms>]
  control-movies browser screenshot --path <path>
  control-movies browser snapshot --path <path>
  control-movies browser close
`);
  process.exit(code);
}

function ensureDirs() {
  mkdirSync(RUN_DIR, { recursive: true });
  mkdirSync(ARTIFACTS_DIR, { recursive: true });
}

function readJson(path) {
  if (!existsSync(path)) return null;
  return JSON.parse(readFileSync(path, 'utf8'));
}

function writeJson(path, value) {
  ensureDirs();
  writeFileSync(path, JSON.stringify(value, null, 2));
}

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

function pidAlive(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function portOwner(port) {
  try {
    const out = execFileSync('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t'], {
      encoding: 'utf8',
    }).trim();
    if (!out) return null;
    return Number(out.split('\n')[0]);
  } catch {
    return null;
  }
}

function isDescendantOf(pid, ancestorPid) {
  if (!pid || !ancestorPid) return false;
  let current = pid;
  for (let i = 0; i < 6; i++) {
    if (current === ancestorPid) return true;
    try {
      current = Number(
        execFileSync('ps', ['-o', 'ppid=', '-p', String(current)], { encoding: 'utf8' }).trim()
      );
    } catch {
      return false;
    }
    if (!current || current <= 1) return false;
  }
  return false;
}

function ownedByRun(pid, state) {
  if (!pid || !state) return false;
  return (
    pid === state.backendPid ||
    pid === state.frontendPid ||
    isDescendantOf(pid, state.backendPid) ||
    isDescendantOf(pid, state.frontendPid)
  );
}

async function waitForUrl(url, { timeoutMs = 90000, ready } = {}) {
  const start = Date.now();
  let lastErr;
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (ready) {
        const body = await res.text();
        if (ready(res, body)) return;
      } else if (res.ok || res.status < 500) {
        return;
      }
    } catch (err) {
      lastErr = err;
    }
    await sleep(400);
  }
  throw new Error(`Timed out waiting for ${url}: ${lastErr?.message || 'not ready'}`);
}

function spawnLogged(command, args, { cwd, logPath }) {
  writeFileSync(logPath, '');
  const out = openSync(logPath, 'a');
  const child = spawn(command, args, {
    cwd,
    env: process.env,
    stdio: ['ignore', out, out],
    detached: true,
  });
  child.unref();
  return child.pid;
}

function killTree(pid) {
  if (!pidAlive(pid)) return;
  try {
    process.kill(-pid, 'SIGTERM');
  } catch {
    try {
      process.kill(pid, 'SIGTERM');
    } catch {
      /* ignore */
    }
  }
}

function forceKill(pid) {
  if (!pidAlive(pid)) return;
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      /* ignore */
    }
  }
}

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) out[key] = true;
      else {
        out[key] = next;
        i++;
      }
    } else out._.push(a);
  }
  return out;
}

function resolveArtifactPath(pathArg) {
  if (!pathArg) fail('--path is required');
  return resolve(pathArg.startsWith('/') ? pathArg : join(SKILL_ROOT, pathArg));
}

async function cmdLaunch() {
  ensureDirs();
  const existing = readJson(STATE_PATH);
  if (existing?.backendPid && pidAlive(existing.backendPid)) {
    fail('A verification run is already active. Run control-movies cleanup first.');
  }

  const backendOwner = portOwner(BACKEND_PORT);
  const frontendOwner = portOwner(FRONTEND_PORT);
  if (backendOwner) {
    fail(
      `Port ${BACKEND_PORT} is already in use by pid ${backendOwner}. Refusing to double-drive a shared instance.`
    );
  }
  if (frontendOwner) {
    fail(
      `Port ${FRONTEND_PORT} is already in use by pid ${frontendOwner}. Refusing to double-drive a shared instance.`
    );
  }

  if (!existsSync(join(REPO_ROOT, 'node_modules'))) {
    fail(`Missing backend deps. Run: (cd "${REPO_ROOT}" && npm install)`);
  }
  if (!existsSync(join(REPO_ROOT, 'frontend', 'node_modules'))) {
    fail(`Missing frontend deps. Run: (cd "${REPO_ROOT}/frontend" && npm install)`);
  }
  if (!existsSync(join(REPO_ROOT, '.env'))) {
    fail('Missing repo-root .env with MONGODB_URI, SECRET, and VOYAGE_API_KEY.');
  }

  const backendLog = join(RUN_DIR, 'backend.log');
  const frontendLog = join(RUN_DIR, 'frontend.log');
  const backendPid = spawnLogged('npm', ['start'], { cwd: REPO_ROOT, logPath: backendLog });
  const frontendPid = spawnLogged(
    'npm',
    ['run', 'dev', '--', '--host', '127.0.0.1', '--port', String(FRONTEND_PORT)],
    { cwd: join(REPO_ROOT, 'frontend'), logPath: frontendLog }
  );

  const state = {
    startedAt: new Date().toISOString(),
    backendPid,
    frontendPid,
    frontendUrl: FRONTEND_URL,
    backendUrl: BACKEND_URL,
    artifactsDir: ARTIFACTS_DIR,
    backendLog,
    frontendLog,
  };
  writeJson(STATE_PATH, state);

  try {
    await waitForUrl(`${BACKEND_URL}/`, {
      ready: (res, body) => res.ok && body.includes('Running on localhost'),
    });
    await waitForUrl(FRONTEND_URL, { ready: (res) => res.ok });

    const probe = await fetch(`${BACKEND_URL}/find-by-plot?secret=${encodeURIComponent(secret())}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        plot: 'A young farm boy discovers he has special powers and joins a rebellion to fight an evil empire in space.',
      }),
    });
    if (!probe.ok) {
      const text = await probe.text();
      fail(`Backend up but find-by-plot not usable (HTTP ${probe.status}): ${text.slice(0, 300)}`);
    }
    const data = await probe.json();
    if (!data?.topMatch?.title) {
      fail('find-by-plot returned no topMatch.title — Atlas vector search / Voyage not ready.');
    }
  } catch (err) {
    await cmdCleanup({ quiet: true });
    fail(`Launch failed: ${err.message}`);
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        frontendUrl: FRONTEND_URL,
        backendUrl: BACKEND_URL,
        backendPid,
        frontendPid,
        artifactsDir: ARTIFACTS_DIR,
      },
      null,
      2
    )
  );
}

async function cmdDoctor() {
  const state = readJson(STATE_PATH);
  if (!state) fail('No verification state. Run control-movies launch first.');

  const problems = [];
  if (!pidAlive(state.backendPid)) problems.push(`backend pid ${state.backendPid} not alive`);
  if (!pidAlive(state.frontendPid)) problems.push(`frontend pid ${state.frontendPid} not alive`);

  const bOwner = portOwner(BACKEND_PORT);
  const fOwner = portOwner(FRONTEND_PORT);
  if (!ownedByRun(bOwner, state)) {
    problems.push(
      `port ${BACKEND_PORT} owned by ${bOwner}, expected verification backend tree ${state.backendPid}`
    );
  }
  if (!ownedByRun(fOwner, state)) {
    problems.push(
      `port ${FRONTEND_PORT} owned by ${fOwner}, expected verification frontend tree ${state.frontendPid}`
    );
  }

  let health = null;
  try {
    const res = await fetch(`${BACKEND_URL}/`);
    health = await res.json();
    if (!String(health?.status || '').includes('Running on localhost')) {
      problems.push(`unexpected health payload: ${JSON.stringify(health)}`);
    }
  } catch (err) {
    problems.push(`backend health failed: ${err.message}`);
  }

  let frontendOk = false;
  try {
    const res = await fetch(FRONTEND_URL);
    frontendOk = res.ok;
    if (!res.ok) problems.push(`frontend HTTP ${res.status}`);
  } catch (err) {
    problems.push(`frontend unreachable: ${err.message}`);
  }

  const report = {
    ok: problems.length === 0,
    frontendUrl: FRONTEND_URL,
    backendUrl: BACKEND_URL,
    backendPid: state.backendPid,
    frontendPid: state.frontendPid,
    portBackendOwner: bOwner,
    portFrontendOwner: fOwner,
    health,
    frontendOk,
    artifactsDir: ARTIFACTS_DIR,
    problems,
  };
  console.log(JSON.stringify(report, null, 2));
  if (problems.length) process.exit(1);
}

async function cmdCleanup({ quiet = false } = {}) {
  const state = readJson(STATE_PATH);
  const browser = readJson(BROWSER_PATH);

  if (browser?.browserPid && pidAlive(browser.browserPid)) {
    forceKill(browser.browserPid);
  }
  if (existsSync(BROWSER_PATH)) unlinkSync(BROWSER_PATH);
  const profile = join(RUN_DIR, 'browser-profile');
  if (existsSync(profile)) rmSync(profile, { recursive: true, force: true });

  if (!state) {
    if (!quiet) console.log(JSON.stringify({ ok: true, message: 'nothing to clean', artifactsPreservedAt: ARTIFACTS_DIR }));
    return;
  }

  killTree(state.frontendPid);
  killTree(state.backendPid);
  await sleep(700);
  forceKill(state.frontendPid);
  forceKill(state.backendPid);

  for (const port of [BACKEND_PORT, FRONTEND_PORT, CDP_PORT]) {
    const owner = portOwner(port);
    if (ownedByRun(owner, state) || (browser && owner === browser.browserPid)) {
      forceKill(owner);
    }
  }

  if (existsSync(STATE_PATH)) unlinkSync(STATE_PATH);
  for (const log of [state.backendLog, state.frontendLog]) {
    if (log && existsSync(log)) {
      try {
        unlinkSync(log);
      } catch {
        /* ignore */
      }
    }
  }

  if (!quiet) {
    console.log(JSON.stringify({ ok: true, artifactsPreservedAt: ARTIFACTS_DIR }, null, 2));
  }
}

async function cmdApi(args) {
  const state = readJson(STATE_PATH);
  if (!state) fail('No verification state. Run control-movies launch first.');
  const sub = args._[0];
  if (!sub) usage();

  if (sub === 'health') {
    const res = await fetch(`${BACKEND_URL}/`);
    const body = await res.json();
    console.log(JSON.stringify({ status: res.status, body }, null, 2));
    if (!res.ok) process.exit(1);
    return;
  }

  if (sub === 'find-by-plot') {
    if (!args.plot) fail('--plot is required');
    const res = await fetch(`${BACKEND_URL}/find-by-plot?secret=${encodeURIComponent(secret())}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ plot: args.plot }),
    });
    const text = await res.text();
    if (args.out) {
      const out = resolveArtifactPath(args.out);
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, text);
    }
    console.log(text);
    if (!res.ok) process.exit(1);
    return;
  }

  if (sub === 'recommendation') {
    if (!args.customer) fail('--customer is required');
    const url = `${BACKEND_URL}/recommendation?customerId=${encodeURIComponent(args.customer)}&secret=${encodeURIComponent(secret())}`;
    const res = await fetch(url);
    const text = await res.text();
    if (args.out) {
      const out = resolveArtifactPath(args.out);
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, text);
    }
    console.log(text);
    if (!res.ok) process.exit(1);
    return;
  }

  if (sub === 'because-you-watched') {
    if (!args.customer && !args.movie) fail('--customer and/or --movie is required');
    const payload = {};
    if (args.customer) payload.customerId = args.customer;
    if (args.movie) payload.movieId = args.movie;
    const res = await fetch(
      `${BACKEND_URL}/because-you-watched?secret=${encodeURIComponent(secret())}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    );
    const text = await res.text();
    if (args.out) {
      const out = resolveArtifactPath(args.out);
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, text);
    }
    console.log(text);
    if (!res.ok) process.exit(1);
    return;
  }

  if (sub === 'viewing') {
    if (!args.customer || !args.movie) fail('--customer and --movie are required');
    const payload = {
      customerId: args.customer,
      movieId: args.movie,
      viewedAt: new Date().toISOString(),
      completed: String(args.completed ?? 'true') !== 'false',
      rating: Number(args.rating ?? 1),
    };
    const res = await fetch(`${BACKEND_URL}/viewing?secret=${encodeURIComponent(secret())}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const text = await res.text();
    if (args.out) {
      const out = resolveArtifactPath(args.out);
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, text);
    }
    console.log(text);
    if (!res.ok) process.exit(1);
    return;
  }

  usage();
}

async function ensureBrowser() {
  ensureDirs();
  const existing = readJson(BROWSER_PATH);
  if (existing?.cdpUrl && existing?.browserPid && pidAlive(existing.browserPid)) {
    try {
      const res = await fetch(`${existing.cdpUrl}/json/version`);
      if (res.ok) return existing;
    } catch {
      /* relaunch below */
    }
  }

  if (portOwner(CDP_PORT) && !(existing && portOwner(CDP_PORT) === existing.browserPid)) {
    fail(`CDP port ${CDP_PORT} is in use. Close the other Chromium or change CDP_PORT.`);
  }

  const userDataDir = join(RUN_DIR, 'browser-profile');
  mkdirSync(userDataDir, { recursive: true });
  const logPath = join(RUN_DIR, 'browser.log');
  writeFileSync(logPath, '');
  const out = openSync(logPath, 'a');

  // Launch Chromium with a stable CDP port so later CLI calls reconnect.
  const executable = chromium.executablePath();
  const child = spawn(
    executable,
    [
      `--remote-debugging-port=${CDP_PORT}`,
      `--user-data-dir=${userDataDir}`,
      '--headless=new',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--disable-gpu',
      'about:blank',
    ],
    {
      stdio: ['ignore', out, out],
      detached: true,
    }
  );
  child.unref();

  const cdpUrl = `http://127.0.0.1:${CDP_PORT}`;
  const start = Date.now();
  while (Date.now() - start < 30000) {
    try {
      const res = await fetch(`${cdpUrl}/json/version`);
      if (res.ok) break;
    } catch {
      /* retry */
    }
    await sleep(200);
  }

  const meta = {
    browserPid: child.pid,
    cdpUrl,
    userDataDir,
    createdAt: new Date().toISOString(),
  };
  writeJson(BROWSER_PATH, meta);
  return meta;
}

async function withPage(fn) {
  const state = readJson(STATE_PATH);
  if (!state) fail('No verification state. Run control-movies launch first.');
  const meta = await ensureBrowser();
  const browser = await chromium.connectOverCDP(meta.cdpUrl);
  // Do not browser.close() — that terminates Chromium. Dropping the Node
  // connection leaves the CDP process up for the next control-movies call.
  const context = browser.contexts()[0] || (await browser.newContext());
  const page = context.pages()[0] || (await context.newPage());
  return await fn(page);
}

async function cmdBrowser(args) {
  const sub = args._[0];
  if (!sub) usage();

  if (sub === 'close') {
    const meta = readJson(BROWSER_PATH);
    if (meta?.browserPid) forceKill(meta.browserPid);
    if (existsSync(BROWSER_PATH)) unlinkSync(BROWSER_PATH);
    const profile = join(RUN_DIR, 'browser-profile');
    if (existsSync(profile)) rmSync(profile, { recursive: true, force: true });
    console.log(JSON.stringify({ ok: true }));
    return;
  }

  if (sub === 'ensure') {
    const meta = await ensureBrowser();
    console.log(JSON.stringify({ ok: true, cdpUrl: meta.cdpUrl, browserPid: meta.browserPid }));
    return;
  }

  await withPage(async (page) => {
    if (sub === 'goto') {
      await page.goto(FRONTEND_URL, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: /Movie Recommendations/i }).waitFor();
      console.log(JSON.stringify({ ok: true, url: page.url() }));
      return;
    }

    if (sub === 'click') {
      if (!args.text) fail('--text is required');
      const timeout = Number(args.timeout || 15000);
      const locator = args.exact
        ? page.getByRole('button', { name: args.text, exact: true })
        : page.getByRole('button', { name: args.text });
      const fallback = args.exact
        ? page.getByText(args.text, { exact: true })
        : page.getByText(args.text);
      const target = (await locator.count()) > 0 ? locator.first() : fallback.first();
      await target.click({ timeout });
      console.log(JSON.stringify({ ok: true, clicked: args.text }));
      return;
    }

    if (sub === 'fill') {
      if (args.value === undefined) fail('--value is required');
      if (args.placeholder) {
        await page.getByPlaceholder(args.placeholder).fill(String(args.value));
        console.log(JSON.stringify({ ok: true, filled: 'placeholder' }));
        return;
      }
      if (args.label) {
        await page.getByLabel(args.label).fill(String(args.value));
        console.log(JSON.stringify({ ok: true, filled: 'label' }));
        return;
      }
      fail('Provide --placeholder or --label');
    }

    if (sub === 'wait') {
      if (!args.text) fail('--text is required');
      const timeout = Number(args.timeout || 60000);
      await page.getByText(args.text).first().waitFor({ timeout });
      console.log(JSON.stringify({ ok: true, seen: args.text }));
      return;
    }

    if (sub === 'screenshot') {
      const path = resolveArtifactPath(args.path);
      mkdirSync(dirname(path), { recursive: true });
      await page.screenshot({ path, fullPage: true });
      console.log(JSON.stringify({ ok: true, path }));
      return;
    }

    if (sub === 'snapshot') {
      const path = resolveArtifactPath(args.path);
      mkdirSync(dirname(path), { recursive: true });
      const title = await page.title();
      const bodyText = await page.locator('body').innerText();
      let aria = '(unavailable)';
      try {
        aria = JSON.stringify(await page.accessibility.snapshot({ interestingOnly: true }), null, 2);
      } catch {
        /* ignore */
      }
      writeFileSync(
        path,
        [`URL: ${page.url()}`, `TITLE: ${title}`, '', '=== BODY TEXT ===', bodyText, '', '=== ACCESSIBILITY ===', aria, ''].join(
          '\n'
        )
      );
      console.log(JSON.stringify({ ok: true, path }));
      return;
    }

    usage();
  });
}

const [cmd, ...rest] = process.argv.slice(2);
if (!cmd) usage(0);
const args = parseArgs(rest);

if (cmd === 'launch') await cmdLaunch();
else if (cmd === 'doctor') await cmdDoctor();
else if (cmd === 'cleanup') await cmdCleanup();
else if (cmd === 'api') await cmdApi(args);
else if (cmd === 'browser') await cmdBrowser(args);
else usage();

// CDP WebSocket keeps the event loop alive after connectOverCDP; exit explicitly.
process.exit(0);
