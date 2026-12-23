# danielsilion MCP server

**Not an engineer?** Use the [Ask an AI about Daniel page](https://siliond.github.io/DanielSilion/ask.html) instead; there is nothing to install.

This is a lightweight MCP (Model Context Protocol) server that lets your AI tool answer questions about Daniel Silion's experience and evaluate how well a job posting fits his published profile. It is backed by the same [`llms.txt`](../docs/llms.txt) and [`resume.json`](../docs/resume.json) as the public site, plus the Markdown resume in this repo.

It comes in two forms that share one implementation ([`core.js`](core.js)):

| Form | Entry point | Transport | Profile data |
|---|---|---|---|
| **Local** | [`server.js`](server.js) | stdio (newline-delimited JSON-RPC 2.0) | Local repo files (offline-safe); falls back to the live site if a file is missing |
| **Hosted remote (live)** | [`http-server.js`](http-server.js) + [`Dockerfile`](Dockerfile) | Streamable HTTP on Google Cloud Run: https://danielsilion-mcp-123047329609.us-central1.run.app/mcp | Live [`llms.txt`](https://siliond.github.io/DanielSilion/llms.txt) and [`resume.json`](https://siliond.github.io/DanielSilion/resume.json), with a raw.githubusercontent.com fallback, cached in memory for ~10 minutes |

Both require Node.js 22 or later; no other dependencies.

## Quick connect (hosted remote MCP)

The hosted remote MCP server is live on Google Cloud Run. Point any remote MCP client (Streamable HTTP) at:

- **MCP endpoint:** https://danielsilion-mcp-123047329609.us-central1.run.app/mcp
- **Health check:** https://danielsilion-mcp-123047329609.us-central1.run.app/health

Clients with native remote MCP support:

```json
{
  "mcpServers": {
    "danielsilion": {
      "url": "https://danielsilion-mcp-123047329609.us-central1.run.app/mcp"
    }
  }
}
```

Clients that only support stdio can bridge to the remote endpoint with `mcp-remote`:

```json
{
  "mcpServers": {
    "danielsilion": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://danielsilion-mcp-123047329609.us-central1.run.app/mcp"]
    }
  }
}
```

Then ask your agent: *"Is Daniel Silion a fit for our Director of AI Engineering role? Use the danielsilion server."* Setup for the local stdio server and self-deploy instructions are below.

## Tools

| Tool | What it returns |
|---|---|
| `about` | One-screen overview — start here |
| `get_resume` | Full resume (Markdown) |
| `get_resume_json` | Structured [JSON Resume](https://jsonresume.org/) |
| `search_experience` | Keyword search over the fact file + resume (`FHIR`, `governance`, `FDA`, `MCP`, …) |
| `get_contact` | Email, LinkedIn, GitHub, X, and what to include in a first message |
| `evaluate_role_fit` | Structured, grounded comparison of a job posting with Daniel's live profile (see below) |

The server also exposes three read-only resources: `danielsilion://llms.txt`, `danielsilion://resume.json`, and `danielsilion://resume.md`.

### `evaluate_role_fit`

Input (provide `job_description` and/or `job_url`; the others are optional):

| Argument | Type | Notes |
|---|---|---|
| `job_description` | string | Full text of the job posting |
| `job_url` | string | Public `http`/`https` job posting URL. Localhost, loopback, private, link-local, and other internal addresses are rejected; redirects are re-checked; fetches use a short timeout and a response-size cap, and HTML is converted to text |
| `role_title` | string | Optional role title |
| `company` | string | Optional company name |

Output: a readable summary plus `structuredContent` with

- `role_summary` — `title`, `company`, `source`, and detected `domain_signals`
- `fit_signal` — `level` (`strong`, `moderate`, or `stretch`) and a short `rationale`
- `strengths` — `{ domain, evidence }` items whose `evidence` quotes Daniel's published profile verbatim
- `honest_gaps` — candid gaps and the published *Positioning & Honest Boundaries* (for example, an engineering executive rather than an ML research PhD)
- `interview_questions` — `for_interviewer` (questions to ask Daniel) and `from_daniel` (questions Daniel would ask)
- `grounding_note` — the source URLs and the profile's `Last updated` date

If a `job_url` cannot be fetched (for example, the site blocks automated requests), the tool returns a non-error-throwing message asking the caller to paste the text into `job_description` instead. The assessment is a keyword-grounded heuristic over the published profile, not a hiring decision.

## Local stdio server

```bash
git clone https://github.com/siliond/DanielSilion.git
```

**Any MCP client** — register the server as a stdio server running `node` with the path to `mcp/server.js`. Most desktop and CLI MCP clients use an `mcpServers` entry in their JSON config file:

```json
{
  "mcpServers": {
    "danielsilion": {
      "command": "node",
      "args": ["<path-to>/DanielSilion/mcp/server.js"]
    }
  }
}
```

Then ask your agent: *"Is Daniel Silion a fit for our Director of AI Engineering role? Use the danielsilion server."*

## Hosted remote MCP (Google Cloud Run)

The hosted version serves the same tools over Streamable HTTP, so remote MCP clients (for example Cursor, VS Code, ChatGPT connectors, or any client that supports Streamable HTTP) can connect by URL without cloning the repo.

It is a zero-dependency Node 22 `node:http` server ([`http-server.js`](http-server.js)) packaged with a minimal [`Dockerfile`](Dockerfile) (`node:22-alpine`, non-root `USER node`, no `npm install`). Cloud Run runs containers, scales to zero when idle, and has an Always Free tier for modest traffic. It fits Daniel's existing Google Cloud / Firebase deployment pipeline. Run it locally with `npm run start:http` (from `mcp/`) or `PORT=8080 node mcp/http-server.js`.

### Endpoints

| Route | Purpose |
|---|---|
| `POST /mcp` | MCP Streamable HTTP endpoint: `initialize`, `notifications/initialized`, `ping`, `tools/list`, `tools/call`, `resources/list`, `resources/read`, and batch requests. Stateless; responds with JSON. Request bodies are limited to 256 KB |
| `GET /mcp` | `405` (no server-initiated stream) |
| `DELETE /mcp` | `204` (stateless; nothing to terminate) |
| `OPTIONS *` | CORS preflight |
| `GET /` | Discovery/usage JSON (endpoint, tools, resources, profile sources, example client config) |
| `GET /health` | Health check, including the profile source and `Last updated` date |

Environment variables: `PORT` (set by Cloud Run; defaults to `8080`) and optional `PROFILE_TTL_SECONDS` (profile cache lifetime; defaults to `600`).

### Deploy / redeploy to Cloud Run

```bash
gcloud auth login
gcloud config set project <your-gcp-project-id>
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com

gcloud run deploy danielsilion-mcp \
  --source mcp \
  --region us-central1 \
  --allow-unauthenticated \
  --max-instances 2
```

`--source mcp` builds the image from `mcp/Dockerfile` with Cloud Build. `--allow-unauthenticated` makes the endpoint public, which is appropriate because it serves only Daniel's public profile and is read-only. The live deployment's MCP endpoint is https://danielsilion-mcp-123047329609.us-central1.run.app/mcp.

No Google Cloud project ID, service-account key, or other secret is stored in this repository.

### Optional: Firebase Hosting rewrite

To serve the MCP endpoint from a Firebase Hosting domain, add a Cloud Run rewrite to that site's `firebase.json` and deploy Hosting:

```json
{
  "hosting": {
    "rewrites": [
      {
        "source": "/mcp{,/**}",
        "run": { "serviceId": "danielsilion-mcp", "region": "us-central1" }
      }
    ]
  }
}
```

The public site itself is served by GitHub Pages, so this is optional and only useful if Daniel wants the endpoint on a Firebase Hosting domain.

### Optional: deploy from GitHub Actions

A future GitHub Actions deploy workflow should authenticate with keyless Workload Identity Federation (OIDC) through `google-github-actions/auth`, not a long-lived service-account JSON key. No deploy workflow is included in this change.

### Client configuration

Clients with native remote support:

```json
{
  "mcpServers": {
    "danielsilion": {
      "url": "https://danielsilion-mcp-123047329609.us-central1.run.app/mcp"
    }
  }
}
```

Clients that only support stdio can bridge to the remote endpoint with `mcp-remote`:

```json
{
  "mcpServers": {
    "danielsilion": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://danielsilion-mcp-123047329609.us-central1.run.app/mcp"]
    }
  }
}
```

Quick check with `curl`:

```bash
curl -s https://danielsilion-mcp-123047329609.us-central1.run.app/mcp \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
```

## Tests

```bash
node mcp/test.mjs    # or: cd mcp && npm test
node scripts/check.mjs
```

The tests are offline: they stub outbound network access and cover `evaluate_role_fit` (strong fit, stretch fit, SSRF rejection, missing input, `job_url` fetching), the profile loader (fallback and cache), the remote HTTP server end to end on an ephemeral local port (all endpoints, CORS, MCP methods, batch requests, invalid JSON, body-size guard), and a local stdio smoke test.

## Why this exists

Recruiting is increasingly agent-mediated. This repo makes the candidate side machine-readable on purpose: [`llms.txt`](../docs/llms.txt) for crawlers, [`resume.json`](../docs/resume.json) for parsers, and this MCP server for agents that can hold a conversation. It's also a working sample of what Daniel builds — he authors and operates MCP integrations (Azure DevOps, Slack, Grafana, Figma, Playwright, custom) as part of running an AI-native engineering org.

*Deliberately not on file: compensation, availability, references. Email theDanielSilion@gmail.com.*
