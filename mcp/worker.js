/**
 * danielsilion remote MCP — Cloudflare Worker exposing the shared MCP core (./core.js)
 * over Streamable HTTP.
 *
 *   POST /mcp     JSON-RPC 2.0 (initialize, notifications/initialized, ping, tools/list,
 *                 tools/call, resources/list, resources/read). Stateless: no sessions, JSON responses.
 *   GET  /mcp     405 (no server-initiated SSE stream)
 *   OPTIONS /mcp  CORS preflight
 *   GET  /        discovery / usage JSON
 *   GET  /health  health check
 *
 * Profile data is read live from GitHub Pages (llms.txt, resume.json) with a
 * raw.githubusercontent.com fallback and cached in memory for ~10 minutes, so
 * profile updates on main show up without redeploying. No secrets or account IDs.
 */
import { createProfileLoader, handleRpcPayload, SUPPORTED_PROTOCOL_VERSIONS, SERVER_INFO, TOOLS, RESOURCES, LIVE_URLS } from './core.js';

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
  'access-control-allow-headers': 'Content-Type, Accept, Authorization, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID',
  'access-control-expose-headers': 'Mcp-Protocol-Version',
  'access-control-max-age': '86400'
};
const MAX_BODY_BYTES = 1_000_000;

let loader = null;
let loaderFetch = null;
function getLoader(env) {
  const f = (env && env.__fetch) || globalThis.fetch;
  if (!loader || loaderFetch !== f) {
    loaderFetch = f;
    const ttl = env && env.PROFILE_TTL_SECONDS ? Number(env.PROFILE_TTL_SECONDS) * 1000 : undefined;
    loader = createProfileLoader({ ttlMs: Number.isFinite(ttl) ? ttl : undefined, fetchImpl: (...a) => f(...a) });
  }
  return loader;
}

function json(body, status = 200, extra = {}) {
  return new Response(body === null ? null : JSON.stringify(body, null, status === 200 && body && body.jsonrpc ? 0 : 2), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...CORS, ...extra }
  });
}
const rpcErr = (id, code, message) => ({ jsonrpc: '2.0', id: id === undefined ? null : id, error: { code, message } });

async function handleMcpPost(request, env) {
  const version = request.headers.get('mcp-protocol-version');
  if (version && !SUPPORTED_PROTOCOL_VERSIONS.includes(version)) {
    return json(rpcErr(null, -32600, 'Unsupported MCP-Protocol-Version: ' + version), 400);
  }
  const ctype = (request.headers.get('content-type') || '').toLowerCase();
  if (ctype && !ctype.includes('application/json')) {
    return json(rpcErr(null, -32600, 'Content-Type must be application/json'), 415);
  }
  const len = Number(request.headers.get('content-length') || 0);
  if (len > MAX_BODY_BYTES) return json(rpcErr(null, -32600, 'Request body too large'), 413);
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return json(rpcErr(null, -32600, 'Request body too large'), 413);

  let payload;
  try { payload = JSON.parse(raw); } catch { return json(rpcErr(null, -32700, 'Parse error'), 400); }

  const f = (env && env.__fetch) || globalThis.fetch;
  const response = await handleRpcPayload(payload, { loader: getLoader(env), fetchImpl: (...a) => f(...a) });
  if (response === null) return new Response(null, { status: 202, headers: { ...CORS } });
  const negotiated = !Array.isArray(response) && response.result && response.result.protocolVersion;
  return json(response, 200, negotiated ? { 'mcp-protocol-version': negotiated } : {});
}

export default {
  async fetch(request, env = {}) {
    const url = new URL(request.url);
    const p = url.pathname.replace(/\/+$/, '') || '/';

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...CORS } });

    if (p === '/mcp') {
      if (request.method === 'POST') return handleMcpPost(request, env);
      if (request.method === 'DELETE') return new Response(null, { status: 204, headers: { ...CORS } }); // stateless: nothing to terminate
      return json({ error: 'Method not allowed. Send JSON-RPC 2.0 requests with POST /mcp.' }, 405, { allow: 'POST, DELETE, OPTIONS' });
    }

    if (request.method !== 'GET' && request.method !== 'HEAD') return json({ error: 'Method not allowed' }, 405, { allow: 'GET, HEAD, OPTIONS' });

    if (p === '/health') {
      const profile = await getLoader(env).load();
      const ok = !!(profile.llmsTxt && profile.resumeJson && profile.resumeJson.basics);
      return json({
        status: ok ? 'ok' : 'degraded',
        server: SERVER_INFO,
        profile: {
          last_updated: profile.lastUpdated,
          llms_source: profile.sources.llms,
          resume_json_source: profile.sources.resumeJson
        }
      }, ok ? 200 : 503);
    }

    if (p === '/') {
      const mcpUrl = url.origin + '/mcp';
      return json({
        name: SERVER_INFO.name,
        version: SERVER_INFO.version,
        description: "Remote MCP server (Streamable HTTP) that answers questions about Daniel Silion's public professional profile and evaluates role fit.",
        transport: 'streamable-http',
        endpoint: mcpUrl,
        protocol_versions: SUPPORTED_PROTOCOL_VERSIONS,
        tools: TOOLS.map((t) => ({ name: t.name, description: t.description })),
        resources: RESOURCES.map((r) => r.uri),
        profile_sources: [LIVE_URLS.llms, LIVE_URLS.resumeJson],
        client_config_example: { mcpServers: { danielsilion: { url: mcpUrl } } },
        example_request: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
        health: url.origin + '/health',
        source: 'https://github.com/siliond/DanielSilion/tree/main/mcp'
      });
    }

    return json({ error: 'Not found', endpoints: ['/', '/health', '/mcp'] }, 404);
  }
};
