#!/usr/bin/env node
// Build the Studio as a static website (browser tier): every file it needs in one folder, ready for
// any static host (GitHub Pages, Netlify, a plain web server). Data then lives in each visitor's browser.
//
//   node tools/site.mjs [--out build/site]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const i = process.argv.indexOf('--out');
const OUT = path.resolve(i >= 0 ? process.argv[i + 1] : path.join(ROOT, 'build', 'site'));
const FILES = {
  'index.html': 'studio/index.html', 'runtime.js': 'studio/runtime.js', 'templates.json': 'studio/templates.json',
  'manifest.webmanifest': 'studio/manifest.webmanifest', 'sw.js': 'studio/sw.js', 'icon.svg': 'studio/icon.svg',
  'fxcore.js': 'core/fxcore.js', 'fxgpu.js': 'core/fxgpu.js', 'fxexport.js': 'core/fxexport.js',
};
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
for (const [to, from] of Object.entries(FILES)) {
  const src = path.join(ROOT, from);
  if (!fs.existsSync(src)) { console.error('missing ' + from); process.exit(1); }
  fs.copyFileSync(src, path.join(OUT, to));
}
// GitHub Pages: serve files as they are (no Jekyll)
fs.writeFileSync(path.join(OUT, '.nojekyll'), '');
console.log(`Static Studio in ${OUT} (${Object.keys(FILES).length} files). Data stays in each visitor's browser.`);
