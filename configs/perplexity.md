# Perplexity Pro — MCP Setup

Perplexity Pro currently supports MCP via **Comet** desktop and via the **Spaces → Connectors** API. As of 2026, MCP servers are added via the connector wizard. Use the following for local stdio:

## Option A — Local stdio (recommended)
Settings → Spaces → Connectors → "+ Add MCP Server"

| Field | Value |
|---|---|
| Name | `fal-video` |
| Transport | `stdio` |
| Command | `node` |
| Arguments | `/Users/manuelcadena/chatita-local/mcp-servers/fal-video-mcp/index.js` |
| Env | `FAL_KEY=<your-key>` |

## Option B — Remote HTTP (if Perplexity space is cloud-hosted)
Wrap the stdio server with a small HTTP→stdio bridge such as
[`mcp-http-bridge`](https://github.com/modelcontextprotocol/inspector) or expose
via [supergateway](https://github.com/supercorp-ai/supergateway):

```bash
npx -y supergateway \
  --stdio "node /Users/manuelcadena/chatita-local/mcp-servers/fal-video-mcp/index.js" \
  --port 8765
```

Then in Perplexity:
- Transport: `sse`
- URL: `http://your-ngrok-or-public-url:8765/sse`
- Header: `Authorization: Bearer <your-shared-secret>` (configure via `--bearer`)

## Validation
After connecting, ask Perplexity:
> "List the available fal video models for image-to-video with audio under $0.20/sec"

Perplexity should call `fal_list_models` and return the catalog.
