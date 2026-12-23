#!/usr/bin/env node
/**
 * danielsilion remote MCP — Streamable HTTP server for Google Cloud Run (or any Node host),
 * exposing the shared MCP core (./core.js). Zero dependencies: Node >= 22 built-in node:http.
 *
 *   POST /mcp     JSON-RPC 2.0 (initialize, notifications/initialized, ping, tools/list,
 *                 tools/call, resources/list, resources/read, batch requests).
 *                 Stateless: no sessions, JSON responses. Notifications -> 202. Invalid JSON -> -32700.
 *   GET  /mcp     405 (no server-initiated SSE stream)
 *   DELETE /mcp   204 (stateless: nothing to terminate)
 *   OPTIONS *     CORS preflight
 *   GET  /        discovery / usage JSON
 *   GET  /health  health check (profile source + Last updated)
 *
 * Profile data is read live from GitHub Pages (llms.txt, resume.json) with a
 * raw.githubusercontent.com fallback and cached in memory for ~10 minutes, so
 * profile updates on main show up without redeploying. No secrets or project IDs.
 *
 * Run: node mcp/http-server.js   (listens on process.env.PORT || 8080)
 */
import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { createProfileLoader, handleRpcPayload, SUPPORTED_PROTOCOL_VERSIONS, SERVER_INFO, TOOLS, RESOURCES, LIVE_URLS } from './core.js';

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
  'access-control-allow-headers': 'Content-Type, Accept, Authorization, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID',
  'access-control-expose-headers': 'Mcp-Protocol-Version',
  'access-control-max-age': '86400'
};
export const MAX_BODY_BYTES = 256 * 1024;

const rpcErr = (id, code, message) => ({ jsonrpc: '2.0', id: id === undefined ? null : id, error: { code, message } });

function sendJson(res, status, body, extra = {}) {
  const pretty = !(status === 200 && body && (body.jsonrpc || Array.isArray(body)));
  const text = body === null || body === undefined ? '' : JSON.stringify(body, null, pretty ? 2 : 0);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(text),
    ...CORS,
    ...extra
  });
  res.end(text);
}

function sendEmpty(res, status, extra = {}) {
  res.writeHead(status, { ...CORS, ...extra });
  res.end();
}

/** Read the request body up to maxBytes. Resolves { tooLarge: true } when the limit is exceeded. */
function readBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers['content-length'] || 0);
    if (declared > maxBytes) { req.resume(); resolve({ tooLarge: true }); return; }
    const chunks = [];
    let total = 0;
    let done = false;
    req.on('data', (chunk) => {
      if (done) return;
      total += chunk.length;
      if (total > maxBytes) { done = true; chunks.length = 0; resolve({ tooLarge: true }); return; }
      chunks.push(chunk);
    });
    req.on('end', () => { if (!done) { done = true; resolve({ tooLarge: false, text: Buffer.concat(chunks).toString('utf8') }); } });
    req.on('error', (e) => { if (!done) { done = true; reject(e); } });
  });
}

function requestOrigin(req) {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() || 'http';
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost').split(',')[0].trim();
  return proto + '://' + host;
}

/**
 * Create a request handler (req, res) for node:http.
 * options.loader: profile loader (defaults to a live loader)
 * options.fetchImpl: fetch used for job_url fetching in evaluate_role_fit
 * options.maxBodyBytes: request body limit (default 256 KB)
 */
export function createHttpHandler(options = {}) {
  const ttl = options.ttlMs ?? (process.env.PROFILE_TTL_SECONDS ? Number(process.env.PROFILE_TTL_SECONDS) * 1000 : undefined);
  const loader = options.loader || createProfileLoader({ ttlMs: Number.isFinite(ttl) ? ttl : undefined, fetchImpl: options.fetchImpl });
  const fetchImpl = options.fetchImpl;
  const maxBodyBytes = options.maxBodyBytes ?? MAX_BODY_BYTES;

  async function handleMcpPost(req, res) {
    const version = req.headers['mcp-protocol-version'];
    if (version && !SUPPORTED_PROTOCOL_VERSIONS.includes(String(version))) {
      return sendJson(res, 400, rpcErr(null, -32600, 'Unsupported MCP-Protocol-Version: ' + version));
    }
    const ctype = String(req.headers['content-type'] || '').toLowerCase();
    if (ctype && !ctype.includes('application/json')) {
      return sendJson(res, 415, rpcErr(null, -32600, 'Content-Type must be application/json'));
    }
    const body = await readBody(req, maxBodyBytes);
    if (body.tooLarge) {
      req.resume();
      return sendJson(res, 413, rpcErr(null, -32600, 'Request body too large (limit ' + maxBodyBytes + ' bytes)'), { connection: 'close' });
    }
    let payload;
    try { payload = JSON.parse(body.text); } catch { return sendJson(res, 400, rpcErr(null, -32700, 'Parse error')); }

    const response = await handleRpcPayload(payload, { loader, fetchImpl });
    if (response === null) return sendEmpty(res, 202);
    const negotiated = !Array.isArray(response) && response.result && response.result.protocolVersion;
    return sendJson(res, 200, response, negotiated ? { 'mcp-protocol-version': negotiated } : {});
  }

  return async function handler(req, res) {
    try {
      const url = new URL(req.url || '/', 'http://localhost');
      const p = url.pathname.replace(/\/+$/, '') || '/';
      const method = req.method || 'GET';

      if (method === 'OPTIONS') return sendEmpty(res, 204);

      if (p === '/mcp') {
        if (method === 'POST') return await handleMcpPost(req, res);
        if (method === 'DELETE') return sendEmpty(res, 204);
        return sendJson(res, 405, { error: 'Method not allowed. Send JSON-RPC 2.0 requests with POST /mcp.' }, { allow: 'POST, DELETE, OPTIONS' });
      }

      if (method !== 'GET' && method !== 'HEAD') return sendJson(res, 405, { error: 'Method not allowed' }, { allow: 'GET, HEAD, OPTIONS' });

      if (p === '/health') {
        const profile = await loader.load();
        const ok = !!(profile.llmsTxt && profile.resumeJson && profile.resumeJson.basics);
        return sendJson(res, ok ? 200 : 503, {
          status: ok ? 'ok' : 'degraded',
          server: SERVER_INFO,
          profile: {
            last_updated: profile.lastUpdated,
            llms_source: profile.sources.llms,
            resume_json_source: profile.sources.resumeJson
          }
        });
      }

      if (p === '/') {
        const mcpUrl = requestOrigin(req) + '/mcp';
        return sendJson(res, 200, {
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
          health: requestOrigin(req) + '/health',
          source: 'https://github.com/siliond/DanielSilion/tree/main/mcp'
        });
      }

      return sendJson(res, 404, { error: 'Not found', endpoints: ['/', '/health', '/mcp'] });
    } catch (e) {
      if (!res.headersSent) sendJson(res, 500, rpcErr(null, -32603, 'Internal error'));
      else res.end();
    }
  };
}

/** Create (but do not start) an http.Server serving the remote MCP endpoint. */
export function createMcpHttpServer(options = {}) {
  const server = http.createServer(createHttpHandler(options));
  server.headersTimeout = 20_000;
  server.requestTimeout = 60_000;
  return server;
}

function isMain() {
  try { return process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href; } catch { return false; }
}

if (isMain()) {
  const port = Number(process.env.PORT) || 8080;
  const server = createMcpHttpServer();
  server.listen(port, '0.0.0.0', () => {
    process.stdout.write('danielsilion remote MCP listening on port ' + port + ' (POST /mcp)\n');
  });
  let shuttingDown = false;
  const shutdown = (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    process.stdout.write('Received ' + signal + ', shutting down\n');
    server.close(() => process.exit(0));
    server.closeIdleConnections?.();
    setTimeout(() => process.exit(0), 8000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}
