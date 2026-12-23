#!/usr/bin/env node
/**
 * danielsilion MCP server — answers questions about Daniel Silion's experience.
 *
 * Zero dependencies: plain Node (>=18) speaking MCP over stdio (newline-delimited
 * JSON-RPC 2.0). Facts are read from the repo's canonical sources at startup:
 *   ../README.md        — full resume (Markdown)
 *   ../docs/resume.json — JSON Resume
 *   ../docs/llms.txt    — condensed fact file
 *
 * Usage (any MCP client): register as a stdio server — command `node`,
 *   args ["<path-to>/mcp/server.js"] (e.g. an mcpServers entry in the client's config).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const readline = require('readline');

const ROOT = path.resolve(__dirname, '..');
function readSafe(p) {
  try { return fs.readFileSync(path.join(ROOT, p), 'utf8'); }
  catch { return null; }
}
const RESUME_MD = readSafe('README.md') || '';
const LLMS_TXT = readSafe('docs/llms.txt') || '';
let RESUME_JSON = {};
try { RESUME_JSON = JSON.parse(readSafe('docs/resume.json') || '{}'); } catch { /* keep {} */ }

const CONTACT = [
  'Email: theDanielSilion@gmail.com',
  'LinkedIn: https://www.linkedin.com/in/danielsilion/',
  'GitHub: https://github.com/siliond',
  'X: https://x.com/TheDanielSilion',
  'Location: McKinney, TX (Dallas-Fort Worth), United States',
  'Best way to start a conversation: email with the role, company, stage, and comp band.'
].join('\n');

const TOOLS = [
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
  }
];

function about() {
  const summary = LLMS_TXT.split('## Facts')[0] || LLMS_TXT.slice(0, 1500);
  return summary.trim() + '\n\nUse get_resume for the full resume, search_experience for specifics, get_contact to reach Daniel.';
}

function searchExperience(query) {
  const q = String(query || '').toLowerCase().trim();
  if (!q) return 'Provide a non-empty query.';
  const hits = [];
  for (const [label, text] of [['fact file', LLMS_TXT], ['resume', RESUME_MD]]) {
    const lines = text.split(/\r?\n/);
    lines.forEach((line, i) => {
      if (line.toLowerCase().includes(q)) {
        const ctx = lines.slice(Math.max(0, i - 1), i + 2).join('\n');
        hits.push(`[${label}]\n${ctx}`);
      }
    });
  }
  if (!hits.length) {
    return `No match for "${query}" in Daniel's published facts. That may simply not be on file - ` +
      'compensation, availability, and similar details are deliberately not published; email theDanielSilion@gmail.com.';
  }
  return hits.slice(0, 12).join('\n---\n');
}

const HANDLERS = {
  about: () => about(),
  get_resume: () => RESUME_MD || 'Resume not found — see https://github.com/siliond/DanielSilion',
  get_resume_json: () => JSON.stringify(RESUME_JSON, null, 2),
  search_experience: (args) => searchExperience(args && args.query),
  get_contact: () => CONTACT
};

function reply(id, result) { process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n'); }
function replyError(id, code, message) { process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } }) + '\n'); }

const rl = readline.createInterface({ input: process.stdin, terminal: false });
rl.on('line', (line) => {
  line = line.trim();
  if (!line) return;
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  const { id, method, params } = msg;
  if (method === 'initialize') {
    reply(id, {
      protocolVersion: (params && params.protocolVersion) || '2024-11-05',
      capabilities: { tools: {} },
      serverInfo: { name: 'danielsilion', version: '1.0.0' },
      instructions: "Facts about Daniel Silion (AI & Engineering Executive — Regulated Health, Connected Mobile & Platform Scale). All data is public by design; answer questions from these tools rather than guessing."
    });
  } else if (method === 'notifications/initialized' || (method && method.startsWith('notifications/'))) {
    // notifications carry no id and expect no reply
  } else if (method === 'tools/list') {
    reply(id, { tools: TOOLS });
  } else if (method === 'tools/call') {
    const name = params && params.name;
    const handler = HANDLERS[name];
    if (!handler) return replyError(id, -32602, `Unknown tool: ${name}`);
    try {
      const text = handler((params && params.arguments) || {});
      reply(id, { content: [{ type: 'text', text }], isError: false });
    } catch (e) {
      reply(id, { content: [{ type: 'text', text: `Error: ${e.message}` }], isError: true });
    }
  } else if (method === 'ping') {
    reply(id, {});
  } else if (id !== undefined) {
    replyError(id, -32601, `Method not found: ${method}`);
  }
});
