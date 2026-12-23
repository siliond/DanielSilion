# danielsilion MCP server

**Not an engineer?** Use the [Ask an AI about Daniel page](https://siliond.github.io/DanielSilion/ask.html) instead; there is nothing to install.

This is a lightweight MCP (Model Context Protocol) server that lets your AI tool answer questions about Daniel Silion's experience and evaluate how well a job posting fits his published profile. It is backed by the same [`llms.txt`](../docs/llms.txt) and [`resume.json`](../docs/resume.json) as the public site, plus the Markdown resume in this repo.

It comes in two forms that share one implementation ([`core.js`](core.js)):

| Form | Entry point | Transport | Profile data |
|---|---|---|---|
| **Local** | [`server.js`](server.js) | stdio (newline-delimited JSON-RPC 2.0) | Local repo files (offline-safe); falls back to the live site if a file is missing |
| **Hosted remote** | [`worker.js`](worker.js) + [`wrangler.toml`](wrangler.toml) | Streamable HTTP on Cloudflare Workers | Live [`llms.txt`](https://siliond.github.io/DanielSilion/llms.txt) and [`resume.json`](https://siliond.github.io/DanielSilion/resume.json), with a raw.githubusercontent.com fallback, cached in memory for ~10 minutes |

The local server requires Node.js 18 or later; no other dependencies. The hosted Worker has not been deployed yet; deployment needs Daniel's approval (see below).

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

## Hosted remote MCP (Cloudflare Workers)

The hosted version serves the same tools over Streamable HTTP, so remote MCP clients (for example Cursor, VS Code, ChatGPT connectors, or any client that supports Streamable HTTP) can connect by URL without cloning the repo. It targets the Cloudflare Workers free tier and stores no secrets or account IDs in the repo.

### Endpoints

| Route | Purpose |
|---|---|
| `POST /mcp` | MCP Streamable HTTP endpoint: `initialize`, `notifications/initialized`, `ping`, `tools/list`, `tools/call`, `resources/list`, `resources/read`. Stateless; responds with JSON |
| `GET /mcp` | `405` (no server-initiated stream) |
| `OPTIONS /mcp` | CORS preflight |
| `GET /` | Discovery/usage JSON (endpoint, tools, resources, profile sources, example client config) |
| `GET /health` | Health check, including the profile source and `Last updated` date |

### Deploy (only after Daniel approves)

```bash
cd mcp
npx wrangler login          # or export CLOUDFLARE_API_TOKEN=...
npx wrangler dev            # optional local preview on http://localhost:8787
npx wrangler deploy         # prints the https://danielsilion-mcp.<subdomain>.workers.dev URL
```

After deploying, the MCP endpoint is `https://danielsilion-mcp.<subdomain>.workers.dev/mcp`. No hosted URL is published on the site until a deployment actually exists.

### Client configuration

Clients with native remote support:

```json
{
  "mcpServers": {
    "danielsilion": {
      "url": "https://danielsilion-mcp.<subdomain>.workers.dev/mcp"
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
      "args": ["-y", "mcp-remote", "https://danielsilion-mcp.<subdomain>.workers.dev/mcp"]
    }
  }
}
```

Quick check with `curl`:

```bash
curl -s https://danielsilion-mcp.<subdomain>.workers.dev/mcp \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
```

## Tests

```bash
node mcp/test.mjs    # or: cd mcp && npm test
node scripts/check.mjs
```

The tests are offline: they stub network access and cover `evaluate_role_fit` (strong fit, stretch fit, SSRF rejection, missing input, `job_url` fetching), the profile loader (fallback and cache), the Worker's `fetch()` handler end to end, and a local stdio smoke test.

## Why this exists

Recruiting is increasingly agent-mediated. This repo makes the candidate side machine-readable on purpose: [`llms.txt`](../docs/llms.txt) for crawlers, [`resume.json`](../docs/resume.json) for parsers, and this MCP server for agents that can hold a conversation. It's also a working sample of what Daniel builds — he authors and operates MCP integrations (Azure DevOps, Slack, Grafana, Figma, Playwright, custom) as part of running an AI-native engineering org.

*Deliberately not on file: compensation, availability, references. Email theDanielSilion@gmail.com.*
