# danielsilion MCP server

An MCP (Model Context Protocol) server that answers questions about **Daniel Silion** — his experience, the AI transformation he led, skills, and how to reach him. Point your AI agent at it instead of scraping.

Zero dependencies — plain Node.js (≥18) over stdio. Facts are served from this repo's canonical sources (`README.md`, `docs/resume.json`, `docs/llms.txt`), so the server is always as current as the resume.

## Tools

| Tool | What it returns |
|---|---|
| `about` | One-screen overview — start here |
| `get_resume` | Full resume (Markdown) |
| `get_resume_json` | Structured [JSON Resume](https://jsonresume.org/) |
| `search_experience` | Keyword search over the fact file + resume (`FHIR`, `governance`, `FDA`, `MCP`, …) |
| `get_contact` | Email, LinkedIn, GitHub, X, and what to include in a first message |

## Install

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

## Why this exists

Recruiting is increasingly agent-mediated. This repo makes the candidate side machine-readable on purpose: [`llms.txt`](../docs/llms.txt) for crawlers, [`resume.json`](../docs/resume.json) for parsers, and this MCP server for agents that can hold a conversation. It's also a working sample of what Daniel builds — he authors and operates MCP integrations (Azure DevOps, Slack, Grafana, Figma, Playwright, custom) as part of running an AI-native engineering org.

*Deliberately not on file: compensation, availability, references. Email theDanielSilion@gmail.com.*
