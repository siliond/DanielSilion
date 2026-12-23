#!/usr/bin/env node
/**
 * danielsilion MCP server (local stdio) — answers questions about Daniel Silion's experience.
 *
 * Zero dependencies: plain Node (>=18) speaking MCP over stdio (newline-delimited
 * JSON-RPC 2.0). All tool logic lives in the shared ./core.js, which is also used by
 * the hosted Streamable HTTP server for Google Cloud Run (./http-server.js).
 *
 * Facts are read from the repo's canonical local sources (offline-safe):
 *   ../README.md        — full resume (Markdown)
 *   ../docs/resume.json — JSON Resume
 *   ../docs/llms.txt    — condensed fact file
 * If a local file is missing, the live GitHub Pages copy (then raw.githubusercontent.com) is used.
 *
 * Usage (any MCP client): register as a stdio server — command `node`,
 *   args ["<path-to>/mcp/server.js"] (e.g. an mcpServers entry in the client's config).
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOCAL_FILES = { llms: 'docs/llms.txt', resumeJson: 'docs/resume.json', resumeMd: 'README.md' };

const core = await import('./core.js');
async function main() {
  const loader = core.createProfileLoader({
    preferLocal: true,
    readLocal: (kind) => {
      try { return fs.readFileSync(path.join(ROOT, LOCAL_FILES[kind]), 'utf8'); } catch { return null; }
    }
  });
  const ctx = { loader };

  const write = (msg) => process.stdout.write(JSON.stringify(msg) + '\n');
  // Serialize handling so responses keep request order.
  let chain = Promise.resolve();

  const rl = readline.createInterface({ input: process.stdin, terminal: false });
  rl.on('line', (line) => {
    line = line.trim();
    if (!line) return;
    let msg;
    try { msg = JSON.parse(line); } catch { chain = chain.then(() => write({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })); return; }
    chain = chain.then(async () => {
      const res = await core.handleRpcPayload(msg, ctx);
      if (res) write(res);
    }).catch((e) => {
      const id = msg && !Array.isArray(msg) && msg.id !== undefined ? msg.id : null;
      write({ jsonrpc: '2.0', id, error: { code: -32603, message: 'Internal error: ' + e.message } });
    });
  });
}

main().catch((e) => { process.stderr.write('danielsilion MCP failed to start: ' + (e && e.stack || e) + '\n'); process.exit(1); });
