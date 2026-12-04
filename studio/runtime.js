// HAI-FX runtime: where the Studio keeps its data and how it reaches a model, in one of two tiers.
//
//   server   the page is served by `node tools/serve.mjs`: documents are JSON files in the data folder
//            (data/effects/<id>.json, data/effects/<id>/items/<doc>.json, data/groups/<gid>.json,
//            data/assets/<assetId>), changes from tools (round.mjs, a coding agent) arrive live
//            over Server-Sent Events, Ask goes through the server's Anthropic API credentials (or
//            your own agent), and "Have <agent> build it properly" starts a round with a coding-agent CLI in the repo.
//   browser  the page is opened from any static host: the same documents live in this browser's
//            IndexedDB (tabs stay in sync over BroadcastChannel), Ask uses an API key kept in this
//            browser (or your own agent), and Backup / Restore move everything as a zip in the data-folder layout.
//
// The Studio asks for capabilities by name: HAIFX.use('db' | 'assets' |
// 'downloads' | 'rounds' | 'sample' | 'mcp') resolves to the object or null. The db speaks a small
// document API: db.collection(path).limit(n).get() / .onSnapshot(cb, err), db.doc(path).get() / .set() /
// .update() / .delete(). Paths alternate collection/doc: effects/<id>/items/<docId>.
(function () {
  'use strict';
  const RT = { tier: null, info: {} };
  window.HAIFX = RT;
  const LS = {
    get(k) { try { return localStorage.getItem('haifx.rt.' + k); } catch (e) { return null; } },
    set(k, v) { try { v == null || v === '' ? localStorage.removeItem('haifx.rt.' + k) : localStorage.setItem('haifx.rt.' + k, v); } catch (e) {} },
  };
  const fail = (code, message) => Object.assign(new Error(message || code), { code });
  const clone = x => (x == null ? x : JSON.parse(JSON.stringify(x)));
  const SEG = /^[A-Za-z0-9_.-]{1,120}$/;
  function split(p) {
    const s = String(p).split('/').filter(Boolean);
    if (!s.length || s.length % 2 || s.some(x => !SEG.test(x) || x === '.' || x === '..')) throw fail('bad_path', 'Not a document path: ' + p);
    return { col: s.slice(0, -1).join('/'), id: s[s.length - 1] };
  }
  const colOk = c => { const s = String(c).split('/').filter(Boolean); if (!s.length || s.length % 2 === 0 || s.some(x => !SEG.test(x) || x === '.' || x === '..')) throw fail('bad_path', 'Not a collection path: ' + c); return s.join('/'); };
  const newAssetId = () => [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');

  // ------------------------------------------------------------------ browser backend (IndexedDB)
  function browserBackend() {
    let dbp = null;
    const open = () => dbp || (dbp = new Promise((res, rej) => {
      const r = indexedDB.open('hai-fx', 1);
      r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('docs', { keyPath: 'path' }).createIndex('col', 'col'); d.createObjectStore('assets'); };
      r.onsuccess = () => res(r.result);
      r.onerror = () => { dbp = null; rej(fail('storage_unavailable', 'This browser will not store data for this page (private window?).')); };
    }));
    // one transaction; f(store, done) issues requests and may call done(value)
    const run = async (store, mode, f) => {
      const d = await open();
      return new Promise((res, rej) => {
        const t = d.transaction(store, mode), s = t.objectStore(store);
        let out, why = null;
        f(s, v => { out = v; }, e => { why = e; t.abort(); });
        t.oncomplete = () => res(out);
        t.onerror = t.onabort = () => rej(why || fail('storage_failed', String(t.error && t.error.message || 'storage failed')));
      });
    };
    const bc = 'BroadcastChannel' in window ? new BroadcastChannel('hai-fx-db') : null;
    let onChange = () => {};
    if (bc) bc.onmessage = e => e.data && onChange(e.data.col);
    const told = col => { if (bc) bc.postMessage({ col }); };
    const urls = new Map();
    let persistAsked = false;
    const persist = () => { if (persistAsked) return; persistAsked = true; try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().then(ok => { RT.info.persisted = ok; }).catch(() => {}); } catch (e) {} };
    return {
      tier: 'browser',
      async init() {
        await open();
        try { RT.info.persisted = navigator.storage && navigator.storage.persisted ? await navigator.storage.persisted() : false; } catch (e) {}
        // reference images are few; keep a URL for each so pages can show them synchronously
        const d = await open();
        await new Promise(res => {
          const t = d.transaction('assets', 'readonly'), s = t.objectStore('assets'), c = s.openCursor();
          c.onsuccess = () => { const k = c.result; if (!k) return; urls.set(k.key, URL.createObjectURL(k.value)); k.continue(); };
          t.oncomplete = t.onerror = t.onabort = res;
        });
      },
      watch(f) { onChange = f; },
      list: col => run('docs', 'readonly', (s, done) => { const r = s.index('col').getAll(col); r.onsuccess = () => done(r.result.map(x => ({ id: x.id, data: x.data })).sort((a, b) => (a.id < b.id ? -1 : 1))); }),
      get: path => run('docs', 'readonly', (s, done) => { const r = s.get(path); r.onsuccess = () => done(r.result ? r.result.data : null); }),
      async set(path, data) { const { col, id } = split(path); persist(); await run('docs', 'readwrite', s => s.put({ path, col, id, data })); told(col); },
      async merge(path, fields) {
        const { col } = split(path);
        await run('docs', 'readwrite', (s, done, abort) => {
          const r = s.get(path);
          r.onsuccess = () => { if (!r.result) return abort(fail('not_found', 'No document ' + path)); s.put(Object.assign(r.result, { data: Object.assign(r.result.data || {}, fields) })); };
        });
        told(col);
      },
      async del(path) { const { col } = split(path); await run('docs', 'readwrite', s => s.delete(path)); told(col); },
      async putAsset(blob) { const id = newAssetId(); persist(); await run('assets', 'readwrite', s => s.put(blob, id)); urls.set(id, URL.createObjectURL(blob)); return id; },
      async delAsset(id) { await run('assets', 'readwrite', s => s.delete(id)); const u = urls.get(id); if (u) URL.revokeObjectURL(u); urls.delete(id); },
      assetUrl: id => urls.get(id) || '',
      getAsset: id => run('assets', 'readonly', (s, done) => { const r = s.get(id); r.onsuccess = () => done(r.result || null); }),
      async wipe() { await run('docs', 'readwrite', s => s.clear()); await run('assets', 'readwrite', s => s.clear()); urls.forEach(u => URL.revokeObjectURL(u)); urls.clear(); told('*'); },
    };
  }

  // ------------------------------------------------------------------ server backend (tools/serve.mjs)
  function serverBackend() {
    const q = p => encodeURIComponent(p);
    async function call(method, url, body, o) {
      const json = body !== undefined && !(body instanceof Blob);
      const text = json ? JSON.stringify(body) : body;
      const r = await fetch(url, Object.assign({ method, headers: json ? { 'content-type': 'application/json' } : body instanceof Blob ? { 'content-type': body.type || 'application/octet-stream' } : {} },
        text !== undefined ? { body: text } : {}, json && text.length < 60000 ? { keepalive: true } : {}, o || {}));
      if (r.status === 404) return null;
      if (!r.ok) { let m = ''; try { m = (await r.json()).error || ''; } catch (e) {} throw fail(r.status === 400 ? 'bad_request' : 'server_error', m || 'The HAI-FX server answered ' + r.status); }
      return r.status === 204 ? true : r.json();
    }
    let onChange = () => {};
    return {
      tier: 'server',
      async init() {
        const es = new EventSource('api/events');
        let broke = false;
        es.onmessage = e => { try { onChange(JSON.parse(e.data).col); } catch (x) {} };
        es.onerror = () => { broke = true; };
        es.onopen = () => { if (broke) { broke = false; onChange('*'); } };
      },
      watch(f) { onChange = f; },
      list: async col => (await call('GET', 'api/db?col=' + q(col))) || [],
      get: async path => { const r = await call('GET', 'api/doc?path=' + q(path)); return r ? r.data : null; },
      set: (path, data) => call('PUT', 'api/doc?path=' + q(path), data),
      async merge(path, fields) { const r = await call('PATCH', 'api/doc?path=' + q(path), fields); if (!r) throw fail('not_found', 'No document ' + path); },
      del: path => call('DELETE', 'api/doc?path=' + q(path)),
      async putAsset(blob) { const r = await call('POST', 'api/assets', blob); return r.id; },
      delAsset: id => call('DELETE', 'api/assets/' + q(id)),
      assetUrl: id => '_blob/' + id,
      async getAsset(id) { const r = await fetch('_blob/' + id); return r.ok ? r.blob() : null; },
    };
  }

  // ------------------------------------------------------------------ the document API the Studio uses
  function makeDb(B) {
    const subs = new Map(); // collection -> Set of {limit, cb, err}
    const timers = new Map();
    const snap = (rows, limit) => {
      const docs = rows.slice(0, limit).map(r => ({ id: r.id, exists: true, data: () => clone(r.data) }));
      return { docs, size: docs.length, empty: !docs.length, metadata: { fromCache: false, hasPendingWrites: false } };
    };
    async function refresh(col) {
      timers.delete(col);
      const set = subs.get(col);
      if (!set || !set.size) return;
      let rows;
      try { rows = await B.list(col); } catch (e) { set.forEach(s => { if (s.err) s.err(e); }); return; }
      set.forEach(s => { try { s.cb(snap(rows, s.limit)); } catch (e) { console.error(e); } });
    }
    const schedule = col => {
      if (col === '*') { [...subs.keys()].forEach(schedule); return; }
      if (!subs.has(col) || timers.has(col)) return;
      timers.set(col, setTimeout(() => refresh(col), 25));
    };
    B.watch(schedule);
    function collection(path, limit) {
      const col = colOk(path), lim = limit || 1000;
      return {
        path: col,
        limit: n => collection(col, Math.max(1, n | 0)),
        doc: id => doc(col + '/' + id),
        get: async () => snap(await B.list(col), lim),
        onSnapshot(cb, err) {
          const s = { limit: lim, cb, err };
          if (!subs.has(col)) subs.set(col, new Set());
          subs.get(col).add(s);
          B.list(col).then(rows => { if (subs.get(col) && subs.get(col).has(s)) cb(snap(rows, lim)); }, e => { if (err) err(e); });
          return () => { const set = subs.get(col); if (set) { set.delete(s); if (!set.size) subs.delete(col); } };
        },
      };
    }
    function doc(path) {
      const { col, id } = split(path);
      const after = p => p.then(v => { schedule(col); return v; });
      return {
        id, path,
        async get() { const d = await B.get(path); return { id, exists: d != null, data: () => clone(d) }; },
        set: data => after(B.set(path, clone(data))),
        update: fields => after(B.merge(path, clone(fields))),
        delete: () => after(B.del(path)),
      };
    }
    return { collection, doc, changed: schedule };
  }

  // ------------------------------------------------------------------ Ask: the built-in Anthropic API client
  // (any other model: your own agent, below). One model call loop: the page's tools run here, in the page, on the effect as the artist sees it.
  const MODEL_DEFAULT = 'claude-opus-5-5';
  const SDK_URL = 'https://cdn.jsdelivr.net/npm/@anthropic-ai/sdk@1.8.0/+esm';
  let sdkClient = null, sdkKey = '';
  async function browserCreate(params, signal) {
    const key = LS.get('apiKey');
    if (!key) throw fail('needs_key', 'Add an Anthropic API key in Settings, or set up your own agent, to use Ask from this page.');
    if (!sdkClient || sdkKey !== key) {
      let mod;
      try { mod = await import(SDK_URL); } catch (e) { throw fail('sdk_unreachable', 'Could not load the Anthropic SDK from cdn.jsdelivr.net. Check the connection.'); }
      const Anthropic = mod.default || mod.Anthropic;
      sdkClient = new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true });
      sdkKey = key;
    }
    try { return await sdkClient.beta.messages.stream(params, { signal }).finalMessage(); }
    catch (e) {
      if (signal && signal.aborted) throw fail('cancelled', 'cancelled');
      const st = e && e.status;
      throw fail(st === 401 ? 'bad_key' : st === 429 ? 'rate_limited' : st === 529 || st >= 500 ? 'overloaded' : 'model_error', (e && e.message) || 'The model call failed');
    }
  }
  async function serverCreate(params, signal) {
    let r;
    try { r = await fetch('api/ask', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(params), signal }); }
    catch (e) { if (signal && signal.aborted) throw fail('cancelled', 'cancelled'); throw fail('server_error', 'Could not reach the HAI-FX server.'); }
    const out = await r.json().catch(() => ({}));
    if (!r.ok) throw fail(out.code || 'model_error', out.error || 'The model call failed (' + r.status + ')');
    return out;
  }
  const blobImage = b => new Promise((res, rej) => {
    const f = new FileReader();
    f.onload = () => res({ type: 'image', source: { type: 'base64', media_type: b.type || 'image/png', data: String(f.result).split(',')[1] } });
    f.onerror = rej; f.readAsDataURL(b);
  });
  function parseJson(text) {
    const t = String(text || ''), i = t.indexOf('{'), j = t.lastIndexOf('}');
    if (/^\s*,\s*\{/.test(t.slice(j + 1))) throw fail('invalid_json', 'The model did not answer with complete JSON: ' + JSON.stringify(t.slice(j + 1).trim().slice(0, 160)));
    try { return JSON.parse(t.slice(i, j + 1)); }
    catch (e) {
      // A model sometimes closes the answer too early and then keeps writing: recover the options it did
      // finish (repairAnswer below); a genuinely broken answer still fails.
      const fixed = repairAnswer(t.slice(i, j + 1));
      if (fixed) return fixed;
      throw fail('invalid_json', 'The model did not answer with JSON.');
    }
  }
  // Repair an answer that was written as a valid prefix and then went wrong: models here tend to either close
  // the object early and keep adding options ("{…, options: [A]} , {label: B…"), or miscount the closing braces
  // around an option. Both leave the good options intact, so read the options array structurally instead of
  // trusting the outer braces: take every complete object in it and stop at the first thing that is not one.
  // Nothing is invented. Returns null when nothing usable is there, so a genuinely broken answer still fails.
  // Shared with the page (HAIFX.repairAnswer), whose agent answers go through the same repair.
  function repairAnswer(s) {
    const m = /"options"\s*:\s*\[/.exec(s);
    if (!m) return null;
    const asOption = t => {
      t = t.trim();
      if (!t.startsWith('{') || !t.endsWith('}')) return null;
      try {
        const o = JSON.parse(t);
        if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
        return (typeof o.label === 'string' || (o.patch && typeof o.patch === 'object')) ? o : null;
      } catch (e) { return null; }
    };
    const opts = [];
    let i = m.index + m[0].length, arrayClose = false, objectClose = false;
    while (i < s.length) {
      // Skip separators and the stray closers a miscounted option leaves behind (each option below is
      // validated as a whole object, so anything skipped here cannot become a false option).
      while (i < s.length && /[\s,\]}]/.test(s[i])) {
        if (s[i] === ']') arrayClose = true;
        if (s[i] === '}') objectClose = true;
        i++;
      }
      if (i >= s.length || s[i] !== '{') break;
      // Find where this option ends by trying every point the braces return to zero, in order: a miscounted
      // option closes too early first and only parses at a later one.
      let depth = 0, inStr = false, esc = false;
      const closes = [];
      for (let k = i; k < s.length; k++) {
        const c = s[k];
        if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
        if (c === '"') { inStr = true; continue; }
        if (c === '{' || c === '[') depth++;
        else if (c === '}' || c === ']') { depth--; if (depth === 0) closes.push(k); }
      }
      let v = null, end = -1;
      for (const k of closes) { const o = asOption(s.slice(i, k + 1)); if (o) { v = o; end = k; break; } }
      if (!v) break;
      opts.push(v);
      i = end + 1;
      arrayClose = objectClose = false;
    }
    // Do not turn a cut-off answer into a shorter successful one: all text must have been consumed, and the
    // malformed outer structure must at least show both an options-array close and an answer-object close.
    if (!opts.length || i < s.length || !arrayClose || !objectClose) return null;
    let base = null;
    try { base = JSON.parse(s.slice(0, m.index).replace(/[,\s]+$/, '') + '}'); } catch (e) { base = null; }
    if (!base || typeof base !== 'object' || Array.isArray(base)) base = {};
    base.options = opts;
    return base;
  }
  RT.repairAnswer = repairAnswer;
  async function askJson(create, prompt, o) {
    o = o || {};
    const tools = o.tools || [], signal = o.signal;
    const model = LS.get('model') || MODEL_DEFAULT;
    const content = (await Promise.all((o.images || []).filter(Boolean).map(blobImage))).concat([{ type: 'text', text: prompt }]);
    const messages = [{ role: 'user', content }];
    for (let turn = 0; turn < 60; turn++) {
      if (signal && signal.aborted) throw fail('cancelled', 'cancelled');
      const params = {
        model, max_tokens: 64000, messages,
        thinking: { type: 'adaptive' },
        output_config: { effort: o.modelTier === 'complex' ? 'high' : 'medium' },
        betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
      };
      if (tools.length) params.tools = tools.map(t => ({ name: t.name, description: t.description, input_schema: t.inputSchema }));
      const msg = await create(params, signal);
      if (msg.stop_reason === 'refusal') throw fail('refused', 'The model declined this ask.');
      messages.push({ role: 'assistant', content: msg.content });
      if (msg.stop_reason === 'pause_turn') continue;
      const uses = (msg.content || []).filter(b => b.type === 'tool_use');
      if (!uses.length) return parseJson((msg.content || []).filter(b => b.type === 'text').map(b => b.text).join('\n'));
      if (msg.stop_reason === 'max_tokens') throw fail('too_long', 'The model ran out of room mid-answer.');
      const results = [];
      for (const u of uses) {
        const t = tools.find(x => x.name === u.name);
        let r, bad = false;
        try { r = t ? await t.execute(u.input || {}) : { error: 'No tool named ' + u.name }; } catch (e) { r = { error: String(e.message || e) }; bad = true; }
        const imgs = r && r.__images ? await Promise.all(r.__images.filter(Boolean).map(blobImage)) : [];
        if (r && r.__images) { r = Object.assign({}, r); delete r.__images; }
        const text = typeof r === 'string' ? r : JSON.stringify(r);
        results.push({ type: 'tool_result', tool_use_id: u.id, content: [{ type: 'text', text }].concat(imgs), is_error: bad || !t || undefined });
      }
      messages.push({ role: 'user', content: results });
    }
    throw fail('too_long', 'The model did not finish.');
  }
  function makeSample(create) {
    return {
      limits: async () => ({ tools: true, images: { maxCount: 8 }, modelTiers: ['default', 'complex'], see: true }),
      json: (prompt, o) => askJson(create, prompt, o),
    };
  }

  // ------------------------------------------------------------------ your own agent (MCP over HTTP)
  // agent/hai-fx-agent.mjs --http <port> serves it; the URL (with its token) is set in Settings, or this
  // server started one from .env and tells the page its address (RT.info.agent).
  function makeMcp(url) {
    let n = 0;
    return {
      async callTool(server, name, args, o) {
        let r;
        try { r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++n, method: 'tools/call', params: { name, arguments: args } }), signal: o && o.signal }); }
        catch (e) { if (o && o.signal && o.signal.aborted) throw fail('cancelled', 'cancelled'); throw fail('server_not_connected', 'Your agent at ' + url + ' did not answer.'); }
        if (!r.ok) throw fail(r.status === 404 ? 'server_not_connected' : 'agent_error', 'Your agent answered ' + r.status);
        const out = await r.json();
        if (out.error) throw fail('agent_error', out.error.message || 'agent error');
        const res = out.result || {};
        let payload = res.structuredContent;
        if (payload === undefined) { try { payload = JSON.parse((res.content || []).map(c => c.text || '').join('')); } catch (e) { payload = { status: 'error', message: 'unreadable answer' }; } }
        return { payload };
      },
    };
  }

  // ------------------------------------------------------------------ downloads, rounds
  const downloads = {
    async save(o) {
      const blob = o.data instanceof Blob ? o.data : new Blob([o.data], { type: o.type || 'application/octet-stream' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = o.filename || 'download';
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      return { ok: true };
    },
  };
  // "Have <agent> build it properly": the server starts a round (a coding-agent CLI) in the repo; it replies by writing a
  // `reply` item and a new version into the data folder, which the page sees live.
  const rounds = {
    async canSend() { return RT.info.rounds ? 'available' : 'no_cli'; },
    agentName() { return RT.info.rounds || ''; },
    async anchorFor() { return null; },
    async send(o) {
      const r = await fetch('api/round', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: o.text, effect: o.effect }) });
      const out = await r.json().catch(() => ({}));
      if (!r.ok) throw fail(out.code || 'agent_unavailable', out.error || 'Could not start a round.');
      return out;
    },
  };

  // ------------------------------------------------------------------ backup / restore (zip, data-folder layout)
  const enc = new TextEncoder();
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = b => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  function zipStore(files) {
    const parts = [], central = []; let off = 0;
    for (const f of files) {
      const name = enc.encode(f.name), d = f.data, crc = crc32(d);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint32(14, crc, true); h.setUint32(18, d.length, true); h.setUint32(22, d.length, true); h.setUint16(26, name.length, true);
      parts.push(new Uint8Array(h.buffer), name, d);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint32(16, crc, true); c.setUint32(20, d.length, true); c.setUint32(24, d.length, true); c.setUint16(28, name.length, true); c.setUint32(42, off, true);
      central.push(new Uint8Array(c.buffer), name);
      off += 30 + name.length + d.length;
    }
    const size = central.reduce((s, x) => s + x.length, 0), e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, off, true);
    return new Blob(parts.concat(central, [new Uint8Array(e.buffer)]), { type: 'application/zip' });
  }
  async function unzip(blob) {
    const b = new Uint8Array(await blob.arrayBuffer()), v = new DataView(b.buffer), out = [];
    let e = b.length - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw fail('bad_zip', 'Not a zip file.');
    let p = v.getUint32(e + 16, true);
    const n = v.getUint16(e + 10, true), dec = new TextDecoder();
    for (let i = 0; i < n; i++) {
      if (v.getUint32(p, true) !== 0x02014b50) break;
      const method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), lo = v.getUint32(p + 42, true);
      const name = dec.decode(b.subarray(p + 46, p + 46 + nl));
      const ds = lo + 30 + v.getUint16(lo + 26, true) + v.getUint16(lo + 28, true);
      let data = b.subarray(ds, ds + csize);
      if (method === 8) data = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
      else if (method !== 0) throw fail('bad_zip', 'Unsupported zip compression in ' + name);
      if (!name.endsWith('/')) out.push({ name, data });
      p += 46 + nl + xl + cl;
    }
    return out;
  }
  const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
  // Every document and asset, in the data-folder layout (also what tools/serve.mjs keeps on disk).
  RT.backup = async function backup() {
    const B = RT.backend, files = [], root = 'hai-fx-data/';
    const put = (p, d) => files.push({ name: root + p + '.json', data: enc.encode(JSON.stringify(d, null, 1)) });
    const effects = await B.list('effects'), assetIds = new Set();
    for (const e of effects) put('effects/' + e.id, e.data);
    const ids = new Set(effects.map(e => e.id));
    for (const id of RT.knownEffects || []) ids.add(id);
    for (const id of ids) for (const it of await B.list('effects/' + id + '/items')) { put('effects/' + id + '/items/' + it.id, it.data); if (it.data && it.data.assetId) assetIds.add(it.data.assetId); }
    for (const g of await B.list('groups')) put('groups/' + g.id, g.data);
    for (const id of assetIds) { const b = await B.getAsset(id); if (b) files.push({ name: root + 'assets/' + id + '.' + (EXT[b.type] || 'bin'), data: new Uint8Array(await b.arrayBuffer()) }); }
    return zipStore(files);
  };
  // Restore merges: documents in the zip replace the ones with the same path, others stay.
  RT.restore = async function restore(blob) {
    const B = RT.backend, files = await unzip(blob);
    let docs = 0, assets = 0;
    const remap = new Map();
    for (const f of files) {
      const m = f.name.replace(/^(?:[^/]+\/)?(?=(?:effects|groups|assets)\/)/, '').match(/^assets\/([0-9a-f]{32})\.(\w+)$/i);
      if (!m) continue;
      const type = Object.keys(EXT).find(k => EXT[k] === m[2].toLowerCase()) || 'application/octet-stream';
      remap.set(m[1], await B.putAsset(new Blob([f.data], { type })));
      assets++;
    }
    const dec = new TextDecoder();
    for (const f of files) {
      const rel = f.name.replace(/^(?:[^/]+\/)?(?=(?:effects|groups)\/)/, '');
      if (!/^(effects|groups)\/.+\.json$/.test(rel)) continue;
      let d; try { d = JSON.parse(dec.decode(f.data)); } catch (e) { continue; }
      if (d && d.assetId && remap.has(d.assetId)) d.assetId = remap.get(d.assetId);
      await B.set(rel.slice(0, -5), d);
      docs++;
    }
    if (RT.db) RT.db.changed('*');
    return { docs, assets };
  };

  // ------------------------------------------------------------------ settings and start
  RT.settings = {
    get: () => ({ apiKey: LS.get('apiKey') || '', model: LS.get('model') || '', agentUrl: LS.get('agentUrl') || '' }),
    set(o) { for (const k of ['apiKey', 'model', 'agentUrl']) if (k in o) LS.set(k, String(o[k] || '').trim()); RT.caps = null; },
  };
  RT.assetUrl = id => (RT.backend ? RT.backend.assetUrl(id) : '');
  RT.ready = (async () => {
    let info = null;
    try {
      const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 2500);
      const r = await fetch('api/hello', { signal: ctl.signal, cache: 'no-store' });
      clearTimeout(t);
      if (r.ok) { const j = await r.json(); if (j && j.app === 'hai-fx') info = j; }
    } catch (e) {}
    let B = info ? serverBackend() : browserBackend();
    try { await B.init(); }
    catch (e) { RT.error = e; B = null; }
    RT.backend = B; RT.tier = B ? B.tier : null;
    Object.assign(RT.info, info || {}, { tier: RT.tier });
    if (B) RT.db = makeDb(B);
    // browser tier: work offline and be installable (which also makes Safari keep the data)
    if (RT.tier === 'browser' && 'serviceWorker' in navigator && location.protocol === 'https:' || RT.tier === 'browser' && 'serviceWorker' in navigator && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
      try { navigator.serviceWorker.register('sw.js').catch(() => {}); } catch (e) {}
    }
    return RT;
  })();
  RT.use = async function use(name) {
    await RT.ready;
    if (!RT.backend) return null;
    const server = RT.tier === 'server', s = RT.settings.get();
    switch (name) {
      case 'db': return RT.db;
      case 'assets': return { upload: async file => ({ id: await RT.backend.putAsset(file) }), delete: id => RT.backend.delAsset(id), url: id => RT.backend.assetUrl(id) };
      case 'downloads': return downloads;
      case 'rounds': return server ? rounds : null;
      case 'sample': return server && RT.info.ask && !s.apiKey ? makeSample(serverCreate) : s.apiKey ? makeSample(browserCreate) : null;
      case 'mcp': return s.agentUrl ? makeMcp(s.agentUrl) : RT.info.agent ? makeMcp(RT.info.agent) : null;
      default: return null;
    }
  };
})();
