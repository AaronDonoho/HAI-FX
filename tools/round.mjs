#!/usr/bin/env node
// HAI-FX rounds: few tool calls, each doing a lot.
//
//   node tools/round.mjs inspect <dump> [--effect explosion]
//   node tools/round.mjs run     <dump> <plan.json | -> [--effect explosion]     (plan on stdin with -)
//
// <dump> is the Studio's data folder (tools/serve.mjs: ./data by default) or an unpacked Backup zip,
// holding <dump>/effects/<id>/items/<docId>.json: the whole effect (versions, notes, asks,
// proposals, refs with thumbnails, replies).
//
// inspect: prints a compact digest of everything new since the agent's last round and writes ONE
//          review image (build/round/inspect.png): current frames, before/after, each layer
//          alone, every open note on its exact frame with its pin, references and match scores.
// run:     executes a plan (below), writes ONE review image (build/round/run.png), prints a
//          table, and writes the new documents: straight into a live data folder (it has a
//          .hai-fx-data marker), else to build/round/writes/ listed on a WRITES line.
//
// Plan (all keys optional except candidates):
// {
//   "base": "current" | <version number>,
//   "frames": [1,3,5,8,11,14,18,22],                     // frames shown in the review
//   "targets": [{"metric":"fadeFrame","layer":"smoke","op":">=","value":20,"weight":1}],
//   "match": {"refs": "all" | ["<refItemId>"], "weight": 1, "aspects": {"color":1,"volume":1,"shape":1,"debris":1}},
//   "candidates": [
//     {"key":"A","label":"Current"},
//     {"key":"B","label":"…","patch":{"fire.heat":1.4,"palette.hot":"#ffd040"}},
//     {"key":"C","label":"…","from":"B","addLayers":[{"id":"jets","type":"sparks","params":{}}],"removeLayers":["ring"]},
//     {"key":"E","label":"…","from":"B","order":["sky","water","fire"]},   // layer ids bottom→top (unlisted stay on top)
//     {"key":"D","label":"…","search":{"from":"B","vary":{"fire.heat":[1.1,1.6]},"samples":160}}
//   ],
//   "sweep": {"from":"B","vary":{…},"samples":200,"keep":3,"label":"Search"},   // adds `keep` diverse candidates
//   "verify": "B",                                          // render in real Godot + Defold
//   "agent": "codex",                                       // who you are: shown on what you write (default: $HAI_FX_AGENT, else "Agent")
//   "write": {
//     "version":  {"from":"B","message":"…","mirror":false}, // new version; "mirror": true also writes fx/<id>/effect.json, only when the artist asked to make it an example
//     "proposal": {"title":"…","question":"…","options":["A","B","D"]},
//     "reply":    {"message":"round summary","notes":{"<noteId>":"reply"},"resolve":["<noteId>"]}
//   }
// }
// Targets read whole-effect or per-layer summaries: peakFrame, startFrame, fadeFrame, peakEnergy,
// maxRadius, maxCoverage (+ maxOverdraw, orphanPixels for the whole effect). Ops: >= <= ==.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import pngjs from 'pngjs';
import { openEngine, sourceFileName, sourceUrl } from './engine.mjs';

const { PNG } = pngjs;
const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const FX = require(path.join(ROOT, 'core/fxcore.js'));
require(path.join(ROOT, 'core/fxgpu.js')).install(FX); // GPU layer types: params, defaults and blend modes for plans
const OUT = path.join(ROOT, 'build', 'round');

// Rendering, measuring and scoring run inside the browser engine (CPU + GPU layers, same code
// as the Studio). E is opened once per command; searches spread over its pages.
let E = null;
async function engine(pages) { if (!E) E = await openEngine({ pages: pages || 1 }); return E; }
const evaluate = (effect, ctx) => E.call('evaluate', effect, ctx);

// --------------------------------------------------------------- loading
function args() {
  const a = process.argv.slice(2), opts = {}, pos = [];
  for (let i = 0; i < a.length; i++) if (a[i].startsWith('--')) opts[a[i].slice(2)] = a[++i]; else pos.push(a[i]);
  return { cmd: pos[0], dump: pos[1], planArg: pos[2], opts };
}
const tOf = it => it.t || it.savedAt || it.createdAt || '';
// written by an agent ('claude' is how items were marked before agents were named)
const AGENT_MARKS = new Set(['agent', 'claude']);
const byAgent = it => AGENT_MARKS.has(it.author) || AGENT_MARKS.has(it.savedBy);
function loadState(dump, eid) {
  const dir = path.join(dump, 'effects', eid, 'items');
  if (!fs.existsSync(dir)) throw new Error(`No items at ${dir}. Point it at the Studio's data folder (tools/serve.mjs --data) or an unpacked Backup.`);
  const items = fs.readdirSync(dir).filter(f => f.endsWith('.json')).map(f => Object.assign(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')), { id: f.slice(0, -5) }));
  const of = k => items.filter(i => i.kind === k);
  const versions = of('version').sort((a, b) => a.version - b.version);
  let current = versions[versions.length - 1];
  // A shipped effect the artist has not saved yet (e.g. only a note pinned on it): the Studio shows
  // its template, so that is version 0, sprites included.
  let shippedSources = {};
  if (!current) {
    const tpl = JSON.parse(fs.readFileSync(path.join(ROOT, 'studio', 'templates.json'), 'utf8')).find(t => t.id === eid);
    if (!tpl) throw new Error(`effects/${eid} has no saved version and is not a shipped effect.`);
    current = { kind: 'version', version: 0, effect: tpl.effect, savedBy: 'shipped', message: 'shipped effect, no version saved yet' };
    for (const [sid, v] of Object.entries(tpl.sources || {}))
      shippedSources[sid] = typeof v === 'string' ? v : v.cols > 1 || v.rows > 1 ? { url: v.data, cols: v.cols || 1, rows: v.rows || 1, frames: v.frames } : v.data;
  }
  // When the artist answers one of the agent's items its t moves, so the agent's own activity is
  // measured by creation time, not by t.
  const lastAgentT = items.filter(byAgent).map(it => it.createdAt || it.savedAt || it.t || '').sort().pop() || '';
  const draft = items.find(i => i.kind === 'draft' && i.effect && (i.changes || []).length) || null;
  const isNew = it => tOf(it) > lastAgentT && !byAgent(it);
  const replies = of('reply').sort((a, b) => tOf(a).localeCompare(tOf(b)));
  const replied = {}, resolved = new Set();
  for (const r of replies) { Object.assign(replied, r.notes || {}); (r.resolve || []).forEach(id => resolved.add(id)); }
  return {
    eid, dump, items, versions, current, draft,
    lastAgentVersion: [...versions].reverse().find(byAgent),
    notes: of('note').sort((a, b) => tOf(a).localeCompare(tOf(b))),
    asks: of('ask'), proposals: of('proposal'), refs: of('ref'), replies, replied, resolved, isNew, lastAgentT,
    sources: Object.assign(shippedSources, Object.fromEntries(of('source').filter(i => /^data:image\//.test(i.data || '')).map(i => [i.sid || i.id, i.cols > 1 || i.rows > 1 ? { url: i.data, cols: i.cols || 1, rows: i.rows || 1, frames: i.frames } : i.data]))),
  };
}
function versionEffect(st, n) { const v = st.versions.find(x => x.version === n); return v ? v.effect : null; }
// What the artist was looking at when they wrote a note: its base version plus unsaved edits.
function noteEffect(st, note) {
  let e = versionEffect(st, note.baseVersion) || st.current.effect;
  const patch = {};
  for (const c of note.unsaved || []) if (/^[\w-]+\.[\w-]+$/.test(c.path) && c.to !== 'removed') patch[c.path] = c.to;
  e = FX.applyPatch(e, patch);
  if (note.mode) e.canvas.mode = note.mode;
  return e;
}
function loadRefs(st) {
  const dir = path.join(OUT, 'refs');
  fs.mkdirSync(dir, { recursive: true });
  const jobs = [];
  for (const r of st.refs) {
    const m = /^data:image\/(jpeg|png|webp);base64,(.+)$/.exec(r.thumb || '');
    if (!m) continue;
    const src = path.join(dir, `${r.id}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`);
    fs.writeFileSync(src, Buffer.from(m[2], 'base64'));
    jobs.push([src, path.join(dir, `${r.id}.png`)]);
  }
  if (jobs.length) {
    execFileSync('python3', ['-I', '-c', 'import sys,json\nfrom PIL import Image\nfor a,b in json.loads(sys.argv[1]): Image.open(a).convert("RGBA").save(b)', JSON.stringify(jobs)]);
  }
  return st.refs.filter(r => fs.existsSync(path.join(dir, `${r.id}.png`))).map(r => {
    const file = path.join(dir, `${r.id}.png`), p = PNG.sync.read(fs.readFileSync(file));
    return { id: r.id, caption: r.caption || r.name || 'reference', file, desc: FX.describeImage(p.data, p.width, p.height) };
  });
}

// ---------------------------------------------------------- images + html
function pngData(rgba, w, h) { const p = new PNG({ width: w, height: h }); p.data = Buffer.from(rgba.buffer ? new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength) : rgba); return 'data:image/png;base64,' + PNG.sync.write(p).toString('base64'); }
const esc = s => String(s === undefined || s === null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
async function frameImg(effect, f, opts = {}) {
  const e = FX.normalizeEffect(effect);
  return { src: await E.frameURL(effect, f, { bg: opts.bg || '#000000', only: opts.only }), size: e.canvas.mode === 'pixel' ? e.canvas.pixelSize : e.canvas.size };
}
async function strip(effect, frames, opts = {}) {
  const px = opts.px || 128, figs = [];
  for (const f of frames) { const im = await frameImg(effect, f, opts); figs.push(`<figure><img src="${im.src}" style="width:${px}px;height:${px}px"><figcaption>f${f}</figcaption></figure>`); }
  return `<div class="strip">${figs.join('')}</div>`;
}
function sparkSvg(series, w = 300, h = 70) {
  const colors = ['#ffcf5c', '#57d1c0', '#ef6a5a', '#c9a6ff', '#6fd08c', '#f2b84b', '#8ab4ff'];
  const mx = Math.max(1e-6, ...series.flatMap(s => s.vals));
  const lines = series.map((s, i) => {
    const n = s.vals.length;
    const pts = s.vals.map((v, j) => `${((j / Math.max(1, n - 1)) * (w - 4) + 2).toFixed(1)},${(h - 3 - (v / mx) * (h - 8)).toFixed(1)}`).join(' ');
    return `<polyline points="${pts}" fill="none" stroke="${colors[i % colors.length]}" stroke-width="1.6"/>`;
  }).join('');
  const legend = series.map((s, i) => `<span style="color:${colors[i % colors.length]}">■ ${esc(s.name)}</span>`).join(' ');
  return `<div><svg width="${w}" height="${h}" style="background:#16151b">${lines}</svg><div class="legend">${legend}</div></div>`;
}
const CSS = `body{margin:0;background:#111015;color:#ece9f3;font:13px/1.4 "IBM Plex Sans",system-ui,sans-serif;padding:16px;width:1460px}
h1{font-size:18px;margin:0 0 4px}h2{font-size:13px;margin:18px 0 6px;color:#9c98ab;text-transform:uppercase;letter-spacing:.08em}
.strip{display:flex;gap:4px}.strip figure{margin:0}.strip img{image-rendering:pixelated;display:block;border:1px solid #2d2b37}
figcaption{font:11px monospace;color:#9c98ab}.row{display:flex;gap:14px;align-items:flex-start;margin:6px 0 10px}
.lbl{width:230px;flex:none}.k{font:600 16px monospace;color:#57d1c0}.m{font:11px monospace;color:#c9c5d6;white-space:pre-wrap}
.ok{color:#6fd08c}.bad{color:#ef6a5a}.note{display:flex;gap:10px;background:#1b1a22;border:1px solid #2d2b37;border-radius:6px;padding:8px;width:440px}
.notes{display:flex;flex-wrap:wrap;gap:10px}.pinwrap{position:relative;flex:none}.pinwrap img{display:block;image-rendering:pixelated}
.pin{position:absolute;width:16px;height:16px;border:2px solid #fff;border-radius:50%;transform:translate(-50%,-50%);box-shadow:0 0 0 1px #000}
.refs{display:flex;gap:10px}.refs img{height:150px;border:1px solid #2d2b37}.legend{font:11px monospace;margin-top:2px}.small{color:#9c98ab;font-size:12px}`;
async function shoot(html, file) {
  const p = await E.browser.newPage({ viewport: { width: 1500, height: 900 }, deviceScaleFactor: 1 });
  await p.setContent(`<!doctype html><meta charset="utf-8"><style>${CSS}</style><body>${html}</body>`);
  await p.screenshot({ path: file, fullPage: true });
  await p.close();
}
const fmtMatch = m => (m ? `match ${m.overall} @f${m.frame} (col ${m.color} vol ${m.volume} shape ${m.shape} deb ${m.debris})` : '');
const fmtSum = s => `peak f${s.peakFrame} start f${s.startFrame} fade f${s.fadeFrame} r${s.maxRadius} cov ${Math.round(s.maxCoverage * 100)}%`;
function framesFor(e, plan) {
  if (plan && plan.frames) return plan.frames;
  const F = FX.normalizeEffect(e).canvas.frames;
  return [...new Set(Array.from({ length: 8 }, (_, i) => Math.round((i * (F - 1)) / 7)))];
}

// ---------------------------------------------------------------- inspect
async function inspect(st, refs) {
  const cur = st.current, e = cur.effect, frames = framesFor(e);
  const lines = [];
  const who = v => (byAgent(v) ? (v.agent || 'agent') : v.savedBy === 'shipped' ? 'HAI-FX (shipped)' : 'artist');
  lines.push(`EFFECT ${st.eid}: current v${cur.version} by ${who(cur)} (${cur.savedAt || 'never saved'}) "${cur.message || ''}"`);
  // the group it belongs to (the Studio keeps a copy in the effect's items): keep the set cohesive
  const grp = st.items.find(i => i.kind === 'group');
  if (grp) lines.push(`GROUP ${grp.gid} "${grp.name}" with ${(grp.members || []).map(m => m.id).join(', ') || 'no other effects'}; colors ${JSON.stringify(grp.colors || {})}; direction: "${grp.direction || ''}"`);
  const lc = st.lastAgentVersion;
  if (lc && lc.version !== cur.version) {
    const d = FX.diff(lc.effect, e);
    lines.push(`CHANGED since the agent's v${lc.version} (${d.length}): ` + d.slice(0, 40).map(c => `${c.path} ${JSON.stringify(c.from)}→${JSON.stringify(c.to)}`).join('; '));
  }
  if (st.draft) lines.push(`DRAFT (unsaved, ${st.draft.t}) on v${st.draft.baseVersion}, ${st.draft.changes.length} changes: ` + st.draft.changes.slice(0, 40).map(c => `${c.path}=${JSON.stringify(c.to)}`).join('; '));
  const newV = st.versions.filter(st.isNew);
  if (newV.length) lines.push(`NEW VERSIONS: ` + newV.map(v => `v${v.version} "${v.message || ''}"`).join(', '));
  for (const p of st.proposals.filter(p => p.status === 'answered' && p.pick && p.pick.at > st.lastAgentT)) {
    const o = (p.options || []).find(o => o.key === p.pick.key);
    lines.push(`PICK ${p.id} "${p.title}": ${p.pick.key || 'none'}${o ? ' (' + o.label + ')' : ''}${p.pick.comment ? ' — "' + p.pick.comment + '"' : ''}`);
  }
  for (const p of st.proposals.filter(p => p.status === 'open')) lines.push(`OPEN CHOICE ${p.id} "${p.title}" (${(p.options || []).length} options)`);
  for (const a of st.asks.filter(st.isNew)) lines.push(`ASK ${a.id} [${a.status || ''}${a.handedOff ? ', handed off' : ''}] "${a.text}" → picked ${a.picked || 'none'} (${a.pickedLabel || ''}) patch ${JSON.stringify(a.patch || {})}${a.cannot ? ' cannot: "' + a.cannot + '"' : ''}${a.comment ? ' — "' + a.comment + '"' : ''}`);
  const open = st.notes.filter(n => n.status === 'open' && !st.resolved.has(n.id));
  for (const n of open) {
    lines.push(`NOTE ${n.id} f${n.frame} (${n.x},${n.y})/${n.size} on v${n.baseVersion}${(n.unsaved || []).length ? '+' + n.unsaved.length + ' edits' : ''} layer=${n.layer} hits=${(n.hits || []).map(h => h.id + ':' + Math.round(h.share * 100) + '%').join(',')} tags=[${(n.tags || []).join(', ')}] "${n.text || ''}"${st.replied[n.id] ? ' (replied before)' : ''}`);
  }
  const ev = await evaluate(e, { targets: [], refDescs: refs.map(r => r.desc).filter(Boolean), matchWeight: 1 });
  lines.push(`METRICS ${fmtSum(ev.summary)}`);
  for (const [id, s] of Object.entries(ev.summary.layers)) lines.push(`  ${id}: ${fmtSum(s)}`);
  const checks = FX.evaluateChecks(FX.normalizeEffect(e), ev.summary);
  if (checks.length) lines.push('CHECKS ' + checks.map(c => `${c.pass ? 'PASS' : 'FAIL'} ${c.id}(${c.actual})`).join(' '));
  for (const r of refs) {
    lines.push(`REF ${r.id} "${r.caption}" desc bands=${JSON.stringify(r.desc && r.desc.bands)} fill=${r.desc && r.desc.fill} lobes=${r.desc && r.desc.lobes} rough=${r.desc && r.desc.rough}`);
  }
  if (ev.match) lines.push(`CURRENT vs refs: ${fmtMatch(ev.match)}`);
  if (ev.summary.loopJump !== undefined || ev.summary.tileSeam !== undefined) lines.push(`SEAMS loopJump=${ev.summary.loopJump} tileSeam=${ev.summary.tileSeam} (1 = seamless)`);
  // hard lines that stay put while the effect moves (the same finder the Studio's Seams view and Ask use)
  const sm = await E.pages[0].evaluate(e => {
    const n = FXCore.normalizeEffect(e), F = n.canvas.frames, k = Math.min(8, F), imgs = []; let N = 0;
    for (let i = 0; i < k; i++) { const r = FXCore.renderFrame(e, Math.round(i * F / k), { sources: window.__src }); imgs.push(r.data); N = r.size; }
    return { N, seams: FXCore.findSeams(imgs, N) };
  }, e);
  for (const x of sm.seams) lines.push(`SEAM ${x.pattern ? '(pattern line) ' : ''}${x.dir} ${x.at}/${sm.N} span ${x.from}-${x.to}: jump ${x.jump} vs ${x.typical} nearby (${x.ratio}x)`);
  const srcIds = Object.keys(st.sources);
  if (srcIds.length) lines.push(`SPRITES ${srcIds.join(', ')}`);

  // review image
  const m = await E.call('measure', e);
  let html = `<h1>${esc(st.eid)} · v${cur.version} by ${esc(who(cur))}</h1><div class="small">${esc(cur.message || '')}</div>`;
  html += `<h2>Current v${cur.version}</h2>${await strip(e, frames)}`;
  if (lc && lc.version !== cur.version) html += `<h2>Before: the agent's v${lc.version}</h2>${await strip(lc.effect, frames)}`;
  if (st.draft) html += `<h2>Unsaved draft on v${st.draft.baseVersion} (${st.draft.changes.length} changes)</h2>${await strip(st.draft.effect, frames)}`;
  html += `<h2>Each layer alone</h2>`;
  for (const l of FX.normalizeEffect(e).layers.filter(l => l.enabled)) {
    html += `<div class="row"><div class="lbl"><b>${esc(l.label)}</b> <span class="small">${l.type} · ${l.blend}</span><div class="m">${esc(fmtSum(ev.summary.layers[l.id] || {}))}</div></div>${await strip(e, frames, { only: [l.id], px: 96 })}</div>`;
  }
  if (open.length) {
    html += `<h2>Open notes (exact frame the artist saw)</h2><div class="notes">`;
    for (const n of open) {
      const ne = noteEffect(st, n), im = await frameImg(ne, n.frame), px = 192, sc = px / im.size;
      html += `<div class="note"><div class="pinwrap"><img src="${im.src}" style="width:${px}px;height:${px}px"><div class="pin" style="left:${n.x * sc}px;top:${n.y * sc}px"></div></div><div><div class="k" style="font-size:12px">${esc(n.id)} · f${n.frame}</div><div class="m">${esc((n.hits || []).map(h => h.id + ' ' + Math.round(h.share * 100) + '%').join(' · '))}</div><div>${esc((n.tags || []).join(', '))}</div><div>${esc(n.text || '')}</div></div></div>`;
    }
    html += `</div>`;
  }
  if (refs.length) {
    html += `<h2>References</h2><div class="refs">${refs.map(r => `<figure style="margin:0"><img src="${pngData(PNG.sync.read(fs.readFileSync(r.file)).data, PNG.sync.read(fs.readFileSync(r.file)).width, PNG.sync.read(fs.readFileSync(r.file)).height)}"><figcaption>${esc(r.caption)}</figcaption></figure>`).join('')}
      ${ev.match ? `<figure style="margin:0"><img src="${(await frameImg(e, ev.match.frame)).src}" style="height:150px"><figcaption>current best match f${ev.match.frame}: ${esc(fmtMatch(ev.match))}</figcaption></figure>` : ''}</div>`;
  }
  html += `<h2>Brightness per frame</h2><div class="row">${sparkSvg([{ name: 'all', vals: m.perFrame.energy }, ...Object.entries(m.perLayer).map(([id, p]) => ({ name: id, vals: p.energy }))], 700, 90)}${sparkSvg([{ name: 'radius all', vals: m.perFrame.radius }, ...Object.entries(m.perLayer).map(([id, p]) => ({ name: id, vals: p.radius }))], 700, 90)}</div>`;
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, 'inspect.png');
  await shoot(html, file);
  lines.push(`REVIEW ${file}`);
  console.log(lines.join('\n'));
}

// -------------------------------------------------------------------- run
function buildFrom(st, plan, built, spec) {
  let e;
  const from = spec.from || 'base';
  if (from === 'base') e = plan.__base;
  else if (built[from]) e = built[from].effect;
  else throw new Error(`candidate ${spec.key}: unknown from "${from}"`);
  e = FX.normalizeEffect(e);
  if (spec.removeLayers) e.layers = e.layers.filter(l => !spec.removeLayers.includes(l.id));
  for (const l of spec.addLayers || []) {
    const nl = FX.normalizeEffect({ palette: e.palette, layers: [l] }).layers[0];
    if (!nl) throw new Error(`candidate ${spec.key}: bad layer ${JSON.stringify(l).slice(0, 80)}`);
    const at = l.below ? e.layers.findIndex(x => x.id === l.below) : -1;
    if (at >= 0) e.layers.splice(at, 0, nl); else e.layers.push(nl);
  }
  if (spec.order) { const rest = e.layers.filter(l => !spec.order.includes(l.id)); e.layers = spec.order.map(id => e.layers.find(l => l.id === id)).filter(Boolean).concat(rest); }
  if (spec.palette) Object.assign(e.palette, spec.palette);
  e = FX.applyPatch(e, spec.patch || {});
  delete e.__norm;
  return e;
}
function specOf(e, key) { const [id, p] = key.split('.'); const l = FX.normalizeEffect(e).layers.find(x => x.id === id); return l && FX.paramSpec(l.type, p); }
function sampleVary(base, vary, rnd, around, radius) {
  const patch = {};
  for (const [k, [lo, hi]] of Object.entries(vary)) {
    let v = around ? around[k] + (rnd() * 2 - 1) * radius * (hi - lo) : lo + rnd() * (hi - lo);
    v = Math.min(hi, Math.max(lo, v));
    const sp = specOf(base, k);
    if (sp && sp.type !== 'num') v = Math.round(v); else v = +v.toFixed(4);
    patch[k] = v;
  }
  return patch;
}
function patchDist(a, b, vary) { let s = 0; const ks = Object.keys(vary); for (const k of ks) s += Math.abs(a[k] - b[k]) / ((vary[k][1] - vary[k][0]) || 1); return s / ks.length; }
async function search(base, sp, ctx, rnd, keep) {
  const N = sp.samples || 120;
  const startPatch = {};
  for (const k of Object.keys(sp.vary)) { const [id, p] = k.split('.'); const l = FX.normalizeEffect(base).layers.find(x => x.id === id); startPatch[k] = l ? l.params[p] : sp.vary[k][0]; }
  const change = pt => 0.6 * patchDist(pt, startPatch, sp.vary);
  let pop = [startPatch, ...Array.from({ length: N - 1 }, () => sampleVary(base, sp.vary, rnd))];
  let res = await E.map('evaluate', pop.map(pt => FX.applyPatch(base, pt)), ctx);
  let scored = pop.map((pt, i) => ({ pt, r: res[i], s: res[i].score + change(pt) })).sort((a, b) => a.s - b.s);
  // refine around the best few
  const elite = scored.slice(0, 6), local = [];
  for (const el of elite) for (let i = 0; i < Math.max(4, Math.round(N / 12)); i++) local.push(sampleVary(base, sp.vary, rnd, el.pt, 0.08));
  res = await E.map('evaluate', local.map(pt => FX.applyPatch(base, pt)), ctx);
  scored = scored.concat(local.map((pt, i) => ({ pt, r: res[i], s: res[i].score + change(pt) }))).sort((a, b) => a.s - b.s);
  // diverse picks: greedy, each at least 0.15 apart in normalized parameter space
  const out = [];
  for (const c of scored) { if (out.length >= keep) break; if (out.every(o => patchDist(o.pt, c.pt, sp.vary) > 0.15)) out.push(c); }
  return { picks: out, evaluated: scored.length };
}
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

async function run(st, refs, plan) {
  const t0 = Date.now();
  // base: "current" | version number | "<proposalId>/<optionKey>"
  if (typeof plan.base === 'string' && plan.base.includes('/')) {
    const [pid, key] = plan.base.split('/'), pr = st.proposals.find(p => p.id === pid), o = pr && (pr.options || []).find(o => o.key === key);
    plan.__base = o ? (o.effect || FX.applyPatch(versionEffect(st, pr.baseVersion) || st.current.effect, o.patch || {})) : null;
  } else if (plan.base === 'draft') plan.__base = st.draft ? st.draft.effect : null;
  else plan.__base = plan.base && plan.base !== 'current' ? versionEffect(st, +plan.base) : st.current.effect;
  if (!plan.__base) throw new Error('base version not found');
  const want = plan.match && plan.match.refs ? (plan.match.refs === 'all' ? refs : refs.filter(r => plan.match.refs.includes(r.id))) : [];
  const ctx = { targets: plan.targets || [], refDescs: want.map(r => r.desc).filter(Boolean), aspects: plan.match && plan.match.aspects, matchWeight: plan.match ? (plan.match.weight === undefined ? 1 : plan.match.weight) : 0 };
  const P = Object.assign({ lowres: true }, ctx);
  const rnd = rng(1234);
  const built = {}, order = [], notes = [];
  try {
    for (const c of plan.candidates || []) {
      if (c.search) {
        const base = buildFrom(st, plan, built, Object.assign({}, c, { from: c.search.from || c.from }));
        const { picks, evaluated } = await search(base, c.search, P, rnd, 1);
        built[c.key] = { key: c.key, label: c.label, effect: FX.applyPatch(base, picks[0].pt), searched: picks[0].pt };
        notes.push(`${c.key}: searched ${evaluated} variants → ${JSON.stringify(picks[0].pt)}`);
      } else built[c.key] = { key: c.key, label: c.label || c.key, effect: buildFrom(st, plan, built, c) };
      order.push(c.key);
    }
    if (plan.sweep) {
      const base = buildFrom(st, plan, built, { key: 'sweep', from: plan.sweep.from || 'base' });
      const { picks, evaluated } = await search(base, plan.sweep, P, rnd, plan.sweep.keep || 3);
      const keys = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').filter(k => !built[k]);
      picks.forEach((pk, i) => {
        const key = keys[i];
        built[key] = { key, label: `${plan.sweep.label || 'Search'} #${i + 1}`, effect: FX.applyPatch(base, pk.pt), searched: pk.pt };
        order.push(key);
      });
      notes.push(`sweep: ${evaluated} variants evaluated, kept ${picks.length}`);
    }
  } finally { /* engine stays open for the review */ }
  // full-resolution evaluation of every candidate
  const fullCtx = Object.assign({ lowres: false }, ctx);
  const evs = await E.map('evaluate', order.map(k => built[k].effect), fullCtx);
  order.forEach((k, i) => { built[k].eval = evs[i]; });

  const table = [];
  const baseN = FX.normalizeEffect(plan.__base);
  for (const k of order) {
    const c = built[k], ev = c.eval;
    const d = FX.diff(baseN, c.effect);
    c.changes = d;
    table.push(`${k} ${c.label}\n   ${fmtSum(ev.summary)}${ev.targets.length ? ` | targets ${ev.targets.filter(t => t.ok).length}/${ev.targets.length}: ` + ev.targets.map(t => `${t.ok ? '✓' : '✗'}${t.label}(${t.actual})`).join(' ') : ''}${ev.match ? ' | ' + fmtMatch(ev.match) : ''}\n   changes(${d.length}): ${d.slice(0, 12).map(x => `${x.path}=${JSON.stringify(x.to)}`).join(' ')}`);
  }

  // review image
  const frames = framesFor(plan.__base, plan);
  let html = `<h1>${esc(plan.title || 'Round')} · base ${plan.base && plan.base !== 'current' ? (String(plan.base).includes('/') ? plan.base : 'v' + plan.base) : 'v' + st.current.version}</h1><div class="small">${esc(notes.join(' · '))}</div>`;
  if (want.length) html += `<h2>Reference</h2><div class="refs">${want.map(r => { const p = PNG.sync.read(fs.readFileSync(r.file)); return `<figure style="margin:0"><img src="${pngData(p.data, p.width, p.height)}"><figcaption>${esc(r.caption)}</figcaption></figure>`; }).join('')}</div>`;
  html += `<h2>Candidates</h2>`;
  for (const k of order) {
    const c = built[k], ev = c.eval;
    html += `<div class="row"><div class="lbl"><span class="k">${k}</span> ${esc(c.label)}<div class="m">${esc(fmtSum(ev.summary))}${ev.summary.loopJump !== undefined ? '\nloopJump ' + ev.summary.loopJump : ''}${ev.summary.tileSeam !== undefined ? ' tileSeam ' + ev.summary.tileSeam : ''}\n${ev.targets.map(t => (t.ok ? '✓ ' : '✗ ') + t.label + ' (' + t.actual + ')').join('\n')}${ev.match ? '\n' + esc(fmtMatch(ev.match)) : ''}</div></div>${await strip(c.effect, frames, { px: 140 })}</div>`;
  }
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, 'run.png');
  await shoot(html, file);

  // engines
  let verify = null;
  if (plan.verify && built[plan.verify]) {
    const tmp = path.join(OUT, `verify_${plan.verify}.json`);
    fs.writeFileSync(tmp, JSON.stringify(Object.assign({}, built[plan.verify].effect, { id: st.eid + '_' + plan.verify.toLowerCase() })));
    const sdir = path.join(OUT, 'sources'); fs.rmSync(sdir, { recursive: true, force: true }); fs.mkdirSync(sdir, { recursive: true });
    for (const [id, v] of Object.entries(st.sources)) fs.writeFileSync(path.join(sdir, sourceFileName(id, v)), Buffer.from(sourceUrl(v).split(',')[1], 'base64'));
    try {
      const r = JSON.parse(execFileSync('node', [path.join(HERE, 'fx.mjs'), 'verify', tmp, '--sources', sdir], { maxBuffer: 1 << 26 }).toString());
      verify = Object.entries(r.engines).map(([k, v]) => `${k}: ${v.ok ? `contentError ${v.contentError} maxPx ${v.maxPixelError} slips ${(v.timingSlips || []).length}` : 'FAILED ' + (v.error || '').slice(0, 200)}`).join(' | ');
    } catch (e) { verify = 'verify failed: ' + String(e.message).slice(0, 300); }
  }

  // database writes
  const writes = [], now = new Date().toISOString(), W = plan.write || {};
  const by = { author: 'agent', agent: String(plan.agent || process.env.HAI_FX_AGENT || 'Agent').slice(0, 40) };
  const outDir = path.join(OUT, 'writes');
  fs.rmSync(outDir, { recursive: true, force: true }); fs.mkdirSync(outDir, { recursive: true });
  // a live data folder (tools/serve.mjs marks it) takes the documents directly; the open Studio sees them at once
  const live = fs.existsSync(path.join(st.dump, '.hai-fx-data')), liveDir = path.join(st.dump, 'effects', st.eid, 'items');
  const put = (id, data) => {
    const f = path.join(outDir, id + '.json'); fs.writeFileSync(f, JSON.stringify(data));
    if (live) { const tmp = path.join(liveDir, '.' + id + '.tmp'); fs.writeFileSync(tmp, JSON.stringify(data)); fs.renameSync(tmp, path.join(liveDir, id + '.json')); }
    writes.push({ op: 'set', collection: `effects/${st.eid}/items`, doc_id: id, file_path: f });
  };
  const clean = e => { const c = JSON.parse(JSON.stringify(e)); delete c.__norm; c.id = st.eid; return c; };
  if (W.version) {
    const c = built[W.version.from]; if (!c) throw new Error('write.version.from unknown');
    const n = st.current.version + 1;
    put('v' + String(n).padStart(4, '0'), { kind: 'version', version: n, effect: clean(c.effect), savedBy: 'agent', ...by, message: W.version.message || '', savedAt: now, t: now, changes: FX.diff(st.current.effect, c.effect).slice(0, 200) });
    // fx/<id>/effect.json is a curated example (and the template of that id): mirror only when the artist asked for it
    if (W.version.mirror === true) fs.writeFileSync(path.join(ROOT, 'fx', st.eid, 'effect.json'), JSON.stringify(Object.assign({ name: c.effect.name || st.eid }, clean(c.effect)), null, 2) + '\n');
  }
  if (W.proposal) {
    const n = st.proposals.length + 1;
    const keys = W.proposal.options || order;
    const slug = String(W.proposal.title || 'choice').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 30).replace(/-$/, '');
    put('p' + String(n).padStart(4, '0') + '-' + slug, {
      kind: 'proposal', title: W.proposal.title, question: W.proposal.question || '', ...by, status: 'open',
      baseVersion: W.version ? st.current.version + 1 : st.current.version, createdAt: now, t: now,
      options: keys.map(k => ({ key: k, label: built[k].label, effect: clean(built[k].effect), facts: fmtSum(built[k].eval.summary) + (built[k].eval.match ? ' · ' + fmtMatch(built[k].eval.match) : '') })),
    });
  }
  if (W.reply) {
    const n = st.replies.length + 1;
    put('r' + String(n).padStart(4, '0'), { kind: 'reply', ...by, message: W.reply.message || '', notes: W.reply.notes || {}, resolve: W.reply.resolve || Object.keys(W.reply.notes || {}), createdAt: now, t: now });
  }
  console.log(table.join('\n'));
  if (verify) console.log('ENGINES ' + verify);
  console.log(`REVIEW ${file}  (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  if (writes.length) console.log(live ? `WROTE ${writes.map(w => w.doc_id).join(', ')} into ${liveDir}` : 'WRITES ' + JSON.stringify(writes));
}

// ------------------------------------------------------------------ main
{
  const { cmd, dump, planArg, opts } = args();
  const eid = opts.effect || 'explosion';
  if (!['inspect', 'run'].includes(cmd) || !dump) {
    console.log('usage: round.mjs inspect <dump> | run <dump> <plan.json|-> [--effect id] [--pages n]');
    process.exit(1);
  }
  (async () => {
    const st = loadState(dump, eid);
    const refs = loadRefs(st);
    await engine(cmd === 'run' ? Math.max(1, Math.min(6, +(opts.pages || os.cpus().length))) : 1);
    await E.setSources(st.sources);
    if (cmd === 'inspect') await inspect(st, refs);
    else {
      const plan = JSON.parse(planArg === '-' || !planArg ? fs.readFileSync(0, 'utf8') : fs.readFileSync(planArg, 'utf8'));
      await run(st, refs, plan);
    }
    await E.close();
  })().catch(async e => { console.error('ERROR ' + (e.stack || e)); if (E) await E.close(); process.exit(1); });
}
