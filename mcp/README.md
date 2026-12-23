# danielsilion MCP server

**Not an engineer?** Use the [Ask an AI about Daniel page](https://siliond.github.io/DanielSilion/ask.html) instead; there is nothing to install.

This is a lightweight MCP (Model Context Protocol) server that runs locally over stdio and lets your AI tool answer questions about Daniel Silion's experience. It is backed by the same [`llms.txt`](../docs/llms.txt) and [`resume.json`](../docs/resume.json) as the public site, plus the Markdown resume in this repo.

Requires Node.js 18 or later; no other dependencies.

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
