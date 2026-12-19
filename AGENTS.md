# AGENTS.md — siliond/DanielSilion

Canonical guide for every coding agent (and humans) working in this repository. Tool-specific files (`CLAUDE.md`, `GEMINI.md`, `GROK.md`, `.cursor/rules/agents.mdc`, `.github/copilot-instructions.md`) only point here; all rules live in this file.

Baseline: Standards bot `PLAYBOOK.md` v0.1 (onboarded Dec 19, 2026). Decisions are logged in [`docs/DECISIONS.md`](docs/DECISIONS.md).

## 1. Repository purpose

`siliond/DanielSilion` is Daniel Silion's **public** professional profile repository:

| Path | What it is |
| --- | --- |
| `README.md` | Canonical resume (Markdown), rendered on the GitHub repo page |
| `docs/` | GitHub Pages site, live at https://siliond.github.io/DanielSilion/ (see [`HOSTING.md`](HOSTING.md)) |
| `docs/llms.txt` | Condensed fact file for AI assistants |
| `docs/resume.json` | Structured JSON Resume |
| `docs/prompt.md`, `docs/index.html`, `docs/ask.html` | "Ask your AI about me" prompt and site pages |
| `linkedin-updates.md` | Approved LinkedIn headline / About / experience copy |
| `mcp/server.js` | Zero-dependency MCP server (stdio) that answers questions from the files above |

Requirements and success criteria: [`GOAL.md`](GOAL.md).

## 2. Sanitization rules (public profile / resume / site files)

Applies to `README.md`, `linkedin-updates.md`, `docs/llms.txt`, `docs/resume.json`, `docs/prompt.md`, `docs/index.html`, `docs/ask.html`, `mcp/README.md`, `mcp/server.js` (and any new public profile file).

**Never publish:**

- iConnect client or state names (current or recent client engagements)
- Internal repository, environment, or ticket/work-item names
- Token costs or other internal spend figures
- Internal team-size figures
- Anthropic / Claude mentions

**Intentionally kept:** the five historical 2003–2012 STARLIMS state names (Vermont, Iowa, Tennessee, Maine, California) stay in the public repo, per Daniel's confirmation on Dec 19, 2026. Do not remove them.

**Credentials wording:** the IAPP AIGP credential must always be labeled **Exam Candidate / In Progress** (BoK v2.1). Never present it as an earned certification.

**Source of truth for copy:** public resume/profile wording must match Daniel's approved master resume and LinkedIn copy. Do not invent metrics or claims.

`node scripts/check.mjs` scans the public files above for the machine-checkable forbidden terms (`anthropic`, `claude`) and generic credential/secret patterns. Client/state names, internal repository, environment, or ticket names, internal team-size figures, and token costs cannot be fully detected automatically — reviewers must check them by eye.

## 3. Local verification

Run before every push:

```sh
node scripts/check.mjs
```

Requires Node 22 LTS (no dependencies, no install step). It checks:

1. `docs/resume.json` is valid JSON with `basics` and `work`
2. `mcp/server.js` syntax (`node --check`) and a stdio smoke test (`initialize` + `tools/list`)
3. Relative links in `README.md`, `AGENTS.md`, `GOAL.md`, `HOSTING.md`, `docs/DECISIONS.md` resolve
4. Sanitization scan of the public profile files (section 2)

CI (`.github/workflows/ci.yml`) runs the exact same command on pushes to `main` and on every pull request.

## 4. Pipeline conventions

- **Issues first.** Work is tracked as a GitHub issue with labels from [`.github/labels.yml`](.github/labels.yml).
- **Branch:** `agent/<agent>/<issue>-<slug>` (e.g. `agent/codex/12-fix-links`). Never reuse a branch; create a fresh one from the latest `main` for each issue.
- **Worktree:** one worktree per issue per agent at `../DanielSilion-wt/<agent>-<issue>`.
- **Claim:** add labels `agent: <name>` + `status: claimed` and comment `CLAIMED by @<agent>/<model>` on the issue.
- **Commits:** include the trailer `Co-Authored-By: <agent/model>`.
- **Pull request:** use [`.github/pull_request_template.md`](.github/pull_request_template.md). The body must include `Closes #n`, a summary, local test output (`node scripts/check.mjs`), the risk / protected-paths checklist, and the authoring agent label.
- **Status labels:** move the issue through `status: triage` → `status: claimed` → `status: in-pr` → `status: done` (or `status: blocked` / `status: pending-owner`).
- **Owner decisions:** questions for Daniel go in an `owner-question` issue labeled `owner-gated` + `status: pending-owner`.

## 5. Review and merge order

1. Authoring agent opens the PR with local verification output.
2. **Standards bot** reviews the PR against the playbook **before** Daniel reviews it.
3. **Daniel** reviews.
4. **Only Daniel merges**, and only with CI green.

**Agents never merge**, approve on Daniel's behalf, force-push shared branches, or change repository settings (branch protection, Pages, labels sync, homepage).

## 6. Protected paths

Changes to these need Daniel's explicit approval (label `owner-approved-protected-paths`):

- Public profile content: `README.md`, `linkedin-updates.md`, `docs/` profile/site files
- `.github/workflows/*`, `.github/CODEOWNERS`, `scripts/check.mjs`
- This file (`AGENTS.md`)

## 7. Local deviations from the playbook

- **Hand-maintained multi-format profile.** `README.md`, `docs/llms.txt`, `docs/index.html`, `docs/ask.html`, `docs/prompt.md` (and `linkedin-updates.md`) are maintained by hand alongside `docs/resume.json`; none is generated from another. There is therefore no generated-file drift check — content changes must be applied consistently across all formats and reviewed for consistency.
- **Legacy GitHub Pages deployment.** Pages currently serves `main:/docs` (legacy branch deployment). This is kept so the live site does not break; migrating to `actions/deploy-pages` gated on `needs: [check]` happens only if Daniel opts in.

## 8. Agents, models, and quotas

Agent/model assignments and usage quotas live in [`docs/agents/ROSTER.md`](docs/agents/ROSTER.md). PR quality is scored in [`docs/agents/SCOREBOARD.md`](docs/agents/SCOREBOARD.md). Do not record quotas or model choices in this file.
