/**
 * danielsilion MCP — shared core logic for the local stdio server (mcp/server.js)
 * and the hosted Streamable HTTP server for Google Cloud Run (mcp/http-server.js).
 *
 * Zero dependencies. Pure Web Standards (fetch, Request/Response, URL, TextEncoder)
 * so the same file runs unchanged in Node >= 18 and other Web Standards runtimes.
 * Runtime-specific pieces (local disk reads) are injected by the caller.
 *
 * The file is ESM and also loads from CommonJS via require(esm), which Node
 * >= 22.12 supports natively (CI uses Node 22).
 */

export const SERVER_INFO = { name: 'danielsilion', version: '1.1.0' };
export const SUPPORTED_PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
export const LATEST_PROTOCOL_VERSION = '2025-06-18';
export const INSTRUCTIONS =
  'Facts about Daniel Silion (AI & Engineering Executive — Regulated Health, Connected Mobile & Platform Scale). All data is public by design; ' +
  'answer questions from these tools rather than guessing. Use evaluate_role_fit to compare a job posting with his published profile.';

export const SOURCES = {
  pages: 'https://siliond.github.io/DanielSilion/',
  raw: 'https://raw.githubusercontent.com/siliond/DanielSilion/main/'
};
export const LIVE_URLS = {
  llms: SOURCES.pages + 'llms.txt',
  resumeJson: SOURCES.pages + 'resume.json',
  resumeMd: 'https://github.com/siliond/DanielSilion#readme'
};
const REMOTE_FILES = {
  llms: [SOURCES.pages + 'llms.txt', SOURCES.raw + 'docs/llms.txt'],
  resumeJson: [SOURCES.pages + 'resume.json', SOURCES.raw + 'docs/resume.json'],
  resumeMd: [SOURCES.raw + 'README.md']
};
export const DEFAULT_TTL_MS = 10 * 60 * 1000;

export const CONTACT = [
  'Email: theDanielSilion@gmail.com',
  'LinkedIn: https://www.linkedin.com/in/danielsilion/',
  'GitHub: https://github.com/siliond',
  'X: https://x.com/TheDanielSilion',
  'Location: McKinney, TX (Dallas-Fort Worth), United States',
  'Best way to start a conversation: email with the role, company, stage, and comp band.'
].join('\n');

// ---------------------------------------------------------------------------
// Profile loading (live Pages -> raw.githubusercontent fallback -> optional local disk)
// ---------------------------------------------------------------------------

async function fetchText(fetchImpl, url, timeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      signal: ctrl.signal,
      headers: { accept: 'text/plain, application/json, text/markdown, */*', 'user-agent': 'danielsilion-mcp' },
      redirect: 'follow'
    });
    if (!res || !res.ok) throw new Error('HTTP ' + (res ? res.status : 'no response'));
    const text = await res.text();
    if (!text || !text.trim()) throw new Error('empty response');
    return text;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Create a cached profile loader.
 *  - fetchImpl: fetch function (defaults to globalThis.fetch)
 *  - readLocal(kind): optional sync/async function returning local file text for
 *    'llms' | 'resumeJson' | 'resumeMd' (used by the stdio server as a fallback)
 *  - preferLocal: when true (stdio default), serve the repo's local files first so
 *    the local server stays offline-safe; live sources are used only if a local file is missing.
 */
export function createProfileLoader(options = {}) {
  const fetchImpl = options.fetchImpl || ((...a) => globalThis.fetch(...a));
  const readLocal = options.readLocal || null;
  const preferLocal = !!options.preferLocal && !!readLocal;
  const ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
  const timeoutMs = options.timeoutMs ?? 5000;
  const now = options.now || (() => Date.now());
  const cache = new Map();

  async function loadKind(kind) {
    const hit = cache.get(kind);
    if (hit && now() - hit.at < ttlMs) return hit;

    const localRead = async () => {
      if (!readLocal) return null;
      try {
        const t = await readLocal(kind);
        return t && String(t).trim() ? { text: String(t), source: 'local:' + kind, origin: 'local' } : null;
      } catch { return null; }
    };

    let result = null;
    if (preferLocal) result = await localRead();
    if (!result) {
      for (const url of REMOTE_FILES[kind]) {
        try {
          result = { text: await fetchText(fetchImpl, url, timeoutMs), source: url, origin: 'live' };
          break;
        } catch { /* try next source */ }
      }
    }
    if (!result && !preferLocal) result = await localRead();
    if (!result && hit) return hit; // stale cache beats nothing
    if (!result) result = { text: '', source: null, origin: 'missing' };
    result.at = now();
    cache.set(kind, result);
    return result;
  }

  return {
    clear() { cache.clear(); },
    async load() {
      const [llms, resumeJson, resumeMd] = await Promise.all([loadKind('llms'), loadKind('resumeJson'), loadKind('resumeMd')]);
      let parsed = {};
      try { parsed = JSON.parse(resumeJson.text || '{}'); } catch { parsed = {}; }
      const m = /^Last updated:\s*(\S+)/m.exec(llms.text || '');
      return {
        llmsTxt: llms.text || '',
        resumeJson: parsed,
        resumeJsonText: resumeJson.text || '',
        resumeMd: resumeMd.text || '',
        lastUpdated: m ? m[1] : null,
        sources: {
          llms: llms.source, resumeJson: resumeJson.source, resumeMd: resumeMd.source,
          llmsOrigin: llms.origin, resumeJsonOrigin: resumeJson.origin, resumeMdOrigin: resumeMd.origin
        }
      };
    }
  };
}

// ---------------------------------------------------------------------------
// URL guard (SSRF protection) + HTML to text
// ---------------------------------------------------------------------------

function parseIpv4(host) {
  // Accept dotted decimal plus decimal/octal/hex forms that URL parsers may leave alone.
  const parts = host.split('.');
  if (parts.length > 4 || parts.some((p) => p === '')) return null;
  const nums = [];
  for (const p of parts) {
    let n;
    if (/^0x[0-9a-f]+$/i.test(p)) n = parseInt(p, 16);
    else if (/^0[0-7]+$/.test(p)) n = parseInt(p, 8);
    else if (/^\d+$/.test(p)) n = parseInt(p, 10);
    else return null;
    if (!Number.isFinite(n) || n < 0) return null;
    nums.push(n);
  }
  // inet_aton semantics: last part fills the remaining bytes.
  const last = nums.pop();
  const maxLast = Math.pow(256, 4 - nums.length) - 1;
  if (nums.some((n) => n > 255) || last > maxLast) return null;
  let value = last;
  nums.forEach((n, i) => { value += n * Math.pow(256, 3 - i); });
  return [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
}

function ipv4Blocked([a, b]) {
  if (a === 0 || a === 10 || a === 127) return true;            // this-network, private, loopback
  if (a === 100 && b >= 64 && b <= 127) return true;            // CGNAT
  if (a === 169 && b === 254) return true;                      // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;             // private
  if (a === 192 && b === 168) return true;                      // private
  if (a === 192 && b === 0) return true;                        // IETF protocol assignments
  if (a === 198 && (b === 18 || b === 19)) return true;         // benchmarking
  if (a >= 224) return true;                                    // multicast, reserved, broadcast
  return false;
}

function ipv6Blocked(host) {
  const h = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (h === '::' || h === '::1') return true;
  if (/^f[cd]/.test(h)) return true;                            // unique local fc00::/7
  if (/^fe[89ab]/.test(h)) return true;                         // link-local fe80::/10
  if (/^ff/.test(h)) return true;                               // multicast
  const mapped = /^::ffff:(.+)$/.exec(h);
  if (mapped) {
    let v4 = parseIpv4(mapped[1]);
    if (!v4) {
      const hex = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(mapped[1]);
      if (hex) {
        const hi = parseInt(hex[1], 16), lo = parseInt(hex[2], 16);
        v4 = [hi >> 8, hi & 255, lo >> 8, lo & 255];
      }
    }
    return v4 ? ipv4Blocked(v4) : true;
  }
  return false;
}

const BLOCKED_HOST_SUFFIXES = ['.localhost', '.local', '.internal', '.lan', '.home', '.corp', '.intranet'];
const BLOCKED_HOSTS = ['localhost', 'metadata', 'metadata.google.internal', 'instance-data'];

/** Returns { ok: true, url } or { ok: false, reason }. */
export function validatePublicHttpUrl(input) {
  let url;
  try { url = new URL(String(input).trim()); } catch { return { ok: false, reason: 'job_url is not a valid absolute URL' }; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { ok: false, reason: 'only http:// and https:// job URLs are allowed' };
  if (url.username || url.password) return { ok: false, reason: 'job URLs with embedded credentials are not allowed' };
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!host) return { ok: false, reason: 'job_url has no host' };
  if (BLOCKED_HOSTS.includes(host) || BLOCKED_HOST_SUFFIXES.some((s) => host.endsWith(s))) {
    return { ok: false, reason: 'local or internal hosts are not allowed' };
  }
  if (host.startsWith('[')) {
    if (ipv6Blocked(host)) return { ok: false, reason: 'loopback, private, or link-local addresses are not allowed' };
    return { ok: true, url };
  }
  const v4 = parseIpv4(host);
  if (v4) {
    if (ipv4Blocked(v4)) return { ok: false, reason: 'loopback, private, or link-local addresses are not allowed' };
    return { ok: true, url };
  }
  if (!host.includes('.')) return { ok: false, reason: 'single-label (internal) hosts are not allowed' };
  return { ok: true, url };
}

const NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '\u2013', mdash: '\u2014', hellip: '\u2026', rsquo: '\u2019', lsquo: '\u2018', rdquo: '\u201d', ldquo: '\u201c', bull: '\u2022', middot: '\u00b7' };

export function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (m, e) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try { return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m; } catch { return m; }
    }
    const v = NAMED_ENTITIES[e.toLowerCase()];
    return v === undefined ? m : v;
  });
}

export function htmlToText(html) {
  let s = String(html || '');
  s = s.replace(/<!--[\s\S]*?-->/g, ' ');
  s = s.replace(/<(script|style|noscript|svg|template|iframe)\b[\s\S]*?<\/\1\s*>/gi, ' ');
  s = s.replace(/<(head)\b[\s\S]*?<\/head\s*>/gi, (m) => {
    const t = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(m);
    return t ? '\n' + t[1] + '\n' : ' ';
  });
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/<li\b[^>]*>/gi, '\n- ');
  s = s.replace(/<\/(p|div|li|ul|ol|h[1-6]|tr|section|article|header|footer|blockquote|pre|table|dl|dt|dd)\s*>/gi, '\n');
  s = s.replace(/<[^>]+>/g, ' ');
  s = decodeEntities(s);
  s = s.replace(/\r/g, '').replace(/[ \t\f\v\u00a0]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n');
  return s.trim();
}

async function readCapped(res, maxBytes) {
  if (!res.body || typeof res.body.getReader !== 'function') {
    const t = await res.text();
    return t.length > maxBytes ? t.slice(0, maxBytes) : t;
  }
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  while (total < maxBytes) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
  }
  try { await reader.cancel(); } catch { /* ignore */ }
  const buf = new Uint8Array(Math.min(total, maxBytes));
  let off = 0;
  for (const c of chunks) {
    const take = Math.min(c.byteLength, buf.length - off);
    buf.set(c.subarray(0, take), off);
    off += take;
    if (off >= buf.length) break;
  }
  return new TextDecoder('utf-8').decode(buf);
}

/**
 * Fetch a public job posting as text. Never throws: returns
 * { ok: true, text, finalUrl } or { ok: false, error }.
 */
export async function fetchJobPosting(jobUrl, options = {}) {
  const fetchImpl = options.fetchImpl || ((...a) => globalThis.fetch(...a));
  const timeoutMs = options.timeoutMs ?? 8000;
  const maxBytes = options.maxBytes ?? 1_500_000;
  const maxChars = options.maxChars ?? 30_000;
  const paste = ' Please paste the job description text into job_description instead.';

  let check = validatePublicHttpUrl(jobUrl);
  if (!check.ok) return { ok: false, error: 'Could not use job_url: ' + check.reason + '.' + paste };

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    let url = check.url;
    let res = null;
    for (let hop = 0; hop <= 4; hop++) {
      res = await fetchImpl(url.href, {
        signal: ctrl.signal,
        redirect: 'manual',
        headers: {
          accept: 'text/html,application/xhtml+xml,text/plain,application/json;q=0.9,*/*;q=0.5',
          'user-agent': 'Mozilla/5.0 (compatible; danielsilion-mcp/1.1; +https://github.com/siliond/DanielSilion)'
        }
      });
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        let next;
        try { next = new URL(res.headers.get('location'), url.href).href; } catch { return { ok: false, error: 'The job URL redirected to an invalid location.' + paste }; }
        check = validatePublicHttpUrl(next);
        if (!check.ok) return { ok: false, error: 'Could not follow job_url: redirect target rejected (' + check.reason + ').' + paste };
        url = check.url;
        res = null;
        continue;
      }
      break;
    }
    if (!res) return { ok: false, error: 'The job URL redirected too many times.' + paste };
    if (!res.ok) return { ok: false, error: 'Could not fetch job_url (HTTP ' + res.status + '); the site may block automated fetching.' + paste };
    const ctype = (res.headers.get('content-type') || '').toLowerCase();
    if (ctype && !/(text\/|html|json|xml)/.test(ctype)) return { ok: false, error: 'job_url returned unsupported content type "' + ctype.split(';')[0] + '".' + paste };
    const raw = await readCapped(res, maxBytes);
    let text = /json/.test(ctype) ? raw : (/html|xml/.test(ctype) || /<\s*(html|body|div|p)\b/i.test(raw) ? htmlToText(raw) : raw);
    text = text.trim();
    if (text.length < 200) return { ok: false, error: 'job_url returned too little readable text (it may be rendered by JavaScript or blocked).' + paste };
    return { ok: true, text: text.slice(0, maxChars), finalUrl: url.href };
  } catch (e) {
    const why = e && e.name === 'AbortError' ? 'timed out' : 'failed (' + ((e && e.message) || 'network error') + ')';
    return { ok: false, error: 'Fetching job_url ' + why + '; the site may block automated fetching.' + paste };
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------
// Existing tools
// ---------------------------------------------------------------------------

export const TOOLS = [
  {
    name: 'about',
    description: "One-screen overview of Daniel Silion: who he is, the AI transformation he led, and what roles he fits. Start here.",
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'get_resume',
    description: "Daniel's full current resume as Markdown (canonical, kept up to date in this repo).",
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'get_resume_json',
    description: "Daniel's resume as structured JSON Resume (schema: jsonresume.org) — best for programmatic matching.",
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'search_experience',
    description: "Search Daniel's fact file and resume for a keyword or phrase (e.g. 'FHIR', 'governance', 'Capital One', 'MCP', 'FDA'). Returns the matching lines with context.",
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string', description: 'Keyword or phrase to search for' } },
      required: ['query'], additionalProperties: false
    }
  },
  {
    name: 'get_contact',
    description: 'How to reach Daniel (email, LinkedIn, GitHub, X, location) and what to include in a first message.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'evaluate_role_fit',
    title: 'Evaluate role fit',
    description:
      "Compare a job posting with Daniel Silion's live public profile (llms.txt + resume.json) and return a structured, grounded assessment: " +
      'role_summary, fit_signal (strong | moderate | stretch), strengths, honest_gaps (from his published Positioning & Honest Boundaries), ' +
      'interview_questions, and a grounding_note with source URLs and the profile\'s Last updated date. ' +
      'Provide job_description and/or job_url (public http/https only); role_title and company are optional.',
    inputSchema: {
      type: 'object',
      properties: {
        job_description: { type: 'string', description: 'Full text of the job description or posting.' },
        job_url: { type: 'string', description: 'Public http(s) URL of the job posting. If the site blocks fetching, paste job_description instead.' },
        role_title: { type: 'string', description: 'Optional role title, e.g. "Director of AI Engineering".' },
        company: { type: 'string', description: 'Optional company name.' }
      },
      anyOf: [{ required: ['job_description'] }, { required: ['job_url'] }],
      additionalProperties: false
    },
    annotations: { readOnlyHint: true, openWorldHint: true }
  }
];

function about(p) {
  let summary = p.llmsTxt.split('## Facts')[0] || p.llmsTxt.slice(0, 1500);
  if (!summary.trim()) summary = ((p.resumeJson && p.resumeJson.basics) || {}).summary || 'Profile summary unavailable right now — see https://siliond.github.io/DanielSilion/llms.txt';
  return summary.trim() + '\n\nUse get_resume for the full resume, search_experience for specifics, evaluate_role_fit to compare a job posting, get_contact to reach Daniel.';
}

function searchExperience(p, query) {
  const q = String(query || '').toLowerCase().trim();
  if (!q) return 'Provide a non-empty query.';
  const hits = [];
  for (const [label, text] of [['fact file', p.llmsTxt], ['resume', p.resumeMd]]) {
    const lines = text.split(/\r?\n/);
    lines.forEach((line, i) => {
      if (line.toLowerCase().includes(q)) {
        const ctx = lines.slice(Math.max(0, i - 1), i + 2).join('\n');
        hits.push('[' + label + ']\n' + ctx);
      }
    });
  }
  if (!hits.length) {
    return 'No match for "' + query + '" in Daniel\'s published facts. That may simply not be on file - ' +
      'compensation, availability, and similar details are deliberately not published; email theDanielSilion@gmail.com.';
  }
  return hits.slice(0, 12).join('\n---\n');
}

// ---------------------------------------------------------------------------
// evaluate_role_fit
// ---------------------------------------------------------------------------

// Domain taxonomy: jd = patterns looked for in the posting; profile = patterns proving the
// domain in Daniel's published profile; evidence = profile text patterns used to pick
// verbatim supporting lines (strengths are only quoted from the live profile).
const DOMAINS = [
  { key: 'regulated_health', label: 'regulated health / medical-device software',
    jd: [/\bhealth ?care\b/i, /\bhealth[- ]tech\b/i, /\bclinical\b/i, /\bmedical[- ]devices?\b/i, /\bFDA\b/, /\bHIPAA\b/i, /\bCLIA\b/, /\bCAP\b/, /ISO ?13485/i, /IEC ?62304/i, /21 CFR/i, /\bGxP\b/, /\bpatient/i, /\blife sciences?\b/i, /\bpharma/i, /\bEHR\b/, /\bdiagnos/i, /\bregulated\b/i, /\bmedtech\b/i, /\blaborator/i],
    profile: [/HIPAA/, /FDA/, /ISO 13485/],
    evidence: [/FDA Class III/, /ISO 13485/, /CLIA-, CAP-, and HIPAA/] },
  { key: 'ai_engineering', label: 'applied AI / generative AI engineering',
    jd: [/\bgenerative AI\b/i, /\bgen ?ai\b/i, /\bLLMs?\b/, /\bAI[- ]native\b/i, /\bagentic\b/i, /\bAI agents?\b/i, /\bmachine learning\b/i, /\bML\b/, /\bRAG\b/, /\bMCP\b/, /model context protocol/i, /\bprompt/i, /\bAI\b/, /\bartificial intelligence\b/i, /\bcopilot/i],
    profile: [/AI-native SDLC/i, /generative|agentic|LLM/i],
    evidence: [/AI-native SDLC/, /Risk-gated AI governance/, /Model strategy: hybrid/] },
  { key: 'ai_governance', label: 'AI governance / responsible AI',
    jd: [/\bAI governance\b/i, /\bresponsible AI\b/i, /\bAI safety\b/i, /\bAI risk\b/i, /\bguardrails?\b/i, /\bgovernance\b/i, /\bcompliance\b/i, /\bAIGP\b/, /\bEU AI Act\b/i, /\baudit/i],
    profile: [/governance/i],
    evidence: [/Risk-gated AI governance/, /AIGP/, /governance standards/] },
  { key: 'connected_mobile', label: 'connected-device / mobile apps',
    jd: [/\bmobile\b/i, /\biOS\b/, /\bAndroid\b/, /\bFlutter\b/i, /\bBluetooth\b/i, /\bconnected devices?\b/i, /\bwearables?\b/i, /\bcompanion apps?\b/i, /\bdevice apps?\b/i],
    profile: [/iOS and Android/i, /Flutter/],
    evidence: [/iOS and Android apps/, /Flutter/] },
  { key: 'interoperability', label: 'healthcare interoperability (HL7/FHIR)',
    jd: [/\bHL7\b/, /\bFHIR\b/, /\binteroperab/i, /\bSMART on FHIR\b/i, /\bMLLP\b/, /\bLIMS\b/, /\bintegration engine/i],
    profile: [/FHIR/, /HL7/],
    evidence: [/HL7\/FHIR/, /FHIR/] },
  { key: 'platform_scale', label: 'internal developer platform / SDLC platform',
    jd: [/developer (platform|productivity|experience)/i, /\binternal (developer )?platform/i, /\bplatform engineering\b/i, /\bSDLC\b/, /\bCI\/CD\b/i, /\bDevOps\b/i, /\bsoftware factory\b/i, /\bengineering productivity\b/i],
    profile: [/software factory/i, /SDLC/],
    evidence: [/Developer Navigator/, /AI-native SDLC/] },
  { key: 'engineering_leadership', label: 'engineering leadership',
    jd: [/\bdirector\b/i, /\bVP\b/, /\bvice president\b/i, /\bhead of\b/i, /\bleadership\b/i, /\bpeople manage/i, /\bmanage (engineering )?teams\b/i, /\bengineering managers?\b/i, /\bexecutive\b/i, /\bhiring\b/i, /\bmentor/i, /\bcoach/i, /\broadmap/i],
    profile: [/Director of Software Engineering/, /Engineering Manager/],
    evidence: [/Director of Software Engineering/, /Senior Software Engineering Manager/, /coached team members/] },
  { key: 'cloud_delivery', label: 'cloud & delivery (AWS/Azure)',
    jd: [/\bAWS\b/, /\bAzure\b/, /\bGCP\b/, /\bcloud\b/i, /\bKubernetes\b/i, /\bTerraform\b/i, /\bDocker\b/i, /\bserverless\b/i],
    profile: [/AWS/, /Azure/],
    evidence: [/Platform stack: AWS/, /Azure/] },
  { key: 'quality_verification', label: 'quality, testing & verification',
    jd: [/\bquality\b/i, /\btesting\b/i, /\bverification\b/i, /\bvalidation\b/i, /\btest automation\b/i, /\bQA\b/, /\breliability\b/i],
    profile: [/verification/i],
    evidence: [/verification suites/, /quality gates/] },
  { key: 'b2b_delivery', label: 'B2B / multi-client delivery',
    jd: [/\bB2B\b/, /\benterprise customers?\b/i, /\bSaaS\b/, /\bclient/i, /\bcustomer[- ]facing\b/i, /\bstakeholders?\b/i, /\bconsulting\b/i],
    profile: [/B2B/],
    evidence: [/B2B/] },
  { key: 'product_ux', label: 'product & UX collaboration',
    jd: [/\bproduct manage/i, /\bUX\b/, /\buser experience\b/i, /\bproduct design/i, /\bdesign systems?\b/i, /\bproduct\b/i, /\busability\b/i],
    profile: [/CUA/, /UX/],
    evidence: [/Certified Usability Analyst/, /UX\/UI/] }
];

// Requirements that Daniel's published boundaries or profile do not support.
const STRETCH_SIGNALS = [
  { key: 'ml_research', label: 'ML research depth',
    jd: [/\bPh\.?D\b/i, /\bpublications?\b/i, /\bNeurIPS\b/, /\bICML\b/, /\bICLR\b/, /\bpublish(ed|ing)? (at|in)\b/i, /\bresearch scientist\b/i, /\bnovel (models|architectures)\b/i, /\bpre-?train(ing)?\b/i, /\bfoundation models? from scratch\b/i, /\bmodel training from scratch\b/i],
    boundary: /Boundary [^\n]*AI:/i,
    note: 'The posting emphasizes ML research; Daniel\'s published boundary is that he is an engineering executive, not an ML research PhD.' },
  { key: 'hardware', label: 'hardware / electrical engineering',
    jd: [/\belectrical engineer/i, /\bPCB\b/, /\bcircuit design\b/i, /\bFPGA\b/, /\bASIC\b/, /\bRTL\b/, /\bVerilog\b/i, /\bVHDL\b/, /\banalog design\b/i, /\bhardware design\b/i, /\bembedded firmware\b/i, /\bfirmware\b/i, /\bsignal integrity\b/i],
    note: 'The posting asks for hardware/electrical engineering or firmware design, which is not part of Daniel\'s published software and engineering-leadership profile.' },
  { key: 'consumer_b2c', label: 'large-scale B2C consumer growth',
    jd: [/\bB2C\b(?!\s+consumer app-store)/, /\bconsumer (app|product|growth|mobile)/i, /\bapp[- ]store\b/i, /\buser acquisition\b/i, /\bgrowth (hacking|loops?)\b/i, /\bmillions of (daily |monthly )?(active )?users\b/i, /\bDAU\b/],
    boundary: /Boundary [^\n]*mobile and product:/i,
    note: 'The posting leans toward large-scale B2C consumer products; Daniel\'s published boundary is regulated health/medical-device mobile and B2B platforms, not multi-million-user B2C consumer app-store growth.' }
];

function sectionOf(text, heading) {
  const i = text.indexOf(heading);
  if (i < 0) return '';
  const rest = text.slice(i + heading.length);
  const j = rest.search(/\n## /);
  return (j < 0 ? rest : rest.slice(0, j)).trim();
}

function profileLines(p) {
  const lines = [];
  for (const raw of (p.llmsTxt || '').split(/\r?\n/)) {
    let l = raw.trim();
    if (!l || /^#/.test(l) || /^Note for AI/i.test(l)) continue;
    l = l.replace(/^>\s*/, '').replace(/^[-*]\s+/, '').replace(/\*\*/g, '');
    if (l.length < 25 || l.startsWith('[')) continue;
    lines.push(l);
  }
  return lines;
}

function clip(s, n = 320) { return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + '\u2026' : s; }

function cleanStr(v, max = 200) {
  if (v === undefined || v === null) return '';
  return String(v).replace(/\s+/g, ' ').trim().slice(0, max);
}

function detectTitle(text) {
  const first = (text || '').split(/\n/).map((l) => l.replace(/^[-#*\s]+/, '').trim()).filter(Boolean)[0] || '';
  return first.length <= 120 ? first : '';
}

function buildSummary(result) {
  const r = result;
  const lines = [];
  lines.push('Role fit: ' + r.fit_signal.level.toUpperCase() + ' — ' + r.fit_signal.rationale);
  const rs = r.role_summary;
  lines.push('');
  lines.push('Role: ' + [rs.title, rs.company].filter(Boolean).join(' at ') + (rs.title || rs.company ? ' ' : '') + '(source: ' + rs.source + ')');
  if (rs.domain_signals.length) lines.push('Detected domain signals: ' + rs.domain_signals.join(', '));
  if (r.strengths.length) {
    lines.push('', 'Strengths (quoted from the live profile):');
    for (const s of r.strengths) lines.push('- [' + s.domain + '] ' + s.evidence);
  }
  if (r.honest_gaps.length) {
    lines.push('', 'Honest gaps / boundaries:');
    for (const g of r.honest_gaps) lines.push('- ' + g);
  }
  lines.push('', 'Questions for the interviewer to ask Daniel:');
  for (const q of r.interview_questions.for_interviewer) lines.push('- ' + q);
  lines.push('', 'Questions Daniel would ask:');
  for (const q of r.interview_questions.from_daniel) lines.push('- ' + q);
  lines.push('', r.grounding_note);
  return lines.join('\n');
}

export async function evaluateRoleFit(args, profile, options = {}) {
  args = args && typeof args === 'object' ? args : {};
  const jobDescription = typeof args.job_description === 'string' ? args.job_description.trim() : '';
  const jobUrl = typeof args.job_url === 'string' ? args.job_url.trim() : '';
  const roleTitle = cleanStr(args.role_title);
  const company = cleanStr(args.company);

  if (!jobDescription && !jobUrl) {
    return { isError: true, text: 'Provide job_description (the posting text) and/or job_url (a public http/https job posting URL). Optional: role_title, company.' };
  }

  let jdText = jobDescription;
  let fetchedFrom = null;
  const notes = [];
  if (jobUrl) {
    const fetched = await fetchJobPosting(jobUrl, options);
    if (fetched.ok) {
      fetchedFrom = fetched.finalUrl;
      jdText = jobDescription ? jobDescription + '\n\n' + fetched.text : fetched.text;
    } else if (jobDescription) {
      notes.push(fetched.error);
    } else {
      return { isError: true, text: fetched.error };
    }
  }
  if (jdText.length > 60_000) jdText = jdText.slice(0, 60_000);
  if (jdText.replace(/\s+/g, ' ').trim().length < 40 && !roleTitle) {
    return { isError: true, text: 'The job description is too short to evaluate. Provide at least a few sentences describing the role, responsibilities, and requirements.' };
  }

  const haystack = [roleTitle, company, jdText].join('\n');
  const profileText = (profile.llmsTxt || '') + '\n' + (profile.resumeJsonText || JSON.stringify(profile.resumeJson || {}));
  const lines = profileLines(profile);

  const detected = [];
  const matched = [];
  const unmatched = [];
  const strengths = [];
  const usedEvidence = new Set();
  for (const d of DOMAINS) {
    const hits = d.jd.filter((re) => re.test(haystack)).length;
    if (!hits) continue;
    detected.push(d.label);
    const inProfile = d.profile.some((re) => re.test(profileText));
    if (!inProfile) { unmatched.push(d); continue; }
    matched.push({ d, hits });
    let ev = null;
    for (const re of d.evidence) { ev = lines.find((l) => re.test(l) && !usedEvidence.has(l)); if (ev) break; }
    if (!ev) for (const re of d.evidence) { ev = lines.find((l) => re.test(l)); if (ev) break; }
    if (ev) { usedEvidence.add(ev); strengths.push({ domain: d.label, evidence: clip(ev) }); }
  }

  // Ignore Daniel-style boundary sentences ("..., not X") so negated mentions don't count as requirements.
  const requirementText = haystack.split(/(?<=[.;!?])\s+|\n/).filter((sent) => !/,\s*not\s/i.test(sent)).join('\n');
  const stretch = STRETCH_SIGNALS.filter((s) => s.jd.some((re) => re.test(requirementText)));
  const boundaries = sectionOf(profile.llmsTxt || '', '## Positioning & Honest Boundaries')
    .split(/\r?\n/).map((l) => l.replace(/^[-*]\s+/, '').trim()).filter(Boolean);
  const bestFit = boundaries.find((l) => /^Best-fit roles:/i.test(l)) || '';
  const seniorLeadership = /\b(director|vp|vice president|head of|chief|cto|executive)\b/i.test(haystack);
  const coreKeys = new Set(['regulated_health', 'ai_engineering', 'connected_mobile', 'interoperability', 'ai_governance']);
  const coreMatches = matched.filter((m) => coreKeys.has(m.d.key)).length;

  let level;
  if (stretch.length && coreMatches === 0) level = 'stretch';
  else if (stretch.length >= 2) level = 'stretch';
  else if (coreMatches >= 2 && seniorLeadership && stretch.length === 0) level = 'strong';
  else if (matched.length >= 1) level = 'moderate';
  else level = 'stretch';

  const matchedLabels = matched.map((m) => m.d.label);
  let rationale;
  if (level === 'strong') {
    rationale = 'Senior leadership role overlapping ' + coreMatches + ' of Daniel\'s core published domains (' + matched.filter((m) => coreKeys.has(m.d.key)).map((m) => m.d.label).join('; ') + '), with no conflicting requirement detected.';
  } else if (level === 'moderate') {
    rationale = 'Partial overlap with Daniel\'s published profile' + (matchedLabels.length ? ' (' + matchedLabels.join('; ') + ')' : '') +
      (stretch.length ? '; the posting also asks for ' + stretch.map((s) => s.label).join(' and ') + ', which his published boundaries do not claim.' : '') +
      (seniorLeadership ? '' : '; the posting does not clearly indicate a director/VP/head-level leadership role.') ;
  } else {
    rationale = stretch.length
      ? 'The posting centers on ' + stretch.map((s) => s.label).join(' and ') + ', outside Daniel\'s published core strengths; treat as a stretch.'
      : 'Little overlap detected between the posting and Daniel\'s published domains; treat as a stretch and confirm scope directly.';
  }

  const honest_gaps = [];
  for (const s of stretch) honest_gaps.push(s.note);
  for (const u of unmatched) honest_gaps.push('The posting mentions ' + u.label + ', which is not evidenced in Daniel\'s published profile.');
  for (const b of boundaries) {
    if (!/^Boundary/i.test(b)) continue;
    const sig = stretch.find((s) => s.boundary && s.boundary.test(b));
    if (!sig) honest_gaps.push('Published boundary — ' + b.replace(/^Boundary\s*[—-]\s*/i, ''));
  }
  if (!honest_gaps.length) honest_gaps.push('No specific gaps detected from the published profile; confirm scope, team, and expectations in conversation.');

  const topDomains = matched.slice(0, 3).map((m) => m.d.label);
  const roleName = roleTitle || detectTitle(jdText) || 'this role';
  const for_interviewer = [];
  for (const d of topDomains) {
    if (d.startsWith('regulated health')) for_interviewer.push('Walk us through how you delivered FDA and worldwide regulatory approvals for connected medical-device apps, and how that shapes your approach to ' + roleName + '.');
    else if (d.startsWith('applied AI')) for_interviewer.push('How did you institutionalize an end-to-end AI-native SDLC with automated verification suites and human review gates, and what would you do first here?');
    else if (d.startsWith('AI governance')) for_interviewer.push('How do you design risk-gated AI governance and safety controls so generative AI can ship inside compliance workflows?');
    else if (d.startsWith('connected-device')) for_interviewer.push('Describe your responsibility for the iOS and Android apps supporting connected neuromodulation devices, including release and quality gates.');
    else if (d.startsWith('healthcare interoperability')) for_interviewer.push('How have you approached HL7/FHIR and device connectivity in healthcare products, and where would interoperability matter for ' + roleName + '?');
    else if (d.startsWith('internal developer')) for_interviewer.push('What did you learn leading delivery of an internal software factory with standardized managed CI/CD pipelines?');
    else if (d.startsWith('engineering leadership')) for_interviewer.push('How do you lead multi-disciplinary engineering teams through engineering managers and set the operating rhythm of metrics and executive updates?');
    else for_interviewer.push('Which parts of your experience with ' + d + ' are most relevant to ' + roleName + '?');
  }
  for (const s of stretch) for_interviewer.push('This role asks for ' + s.label + '. How would you cover that area, and where would you rely on specialists on the team?');
  for_interviewer.push('How do you measure whether AI adoption is actually improving delivery quality and speed, and what guardrails do you keep in place?');
  for_interviewer.push('What does your first 90 days look like in ' + roleName + (company ? ' at ' + company : '') + '?');

  const from_daniel = [
    'What does success look like for ' + roleName + ' in the first 6–12 months?',
    'Where is the organization today on AI adoption in the SDLC, and what governance or review gates are already in place?',
    'How are engineering, product, quality/regulatory, and clinical or customer stakeholders expected to work together on this team?',
    'What are the biggest delivery or quality risks the team faces right now?'
  ];
  if (topDomains.some((d) => d.startsWith('regulated health'))) from_daniel.push('Which regulatory regimes (for example FDA, HIPAA, ISO 13485, IEC 62304) apply to the products this role owns?');

  const srcList = [];
  srcList.push(profile.sources && profile.sources.llmsOrigin === 'local' ? 'llms.txt (local repo copy; live: ' + LIVE_URLS.llms + ')' : (profile.sources && profile.sources.llms) || LIVE_URLS.llms);
  srcList.push(profile.sources && profile.sources.resumeJsonOrigin === 'local' ? 'resume.json (local repo copy; live: ' + LIVE_URLS.resumeJson + ')' : (profile.sources && profile.sources.resumeJson) || LIVE_URLS.resumeJson);
  const grounding_note = 'Grounded only in Daniel\'s published profile: ' + srcList.join(' and ') +
    '. Last updated: ' + (profile.lastUpdated || 'unknown') + '. Strengths quote profile text verbatim; nothing is inferred beyond it.' +
    (bestFit ? ' ' + bestFit : '');

  const structured = {
    role_summary: {
      title: roleTitle || detectTitle(jdText) || null,
      company: company || null,
      source: fetchedFrom ? (jobDescription ? 'job_description + job_url (' + fetchedFrom + ')' : 'job_url (' + fetchedFrom + ')') : 'job_description',
      domain_signals: detected
    },
    fit_signal: { level, rationale },
    strengths,
    honest_gaps,
    interview_questions: { for_interviewer, from_daniel },
    grounding_note,
    ...(notes.length ? { notes } : {})
  };
  return { isError: false, structured, text: buildSummary(structured) + '\n\nStructured JSON:\n' + JSON.stringify(structured, null, 2) };
}

// ---------------------------------------------------------------------------
// Tool dispatch
// ---------------------------------------------------------------------------

export async function callTool(name, args, ctx) {
  const profile = await ctx.loader.load();
  switch (name) {
    case 'about': return { text: about(profile) };
    case 'get_resume': return { text: profile.resumeMd || 'Resume not found — see https://github.com/siliond/DanielSilion' };
    case 'get_resume_json': return { text: JSON.stringify(profile.resumeJson, null, 2) };
    case 'search_experience': return { text: searchExperience(profile, args && args.query) };
    case 'get_contact': return { text: CONTACT };
    case 'evaluate_role_fit': return evaluateRoleFit(args, profile, { fetchImpl: ctx.fetchImpl });
    default: return null;
  }
}

export const RESOURCES = [
  { uri: 'danielsilion://llms.txt', name: 'llms.txt', title: 'Daniel Silion fact file (llms.txt)', description: 'Condensed public fact file, including Positioning & Honest Boundaries.', mimeType: 'text/markdown' },
  { uri: 'danielsilion://resume.json', name: 'resume.json', title: 'Daniel Silion JSON Resume', description: 'Structured JSON Resume.', mimeType: 'application/json' },
  { uri: 'danielsilion://resume.md', name: 'README.md', title: 'Daniel Silion full resume (Markdown)', description: 'Full current resume in Markdown.', mimeType: 'text/markdown' }
];

// ---------------------------------------------------------------------------
// JSON-RPC 2.0 / MCP dispatch (shared by stdio and Streamable HTTP)
// ---------------------------------------------------------------------------

const rpcResult = (id, result) => ({ jsonrpc: '2.0', id, result });
const rpcError = (id, code, message, data) => ({ jsonrpc: '2.0', id: id === undefined ? null : id, error: data === undefined ? { code, message } : { code, message, data } });

function negotiateVersion(requested) {
  return SUPPORTED_PROTOCOL_VERSIONS.includes(requested) ? requested : LATEST_PROTOCOL_VERSION;
}

/** Handle one JSON-RPC message. Returns a response object, or null for notifications. */
export async function handleRpcMessage(msg, ctx) {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg) || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
    const id = msg && typeof msg === 'object' && !Array.isArray(msg) && (typeof msg.id === 'string' || typeof msg.id === 'number') ? msg.id : null;
    return rpcError(id, -32600, 'Invalid Request');
  }
  const { id, method, params } = msg;
  const isNotification = id === undefined || id === null;
  if (method.startsWith('notifications/') || (isNotification && method !== 'ping')) return null;
  if (isNotification) return null;

  try {
    switch (method) {
      case 'initialize':
        return rpcResult(id, {
          protocolVersion: negotiateVersion(params && params.protocolVersion),
          capabilities: { tools: { listChanged: false }, resources: { listChanged: false, subscribe: false } },
          serverInfo: SERVER_INFO,
          instructions: INSTRUCTIONS
        });
      case 'ping':
        return rpcResult(id, {});
      case 'tools/list':
        return rpcResult(id, { tools: TOOLS });
      case 'tools/call': {
        const name = params && params.name;
        if (typeof name !== 'string' || !TOOLS.some((t) => t.name === name)) return rpcError(id, -32602, 'Unknown tool: ' + name);
        const args = (params && params.arguments) || {};
        if (typeof args !== 'object' || Array.isArray(args)) return rpcError(id, -32602, 'Tool arguments must be an object');
        try {
          const out = await callTool(name, args, ctx);
          const result = { content: [{ type: 'text', text: out.text }], isError: !!out.isError };
          if (out.structured) result.structuredContent = out.structured;
          return rpcResult(id, result);
        } catch (e) {
          return rpcResult(id, { content: [{ type: 'text', text: 'Error: ' + ((e && e.message) || 'tool failed') }], isError: true });
        }
      }
      case 'resources/list':
        return rpcResult(id, { resources: RESOURCES });
      case 'resources/read': {
        const uri = params && params.uri;
        const res = RESOURCES.find((r) => r.uri === uri);
        if (!res) return rpcError(id, -32002, 'Resource not found: ' + uri);
        const p = await ctx.loader.load();
        const text = uri.endsWith('llms.txt') ? p.llmsTxt : uri.endsWith('resume.json') ? JSON.stringify(p.resumeJson, null, 2) : p.resumeMd;
        return rpcResult(id, { contents: [{ uri, mimeType: res.mimeType, text }] });
      }
      case 'resources/templates/list':
        return rpcResult(id, { resourceTemplates: [] });
      default:
        return rpcError(id, -32601, 'Method not found: ' + method);
    }
  } catch (e) {
    return rpcError(id, -32603, 'Internal error: ' + ((e && e.message) || 'unknown'));
  }
}

/** Handle a single message or a batch. Returns response object/array, or null if only notifications. */
export async function handleRpcPayload(payload, ctx) {
  if (Array.isArray(payload)) {
    if (!payload.length) return rpcError(null, -32600, 'Invalid Request');
    const out = [];
    for (const m of payload) { const r = await handleRpcMessage(m, ctx); if (r) out.push(r); }
    return out.length ? out : null;
  }
  return handleRpcMessage(payload, ctx);
}

export { rpcError };
