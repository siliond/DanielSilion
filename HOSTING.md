# HOSTING — siliond/DanielSilion

## Live site

- **URL:** https://siliond.github.io/DanielSilion/
- Ask-your-AI page: https://siliond.github.io/DanielSilion/ask.html
- Fact file: https://siliond.github.io/DanielSilion/llms.txt
- JSON Resume: https://siliond.github.io/DanielSilion/resume.json
- Prompt: https://siliond.github.io/DanielSilion/prompt.md

## Setup

- **Source:** legacy GitHub Pages branch deployment from `main`, folder `/docs`.
- Anything committed to `docs/` on `main` is published automatically, usually within a few minutes.
- There is no build step; files in `docs/` are served as-is. This is a documented deviation from the playbook's preferred `actions/deploy-pages` workflow (see [`AGENTS.md`](AGENTS.md) section 7 and [`docs/DECISIONS.md`](docs/DECISIONS.md)).
- Repository **About → Website** (`homepageUrl`) should be set to https://siliond.github.io/DanielSilion/. Only Daniel changes repository settings.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Site returns 404 | Settings → Pages: source is "Deploy from a branch", branch `main`, folder `/docs`. Confirm `docs/index.html` exists on `main`. |
| Changes not visible | Look at the repo's **Deployments** / Pages build status; wait a few minutes; hard-refresh or bypass CDN cache. |
| Broken styles, images, or links | Use relative paths inside `docs/` (the site is served under `/DanielSilion/`, so root-relative `/...` paths break). Run `node scripts/check.mjs`. |
| Page shows old resume copy | Confirm the content change landed on `main` in every format (files are hand-maintained). |
| Pages build fails | Check the Pages build log in the Actions tab for the "pages build and deployment" run. |

## MCP server

- **Local:** `mcp/server.js` (stdio), documented in [`mcp/README.md`](mcp/README.md).
- **Hosted remote (prepared, not deployed):** `mcp/http-server.js` is a zero-dependency Node 22 Streamable HTTP server, packaged by `mcp/Dockerfile` for **Google Cloud Run**, that reads the live `llms.txt` and `resume.json` above. Google Cloud Run was chosen so the remote MCP uses Daniel's existing Google Cloud / Firebase pipeline. It is deployed only after Daniel approves, with `gcloud run deploy danielsilion-mcp --source mcp --region us-central1 --allow-unauthenticated`. Optionally, a Firebase Hosting `run` rewrite can expose it on a Firebase Hosting domain. Any future GitHub Actions deploy should use keyless Workload Identity Federation (OIDC) rather than a service-account key. No project IDs or secrets are stored in this repo, and no hosted URL is listed on the site until a deployment exists. See [`mcp/README.md`](mcp/README.md).
