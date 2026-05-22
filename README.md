# fal-video-mcp

> **Production-grade MCP server for fal.ai video generation.**
> Smart routing across Seedance 2.0, Veo 3.1, Sora 2, and Kling — usable from Claude Desktop, Perplexity Pro, Chatita, AION, or any MCP client.

[![Node](https://img.shields.io/badge/node-≥20-green)](https://nodejs.org) [![MCP](https://img.shields.io/badge/MCP-1.x-blue)](https://modelcontextprotocol.io) [![License](https://img.shields.io/badge/license-MIT-orange)]()

---

## ✨ Why this exists

You want to generate videos from any LLM client, but each fal.ai model has a different schema, different pricing, different latency, and different sweet spot. This MCP server abstracts all that into **12 high-leverage tools** with a built-in PhD-level routing engine that:

1. **Detects intent** from your prompt (cinematic, product, fast, premium, video-edit, multi-shot…).
2. **Selects the optimal model** balancing quality, audio support, resolution, and budget.
3. **Estimates cost before running** so you never get surprised by a $3.49 bill.
4. **Submits + polls + downloads** the result automatically.

Built and tested live with Manny's preferred model: **Seedance 2.0 (ByteDance)**.

---

## 🛠 Tools (12)

| Tool | Purpose |
|---|---|
| `fal_video_generate` | **Smart router**. Pick best model from intent + return MP4. |
| `fal_seedance_i2v` | Seedance 2.0 image-to-video (preferred) |
| `fal_seedance_t2v` | Seedance 2.0 text-to-video |
| `fal_seedance_ref2v` | Seedance 2.0 reference-to-video (9 imgs + 3 vids + 3 auds) |
| `fal_seedance_fast` | Fast tier (~20% cheaper, 720p cap) |
| `fal_veo3` | Veo 3.1 (standard / fast) |
| `fal_sora2` | Sora 2 (t2v / i2v / v2v) |
| `fal_kling` | Kling 2.5 Turbo Pro / O3 Pro |
| `fal_video_estimate_cost` | Pre-flight cost estimate |
| `fal_video_status` | Poll a request_id + fetch result |
| `fal_upload_file` | Upload local file → public fal URL |
| `fal_list_models` | Filter catalog by mode/family/budget/audio |

---

## 🚀 Install

```bash
cd /Users/manuelcadena/chatita-local/mcp-servers/fal-video-mcp
npm install
cp .env.example .env  # then edit .env with your FAL_KEY
```

Smoke test:
```bash
npm run check        # syntax of all files
node test-list-tools.js   # spawns server, validates 12 tools
node test-call-tools.js   # invokes 3 tools (no credits consumed)
```

---

## 🔌 Connecting clients

### 1) Claude Desktop (macOS)

Edit `~/Library/Application Support/Claude/claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "fal-video": {
      "command": "node",
      "args": ["/Users/manuelcadena/chatita-local/mcp-servers/fal-video-mcp/index.js"],
      "env": { "FAL_KEY": "your-fal-key" }
    }
  }
}
```

Restart Claude Desktop. The 12 tools appear under the 🔌 icon.

### 2) Chatita (local)

Add to `/Users/manuelcadena/chatita-local/mcp_config.json` under `mcpServers`:

```json
"fal-video": {
  "command": "node",
  "args": ["/Users/manuelcadena/chatita-local/mcp-servers/fal-video-mcp/index.js"],
  "env": { "FAL_KEY": "${FAL_API_KEY}" }
}
```

Restart Chatita.

### 3) AION

Add to `/Users/manuelcadena/My Drive/Manuel Cadena/New Life/APPS/AION/chatita-openclaw-workspace/aion-agent/.env`:
```
FAL_KEY=...
```

Then in AION's `mcp.json` (or equivalent server config), add the same stdio block as Chatita.

### 4) Perplexity Pro

See `configs/perplexity.md` — supports both stdio (local Comet) and SSE (remote via supergateway).

### 5) Any other MCP client (Cursor, Cline, Continue, Zed, etc.)

Use the same stdio config:
```bash
node /Users/manuelcadena/chatita-local/mcp-servers/fal-video-mcp/index.js
```

with `FAL_KEY` in env.

---

## 🎬 Example flows

### A) "Just generate a video, decide for me"

```jsonc
// Tool call: fal_video_generate
{
  "prompt": "cinematic shot of waves crashing on a rocky cliff at golden hour",
  "duration": "8",
  "resolution": "1080p"
}
```

The router detects `cinematic` → picks `seedance-2.0-t2v`, estimates $2.79, generates, downloads to `/tmp/fal-video-mcp/`. Returns:
```json
{ "request_id": "...", "result": { "video": { "url": "..." } }, "local_file": { "path": "/tmp/.../video.mp4" } }
```

### B) "Animate this local image"

```jsonc
// Step 1: upload
{ "tool": "fal_upload_file", "arguments": { "file_path": "~/Downloads/cat.jpg" } }
// → returns { "url": "https://..." }

// Step 2: generate
{
  "tool": "fal_seedance_i2v",
  "arguments": {
    "image_url": "<url from step 1>",
    "prompt": "the cat slowly turns its head, fur ruffling in a gentle breeze",
    "duration": "5",
    "resolution": "1080p",
    "aspect_ratio": "16:9"
  }
}
```

### C) "Multi-reference scene"

```jsonc
{
  "tool": "fal_seedance_ref2v",
  "arguments": {
    "prompt": "@Image1 walks toward @Image2 while @Audio1 plays",
    "image_urls": ["https://.../character.jpg", "https://.../destination.jpg"],
    "audio_urls": ["https://.../soundtrack.mp3"],
    "duration": "10",
    "resolution": "1080p"
  }
}
```

### D) "Estimate before running"

```jsonc
{
  "tool": "fal_video_estimate_cost",
  "arguments": { "model_id": "seedance-2.0-i2v", "duration_sec": 10, "resolution": "1080p" }
}
// → { "estimated_cost_usd": 3.49 }
```

Or use `fal_video_generate` with `"dry_run": true` to see the full plan without executing.

---

## 💰 Pricing (verified 2026-05-22)

| Model | 480p | 720p | 1080p |
|---|---|---|---|
| Seedance 2.0 | $0.065/s | $0.140/s | $0.349/s |
| Seedance 2.0 Fast | $0.052/s | $0.112/s | — |
| Veo 3.1 | — | $0.40/s | — |
| Veo 3.1 Fast | — | $0.20/s | — |
| Sora 2 | — | $0.30/s | — |
| Kling 2.5 / O3 Pro | — | — | $0.168/s |

*Audio sync is **free** on all Seedance / Veo / Sora endpoints.*

---

## 🧠 Smart router intent matrix

| Prompt keyword | Detected intent | Model selected |
|---|---|---|
| "cinematic", "film", "epic" | cinematic | Seedance 2.0 i2v |
| "fast", "preview", "quick" | fast | Seedance 2.0 Fast |
| "premium", "4k", "highest" | premium | Veo 3.1 |
| "product", "e-commerce" | product | Seedance 2.0 i2v |
| "avatar", "talking-head" | talking-head | Seedance 2.0 i2v |
| "remix", "edit video" | video-edit | Kling O3 Pro v2v |
| (multi-shot prompt) | multi-shot | Seedance 2.0 t2v |

Override anytime with `mode_hint`, `budget_per_second`, or call a specific tool.

---

## 🛡 Reliability

- Native fetch (Node 20+); no axios chain dependencies.
- Polling backoff: 5s default (configurable).
- Timeout: 15 min default (`poll_timeout_sec`).
- Webhook support: pass `webhook_url` to skip polling.
- All errors are surfaced as `isError: true` MCP responses.

---

## 📁 Project layout

```
fal-video-mcp/
├── index.js              # MCP stdio server + 12 tool handlers
├── lib/
│   ├── models.js         # Catalog (single source of truth)
│   ├── fal-client.js     # Submit/poll/result/upload helpers
│   └── router.js         # Intent detection + model selection
├── configs/
│   ├── claude_desktop.json
│   ├── chatita_mcp_config.json
│   └── perplexity.md
├── test-list-tools.js    # Smoke: tools/list
├── test-call-tools.js    # Smoke: tools/call (no credits)
├── package.json
├── .env.example
└── README.md
```

---

## 🔬 Verified end-to-end

- Live request `019e4e44-0f6f-7992-b798-270292fdf1e1` → completed in 185 s, 720p/5s, 2.92 MB output.
- Result: https://v3b.fal.media/files/b/0a9b31bc/LOGZhkmBnmvTrakdAvL5m_video.mp4

---

## 📚 References

- [fal.ai docs index](https://fal.ai/docs/llms.txt)
- [Seedance 2.0 spec](https://fal.ai/models/bytedance/seedance-2.0/image-to-video)
- [MCP specification](https://modelcontextprotocol.io)
- Local KB: `/Users/manuelcadena/chatita-local/docs/FAL_AI_KB.md`

---

## License

MIT — Manuel Cadena, 2026.
