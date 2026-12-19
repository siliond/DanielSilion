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

- **Decision:** Public profile/resume/site files never expose iConnect client or state names, internal repository names (e.g. `LWP.AISDLC`), internal environment/ticket names, token costs, `"13-person"`, or Anthropic/Claude mentions. AIGP is always labeled Exam Candidate / In Progress.
- **Exception:** The five historical 2003–2012 STARLIMS state names (Vermont, Iowa, Tennessee, Maine, California) are intentionally kept, per Daniel's confirmation on Dec 19, 2026 (relayed by the Career bot).
- **Enforcement:** `scripts/check.mjs` scans for the machine-checkable terms; reviewers check the rest manually.
