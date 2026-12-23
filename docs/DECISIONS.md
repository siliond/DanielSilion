# Decisions (ADR log)

Dated record of repository decisions. Newest entries at the bottom. Do not rewrite past entries; supersede them with a new dated entry.

## 2026-12-19 — Onboard to Standards playbook v0.1

- **Decision:** Adopt the Standards bot `PLAYBOOK.md` v0.1 baseline: canonical `AGENTS.md`, thin pointer files, `GOAL.md`, `HOSTING.md`, this log, `docs/agents/SCOREBOARD.md`, `docs/agents/ROSTER.md`, CODEOWNERS, PR/issue templates, labels, CI, and `scripts/check.mjs`.
- **Review order:** authoring agent → Standards bot → Daniel. Agents never merge; only Daniel merges, with CI green.
- **Status:** Proposed in the playbook onboarding PR.

## 2026-12-19 — Hand-maintained multi-format profile files

- **Decision:** `README.md`, `docs/llms.txt`, `docs/index.html`, `docs/ask.html`, `docs/prompt.md`, and `linkedin-updates.md` remain hand-maintained alongside `docs/resume.json`; none is generated.
- **Consequence:** No generated-file drift check. Content updates must be applied consistently across formats and reviewed for consistency. Documented as a local deviation in `AGENTS.md`.

## 2026-12-19 — Keep legacy `main:/docs` GitHub Pages deployment

- **Decision:** Keep the current legacy branch deployment (Pages from `main`, folder `/docs`) so the live site is not disrupted.
- **Consequence:** Deviation from the playbook's preferred `actions/deploy-pages` gated on CI. Migration only if Daniel opts in.

## 2026-12-19 — Sanitization policy for public profile content

- **Decision:** Public profile/resume/site files never expose iConnect client or state names, internal repository, environment, or ticket names, internal team-size figures, token costs, or Anthropic/Claude mentions. AIGP is always labeled Exam Candidate / In Progress.
- **Exception:** The five historical 2003–2012 STARLIMS state names (Vermont, Iowa, Tennessee, Maine, California) are intentionally kept, per Daniel's confirmation on Dec 19, 2026.
- **Enforcement:** `scripts/check.mjs` scans for the machine-checkable terms; reviewers check the rest manually.

## 2026-12-23 — Hosted remote MCP prepared on Cloudflare Workers (not deployed)

- **Decision:** Add a Streamable HTTP MCP endpoint (`mcp/worker.js`, `mcp/wrangler.toml`) for the Workers free tier, sharing all tool logic with the local stdio server through `mcp/core.js`. The hosted server reads live `llms.txt` / `resume.json` from GitHub Pages with a raw.githubusercontent.com fallback and a ~10-minute in-memory cache; the stdio server keeps reading local repo files first. Both expose the new `evaluate_role_fit` tool.
- **Consequence:** Nothing is deployed and no hosted URL is published until Daniel approves deployment. `mcp/package.json` marks `mcp/` as ESM.
- **Status:** Proposed in the remote MCP upgrade PR.

## 2026-12-23 — Remote MCP deploy target changed to Google Cloud Run (not deployed)

- **Decision:** Daniel chose to skip the Cloudflare Workers target from the previous entry and use his existing Google Cloud / Firebase pipeline instead. The hosted Streamable HTTP endpoint is now `mcp/http-server.js`, a zero-dependency Node 22 `node:http` server packaged by `mcp/Dockerfile` (`node:22-alpine`, non-root) for Google Cloud Run, which scales to zero and has an Always Free tier. Firebase Hosting can optionally front it with a `run` rewrite. Cloud Run is preferred over Firebase Functions because it runs the plain HTTP server unchanged in a standard container, with no Functions framework or runtime dependency. The Cloudflare-specific files were removed. `mcp/core.js`, the local stdio server, and `evaluate_role_fit` are unchanged in behavior.
- **Consequence:** Nothing is deployed and no hosted URL is published until Daniel approves deployment. The repository stores no Google Cloud project ID or credentials; a future GitHub Actions deploy should use keyless Workload Identity Federation (OIDC).
- **Status:** Proposed in the Google Cloud / Firebase remote MCP PR.
