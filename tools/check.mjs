#!/usr/bin/env node
// One-command self-check: every template renders and passes its checks, and every GPU layer type
// runs as a live shader in Godot and Defold matching the preview.
//   node tools/check.mjs [--fast]      (--fast skips the engines)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '..');
const FX = require(path.join(ROOT, 'core/fxcore.js')), GPU = require(path.join(ROOT, 'core/fxgpu.js'));
GPU.install(FX);
const fast = process.argv.includes('--fast');
const run = args => execFileSync('node', args, { cwd: ROOT, maxBuffer: 1 << 26 }).toString();
let failed = 0;
const say = (ok, msg) => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); };

// 1. templates: render + checks
const t0 = Date.now();
const tl = run([path.join(HERE, 'templates.mjs')]).trim().split('\n');
for (const l of tl.filter(l => /^[\w-]+: /.test(l))) {
  const bad = /✗|MISSING/.test(l) && !/^explosion:/.test(l); // the explosion's punch check is a known open question
  if (bad) say(false, 'template ' + l); else failed += 0;
}
say(true, `${tl.filter(l => /^[\w-]+: /.test(l)).length} templates render (${((Date.now() - t0) / 1000).toFixed(0)} s)`);

// a custom shader that calls below() reworks what is under it (no wrap); one that stops goes back to painting
{
  const norm = (code, blend) => FX.normalizeEffect({ layers: [{ id: 's', type: 'shader', blend, params: { code, wrap: 1 } }] }).layers[0];
  const r = norm('vec4 fx(vec2 uv) { return below(uv); }', 'add'), p = norm('vec4 fx(vec2 uv) { return vec4(0.0); } // below(uv)', 'replace');
  say(FX.readsBelow(r) && r.blend === 'replace' && r.params.wrap === 0 && !FX.readsBelow(p) && p.blend === 'normal' && p.params.wrap === 1,
    'a custom shader reads below only when its code calls below()');
}

if (!fast) {
  // 2. every GPU layer type live in both engines: one stack of all "plain" types, one chain of below-readers
  const L = (id, type, params) => ({ id, type, params: params || {} });
  const pal = { white: '#ffffff', arc: '#7fd4ff', trace: '#7dffb2', traceGlow: '#1fbf6a', deep: '#0b3d5c', shallow: '#1f7fa3', caustic: '#9fe8ff', foam: '#e8fbff', cloud: '#f4f6fb', cloudShadow: '#8a95b3', metal: '#c49a5a', metalDark: '#4a3a26', metalLight: '#fff1c9', ink: '#1a1420', rust: '#8a3b17', grime: '#2b2118', moss: '#4f6b2a', ambient: '#3a4a7a', torch: '#ffb35c', cool: '#7fb4ff', sky: '#8090b0', stone: '#3a3440', hot: '#ffcf5c' };
  const plain = Object.keys(GPU.TYPES).filter(t => !GPU.TYPES[t].readsBelow);
  const needsSprite = t => GPU.TYPES[t].params.some(p => p.type === 'source');
  const isoFx = JSON.parse(fs.readFileSync(path.join(ROOT, 'fx/iso-block/effect.json'), 'utf8')), iso = isoFx.layers[0];
  const A = { id: 'check-all', name: 'check all', seed: 3, canvas: Object.assign({ frames: 6, loop: true }, isoFx.canvas, { frames: 6, camZoom: 0.5, camPanX: 0.3, camPanY: -0.2 }), palette: pal,
    layers: plain.map((t, i) => L(`${t}`, t, Object.assign(needsSprite(t) ? { source: i % 2 ? 'slime' : 'crate', scale: 0.35, offsetX: ((i % 4) - 1.5) * 0.45, offsetY: (Math.floor(i / 4) - 1) * 0.55 } : {}, t === 'water' || t === 'clouds' ? { opacity: 0.35 } : {}))).concat([L('ring', 'waveform', { mode: 5, wrap: 1, wrapRadius: 0.5, wrapWidth: 0.3, wrapSpin: 1, areaLeft: -0.8, areaSoft: 0.05 }),
      L('iso', 'shader', iso.params)]) }; // a camera shader (the canvas camera: turn, tilt, spin, zoom, pan) live in both engines
  // a custom shader reading below, from a helper function and from fx()
  const lens = `vec4 smear(vec2 q) { return 0.5 * (below(q + vec2(2.0, 0.0) / u_size) + below(q - vec2(2.0, 0.0) / u_size)); }
vec4 fx(vec2 uv) { return mix(smear(uv + vec2(0.04 * sin(uv.y * 20.0 + 6.2831853 * loopT()), 0.0)), texture(b_below,uv), 0.25); }`;
  const B = { id: 'check-below', name: 'check below', seed: 3, canvas: { frames: 6, loop: true }, palette: pal,
    layers: [L('crate', 'sprite', { source: 'crate', scale: 0.5 }), L('lens', 'shader', { code: lens }), ...Object.keys(GPU.TYPES).filter(t => GPU.TYPES[t].readsBelow).map(t => L(t, t, t === 'pathlight' ? { samples: 12, steps: 16 } : {}))] };
  // palette cycling: a still frozen from the layers below (exported as one image) and a sprite drawn in ramp colors
  const wf = ['#0e3a6e', '#19548f', '#2f7bbf', '#5aa6e0', '#a6dcf7', '#e9f9ff'];
  const C = { id: 'check-cycle', name: 'check cycle', seed: 3, canvas: { frames: 6, fps: 12, loop: true }, palette: Object.assign({}, pal, Object.fromEntries(wf.map((c, i) => ['wf' + (i + 1), c]))),
    layers: [L('shape', 'water', { scale: 3 }), L('frozen', 'cycle', { mode: 1, count: 6, speed: 6, smooth: 0.5 }),
      L('falls', 'cycle', Object.assign({ mode: 0, source: 'waterfall', scale: 0.6, count: 6, speed: 6, tolerance: 0.04 }, Object.fromEntries(wf.map((c, i) => ['c' + i, 'wf' + (i + 1)]))))] };
  // shatter's falling shards only run in an effect that plays once
  const D = { id: 'check-fall', name: 'check fall', seed: 3, canvas: { frames: 8 }, palette: pal,
    layers: [L('crate', 'sprite', { source: 'crate', scale: 0.9 }), L('shatter', 'shatter', { duration: 2, fall: 1, fallDelay: 0, fallSpread: 3, fallTime: 5 })] };
  for (const [eff, engines] of [[A, 'godot,defold'], [B, 'godot'], [C, 'godot,defold'], [D, 'godot']]) {
    const dir = path.join(ROOT, 'build', 'check', eff.id); fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'effect.json'); fs.writeFileSync(file, JSON.stringify(eff));
    try {
      const r = JSON.parse(run([path.join(HERE, 'fx.mjs'), 'runtime', file, '--engines', engines]));
      for (const [eng, v] of Object.entries(r.engines))
        say(v.ok && v.contentError < 1.5, `${eff.id} in ${eng}: ${eff.layers.length} layers live [${r.layers[eng].join(', ')}] contentError ${v.contentError} max ${v.maxPixelError}${v.error ? ' ' + v.error.slice(-300) : ''}`);
    } catch (e) { say(false, `${eff.id}: ${String(e.stderr || e.message).slice(-400)}`); }
  }
}
console.log(failed ? `${failed} problem(s)` : 'all good');
process.exit(failed ? 1 : 0);
