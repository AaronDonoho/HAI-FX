#!/usr/bin/env node
// HAI-FX agent adapter: an MCP server with one tool, fx_agent, that lets the HAI-FX Studio's Ask box be
// answered by your own harness and model (protocol: agent/PROTOCOL.md). No dependencies; Node 18+.
//
//   HTTP  (the Studio, Settings → Your own agent):   node agent/hai-fx-agent.mjs --http 8787   → http://127.0.0.1:8787/mcp[/<token>]
//   stdio (any MCP client):                          node agent/hai-fx-agent.mjs
//
// Backend, from the environment:
//   HAI_FX_BASE_URL + HAI_FX_MODEL [+ HAI_FX_API_KEY]   an OpenAI-compatible chat API (…/v1)
//   HAI_FX_HARNESS_URL                                   forward each protocol step to your harness (POST JSON)
//   HAI_FX_HARNESS_CMD                                   run a command per step (input JSON on stdin, output on stdout)
//   HAI_FX_NAME     name shown in the Studio (default: the model)
//   HAI_FX_TOKEN    HTTP only: required as the last path segment (/mcp/<token>)
import http from 'node:http';
import { spawn } from 'node:child_process';

const env = process.env;
const CFG = {
  baseUrl: (env.HAI_FX_BASE_URL || '').replace(/\/+$/, ''), model: env.HAI_FX_MODEL || '', key: env.HAI_FX_API_KEY || '',
  harnessUrl: env.HAI_FX_HARNESS_URL || '', harnessCmd: env.HAI_FX_HARNESS_CMD || '', token: env.HAI_FX_TOKEN || '',
  maxTokens: +env.HAI_FX_MAX_TOKENS || 16000, wait: +env.HAI_FX_STEP_WAIT_MS || 20000,
  // Optional reasoning-effort control, passed to the API as reasoning_effort. A reasoning model that thinks
  // for 50k tokens takes minutes and sometimes runs out of room; "low" answers the same asks in seconds.
  // Empty = leave the server's default alone.
  effort: env.HAI_FX_REASONING_EFFORT || '',
};
CFG.name = env.HAI_FX_NAME || CFG.model || 'my agent';
const log = (...a) => process.stderr.write('[hai-fx-agent] ' + a.join(' ') + '\n');

// ---------------------------------------------------------------- forwarding to your own harness
async function forward(input) {
  if (CFG.harnessUrl) {
    const r = await fetch(CFG.harnessUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) });
    if (!r.ok) return { status: 'error', message: `harness answered ${r.status}` };
    return r.json();
  }
  return new Promise(res => {
    const p = spawn(CFG.harnessCmd, { shell: true, stdio: ['pipe', 'pipe', 'inherit'] });
    let out = '';
    p.stdout.on('data', d => { out += d; });
    p.on('close', code => { try { res(JSON.parse(out)); } catch (e) { res({ status: 'error', message: `harness command exited ${code} without JSON` }); } });
    p.stdin.end(JSON.stringify(input));
  });
}

// ---------------------------------------------------------------- OpenAI-compatible chat API
const jobs = new Map(); // job id -> { messages, tools, pending, ctl, t }
const dataUrl = i => `data:${i.mediaType || 'image/png'};base64,${i.data}`;
// One turn, streamed. A reasoning model can think for minutes before it writes anything, and a
// non-streaming request that sends no bytes gets killed by the gateway in front of the API (524 after
// ~126 s here). Streaming sends the first byte in a second and keeps the connection alive; the reply is
// reassembled into the same message shape a non-streaming call returns.
async function streamTurn(job, body) {
  const r = await fetch(CFG.baseUrl + '/chat/completions', {
    method: 'POST', signal: job.ctl.signal,
    headers: Object.assign({ 'content-type': 'application/json', accept: 'text/event-stream' }, CFG.key ? { authorization: 'Bearer ' + CFG.key } : {}),
    body: JSON.stringify(Object.assign({}, body, { stream: true })),
  });
  if (!r.ok) return { error: `model API answered ${r.status}: ${(await r.text()).slice(0, 300)}` };
  const type = r.headers.get('content-type') || '';
  // A server that ignores stream:true answers with the whole message: read it as one.
  if (!/event-stream/i.test(type)) {
    const j = await r.json().catch(() => null);
    const c = ((j && j.choices) || [])[0];
    return c && c.message ? { message: c.message, finish: c.finish_reason, reasoning: c.message.reasoning_content || '' } : { error: 'model API returned no message' };
  }
  const acc = { content: '', reasoning: '', calls: [], finish: null };
  const rd = r.body.getReader(), dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await rd.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line.startsWith('data:')) continue;
      const d = line.slice(5).trim();
      if (!d || d === '[DONE]') continue;
      let j;
      try { j = JSON.parse(d); }
      catch (e) { return { error: 'model API sent malformed stream JSON: ' + d.slice(0, 300) }; }
      if (j.error) return { error: 'model API stream error: ' + String(j.error.message || JSON.stringify(j.error)).slice(0, 300) };
      const c = (j.choices || [])[0] || {}, dl = c.delta || {};
      if (typeof dl.content === 'string') acc.content += dl.content;
      if (typeof dl.reasoning_content === 'string') acc.reasoning += dl.reasoning_content;
      for (const tc of dl.tool_calls || []) {
        const k = tc.index === undefined ? acc.calls.length : tc.index;
        const cur = acc.calls[k] || (acc.calls[k] = { id: '', name: '', arguments: '' });
        if (tc.id) cur.id = tc.id;
        if (tc.function && tc.function.name) cur.name += tc.function.name;
        if (tc.function && typeof tc.function.arguments === 'string') cur.arguments += tc.function.arguments;
      }
      if (c.finish_reason) acc.finish = c.finish_reason;
    }
  }
  buf += dec.decode();
  if (!acc.finish) {
    const detail = buf.trim() ? '; final incomplete data: ' + buf.trim().slice(0, 300) : '';
    return { error: 'model API stream ended before a finish_reason' + detail };
  }
  const message = { role: 'assistant', content: acc.content };
  if (acc.reasoning) message.reasoning_content = acc.reasoning;
  const calls = acc.calls.filter(Boolean);
  if (calls.length) message.tool_calls = calls.map(c => ({ id: c.id, type: 'function', function: { name: c.name, arguments: c.arguments } }));
  return { message, finish: acc.finish, reasoning: acc.reasoning };
}
async function chatTurn(job) {
  const mkBody = max => {
    const b = { model: CFG.model, messages: job.messages, max_tokens: max };
    if (CFG.effort) b.reasoning_effort = CFG.effort;
    if (job.tools.length) b.tools = job.tools.map(t => ({ type: 'function', function: { name: t.name, description: t.description || '', parameters: t.inputSchema || { type: 'object', properties: {} } } }));
    return b;
  };
  let res = await streamTurn(job, mkBody(CFG.maxTokens));
  // A reasoning model can spend the whole budget thinking (46k chars of reasoning is normal here) and then
  // be cut off mid-answer. One retry with twice the room, before anything joins the conversation.
  if (!res.error && res.finish === 'length') {
    const roomier = Math.min(CFG.maxTokens * 2, +env.HAI_FX_MAX_TOKENS_CEILING || 64000);
    if (roomier > CFG.maxTokens) {
      log(`turn ran out of room at max_tokens=${CFG.maxTokens}; retrying once with ${roomier}`);
      res = await streamTurn(job, mkBody(roomier));
    }
  }
  if (res.error) return { status: 'error', message: res.error };
  const msg = res.message;
  const content = typeof msg.content === 'string' ? msg.content : (msg.content || []).map(c => c.text || '').join('');
  const reasoning = typeof res.reasoning === 'string' ? res.reasoning : '';
  // One line per turn: a reasoning model can spend the whole budget thinking and answer with empty content,
  // and that must not reach the page as `done` (the page would call it unreadable JSON).
  log(`turn finish_reason=${res.finish} content=${content.length} chars reasoning=${reasoning.length} chars`);
  // The built-in client fails the ask on stop_reason max_tokens (studio/runtime.js askJson); match it.
  if (res.finish === 'length') return { status: 'error', message: `The model ran out of room mid-answer after a retry with more room (raise HAI_FX_MAX_TOKENS): content ${content.length} chars, reasoning ${reasoning.length} chars.` };
  // Only a turn that finished goes into the history: a cut-off one would leave broken tool calls behind.
  job.messages.push(msg);
  const calls = [];
  for (const tc of msg.tool_calls || []) {
    const fn = tc.function || {};
    let input;
    try { input = JSON.parse(fn.arguments || '{}'); }
    catch (e) { return { status: 'error', message: `The model's ${fn.name} call had arguments that are not JSON (cut off by the token budget?): ${String(fn.arguments || '').slice(0, 160)}` }; }
    calls.push({ id: tc.id, name: fn.name, input });
  }
  if (calls.length) return { status: 'tools', calls };
  return { status: 'done', answer: content };
}
function begin(job) {
  job.pending = chatTurn(job).catch(e => ({ status: 'error', message: e.name === 'AbortError' ? 'cancelled' : String(e.message || e) }));
  job.pending.then(out => { job.done = out; });
}
async function settle(job) {
  const out = await Promise.race([job.pending, new Promise(r => setTimeout(() => r({ status: 'pending' }), CFG.wait))]);
  if (out.status !== 'pending') job.pending = null;
  return out;
}
async function step(input) {
  if (CFG.harnessUrl || CFG.harnessCmd) return forward(input);
  if (!CFG.baseUrl || !CFG.model) return { status: 'error', message: 'Set HAI_FX_BASE_URL and HAI_FX_MODEL (or HAI_FX_HARNESS_URL / HAI_FX_HARNESS_CMD) for the hai-fx-agent server.' };
  const id = String(input.job || '');
  for (const [k, j] of jobs) if (Date.now() - j.t > 3600e3) { j.ctl.abort(); jobs.delete(k); } // forget abandoned jobs
  if (input.op === 'cancel') { const j = jobs.get(id); if (j) { j.ctl.abort(); jobs.delete(id); } return { status: 'done', answer: null }; }
  if (input.op === 'start') {
    const content = [{ type: 'text', text: String(input.prompt || '') }].concat((input.images || []).map(i => ({ type: 'image_url', image_url: { url: dataUrl(i) } })));
    const job = { messages: [{ role: 'user', content }], tools: input.tools || [], ctl: new AbortController(), t: Date.now() };
    jobs.set(id, job); begin(job);
    return settle(job);
  }
  const job = jobs.get(id);
  if (!job) return { status: 'error', message: 'unknown job ' + id };
  job.t = Date.now();
  if (input.op === 'poll') return job.pending ? settle(job) : job.done || { status: 'error', message: 'nothing pending' };
  if (input.op === 'continue') {
    const imgs = [];
    for (const r of input.results || []) {
      job.messages.push({ role: 'tool', tool_call_id: r.id, content: String(r.output ?? '') });
      for (const i of r.images || []) imgs.push(i);
    }
    // tool messages carry text only in this API: images from a tool follow as a user message
    if (imgs.length) job.messages.push({ role: 'user', content: [{ type: 'text', text: 'Images returned by your tool calls, in order:' }].concat(imgs.map(i => ({ type: 'image_url', image_url: { url: dataUrl(i) } }))) });
    begin(job);
    return settle(job);
  }
  return { status: 'error', message: 'unknown op ' + input.op };
}

// ---------------------------------------------------------------- MCP (JSON-RPC 2.0)
const TOOL = {
  name: 'fx_agent',
  description: 'One step of the HAI-FX agent protocol (agent/PROTOCOL.md): the HAI-FX Studio drives an ask through start, continue (tool results), poll and cancel.',
  inputSchema: {
    type: 'object', required: ['op', 'job'],
    properties: {
      op: { type: 'string', enum: ['start', 'continue', 'poll', 'cancel'] }, job: { type: 'string' }, kind: { type: 'string' }, effect: { type: 'string' },
      prompt: { type: 'string' }, answer: { type: 'string' }, images: { type: 'array' }, tools: { type: 'array' }, results: { type: 'array' }, state: {},
    },
  },
};
async function rpc(msg) {
  const { id, method, params } = msg;
  if (id === undefined || id === null) return null; // notifications
  const ok = result => ({ jsonrpc: '2.0', id, result });
  if (method === 'initialize') return ok({ protocolVersion: (params && params.protocolVersion) || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'hai-fx-agent', version: '1.0.0' } });
  if (method === 'ping') return ok({});
  if (method === 'tools/list') return ok({ tools: [TOOL] });
  if (method === 'tools/call') {
    if (!params || params.name !== 'fx_agent') return { jsonrpc: '2.0', id, error: { code: -32602, message: 'unknown tool' } };
    let out;
    try { out = await step(params.arguments || {}); } catch (e) { out = { status: 'error', message: String(e.message || e) }; }
    out = Object.assign({ agent: { name: CFG.name } }, out);
    return ok({ content: [{ type: 'text', text: JSON.stringify(out) }], structuredContent: out });
  }
  return { jsonrpc: '2.0', id, error: { code: -32601, message: 'method not found: ' + method } };
}

const port = process.argv.includes('--http') ? +process.argv[process.argv.indexOf('--http') + 1] || 8787 : 0;
if (port) {
  http.createServer(async (req, res) => {
    const path = req.url.split('?')[0].replace(/\/+$/, '');
    if (path !== (CFG.token ? '/mcp/' + CFG.token : '/mcp')) { res.writeHead(404).end(); return; }
    // the Studio calls this from the browser (local or hosted); the token in the path is the guard
    if (req.headers.origin) res.setHeader('access-control-allow-origin', req.headers.origin), res.setHeader('vary', 'origin');
    if (req.method === 'OPTIONS') { res.writeHead(204, { 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'content-type, accept, mcp-session-id, mcp-protocol-version', 'access-control-max-age': '600' }).end(); return; }
    if (req.method !== 'POST') { res.writeHead(405, { allow: 'POST' }).end(); return; }
    let body = '';
    for await (const c of req) body += c;
    let msg;
    try { msg = JSON.parse(body); } catch (e) { res.writeHead(400).end(); return; }
    const out = Array.isArray(msg) ? (await Promise.all(msg.map(rpc))).filter(Boolean) : await rpc(msg);
    if (!out || (Array.isArray(out) && !out.length)) { res.writeHead(202).end(); return; }
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(out));
  }).on('error', e => { log(e.code === 'EADDRINUSE' ? `port ${port} is in use: stop the other copy of this adapter, or start it with --http <another port>` : e.message); process.exit(1); })
    .listen(port, '127.0.0.1', () => log(`listening on http://127.0.0.1:${port}/mcp${CFG.token ? '/<token>' : ''}`));
} else {
  let buf = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', d => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); } catch (e) { continue; }
      rpc(msg).then(out => { if (out) process.stdout.write(JSON.stringify(out) + '\n'); });
    }
  });
  log('ready on stdio');
}
