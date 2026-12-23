#!/usr/bin/env node
/**
 * Repository checks for siliond/DanielSilion (zero dependencies, Node 22+).
 *
 *   node scripts/check.mjs
 *
 * 1. docs/resume.json is valid JSON with "basics" and "work"
 * 2. mcp/server.js syntax (node --check) + stdio smoke test (initialize, tools/list)
 * 3. Relative links in key Markdown docs resolve to existing files
 * 4. Sanitization scan of public profile/resume/site files
 *
 * Exit code 0 = all checks passed, 1 = at least one failure.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const results = [];
function record(name, ok, details = []) {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  for (const d of details) console.log(`      ${d}`);
}
const rel = (p) => path.join(ROOT, p);

// 1. resume.json -----------------------------------------------------------
{
  const file = 'docs/resume.json';
  const problems = [];
  try {
    const data = JSON.parse(fs.readFileSync(rel(file), 'utf8'));
    if (!data || typeof data !== 'object' || Array.isArray(data)) problems.push('top level is not an object');
    else {
      if (!data.basics || typeof data.basics !== 'object' || Array.isArray(data.basics)) problems.push('missing or invalid "basics" object');
      if (!Array.isArray(data.work)) problems.push('missing or invalid "work" array');
    }
  } catch (e) {
    problems.push(`cannot read/parse: ${e.message}`);
  }
  record(`${file} is valid JSON with basics + work`, problems.length === 0, problems);
}

// 2. MCP server ------------------------------------------------------------
{
  const file = 'mcp/server.js';
  const syntax = spawnSync(process.execPath, ['--check', rel(file)], { encoding: 'utf8' });
  record(`${file} syntax (node --check)`, syntax.status === 0, syntax.status === 0 ? [] : [(syntax.stderr || '').trim()]);

  const smoke = await new Promise((resolve) => {
    const child = spawn(process.execPath, [rel(file)], { stdio: ['pipe', 'pipe', 'pipe'] });
    const replies = new Map();
    let buf = '';
    let stderr = '';
    const problems = [];
    const timer = setTimeout(() => finish(['timed out waiting for MCP responses']), 10000);
    let done = false;
    function finish(extra = []) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      child.kill();
      problems.push(...extra);
      const init = replies.get(1);
      const list = replies.get(2);
      if (!init) problems.push('no response to initialize');
      else if (init.error) problems.push(`initialize error: ${JSON.stringify(init.error)}`);
      else if (!init.result || !init.result.serverInfo) problems.push('initialize result missing serverInfo');
      if (!list) problems.push('no response to tools/list');
      else if (list.error) problems.push(`tools/list error: ${JSON.stringify(list.error)}`);
      else if (!Array.isArray(list.result?.tools) || list.result.tools.length === 0) problems.push('tools/list returned no tools');
      const info = [];
      if (problems.length === 0) info.push(`server=${init.result.serverInfo.name}, tools=${list.result.tools.map((t) => t.name).join(', ')}`);
      if (stderr.trim()) info.push(`stderr: ${stderr.trim()}`);
      resolve({ ok: problems.length === 0, details: problems.length ? [...problems, ...info] : info });
    }
    child.stdout.on('data', (chunk) => {
      buf += chunk;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line) continue;
        try {
          const msg = JSON.parse(line);
          if (msg.id !== undefined) replies.set(msg.id, msg);
        } catch {
          problems.push(`non-JSON stdout line: ${line.slice(0, 120)}`);
        }
      }
      if (replies.has(1) && replies.has(2)) finish();
    });
    child.stderr.on('data', (c) => { stderr += c; });
    child.on('error', (e) => finish([`failed to start: ${e.message}`]));
    child.on('exit', (code) => finish([`server exited early (code ${code})`]));
    const send = (m) => child.stdin.write(JSON.stringify(m) + '\n');
    send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'check.mjs', version: '1.0.0' } } });
    send({ jsonrpc: '2.0', method: 'notifications/initialized' });
    send({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
  });
  record(`${file} stdio smoke test (initialize + tools/list)`, smoke.ok, smoke.details);
}

// 2b. MCP test suite (offline; shared core, remote HTTP server, stdio) -----
{
  const file = 'mcp/test.mjs';
  if (fs.existsSync(rel(file))) {
    const run = spawnSync(process.execPath, [rel(file)], { encoding: 'utf8', timeout: 60000 });
    const out = ((run.stdout || '') + (run.stderr || '')).trim().split(/\r?\n/);
    const summary = out.filter((l) => /tests passed$/.test(l)).pop() || '';
    const ok = run.status === 0;
    record(`${file} (${summary || 'no summary'})`, ok, ok ? [] : out.filter((l) => /FAIL|^\s/.test(l)).slice(0, 20));
  } else {
    record(`${file} exists`, false, ['file not found']);
  }
}

// 3. Relative Markdown links -----------------------------------------------
{
  const docs = ['README.md', 'AGENTS.md', 'GOAL.md', 'HOSTING.md', 'docs/DECISIONS.md'];
  const problems = [];
  let checked = 0;
  for (const doc of docs) {
    let text;
    try { text = fs.readFileSync(rel(doc), 'utf8'); }
    catch { problems.push(`${doc}: file not found`); continue; }
    // Drop fenced code blocks so example links are not checked.
    text = text.replace(/^```[\s\S]*?^```/gm, '');
    const linkRe = /!?\[[^\]]*\]\(\s*(<[^>]+>|[^)\s]+)(?:\s+"[^"]*")?\s*\)/g;
    let m;
    while ((m = linkRe.exec(text))) {
      let target = m[1].replace(/^<|>$/g, '');
      if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('//') || target.startsWith('#')) continue;
      target = target.split('#')[0].split('?')[0];
      if (!target) continue;
      checked++;
      let decoded = target;
      try { decoded = decodeURIComponent(target); } catch { /* keep raw */ }
      const abs = decoded.startsWith('/') ? path.join(ROOT, decoded) : path.resolve(ROOT, path.dirname(doc), decoded);
      if (!fs.existsSync(abs)) problems.push(`${doc}: broken link -> ${target}`);
    }
  }
  record(`relative Markdown links resolve (${checked} checked in ${docs.join(', ')})`, problems.length === 0, problems);
}

// 4. Sanitization ----------------------------------------------------------
{
  const publicFiles = ['README.md', 'linkedin-updates.md', 'docs/llms.txt', 'docs/resume.json', 'docs/prompt.md', 'docs/index.html', 'docs/ask.html', 'mcp/README.md', 'mcp/server.js', 'mcp/core.js', 'mcp/http-server.js', 'mcp/Dockerfile', 'mcp/.dockerignore', 'mcp/package.json', 'mcp/test.mjs'];
  const forbidden = [
    // Only non-sensitive, publicly known terms are hardcoded here; employer-specific
    // terms are reviewed by eye (see AGENTS.md section 2).
    { label: 'anthropic', re: /anthropic/i },
    { label: 'claude', re: /claude/i },
    { label: 'GitHub token', re: /\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}/ },
    { label: 'GitHub fine-grained token', re: /\bgithub_pat_[A-Za-z0-9_]{20,}/ },
    { label: 'API secret key', re: /\bsk-[A-Za-z0-9_-]{20,}/ },
    { label: 'AWS access key id', re: /\bAKIA[0-9A-Z]{16}\b/ },
  ];
  const problems = [];
  let hits = 0;
  for (const file of publicFiles) {
    let text;
    try { text = fs.readFileSync(rel(file), 'utf8'); }
    catch { problems.push(`${file}: file not found`); continue; }
    text.split(/\r?\n/).forEach((line, idx) => {
      for (const f of forbidden) {
        if (f.re.test(line)) {
          hits++;
          problems.push(`${file}:${idx + 1}: forbidden term/pattern "${f.label}": ${line.trim().slice(0, 140)}`);
        }
      }
    });
  }
  record(`sanitization scan of public profile files (${hits} forbidden-term hit${hits === 1 ? '' : 's'})`, problems.length === 0, problems);
}

// Summary ------------------------------------------------------------------
const failed = results.filter((r) => !r.ok);
console.log('');
console.log(`${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
