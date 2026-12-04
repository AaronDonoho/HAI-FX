#!/usr/bin/env node
// HAI-FX local server: the Studio on your machine, its data as plain files.
//
//   node tools/serve.mjs [--port 4790] [--data ./data] [--host 127.0.0.1] [--no-open]
//                        [--round-agent claude|codex|gemini|opencode|"<command with {prompt}>"]
//                        [--agent-port 8787]
//
// Serves the Studio (studio/index.html + runtime.js + templates.json, core/fx*.js) and keeps every
// document as a JSON file in the data folder:
//   <data>/effects/<id>.json               gallery entry (name, group, thumb)
//   <data>/effects/<id>/items/<doc>.json   versions, notes, asks, Choices, refs, sprites, draft, replies
//   <data>/groups/<gid>.json
//   <data>/assets/<assetId>.<ext>          reference images
// The same layout round.mjs reads, and what the Studio's Backup zip holds. Files changed by anything
// else (round.mjs, a coding agent, an editor, git) reach open pages within a moment.
//
// Ask (built-in Anthropic API client): the page runs the tool loop and this server makes each model
// call with the Anthropic SDK, using ANTHROPIC_API_KEY / ANTHROPIC_AUTH_TOKEN or an `ant auth login`
// profile (keys stay here). Ask with any other model goes from the page to agent/hai-fx-agent.mjs:
// when HAI_FX_BASE_URL + HAI_FX_MODEL (or HAI_FX_HARNESS_URL / HAI_FX_HARNESS_CMD) are set here or in
// .env at the top of the repository, this server starts the adapter by itself and tells the page its
// address, so Ask needs no second command and no address in Settings.
//
// Environment: read from this shell or from .env at the top of the repository (KEY=value lines).
// Rounds: "Have <agent> build it properly" starts a command-line coding agent in the repo with the round's prompt
// (--round-agent or HAI_FX_ROUND_AGENT: a preset name or a full command; else the first preset that
// is installed). Its log goes to <data>/rounds/.
//
// It can start a coding agent in the repo, so it listens on 127.0.0.1 and answers only its own pages
// (Host and Origin checks).
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const log = (...a) => console.log('[hai-fx]', ...a);
// .env at the top of the repository: HAI_FX_BASE_URL and the like live there instead of in every command
// line. Variables already set in the shell win, so one command can still override one value.
try { process.loadEnvFile(path.join(ROOT, '.env')); } catch (e) { if (e.code !== 'ENOENT') log('.env: ' + e.message); }
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d; };
const PORT = +opt('port', process.env.HAI_FX_PORT || 4790);
const HOST = opt('host', process.env.HAI_FX_HOST || '127.0.0.1');
const DATA = path.resolve(opt('data', process.env.HAI_FX_DATA || path.join(ROOT, 'data')));

fs.mkdirSync(path.join(DATA, 'assets'), { recursive: true });
// marks a live data folder: round.mjs writes straight into it instead of printing database writes
fs.writeFileSync(path.join(DATA, '.hai-fx-data'), 'HAI-FX data folder (tools/serve.mjs). Documents are JSON files; see AGENTS.md.\n');

// ------------------------------------------------------------------ static files
const STATIC = {
  '/': path.join(ROOT, 'studio/index.html'),
  '/index.html': path.join(ROOT, 'studio/index.html'),
  '/runtime.js': path.join(ROOT, 'studio/runtime.js'),
  '/templates.json': path.join(ROOT, 'studio/templates.json'),
  '/fxcore.js': path.join(ROOT, 'core/fxcore.js'),
  '/fxgpu.js': path.join(ROOT, 'core/fxgpu.js'),
  '/fxexport.js': path.join(ROOT, 'core/fxexport.js'),
  '/manifest.webmanifest': path.join(ROOT, 'studio/manifest.webmanifest'),
  '/icon.svg': path.join(ROOT, 'studio/icon.svg'),
};
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.bin': 'application/octet-stream' };
const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };

// ------------------------------------------------------------------ documents
const SEG = /^[A-Za-z0-9_.-]{1,120}$/;
function segs(p, docPath) {
  const s = String(p || '').split('/').filter(Boolean);
  if (!s.length || s.some(x => !SEG.test(x) || x === '.' || x === '..') || (docPath ? s.length % 2 : s.length % 2 === 0)) return null;
  return s;
}
const docFile = s => path.join(DATA, ...s.slice(0, -1), s[s.length - 1] + '.json');
async function readJson(f) { try { return JSON.parse(await fsp.readFile(f, 'utf8')); } catch (e) { return undefined; } }
async function writeJson(f, d) {
  await fsp.mkdir(path.dirname(f), { recursive: true });
  const tmp = f + '.' + process.pid + '.' + crypto.randomBytes(4).toString('hex') + '.tmp';
  await fsp.writeFile(tmp, JSON.stringify(d));
  await fsp.rename(tmp, f);
}
async function listCol(s) {
  const dir = path.join(DATA, ...s);
  let names = [];
  try { names = (await fsp.readdir(dir)).filter(n => n.endsWith('.json') && SEG.test(n.slice(0, -5))); } catch (e) { return []; }
  const out = [];
  for (const n of names.sort()) { const d = await readJson(path.join(dir, n)); if (d !== undefined) out.push({ id: n.slice(0, -5), data: d }); }
  return out;
}

// ------------------------------------------------------------------ live changes (SSE)
const clients = new Set();
const pending = new Map();
function changed(col) {
  if (pending.has(col)) return;
  pending.set(col, setTimeout(() => { pending.delete(col); const msg = `data: ${JSON.stringify({ col })}\n\n`; for (const c of clients) c.write(msg); }, 40));
}
try {
  fs.watch(DATA, { recursive: true }, (ev, name) => {
    if (!name) { changed('*'); return; }
    const rel = String(name).split(path.sep).join('/');
    if (!rel.endsWith('.json') || rel.startsWith('rounds/') || rel.startsWith('assets/')) return;
    const s = rel.slice(0, -5).split('/');
    if (s.length % 2 === 0 && s.every(x => SEG.test(x))) changed(s.slice(0, -1).join('/'));
  });
} catch (e) { log('file watching unavailable (' + e.message + '): changes made outside the Studio show after a reload'); }
setInterval(() => { for (const c of clients) c.write(': keep-alive\n\n'); }, 25000).unref();

// ------------------------------------------------------------------ Ask (built-in Anthropic API client)
const hasAskCreds = () => (process.env.HAI_FX_ASK || process.env.HAI_FX_CLAUDE) !== 'off' && !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || process.env.ANTHROPIC_PROFILE ||
  fs.existsSync(path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'anthropic')));
let client = null;
async function anthropic() {
  if (!client) { const { default: Anthropic } = await import('@anthropic-ai/sdk'); client = new Anthropic(); }
  return client;
}

// ------------------------------------------------------------------ rounds (a command-line coding agent)
// Each preset runs the agent once, without questions, in the repo, with write access to the data folder.
// {prompt} is the round's prompt, {data} the data folder. A custom command without {prompt} gets the
// prompt on stdin. Every agent gets HAI_FX_DATA and HAI_FX_AGENT (its name, recorded on what it saves).
const ROUND_TOOLS = ['Read', 'Edit', 'Write', 'Glob', 'Grep', 'Bash(node tools/round.mjs:*)', 'Bash(node tools/fx.mjs:*)', 'Bash(node tools/templates.mjs:*)', 'Bash(git add:*)', 'Bash(git commit:*)', 'Bash(git status:*)', 'Bash(git diff:*)'];
const ROUND_PRESETS = {
  claude: ['claude', '-p', '{prompt}', '--add-dir', '{data}', '--permission-mode', 'acceptEdits', '--allowedTools', ...ROUND_TOOLS],
  codex: ['codex', 'exec', '--sandbox', 'workspace-write', '--add-dir', '{data}', '{prompt}'],
  gemini: ['gemini', '--approval-mode', 'yolo', '--include-directories', '{data}', '-p', '{prompt}'],
  opencode: ['opencode', 'run', '--auto', '{prompt}'],
};
const onPath = bin => { try { return execFileSync(process.platform === 'win32' ? 'where' : 'which', [bin], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().split(/\r?\n/)[0].trim() || null; } catch (e) { return null; } };
// "a 'b c' \"d\"" -> ['a', 'b c', 'd']; no shell, so the prompt is never parsed by one
const splitCmd = c => (String(c).match(/"[^"]*"|'[^']*'|[^\s]+/g) || []).map(t => /^(["']).*\1$/.test(t) ? t.slice(1, -1) : t);
function findRoundAgent() {
  const want = opt('round-agent', process.env.HAI_FX_ROUND_AGENT || '');
  if (want === 'off') return null;
  if (want && !ROUND_PRESETS[want]) {
    const argv = splitCmd(want), runner = /^(node|deno|bun|npx|python3?|bash|sh|uv|uvx)$/.test(path.basename(argv[0] || ''));
    const name = process.env.HAI_FX_ROUND_AGENT_NAME || path.basename((runner && argv[1] && !argv[1].startsWith('-') ? argv[1] : argv[0]) || 'agent').replace(/\.[a-z]+$/, '');
    return argv.length ? { name, argv } : null;
  }
  for (const name of want ? [want] : Object.keys(ROUND_PRESETS)) {
    const bin = onPath(ROUND_PRESETS[name][0]);
    if (bin) return { name, argv: [bin, ...ROUND_PRESETS[name].slice(1)] };
  }
  return null;
}
const AGENT = findRoundAgent();
const rounds = new Map(); // effect -> {proc, started, log}
const dataArg = () => { const r = path.relative(ROOT, DATA); return !r ? '.' : r.startsWith('..') || path.isAbsolute(r) ? DATA : r; };
function startRound(effect, text) {
  const prompt = [
    `HAI-FX round requested from the Studio for effect "${effect}".`,
    'Follow AGENTS.md in this repository ("A round in ~5 tool calls").',
    `The Studio's data folder is ${DATA} (local mode): read it with \`node tools/round.mjs inspect ${dataArg()} --effect ${effect}\`;`,
    'round.mjs run writes the new version, Choices and reply straight into that folder, and the open Studio shows them.',
    'Do the whole round without asking: read, inspect, look, run a plan, check run.png. Do not mirror the effect to fx/ or commit it unless the artist asked for it to become an example.',
    '', 'The artist\'s message:', String(text || '').slice(0, 4000),
  ].join('\n');
  const dir = path.join(DATA, 'rounds');
  fs.mkdirSync(dir, { recursive: true });
  const logFile = path.join(dir, new Date().toISOString().replace(/[:.]/g, '-') + '-' + effect + '.log');
  const out = fs.openSync(logFile, 'a');
  const piped = !AGENT.argv.some(x => x.includes('{prompt}'));
  const args = AGENT.argv.slice(1).map(x => x.split('{prompt}').join(prompt).split('{data}').join(DATA));
  const proc = spawn(AGENT.argv[0], args, { cwd: ROOT, stdio: [piped ? 'pipe' : 'ignore', out, out], env: Object.assign({}, process.env, { HAI_FX_DATA: DATA, HAI_FX_AGENT: AGENT.name }) });
  if (piped) { proc.stdin.on('error', () => {}); proc.stdin.end(prompt); }
  const r = { proc, started: new Date().toISOString(), log: path.relative(DATA, logFile) };
  rounds.set(effect, r);
  proc.on('exit', code => { fs.closeSync(out); r.exit = code; r.ended = new Date().toISOString(); log(`round for ${effect} ended (${code}); log ${logFile}`); });
  proc.on('error', e => { r.exit = -1; r.error = e.message; });
  log(`round for ${effect} started (${AGENT.name}); log ${logFile}`);
  return r;
}

// ------------------------------------------------------------------ Ask with your own agent (started here)
// With a backend configured (HAI_FX_BASE_URL + HAI_FX_MODEL, or HAI_FX_HARNESS_URL / HAI_FX_HARNESS_CMD, in the
// shell or in .env) this server runs agent/hai-fx-agent.mjs itself and hands the page its address, so Ask with any
// model is one command: node tools/serve.mjs. --agent-port off leaves the adapter to you.
const AGENT_PORT = +opt('agent-port', process.env.HAI_FX_AGENT_PORT || 8787);
const AGENT_TOKEN = process.env.HAI_FX_TOKEN || crypto.randomBytes(16).toString('hex');
const agentWanted = !!(process.env.HAI_FX_BASE_URL && process.env.HAI_FX_MODEL) || !!(process.env.HAI_FX_HARNESS_URL || process.env.HAI_FX_HARNESS_CMD);
const agentUrl = AGENT_PORT && agentWanted ? `http://127.0.0.1:${AGENT_PORT}/mcp/${AGENT_TOKEN}` : '';
let agentProc = agentUrl ? spawn(process.execPath, [path.join(HERE, '..', 'agent', 'hai-fx-agent.mjs'), '--http', String(AGENT_PORT)], {
  cwd: ROOT, stdio: ['ignore', 'inherit', 'inherit'], env: Object.assign({}, process.env, { HAI_FX_TOKEN: AGENT_TOKEN }),
}) : null;
if (agentProc) {
  agentProc.on('error', e => { agentProc = null; log('could not start your agent: ' + e.message); });
  agentProc.on('exit', (code, sig) => { if (agentProc) { agentProc = null; log(`your agent stopped (${sig || code}); is port ${AGENT_PORT} free? Ask with your own agent is off.`); } });
}
const stopAgent = () => { const p = agentProc; agentProc = null; if (p) p.kill(); };
process.on('exit', stopAgent);
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { stopAgent(); process.exit(0); });

// ------------------------------------------------------------------ http
const allowedHosts = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`, `[::1]:${PORT}`, `${HOST}:${PORT}`]);
const send = (res, code, body, type) => { res.writeHead(code, { 'content-type': type || 'application/json', 'cache-control': 'no-store' }); res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
async function body(req, max) {
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > max) throw Object.assign(new Error('too large'), { status: 413 }); chunks.push(c); }
  return Buffer.concat(chunks);
}
const server = http.createServer(async (req, res) => {
  try {
    if (!allowedHosts.has(String(req.headers.host || ''))) return send(res, 421, { error: 'wrong host' });
    const origin = req.headers.origin;
    if (origin && req.method !== 'GET' && !allowedHosts.has(origin.replace(/^https?:\/\//, ''))) return send(res, 403, { error: 'wrong origin' });
    const url = new URL('http://x' + (String(req.url).startsWith('/') ? req.url : '/' + req.url)), p = url.pathname.replace(/\/{2,}/g, '/');

    if (req.method === 'GET' && STATIC[p]) {
      const f = STATIC[p];
      if (!fs.existsSync(f)) return send(res, 404, { error: 'not found' });
      res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-cache' });
      return fs.createReadStream(f).pipe(res);
    }
    if (p === '/favicon.ico') { res.writeHead(204).end(); return; }
    if (p === '/api/hello') return send(res, 200, { app: 'hai-fx', version: 1, data: DATA, ask: hasAskCreds(), rounds: AGENT ? AGENT.name : false, agent: agentProc ? agentUrl : '' });
    if (p === '/api/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
      res.write(': hello\n\n'); clients.add(res); req.on('close', () => clients.delete(res)); return;
    }
    if (p === '/api/db' && req.method === 'GET') {
      const s = segs(url.searchParams.get('col'), false);
      return s ? send(res, 200, await listCol(s)) : send(res, 400, { error: 'bad collection path' });
    }
    if (p === '/api/doc') {
      const s = segs(url.searchParams.get('path'), true);
      if (!s) return send(res, 400, { error: 'bad document path' });
      const f = docFile(s), col = s.slice(0, -1).join('/');
      if (req.method === 'GET') { const d = await readJson(f); return d === undefined ? send(res, 404, { error: 'not found' }) : send(res, 200, { data: d }); }
      if (req.method === 'PUT') { await writeJson(f, JSON.parse((await body(req, 64 << 20)).toString() || 'null')); changed(col); return send(res, 200, { ok: true }); }
      if (req.method === 'PATCH') {
        const d = await readJson(f);
        if (d === undefined) return send(res, 404, { error: 'not found' });
        await writeJson(f, Object.assign(d || {}, JSON.parse((await body(req, 64 << 20)).toString() || '{}'))); changed(col); return send(res, 200, { ok: true });
      }
      if (req.method === 'DELETE') { await fsp.rm(f, { force: true }); changed(col); return send(res, 200, { ok: true }); }
    }
    if (p === '/api/assets' && req.method === 'POST') {
      const type = String(req.headers['content-type'] || '').split(';')[0];
      const id = crypto.randomBytes(16).toString('hex');
      await fsp.writeFile(path.join(DATA, 'assets', id + '.' + (EXT[type] || 'bin')), await body(req, 32 << 20));
      return send(res, 200, { id });
    }
    const am = p.match(/^\/(?:_blob|api\/assets)\/([0-9a-f]{32})$/i);
    if (am) {
      const name = (await fsp.readdir(path.join(DATA, 'assets'))).find(n => n.startsWith(am[1] + '.'));
      if (req.method === 'DELETE') { if (name) await fsp.rm(path.join(DATA, 'assets', name), { force: true }); return send(res, 200, { ok: true }); }
      if (!name) return send(res, 404, { error: 'not found' });
      res.writeHead(200, { 'content-type': TYPES[path.extname(name)] || 'application/octet-stream', 'cache-control': 'private, max-age=31536000, immutable' });
      return fs.createReadStream(path.join(DATA, 'assets', name)).pipe(res);
    }
    if (p === '/api/ask' && req.method === 'POST') {
      if (!hasAskCreds()) return send(res, 400, { code: 'needs_key', error: 'The HAI-FX server has no Anthropic API credentials: set ANTHROPIC_API_KEY or run `ant auth login`, then restart it.' });
      const params = JSON.parse((await body(req, 64 << 20)).toString());
      const ctl = new AbortController();
      res.on('close', () => { if (!res.writableEnded) ctl.abort(); });
      try {
        const msg = await (await anthropic()).beta.messages.stream(params, { signal: ctl.signal }).finalMessage();
        return send(res, 200, msg);
      } catch (e) {
        if (ctl.signal.aborted) return;
        const st = e && e.status;
        const code = st === 401 || st === 403 ? 'bad_key' : st === 429 ? 'rate_limited' : st === 529 || st >= 500 ? 'overloaded' : 'model_error';
        return send(res, st && st < 500 ? 502 : 503, { code, error: String((e && e.message) || e).slice(0, 600) });
      }
    }
    if (p === '/api/round' && req.method === 'POST') {
      if (!AGENT) return send(res, 400, { code: 'no_cli', error: `No coding agent found here: install one of ${Object.keys(ROUND_PRESETS).join(', ')}, or start the server with --round-agent "<command with {prompt}>".` });
      const b = JSON.parse((await body(req, 1 << 20)).toString() || '{}');
      const effect = String(b.effect || (String(b.text || '').match(/effect "([A-Za-z0-9_-]+)"/) || [])[1] || '');
      if (!SEG.test(effect)) return send(res, 400, { error: 'which effect?' });
      const cur = rounds.get(effect);
      if (cur && cur.exit === undefined) return send(res, 409, { code: 'rate_limited', error: 'A round for this effect is already running.' });
      return send(res, 200, { ok: true, started: startRound(effect, b.text).started });
    }
    if (p === '/api/rounds') return send(res, 200, [...rounds.entries()].map(([effect, r]) => ({ effect, started: r.started, ended: r.ended, exit: r.exit, log: r.log })));
    return send(res, 404, { error: 'not found' });
  } catch (e) {
    if (!res.headersSent) send(res, e.status || 500, { error: String(e.message || e).slice(0, 300) });
  }
});
server.listen(PORT, HOST, () => {
  const u = `http://${HOST === '0.0.0.0' ? '127.0.0.1' : HOST}:${PORT}/`;
  log(`Studio on ${u}`);
  log(`data folder ${DATA}`);
  log(`Ask (Anthropic API): ${hasAskCreds() ? 'through this server' : 'no credentials here (the page can use its own key, or your own agent)'} · rounds: ${AGENT ? AGENT.name + ' (' + AGENT.argv[0] + ')' : 'no coding agent found (--round-agent)'}`);
  log(`Ask (your own agent): ${agentProc ? 'starting at ' + agentUrl : agentWanted ? 'not started (--agent-port off)' : 'no backend set in .env (HAI_FX_BASE_URL + HAI_FX_MODEL)'}`);
  if (!argv.includes('--no-open') && process.env.HAI_FX_NO_OPEN !== '1') {
    const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open';
    try { spawn(cmd, process.platform === 'win32' ? ['/c', 'start', '', u] : [u], { stdio: 'ignore', detached: true }).on('error', () => {}).unref(); } catch (e) {}
  }
});
