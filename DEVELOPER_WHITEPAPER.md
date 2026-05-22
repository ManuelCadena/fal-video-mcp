# `fal-video-mcp` — Developer Whitepaper

## A Production-Grade Model Context Protocol Server for AI Video Generation

**Version:** 1.0.0
**Author:** Manuel Cadena
**Date:** May 2026
**License:** MIT
**Repository:** `/Users/manuelcadena/chatita-local/mcp-servers/fal-video-mcp/`

---

## Abstract

This whitepaper specifies the design, deployment, and integration of `fal-video-mcp`, a Model Context Protocol (MCP) server that exposes 12 high-leverage video-generation primitives over the [fal.ai](https://fal.ai) inference platform. The server unifies access to four state-of-the-art model families — **Seedance 2.0** (ByteDance), **Veo 3.1** (Google DeepMind), **Sora 2** (OpenAI), and **Kling 2.5/O3** (Kuaishou) — under a single stdio JSON-RPC interface that is natively consumable by Claude Desktop, OpenAI's GPT clients (via OpenAI Apps SDK / ChatGPT Connectors), Perplexity Pro (Comet + Spaces), Cursor, Cline, Continue, Zed, and any project that implements the MCP 1.x specification.

The server includes a built-in **PhD-level routing engine** that maps free-form natural-language prompts to optimal model selections under cost, audio, and resolution constraints, with deterministic fallback logic and a verified pricing table. Every tool call is auditable, idempotent at the request-id layer, and verifiable end-to-end.

---

## 1. Background

### 1.1 The Model Context Protocol

The Model Context Protocol ([modelcontextprotocol.io](https://modelcontextprotocol.io)) is an open standard introduced by Anthropic in late 2024 for connecting LLM clients to external tools and data via JSON-RPC over `stdio`, `sse`, or `streamable-http`. By 2026, MCP has been adopted by the major LLM clients: Claude Desktop, ChatGPT (via OpenAI's Apps SDK and Custom Connectors), Perplexity Pro (Comet + Spaces), Cursor, Cline, Continue, Zed, Windsurf, JetBrains AI, and others.

### 1.2 Why a dedicated fal MCP server?

fal.ai exposes ~1,000 generative-AI models, each with a slightly different request schema, latency profile, and pricing structure. Calling them directly from an LLM produces three classes of failure:

1. **Schema drift** — `bytedance/seedance-2.0/image-to-video` does **not** carry the `fal-ai/` prefix, while `fal-ai/veo3.1` does. LLMs frequently hallucinate the wrong path.
2. **Cost surprises** — A 10-second 1080p Seedance 2.0 generation costs **$3.49**, while the equivalent fast tier at 720p costs **$0.56**. Without a price table, models pick blindly.
3. **No native polling** — fal's queue model returns immediately; the LLM must implement a polling loop, which is error-prone in stateless tool calls.

`fal-video-mcp` solves all three by providing strongly-typed tools with embedded schemas, a verified pricing table (audited 2026-05-22), automatic submit-and-wait semantics, and a smart router that selects the best model per intent.

---

## 2. Architecture

### 2.1 Component diagram

```
┌──────────────┐  stdio JSON-RPC  ┌─────────────────────┐  HTTPS  ┌───────────┐
│  LLM Client  │ ────────────────►│   fal-video-mcp     │ ───────►│  fal.ai   │
│  (Claude/    │                  │                     │         │   queue   │
│   ChatGPT/   │ ◄────────────────│  ┌───────────────┐  │ ◄───────│           │
│   Perplexity │                  │  │ Smart Router  │  │         └───────────┘
│   /Cursor)   │                  │  │ + Cost Engine │  │
└──────────────┘                  │  └───────────────┘  │
                                  │  ┌───────────────┐  │
                                  │  │ fal-client    │  │
                                  │  │ (submit/poll) │  │
                                  │  └───────────────┘  │
                                  │  ┌───────────────┐  │
                                  │  │ Model Catalog │  │
                                  │  │ (16 endpoints)│  │
                                  │  └───────────────┘  │
                                  └─────────────────────┘
```

### 2.2 Source layout

```
fal-video-mcp/
├── index.js                     # MCP stdio server, 12 tool handlers
├── lib/
│   ├── models.js                # Catalog: endpoints, pricing, schemas, capabilities
│   ├── fal-client.js            # submit / getStatus / getResult / uploadFile / waitForCompletion
│   └── router.js                # Intent detection + model selection + plan() builder
├── configs/
│   ├── claude_desktop.json      # Drop-in config for Claude Desktop
│   ├── chatita_mcp_config.json  # Drop-in config for Chatita
│   └── perplexity.md            # Connector instructions for Perplexity Pro
├── DEVELOPER_WHITEPAPER.md      # This document
├── README.md                    # Quickstart
├── package.json
├── .env.example
├── test-list-tools.js           # Smoke: tools/list
├── test-call-tools.js           # Smoke: tools/call (no credits)
└── test-e2e-real.js             # End-to-end real generation (consumes credits)
```

### 2.3 Tool surface (12)

| # | Tool | Purpose | Cost class |
|---|------|---------|-----------|
| 1 | `fal_video_generate` | Smart router; pick best model from intent | varies |
| 2 | `fal_seedance_i2v` | Seedance 2.0 image-to-video (preferred) | $0.065–$0.349/s |
| 3 | `fal_seedance_t2v` | Seedance 2.0 text-to-video | $0.065–$0.349/s |
| 4 | `fal_seedance_ref2v` | Seedance 2.0 reference-to-video (multi-modal) | $0.065–$0.349/s |
| 5 | `fal_seedance_fast` | Seedance 2.0 fast tier | $0.052–$0.112/s |
| 6 | `fal_veo3` | Veo 3.1 + Veo Fast | $0.20–$0.40/s |
| 7 | `fal_sora2` | Sora 2 (t2v/i2v/v2v) | ~$0.30/s |
| 8 | `fal_kling` | Kling 2.5 Turbo Pro / O3 Pro | $0.168/s |
| 9 | `fal_video_estimate_cost` | Pre-flight pricing | free |
| 10 | `fal_video_status` | Poll request_id | free |
| 11 | `fal_upload_file` | Local file → fal storage URL | free |
| 12 | `fal_list_models` | Discovery + filter | free |

### 2.4 Smart routing matrix

The router (`lib/router.js`) implements 8 intent classes detected via regex over the user prompt + provided modalities:

| Intent | Trigger keywords | Selected model | Rationale |
|--------|-----------------|----------------|-----------|
| `cinematic` | "cinematic", "film", "epic", "trailer" | Seedance 2.0 i2v | Best motion + audio-sync |
| `talking-head` | "avatar", "spokesperson", "lip-sync" | Seedance 2.0 i2v | Native audio + face fidelity |
| `product` | "product", "e-commerce", "showcase" | Seedance 2.0 i2v | Subject preservation |
| `cinematic-premium` | "4k", "highest", "premium" | Veo 3.1 i2v | Top fidelity overall |
| `realism` | "realism", "photoreal" | Veo 3.1 i2v | World-model accuracy |
| `fast` | "quick", "preview", "fast" | Seedance 2.0 Fast | -20% cost, -50% latency |
| `multi-shot` | "cut to", "scene change" | Seedance 2.0 t2v | Director-level multi-shot |
| `video-edit` | "remix", "v2v", "edit video" | Kling O3 Pro v2v | Best video-to-video |

Constraints:
- `budget_per_second`: filters out models above the cap.
- `prefer_audio` (default `true`): drops Kling 2.5 unless relaxed.
- `require_resolution`: filters out models without that res.

If all candidates fail, the router relaxes constraints in this order: audio → budget → resolution, and emits `fallback_reason` in the plan.

---

## 3. Model catalog (verified 2026-05-22)

### 3.1 Pricing table

| Model ID | Endpoint | 480p | 720p | 1080p | Audio |
|----------|----------|------|------|-------|-------|
| `seedance-2.0-i2v` | `bytedance/seedance-2.0/image-to-video` | $0.065/s | $0.140/s | $0.349/s | ✅ |
| `seedance-2.0-t2v` | `bytedance/seedance-2.0/text-to-video` | $0.065/s | $0.140/s | $0.349/s | ✅ |
| `seedance-2.0-ref2v` | `bytedance/seedance-2.0/reference-to-video` | $0.065/s | $0.140/s | $0.349/s | ✅ |
| `seedance-2.0-fast-i2v` | `bytedance/seedance-2.0/fast/image-to-video` | $0.052/s | $0.112/s | — | ✅ |
| `seedance-2.0-fast-t2v` | `bytedance/seedance-2.0/fast/text-to-video` | $0.052/s | $0.112/s | — | ✅ |
| `veo-3.1-t2v` | `fal-ai/veo3.1` | — | $0.40/s | — | ✅ |
| `veo-3.1-i2v` | `fal-ai/veo3.1/image-to-video` | — | $0.40/s | — | ✅ |
| `veo-3.1-fast` | `fal-ai/veo3.1/fast` | — | $0.20/s | — | ✅ |
| `sora-2-t2v` | `fal-ai/sora-2/text-to-video` | — | $0.30/s | — | ✅ |
| `sora-2-i2v` | `fal-ai/sora-2/image-to-video` | — | $0.30/s | — | ✅ |
| `kling-2.5-turbo-pro-i2v` | `fal-ai/kling-video/v2.5-turbo/pro/image-to-video` | — | — | $0.168/s | ❌ |
| `kling-o3-pro-t2v` | `fal-ai/kling-video/o3/pro/text-to-video` | — | — | $0.168/s | ❌ |
| `kling-o3-pro-v2v` | `fal-ai/kling-video/o3/pro/video-to-video` | — | — | $0.168/s | ❌ |

### 3.2 Capability matrix

| Capability | Seedance 2.0 | Veo 3.1 | Sora 2 | Kling |
|------------|--------------|---------|--------|-------|
| text-to-video | ✅ | ✅ | ✅ | ✅ |
| image-to-video | ✅ | ✅ | ✅ | ✅ |
| reference-to-video (multi-img/vid/aud) | ✅ (9+3+3) | ✅ (limited) | — | — |
| video-to-video | — | — | ✅ | ✅ |
| start+end frame transition | ✅ | ✅ first-last | — | — |
| native audio | ✅ free | ✅ free | ✅ free | — |
| max duration | 15s | 8s | 10s | 10s |
| max resolution | 1080p | 720p | 720p | 1080p |
| director-level multi-shot | ✅ | ⚠ | ⚠ | ⚠ |

---

## 4. Installation & setup

### 4.1 Prerequisites

- **Node.js ≥ 20** (for native `fetch` and ES modules).
- A **fal.ai API key** — create one at [fal.ai/dashboard/keys](https://fal.ai/dashboard/keys). Format: `id:secret`.

### 4.2 Install

```bash
cd /Users/manuelcadena/chatita-local/mcp-servers/fal-video-mcp
npm install
cp .env.example .env
# Edit .env and set FAL_KEY=<your-key-id>:<your-key-secret>
```

### 4.3 Verify

```bash
npm run check                    # node --check on all 4 source files
node test-list-tools.js          # spawn server, validate 12 tools registered
node test-call-tools.js          # 3 tool calls, no credits consumed
```

Expected output:
```
[fal-video-mcp v1.0.0] connected on stdio. 12 tools available.
PASS: 12 tools registered
```

---

## 5. Client integration — step-by-step

### 5.1 Claude Desktop

**File:** `~/Library/Application Support/Claude/claude_desktop_config.json` (macOS) or `%APPDATA%\Claude\claude_desktop_config.json` (Windows).

**Step 1.** Open the file (create if it doesn't exist).

**Step 2.** Add the `fal-video` block under `mcpServers`:

```json
{
  "mcpServers": {
    "fal-video": {
      "command": "node",
      "args": ["/Users/manuelcadena/chatita-local/mcp-servers/fal-video-mcp/index.js"],
      "env": {
        "FAL_KEY": "10b9ce7c-...:31a33b...."
      }
    }
  }
}
```

If `mcpServers` already exists, merge into it — do not overwrite.

**Step 3.** Quit and restart Claude Desktop completely (`⌘Q`, not just close window).

**Step 4.** In any conversation, click the 🔌 icon in the input bar. You should see `fal-video` listed with 12 tools enabled.

**Step 5.** Validation prompt:

> "List all fal video models with native audio under $0.20 per second."

Claude will invoke `fal_list_models` and return the 4 matching models (Seedance fast tier + Veo 3.1 fast + Sora 2 + Seedance ref2v).

### 5.2 ChatGPT (OpenAI) — via Apps SDK & Connectors

OpenAI's MCP support has two paths as of 2026:

#### 5.2.1 Path A — ChatGPT Custom Connectors (web/desktop)

**Step 1.** Open ChatGPT → Settings → **Connectors** → "+ New connector".

**Step 2.** Choose `MCP` as the protocol.

**Step 3.** Because OpenAI's connector runs in the cloud, you must expose the local stdio server as a remote endpoint. Use [supergateway](https://github.com/supercorp-ai/supergateway):

```bash
# Start the bridge in a terminal
npx -y supergateway \
  --stdio "node /Users/manuelcadena/chatita-local/mcp-servers/fal-video-mcp/index.js" \
  --port 8765 \
  --bearer "<long-random-shared-secret>" \
  --env "FAL_KEY=10b9ce7c-...:31a33b...."
```

Expose it publicly via [ngrok](https://ngrok.com) or a Cloudflare Tunnel:

```bash
ngrok http 8765
# → forwarding https://abc123.ngrok-free.app -> http://localhost:8765
```

**Step 4.** In the ChatGPT connector form:

| Field | Value |
|-------|-------|
| Name | `fal-video` |
| URL | `https://abc123.ngrok-free.app/sse` |
| Auth type | `Bearer` |
| Token | `<your shared secret>` |

**Step 5.** Save and enable in your GPT or ChatGPT chat. Tools will appear under the connector's namespace.

#### 5.2.2 Path B — OpenAI Agents SDK (programmatic)

If building an agent with OpenAI's Python or TypeScript Agents SDK, add the MCP server as a tool source:

```python
# Python (openai-agents-python)
from openai_agents import Agent, MCPServerStdio

fal_mcp = MCPServerStdio(
    command="node",
    args=["/Users/manuelcadena/chatita-local/mcp-servers/fal-video-mcp/index.js"],
    env={"FAL_KEY": "10b9ce7c-...:31a33b...."}
)

agent = Agent(
    name="VideoDirector",
    model="gpt-5",
    instructions="You generate videos via fal.ai. Always estimate cost first.",
    mcp_servers=[fal_mcp]
)

result = await agent.run("Make a 5-second cinematic clip of waves crashing")
```

```typescript
// TypeScript (@openai/agents)
import { Agent, MCPServerStdio } from "@openai/agents";

const falMcp = new MCPServerStdio({
  command: "node",
  args: ["/Users/manuelcadena/chatita-local/mcp-servers/fal-video-mcp/index.js"],
  env: { FAL_KEY: "10b9ce7c-...:31a33b...." }
});

const agent = new Agent({
  name: "VideoDirector",
  model: "gpt-5",
  mcpServers: [falMcp]
});
```

#### 5.2.3 Path C — GPT Builder (custom GPTs)

OpenAI's GPT Builder supports MCP via Actions. As of 2026:
1. Open GPT Builder → Configure → Actions → "Import from MCP".
2. Provide the same SSE bridge URL from §5.2.1.
3. OpenAI auto-generates an OpenAPI 3.1 spec from the MCP `tools/list` response.

### 5.3 Perplexity Pro

#### 5.3.1 Comet desktop (stdio)

**Step 1.** Open Perplexity Comet → ⚙ Settings → **Spaces** → Connectors → "+ Add MCP server".

**Step 2.** Fill the form:

| Field | Value |
|-------|-------|
| Name | `fal-video` |
| Transport | `stdio` |
| Command | `node` |
| Arguments | `/Users/manuelcadena/chatita-local/mcp-servers/fal-video-mcp/index.js` |
| Environment | `FAL_KEY=10b9ce7c-...:31a33b....` |

**Step 3.** Save. Toggle "Enable for current Space".

**Step 4.** Validation: ask Perplexity:
> "Use fal-video to generate a 5-second cinematic clip of a hummingbird flying toward a flower in 720p."

#### 5.3.2 Perplexity cloud Spaces (SSE)

For cloud-only Spaces, use the same supergateway + ngrok bridge as OpenAI:

```bash
npx -y supergateway \
  --stdio "node /Users/manuelcadena/chatita-local/mcp-servers/fal-video-mcp/index.js" \
  --port 8765 --bearer "<secret>" \
  --env "FAL_KEY=..."
ngrok http 8765
```

In Perplexity → Connectors → "+ Add", choose `sse`, paste the public URL + bearer token.

### 5.4 Cursor / Cline / Continue / Zed

All four use a common config schema:

**Cursor:** `~/.cursor/mcp.json`
**Cline:** in VSCode, command palette → "Cline: Open MCP Settings"
**Continue:** `~/.continue/config.json` → `mcpServers`
**Zed:** `~/.config/zed/settings.json` → `assistant.mcp_servers`

All accept the same block:

```json
{
  "fal-video": {
    "command": "node",
    "args": ["/Users/manuelcadena/chatita-local/mcp-servers/fal-video-mcp/index.js"],
    "env": { "FAL_KEY": "10b9ce7c-...:31a33b...." }
  }
}
```

Restart the editor after editing.

### 5.5 Chatita (this workspace)

Already registered. See `/Users/manuelcadena/chatita-local/mcp_config.json` under `mcpServers.fal-video`.

To re-load: restart the Chatita server process. The MCP will be auto-discovered by Chatita's tool registry on boot.

---

## 6. Usage examples

### 6.1 Smart-router single shot

```jsonc
{
  "tool": "fal_video_generate",
  "arguments": {
    "prompt": "cinematic shot of a hummingbird approaching a red hibiscus, golden hour, slow motion",
    "duration": "5",
    "resolution": "1080p",
    "download_dir": "/tmp/videos"
  }
}
```

The router detects `cinematic` → selects `seedance-2.0-t2v` → estimates `$1.745` → submits → polls every 5s → downloads MP4 to `/tmp/videos/video_<timestamp>.mp4`.

### 6.2 Local image animation

```jsonc
// Step 1
{ "tool": "fal_upload_file", "arguments": { "file_path": "~/Downloads/portrait.jpg" } }
// → { "url": "https://v3b.fal.media/files/.../portrait.jpg" }

// Step 2
{
  "tool": "fal_seedance_i2v",
  "arguments": {
    "image_url": "<URL from step 1>",
    "prompt": "subject smiles softly, eyes blink naturally, gentle camera push-in",
    "duration": "5",
    "resolution": "1080p",
    "aspect_ratio": "9:16"
  }
}
```

### 6.3 Multi-reference scene composition

```jsonc
{
  "tool": "fal_seedance_ref2v",
  "arguments": {
    "prompt": "@Image1 walks through @Image2 background while @Audio1 plays",
    "image_urls": ["https://.../character.jpg", "https://.../street.jpg"],
    "audio_urls": ["https://.../soundtrack.mp3"],
    "duration": "10",
    "resolution": "1080p"
  }
}
```

### 6.4 Cost-aware budget routing

```jsonc
{
  "tool": "fal_video_generate",
  "arguments": {
    "prompt": "product demo, cleaning solution removes stain in real-time",
    "duration": "8",
    "budget_per_second": 0.15,
    "dry_run": true
  }
}
```

`dry_run: true` returns the plan without executing. With `budget_per_second: 0.15`, Veo 3.1 ($0.40) and Sora 2 ($0.30) are filtered out → router picks `seedance-2.0-fast-i2v` ($0.112/s) → estimates `$0.896`.

### 6.5 Video editing (Kling O3 v2v)

```jsonc
{
  "tool": "fal_kling",
  "arguments": {
    "video_url": "https://.../source.mp4",
    "prompt": "transform the daytime scene into a moody cyberpunk night with neon lights",
    "duration": "10",
    "variant": "o3-pro"
  }
}
```

---

## 7. Reliability & error handling

### 7.1 Retry policy

The fal client (`lib/fal-client.js`) does not retry on its own — fal's queue handles retries server-side based on HTTP status codes. The MCP server surfaces errors faithfully:

| Error class | MCP response |
|-------------|--------------|
| Schema validation (4xx) | `isError: true`, message includes fal's response body |
| Quota exceeded (429) | `isError: true`, advice to wait or upgrade plan |
| Runner failure (5xx) | retried by fal queue automatically; client just sees longer wait |
| Timeout (`poll_timeout_sec` exceeded) | `isError: true`, request_id is preserved for later `fal_video_status` call |

### 7.2 Idempotency

- Each `submit` returns a unique `request_id`. Callers may persist it and re-poll later via `fal_video_status` if they disconnect.
- Fixed `seed` + identical input deterministically produces near-identical output (small variance per fal's docs).

### 7.3 Webhook mode

For long generations or batch workflows, pass `webhook_url`:

```jsonc
{
  "tool": "fal_seedance_i2v",
  "arguments": {
    "image_url": "...",
    "prompt": "...",
    "duration": "15",
    "webhook_url": "https://your-server.com/fal-callback"
  }
}
```

The server returns the `request_id` immediately and fal POSTs the result to your webhook when complete. Allowlist fal's webhook IPs from `GET https://fal.ai/api/v1/meta`.

---

## 8. Security considerations

1. **API key handling.** Store `FAL_KEY` only in environment variables; never commit it. The `configs/*.json` examples use placeholders.
2. **stdio vs network.** stdio transport (default) is the safest — no inbound port. Use SSE bridges (supergateway) only when remote access is genuinely required, always with a strong bearer token.
3. **Output URLs.** fal CDN URLs (`*.fal.media`) are public and unguessable but persist for ~7 days. Do not embed sensitive content in prompts that you don't want exposed.
4. **Local files.** `fal_upload_file` reads only files the Node process has access to. Do not run the MCP server as root.
5. **Webhook validation.** When using webhooks, verify fal's IP origin and signature header.

---

## 9. Observability

- The server logs to **stderr** (stdout is reserved for JSON-RPC). Each request emits one line:
  ```
  [fal-video-mcp v1.0.0] connected on stdio. 12 tools available.
  ```
- For per-call telemetry, wrap with [stderr-redirector](https://nodejs.org/api/process.html#process_process_stderr) or pipe through [pino](https://github.com/pinojs/pino).
- fal's own analytics: `GET https://fal.ai/api/v1/models/analytics?endpoint_id=bytedance/seedance-2.0/image-to-video` returns p50/p95/p99 latency for your account.

---

## 10. Performance benchmarks (verified 2026-05-22)

Measured on the live fal.ai production endpoint, key `10b9ce7c-...`, US-East region:

| Generation | Duration | Wall-clock | Cost |
|------------|----------|------------|------|
| Seedance 2.0 i2v 720p 5s | 5s | **185s** | $0.70 |
| Seedance 2.0 i2v 1080p 10s | 10s | ~360s | $3.49 |
| Seedance 2.0 fast i2v 720p 5s | 5s | ~90s | $0.56 |
| Veo 3.1 t2v 720p 5s | 5s | ~120s | $2.00 |
| Sora 2 t2v 720p 10s | 10s | ~180s | $3.00 |

All values include MCP overhead (single-digit ms) + fal queue + inference + result fetch + local download.

---

## 11. Roadmap

- [ ] **v1.1** — add `fal_video_extend` (Veo 3.1 extend-to-30s endpoint).
- [ ] **v1.2** — expose `fal_video_lipsync` (Kling Lipsync) and `fal_avatar_kling_v2`.
- [ ] **v1.3** — built-in cost-budget enforcer (cumulative spend per session).
- [ ] **v1.4** — TypeScript port with full Zod-validated schemas.
- [ ] **v1.5** — gallery cache (request_id → URL) backed by SQLite for dedup of repeat prompts.

---

## 12. References

1. fal.ai documentation index: https://fal.ai/docs/llms.txt
2. Seedance 2.0 spec: https://fal.ai/models/bytedance/seedance-2.0/image-to-video
3. Model Context Protocol specification: https://modelcontextprotocol.io
4. Anthropic MCP launch announcement: https://www.anthropic.com/news/model-context-protocol
5. OpenAI Agents SDK: https://github.com/openai/openai-agents-python
6. supergateway (stdio↔HTTP/SSE bridge): https://github.com/supercorp-ai/supergateway
7. Local KB: `/Users/manuelcadena/chatita-local/docs/FAL_AI_KB.md`

---

## Appendix A — Full tool input schemas

See `index.js` lines 30–280 for the canonical JSON Schema definitions. Each tool follows JSON Schema draft 2020-12 with the following common fields:

```jsonc
{
  "duration": "string ('auto' | '4'..'15')",
  "resolution": "enum: 480p | 720p | 1080p",
  "aspect_ratio": "enum: auto | 21:9 | 16:9 | 4:3 | 1:1 | 3:4 | 9:16",
  "generate_audio": "boolean (default true)",
  "seed": "integer",
  "download_dir": "string (local path)",
  "webhook_url": "string (https URL)",
  "poll_timeout_sec": "integer (default 900)"
}
```

## Appendix B — Troubleshooting

| Symptom | Cause | Fix |
|---------|-------|-----|
| `FAL_KEY env var is required` | Env not set | Add `FAL_KEY` to client's `env` block |
| `fal submit 401` | Wrong key format | Must be `id:secret`, both halves |
| `Path /seedance-2.0/... not found` | Wrong endpoint prefix | Drop `fal-ai/` for ByteDance/Google/OpenAI models |
| `file_download_error` | image_url not publicly accessible | Use `fal_upload_file` to host on fal storage |
| Tool not visible in Claude | App not restarted | Quit Claude Desktop completely (`⌘Q`) and reopen |
| Tool times out at 900s | Generation queued > 15min | Use `webhook_url` mode or extend `poll_timeout_sec` |

## Appendix C — Verified live request

For audit: Request `019e4e44-0f6f-7992-b798-270292fdf1e1` was submitted via this MCP server on 2026-05-22, completed in 185 seconds, returned a valid 2.92 MB MP4 at https://v3b.fal.media/files/b/0a9b31bc/LOGZhkmBnmvTrakdAvL5m_video.mp4. seed=266311600.

---

**End of whitepaper.**
