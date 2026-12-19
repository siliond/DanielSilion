# GOAL — siliond/DanielSilion

## Purpose

Maintain Daniel Silion's public professional profile as an accurate, sanitized, machine-readable resume that recruiters, hiring managers, and AI assistants can read reliably.

## Requirements

1. **Accuracy.** Public resume/profile copy matches Daniel's approved master resume and LinkedIn copy, including the approved December 2026 updates.
2. **Consistency across formats.** `README.md`, `docs/resume.json`, `docs/llms.txt`, `docs/prompt.md`, `docs/index.html`, `docs/ask.html`, `linkedin-updates.md`, and the facts served by `mcp/server.js` tell the same story (these files are hand-maintained; see [`AGENTS.md`](AGENTS.md) section 7).
3. **Strict sanitization.** No iConnect client/state names, internal repo/environment/ticket names, internal team-size figures, token costs, or Anthropic/Claude mentions in public files. The five historical 2003–2012 STARLIMS state names (Vermont, Iowa, Tennessee, Maine, California) are intentionally kept. AIGP is always labeled Exam Candidate / In Progress.
4. **Availability.** The GitHub Pages site stays live at https://siliond.github.io/DanielSilion/ (see [`HOSTING.md`](HOSTING.md)).
5. **Working MCP server.** `mcp/server.js` starts and answers `initialize` and `tools/list` over stdio.
6. **Process.** Changes follow the pipeline, review order, and protected-paths rules in [`AGENTS.md`](AGENTS.md).

## Success criteria

- `node scripts/check.mjs` passes locally and in CI on `main`.
- Every public format reflects the latest approved copy, with no forbidden terms.
- The live site and its `llms.txt`, `resume.json`, `prompt.md`, and `ask.html` load.
- Every merged PR was reviewed by the Standards bot and then merged by Daniel with CI green.
