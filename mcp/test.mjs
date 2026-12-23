#!/usr/bin/env node
/**
 * Offline tests for the danielsilion MCP server (shared core, remote Streamable HTTP server, local stdio).
 *
 *   node mcp/test.mjs      (or: cd mcp && npm test)
 *
 * No network access: global fetch is replaced with a stub that serves the repo's
 * docs/ files for the profile sources and canned responses for job URLs.
 */
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const LLMS = fs.readFileSync(path.join(ROOT, 'docs/llms.txt'), 'utf8');
const RESUME_JSON = fs.readFileSync(path.join(ROOT, 'docs/resume.json'), 'utf8');
const README = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');

// --- fetch stub -------------------------------------------------------------
const calls = [];
let jobHandler = null;
let profileDown = { pages: false, raw: false };
globalThis.fetch = async (input, init = {}) => {
  const url = typeof input === 'string' ? input : input.url;
  calls.push(url);
  if (url.startsWith('https://siliond.github.io/')) {
    if (profileDown.pages) return new Response('nope', { status: 503 });
    if (url.endsWith('/llms.txt')) return new Response(LLMS, { status: 200, headers: { 'content-type': 'text/plain' } });
    if (url.endsWith('/resume.json')) return new Response(RESUME_JSON, { status: 200, headers: { 'content-type': 'application/json' } });
  }
  if (url.startsWith('https://raw.githubusercontent.com/')) {
    if (profileDown.raw) return new Response('nope', { status: 500 });
    if (url.endsWith('/docs/llms.txt')) return new Response(LLMS, { status: 200 });
    if (url.endsWith('/docs/resume.json')) return new Response(RESUME_JSON, { status: 200 });
    if (url.endsWith('/README.md')) return new Response(README, { status: 200 });
  }
  if (jobHandler) return jobHandler(url, init);
  throw new Error('unexpected fetch in test: ' + url);
};

const core = await import('./core.js');

// --- tiny test runner -------------------------------------------------------
let passed = 0; const failures = [];
async function test(name, fn) {
  try { await fn(); passed++; console.log('PASS  ' + name); }
  catch (e) { failures.push(name); console.log('FAIL  ' + name + '\n      ' + ((e && e.stack) || e).split('\n').slice(0, 4).join('\n      ')); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
const eq = (a, b, msg) => assert(a === b, (msg || 'not equal') + ': expected ' + JSON.stringify(b) + ', got ' + JSON.stringify(a));

const liveLoader = () => core.createProfileLoader({});
async function evaluate(args, loader = liveLoader()) {
  return core.callTool('evaluate_role_fit', args, { loader });
}

const STRONG_JD = [
  'Director of AI Engineering',
  'We are a regulated digital health company building connected mobile apps for FDA-cleared medical devices.',
  'You will lead engineering teams, drive generative AI and LLM adoption inside clinical workflows, own AI governance and HIPAA compliance,',
  'and partner closely with product and UX. Experience with HL7/FHIR interoperability and cloud platforms (AWS or Azure) is preferred.'
].join('\n');
const STRETCH_JD = [
  'Research Scientist, Machine Learning',
  'PhD in machine learning required, with publications at NeurIPS or ICML. You will pre-train foundation models from scratch and design novel model architectures.',
  'Experience with PCB circuit design and FPGA firmware for custom accelerators is a plus.'
].join('\n');

// --- evaluate_role_fit ------------------------------------------------------
await test('evaluate_role_fit: strong regulated-health / connected-mobile AI executive JD', async () => {
  const out = await evaluate({ job_description: STRONG_JD, company: 'Example Health' });
  assert(!out.isError, 'unexpected error: ' + out.text);
  const s = out.structured;
  for (const k of ['role_summary', 'fit_signal', 'strengths', 'honest_gaps', 'interview_questions', 'grounding_note']) assert(k in s, 'missing ' + k);
  eq(s.fit_signal.level, 'strong');
  eq(s.role_summary.title, 'Director of AI Engineering');
  eq(s.role_summary.company, 'Example Health');
  assert(s.role_summary.domain_signals.some((d) => d.startsWith('regulated health')), 'regulated health signal');
  assert(s.role_summary.domain_signals.some((d) => d.startsWith('connected-device')), 'connected mobile signal');
  assert(s.strengths.length >= 3, 'expected several strengths');
  const profileText = LLMS + '\n' + RESUME_JSON;
  for (const st of s.strengths) {
    const ev = st.evidence.replace(/\u2026$/, '');
    assert(profileText.includes(ev.slice(0, 60)), 'strength not quoted from profile: ' + st.evidence);
  }
  assert(s.honest_gaps.some((g) => /not an ML research PhD/.test(g)), 'published AI boundary surfaced');
  assert(s.interview_questions.for_interviewer.length >= 3 && s.interview_questions.from_daniel.length >= 3, 'interview questions');
  assert(s.grounding_note.includes('https://siliond.github.io/DanielSilion/llms.txt'), 'grounding cites live llms.txt');
  assert(/Last updated: \d{4}-\d{2}-\d{2}/.test(s.grounding_note), 'grounding has Last updated date');
  assert(out.text.includes('Structured JSON:'), 'readable summary includes structured JSON');
});

await test('evaluate_role_fit: stretch JD (ML research PhD + hardware EE) surfaces honest gaps', async () => {
  const out = await evaluate({ job_description: STRETCH_JD });
  assert(!out.isError, 'unexpected error: ' + out.text);
  const s = out.structured;
  eq(s.fit_signal.level, 'stretch');
  assert(s.honest_gaps.some((g) => /ML research/.test(g) && /not an ML research PhD/.test(g)), 'ML research gap');
  assert(s.honest_gaps.some((g) => /hardware\/electrical engineering/.test(g)), 'hardware gap');
  assert(s.interview_questions.for_interviewer.some((q) => /ML research depth/.test(q)), 'gap-probing interview question');
});

await test('evaluate_role_fit: SSRF guard rejects loopback, metadata, private, and non-http URLs', async () => {
  const bad = ['http://127.0.0.1/jobs/1', 'http://169.254.169.254/latest/meta-data/', 'http://localhost:8080/', 'http://[::1]/',
    'http://10.0.0.5/', 'http://192.168.1.10/', 'http://172.16.0.1/', 'http://2130706433/', 'http://0x7f000001/', 'http://[::ffff:127.0.0.1]/',
    'http://metadata.google.internal/', 'http://intranet/', 'file:///etc/passwd', 'ftp://example.com/job', 'http://user:pw@example.com/job'];
  for (const u of bad) {
    assert(!core.validatePublicHttpUrl(u).ok, 'should reject ' + u);
    const out = await evaluate({ job_url: u });
    assert(out.isError, 'tool should return error for ' + u);
    assert(/job_description/.test(out.text), 'error should suggest pasting job_description for ' + u);
  }
  for (const u of ['https://jobs.example.com/123', 'http://8.8.8.8/x']) assert(core.validatePublicHttpUrl(u).ok, 'should allow ' + u);
});

await test('evaluate_role_fit: job_url fetch strips HTML; blocked sites and redirect-to-private fail gracefully', async () => {
  const html = '<html><head><title>VP Engineering</title><style>p{}</style><script>evil()<\/script></head><body><h1>VP Engineering, Connected Health</h1>' +
    '<p>Lead mobile &amp; cloud engineering for FDA-regulated medical device companion apps.</p><ul><li>Drive generative AI adoption</li><li>HIPAA &amp; ISO 13485 quality systems</li></ul>' +
    '<p>' + 'Own the engineering roadmap and delivery. '.repeat(6) + '</p></body></html>';
  jobHandler = async (url) => {
    if (url === 'https://jobs.example.com/ok') return new Response(html, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
    if (url === 'https://jobs.example.com/blocked') return new Response('forbidden', { status: 403 });
    if (url === 'https://jobs.example.com/redir') return new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/' } });
    throw new Error('network down');
  };
  try {
    const ok = await evaluate({ job_url: 'https://jobs.example.com/ok' });
    assert(!ok.isError, 'expected success: ' + ok.text);
    assert(ok.structured.role_summary.source.startsWith('job_url'), 'source is job_url');
    eq(ok.structured.fit_signal.level, 'strong');
    const t = core.htmlToText(html);
    assert(!/evil\(\)|<p>/.test(t) && t.includes('mobile & cloud'), 'html stripped and entities decoded: ' + t);

    for (const u of ['https://jobs.example.com/blocked', 'https://jobs.example.com/redir', 'https://jobs.example.com/down']) {
      const out = await evaluate({ job_url: u });
      assert(out.isError && /job_description/.test(out.text), 'graceful error for ' + u + ': ' + out.text);
    }
    const fallback = await evaluate({ job_url: 'https://jobs.example.com/blocked', job_description: STRONG_JD });
    assert(!fallback.isError && fallback.structured.notes && fallback.structured.notes.length, 'falls back to job_description with a note');
  } finally { jobHandler = null; }
});

await test('evaluate_role_fit: missing / too-short input validation', async () => {
  for (const args of [{}, { role_title: 'Director' }, { job_description: '   ' }, { job_url: '' }]) {
    const out = await evaluate(args);
    assert(out.isError && /Provide job_description/.test(out.text), 'missing input rejected: ' + JSON.stringify(args));
  }
  const short = await evaluate({ job_description: 'Engineer' });
  assert(short.isError && /too short/.test(short.text), 'too-short description rejected');
});

// --- profile loader ---------------------------------------------------------
await test('profile loader: Pages first, raw.githubusercontent fallback, TTL cache', async () => {
  let t = 0;
  const loader = core.createProfileLoader({ now: () => t, ttlMs: 600_000 });
  calls.length = 0;
  let p = await loader.load();
  eq(p.sources.llms, 'https://siliond.github.io/DanielSilion/llms.txt');
  assert(p.lastUpdated && p.resumeJson.basics, 'profile parsed');
  const n = calls.length;
  await loader.load();
  eq(calls.length, n, 'second load served from cache');
  t = 600_001;
  await loader.load();
  assert(calls.length > n, 'cache expired after TTL');

  profileDown = { pages: true, raw: false };
  try {
    loader.clear();
    p = await loader.load();
    eq(p.sources.llms, 'https://raw.githubusercontent.com/siliond/DanielSilion/main/docs/llms.txt');
    eq(p.sources.resumeJson, 'https://raw.githubusercontent.com/siliond/DanielSilion/main/docs/resume.json');
  } finally { profileDown = { pages: false, raw: false }; }
});

// --- Remote Streamable HTTP server (mcp/http-server.js, Cloud Run target) ------
const { createMcpHttpServer, MAX_BODY_BYTES } = await import('./http-server.js');
const httpServer = createMcpHttpServer();
await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
const BASE = 'http://127.0.0.1:' + httpServer.address().port;

// Uses node:http directly because global fetch is stubbed for outbound profile/job requests.
function request(method, pathname, { body, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? null : (typeof body === 'string' ? body : JSON.stringify(body));
    const req = http.request(BASE + pathname, {
      method,
      headers: { ...(data !== null ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } : {}), accept: 'application/json, text/event-stream', ...headers }
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    if (data !== null) req.write(data);
    req.end();
  });
}
async function rpc(body, headers = {}) {
  const res = await request('POST', '/mcp', { body, headers });
  return { res, body: res.text ? JSON.parse(res.text) : null };
}

await test('http: GET / discovery and GET /health', async () => {
  let res = await request('GET', '/');
  eq(res.status, 200);
  eq(res.headers['access-control-allow-origin'], '*');
  let b = JSON.parse(res.text);
  eq(b.endpoint, BASE + '/mcp');
  assert(b.tools.some((t) => t.name === 'evaluate_role_fit'), 'discovery lists evaluate_role_fit');
  res = await request('GET', '/', { headers: { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'mcp.example.com' } });
  eq(JSON.parse(res.text).endpoint, 'https://mcp.example.com/mcp', 'discovery honors forwarded host/proto');
  res = await request('GET', '/health');
  eq(res.status, 200);
  b = JSON.parse(res.text);
  eq(b.status, 'ok');
  assert(b.profile.last_updated && b.profile.llms_source, 'health reports profile source and Last updated');
  res = await request('GET', '/nope');
  eq(res.status, 404);
});

await test('http: OPTIONS /mcp CORS preflight, GET /mcp 405, DELETE /mcp 204', async () => {
  let res = await request('OPTIONS', '/mcp', { headers: { origin: 'https://example.com', 'access-control-request-method': 'POST' } });
  eq(res.status, 204);
  assert(/POST/.test(res.headers['access-control-allow-methods']), 'CORS allows POST');
  assert(/mcp-protocol-version/i.test(res.headers['access-control-allow-headers']), 'CORS allows MCP-Protocol-Version');
  res = await request('GET', '/mcp');
  eq(res.status, 405);
  assert(/POST/.test(res.headers.allow || ''), 'Allow header');
  res = await request('DELETE', '/mcp');
  eq(res.status, 204);
});

await test('http: initialize, notification (202), ping', async () => {
  let { res, body } = await rpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
  eq(res.status, 200);
  eq(res.headers['mcp-protocol-version'], '2025-03-26');
  eq(body.result.protocolVersion, '2025-03-26');
  eq(body.result.serverInfo.name, 'danielsilion');
  assert(body.result.capabilities.tools && body.result.capabilities.resources, 'capabilities');
  ({ res, body } = await rpc({ jsonrpc: '2.0', method: 'notifications/initialized' }));
  eq(res.status, 202);
  eq(body, null);
  ({ body } = await rpc({ jsonrpc: '2.0', id: 2, method: 'ping' }));
  assert(body.result && !body.error, 'ping');
});

await test('http: tools/list exposes existing tools + evaluate_role_fit', async () => {
  const { body } = await rpc({ jsonrpc: '2.0', id: 3, method: 'tools/list' });
  const names = body.result.tools.map((t) => t.name);
  for (const n of ['about', 'get_resume', 'get_resume_json', 'search_experience', 'get_contact', 'evaluate_role_fit']) assert(names.includes(n), 'missing tool ' + n);
});

await test('http: tools/call for existing tools and evaluate_role_fit', async () => {
  let { body } = await rpc({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'about', arguments: {} } });
  assert(/Daniel Silion/.test(body.result.content[0].text) && body.result.isError === false, 'about');
  ({ body } = await rpc({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'get_resume', arguments: {} } }));
  assert(body.result.content[0].text.includes('Daniel Silion'), 'get_resume');
  ({ body } = await rpc({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'get_resume_json', arguments: {} } }));
  assert(JSON.parse(body.result.content[0].text).basics.name === 'Daniel Silion', 'get_resume_json');
  ({ body } = await rpc({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'search_experience', arguments: { query: 'FHIR' } } }));
  assert(/FHIR/.test(body.result.content[0].text), 'search_experience');
  ({ body } = await rpc({ jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'get_contact', arguments: {} } }));
  assert(/theDanielSilion@gmail\.com/.test(body.result.content[0].text), 'get_contact');
  ({ body } = await rpc({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'evaluate_role_fit', arguments: { job_description: STRONG_JD, role_title: 'Director of AI Engineering' } } }));
  eq(body.result.isError, false);
  eq(body.result.structuredContent.fit_signal.level, 'strong');
  ({ body } = await rpc({ jsonrpc: '2.0', id: 10, method: 'tools/call', params: { name: 'evaluate_role_fit', arguments: { job_description: STRETCH_JD } } }));
  eq(body.result.structuredContent.fit_signal.level, 'stretch');
  ({ body } = await rpc({ jsonrpc: '2.0', id: 20, method: 'tools/call', params: { name: 'evaluate_role_fit', arguments: { job_url: 'http://127.0.0.1/' } } }));
  eq(body.result.isError, true);
});

await test('http: resources/list and resources/read', async () => {
  let { body } = await rpc({ jsonrpc: '2.0', id: 11, method: 'resources/list' });
  eq(body.result.resources.length, 3);
  ({ body } = await rpc({ jsonrpc: '2.0', id: 12, method: 'resources/read', params: { uri: 'danielsilion://llms.txt' } }));
  assert(body.result.contents[0].text.includes('Positioning & Honest Boundaries'), 'read llms.txt');
  ({ body } = await rpc({ jsonrpc: '2.0', id: 13, method: 'resources/read', params: { uri: 'danielsilion://missing' } }));
  eq(body.error.code, -32002);
});

await test('http: invalid JSON-RPC handling and batch requests', async () => {
  let { res, body } = await rpc('{not json');
  eq(res.status, 400); eq(body.error.code, -32700);
  ({ body } = await rpc({ id: 14, method: 'ping' }));
  eq(body.error.code, -32600);
  ({ body } = await rpc({ jsonrpc: '2.0', id: 15, method: 'does/not/exist' }));
  eq(body.error.code, -32601);
  ({ body } = await rpc({ jsonrpc: '2.0', id: 16, method: 'tools/call', params: { name: 'no_such_tool' } }));
  eq(body.error.code, -32602);
  ({ res } = await rpc({ jsonrpc: '2.0', id: 17, method: 'ping' }, { 'mcp-protocol-version': '1999-01-01' }));
  eq(res.status, 400);
  ({ res } = await rpc({ jsonrpc: '2.0', id: 21, method: 'ping' }, { 'content-type': 'text/plain' }));
  eq(res.status, 415);
  ({ body } = await rpc([{ jsonrpc: '2.0', id: 18, method: 'ping' }, { jsonrpc: '2.0', method: 'notifications/initialized' }, { jsonrpc: '2.0', id: 19, method: 'tools/list' }]));
  assert(Array.isArray(body) && body.length === 2, 'batch returns only responses');
});

await test('http: request body-size guard (256 KB)', async () => {
  eq(MAX_BODY_BYTES, 256 * 1024);
  const big = JSON.stringify({ jsonrpc: '2.0', id: 22, method: 'tools/call', params: { name: 'evaluate_role_fit', arguments: { job_description: 'x'.repeat(MAX_BODY_BYTES + 1024) } } });
  const res = await request('POST', '/mcp', { body: big });
  eq(res.status, 413);
  eq(JSON.parse(res.text).error.code, -32600);
  const ok = await rpc({ jsonrpc: '2.0', id: 23, method: 'ping' });
  eq(ok.res.status, 200, 'server still healthy after oversized request');
});

await new Promise((resolve) => httpServer.close(resolve));

// --- local stdio ------------------------------------------------------------
function stdioSession(messages, { cwd = ROOT } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(ROOT, 'mcp/server.js')], { cwd, stdio: ['pipe', 'pipe', 'pipe'] });
    const out = []; let buf = ''; let stderr = '';
    const expected = messages.filter((m) => m.id !== undefined).length;
    const timer = setTimeout(() => { child.kill(); reject(new Error('stdio timeout; stderr: ' + stderr)); }, 10000);
    child.stdout.on('data', (c) => {
      buf += c; let i;
      while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (l) out.push(JSON.parse(l)); }
      if (out.length >= expected) { clearTimeout(timer); child.kill(); resolve({ out, stderr }); }
    });
    child.stderr.on('data', (c) => { stderr += c; });
    child.on('error', reject);
    for (const m of messages) child.stdin.write(JSON.stringify(m) + '\n');
  });
}

await test('stdio: initialize, tools/list, resources/list, existing tools, evaluate_role_fit (offline, runs from any cwd)', async () => {
  const { out } = await stdioSession([
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 't', version: '1' } } },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    { jsonrpc: '2.0', id: 3, method: 'resources/list' },
    { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'about' } },
    { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'search_experience', arguments: { query: 'FHIR' } } },
    { jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'evaluate_role_fit', arguments: { job_description: STRETCH_JD } } },
    { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'evaluate_role_fit', arguments: {} } },
    { jsonrpc: '2.0', id: 8, method: 'nope' }
  ], { cwd: '/tmp' });
  const byId = new Map(out.map((m) => [m.id, m]));
  eq(byId.get(1).result.serverInfo.name, 'danielsilion');
  const names = byId.get(2).result.tools.map((t) => t.name);
  for (const n of ['about', 'get_resume', 'get_resume_json', 'search_experience', 'get_contact', 'evaluate_role_fit']) assert(names.includes(n), 'stdio missing tool ' + n);
  eq(byId.get(3).result.resources.length, 3);
  assert(/Daniel Silion/.test(byId.get(4).result.content[0].text), 'stdio about');
  assert(/FHIR/.test(byId.get(5).result.content[0].text), 'stdio search');
  eq(byId.get(6).result.structuredContent.fit_signal.level, 'stretch');
  assert(/local repo copy/.test(byId.get(6).result.structuredContent.grounding_note), 'stdio grounding names local copy');
  eq(byId.get(7).result.isError, true);
  eq(byId.get(8).error.code, -32601);
});

console.log('\n' + passed + '/' + (passed + failures.length) + ' tests passed');
process.exit(failures.length ? 1 : 0);
