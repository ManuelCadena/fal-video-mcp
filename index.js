#!/usr/bin/env node
/**
 * fal-video-mcp — Model Context Protocol server for fal.ai video generation.
 *
 * Transport: stdio (compatible with Claude Desktop, Perplexity, Chatita, AION).
 * Tools: 12 high-leverage video-generation primitives + smart router.
 *
 * Author: Manuel Cadena (manuelcadena.com)
 * License: MIT
 */

import dotenv from "dotenv";
dotenv.config();

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema
} from "@modelcontextprotocol/sdk/types.js";

import { MODELS, listModels, estimateCost } from "./lib/models.js";
import { plan, buildInput, selectModel } from "./lib/router.js";
import * as fal from "./lib/fal-client.js";

const VERSION = "1.0.0";

// ─────────────────────────────────────────────────────────────────
// Tool schemas (JSON Schema for MCP `inputSchema`)
// ─────────────────────────────────────────────────────────────────

const COMMON_VIDEO_PROPS = {
  duration: { type: "string", description: "Duration in seconds: 'auto' or '4'-'15'", default: "auto" },
  resolution: { type: "string", enum: ["480p", "720p", "1080p"], description: "Output resolution", default: "720p" },
  aspect_ratio: { type: "string", enum: ["auto", "21:9", "16:9", "4:3", "1:1", "3:4", "9:16"], default: "auto" },
  generate_audio: { type: "boolean", description: "Native audio generation (free, default true)", default: true },
  seed: { type: "integer", description: "Reproducibility seed" },
  download_dir: { type: "string", description: "Optional: local directory to save the resulting MP4" },
  webhook_url: { type: "string", description: "Optional: receive completion via webhook instead of polling" },
  poll_timeout_sec: { type: "integer", description: "Max time to wait for completion (default 900s)", default: 900 }
};

const TOOLS = [
  // ───── 1. Smart router ─────
  {
    name: "fal_video_generate",
    description: "Smart router: detects intent from your prompt, selects the optimal fal model (Seedance 2.0 / Veo 3.1 / Sora 2 / Kling) for the cost/quality target, and generates the video. Use this when you don't want to pick a specific model. Returns video URL + local file path.",
    inputSchema: {
      type: "object",
      required: ["prompt"],
      properties: {
        prompt: { type: "string", description: "Text describing the desired video. Add 'cinematic', 'fast', 'product', 'avatar', or 'realism' to influence routing." },
        image_url: { type: "string", description: "Optional: starting frame URL (auto-routes to image-to-video)" },
        image_urls: { type: "array", items: { type: "string" }, description: "Optional: multiple references → routes to reference-to-video (Seedance 2.0 ref2v)" },
        end_image_url: { type: "string", description: "Optional: ending frame URL for transitions (Seedance 2.0)" },
        video_url: { type: "string", description: "Optional: routes to video-to-video editing (Kling O3)" },
        mode_hint: { type: "string", enum: ["text-to-video", "image-to-video", "reference-to-video", "video-to-video"] },
        budget_per_second: { type: "number", description: "Max USD/sec willing to pay. Filters models above this." },
        prefer_audio: { type: "boolean", default: true, description: "Prefer models with native audio sync" },
        ...COMMON_VIDEO_PROPS,
        dry_run: { type: "boolean", default: false, description: "If true, return the plan + cost estimate WITHOUT generating." }
      }
    }
  },

  // ───── 2-6. Direct model tools ─────
  {
    name: "fal_seedance_i2v",
    description: "Seedance 2.0 Image-to-Video (ByteDance). PREFERRED for cinematic image animation with native audio. Animate a still image into a 4-15s video with synchronized audio, start+end frame control, and director-level camera. Cost: $0.065-$0.349/sec by resolution.",
    inputSchema: {
      type: "object",
      required: ["image_url", "prompt"],
      properties: {
        prompt: { type: "string", description: "Description of motion/action" },
        image_url: { type: "string", description: "Start frame URL (JPEG/PNG/WebP, ≤30 MB)" },
        end_image_url: { type: "string", description: "Optional end frame for transitions" },
        ...COMMON_VIDEO_PROPS
      }
    }
  },
  {
    name: "fal_seedance_t2v",
    description: "Seedance 2.0 Text-to-Video (ByteDance). Generate cinematic video from text only, with native audio. Supports multi-shot via 'Cut scene to...' in prompt.",
    inputSchema: {
      type: "object",
      required: ["prompt"],
      properties: {
        prompt: { type: "string" },
        ...COMMON_VIDEO_PROPS
      }
    }
  },
  {
    name: "fal_seedance_ref2v",
    description: "Seedance 2.0 Reference-to-Video. Generate from up to 9 images + 3 videos + 3 audios as references. Refer to them in prompt as @Image1, @Video1, @Audio1.",
    inputSchema: {
      type: "object",
      required: ["prompt"],
      properties: {
        prompt: { type: "string", description: "Use @Image1, @Video1, @Audio1 etc to reference inputs" },
        image_urls: { type: "array", items: { type: "string" }, maxItems: 9 },
        video_urls: { type: "array", items: { type: "string" }, maxItems: 3, description: "MP4/MOV, combined ≤15s, ≤50 MB total" },
        audio_urls: { type: "array", items: { type: "string" }, maxItems: 3, description: "MP3/WAV, combined ≤15s, requires ≥1 image/video" },
        ...COMMON_VIDEO_PROPS
      }
    }
  },
  {
    name: "fal_seedance_fast",
    description: "Seedance 2.0 Fast tier. ~20% cheaper and faster, capped at 720p. Best for previews, drafts, A/B testing. Auto-picks i2v if image_url provided, else t2v.",
    inputSchema: {
      type: "object",
      required: ["prompt"],
      properties: {
        prompt: { type: "string" },
        image_url: { type: "string", description: "If provided, uses fast/image-to-video" },
        end_image_url: { type: "string" },
        duration: { type: "string", default: "auto" },
        resolution: { type: "string", enum: ["480p", "720p"], default: "720p" },
        aspect_ratio: COMMON_VIDEO_PROPS.aspect_ratio,
        generate_audio: { type: "boolean", default: true },
        seed: { type: "integer" },
        download_dir: { type: "string" },
        poll_timeout_sec: { type: "integer", default: 600 }
      }
    }
  },
  {
    name: "fal_veo3",
    description: "Veo 3.1 (Google DeepMind). Highest-fidelity premium model with native audio. Use for top-quality realism. Modes: t2v, i2v, fast. Cost: $0.20-0.40/sec.",
    inputSchema: {
      type: "object",
      required: ["prompt"],
      properties: {
        prompt: { type: "string" },
        image_url: { type: "string", description: "If provided, uses image-to-video mode" },
        variant: { type: "string", enum: ["standard", "fast"], default: "standard" },
        ...COMMON_VIDEO_PROPS
      }
    }
  },
  {
    name: "fal_sora2",
    description: "Sora 2 (OpenAI). State-of-the-art generation with rich detail and native audio. Modes: t2v, i2v, v2v. Cost: ~$0.30/sec at 720p.",
    inputSchema: {
      type: "object",
      required: ["prompt"],
      properties: {
        prompt: { type: "string" },
        image_url: { type: "string" },
        video_url: { type: "string", description: "For v2v editing" },
        ...COMMON_VIDEO_PROPS
      }
    }
  },
  {
    name: "fal_kling",
    description: "Kling 2.5 Turbo Pro / O3 Pro (Kuaishou). Best for motion fluidity at 1080p. Modes: i2v, t2v, v2v. Cost: $0.168/sec.",
    inputSchema: {
      type: "object",
      required: ["prompt"],
      properties: {
        prompt: { type: "string" },
        image_url: { type: "string" },
        video_url: { type: "string", description: "For v2v editing (uses O3 Pro)" },
        variant: { type: "string", enum: ["2.5-turbo-pro", "o3-pro"], default: "2.5-turbo-pro" },
        negative_prompt: { type: "string" },
        cfg_scale: { type: "number" },
        ...COMMON_VIDEO_PROPS
      }
    }
  },

  // ───── 9-12. Utility tools ─────
  {
    name: "fal_video_estimate_cost",
    description: "Estimate cost of a generation BEFORE running. Uses local pricing table (verified 2026-05-22).",
    inputSchema: {
      type: "object",
      required: ["model_id"],
      properties: {
        model_id: { type: "string", description: "e.g. seedance-2.0-i2v, veo-3.1-i2v, sora-2-t2v" },
        duration_sec: { type: "number", default: 5 },
        resolution: { type: "string", default: "720p" }
      }
    }
  },
  {
    name: "fal_video_status",
    description: "Check status of a previously-submitted request. Returns IN_QUEUE / IN_PROGRESS / COMPLETED / FAILED. If completed, also fetches the result.",
    inputSchema: {
      type: "object",
      required: ["status_url"],
      properties: {
        status_url: { type: "string", description: "From submit response" },
        response_url: { type: "string", description: "Optional: if provided and status=COMPLETED, fetch result" },
        with_logs: { type: "boolean", default: true }
      }
    }
  },
  {
    name: "fal_upload_file",
    description: "Upload a local image/video/audio file to fal storage and return a public URL. Use this to feed local files into image_url, video_url, audio_url fields.",
    inputSchema: {
      type: "object",
      required: ["file_path"],
      properties: {
        file_path: { type: "string", description: "Absolute path or ~/relative path on this machine" }
      }
    }
  },
  {
    name: "fal_list_models",
    description: "List available fal video models with capabilities and pricing. Filter by mode, family, audio, or budget.",
    inputSchema: {
      type: "object",
      properties: {
        mode: { type: "string", enum: ["text-to-video", "image-to-video", "reference-to-video", "video-to-video"] },
        family: { type: "string", enum: ["seedance", "veo", "sora", "kling"] },
        audio_required: { type: "boolean" },
        max_cost_per_sec: { type: "number" }
      }
    }
  }
];

// ─────────────────────────────────────────────────────────────────
// Tool handlers
// ─────────────────────────────────────────────────────────────────

const handlers = {
  async fal_video_generate(args) {
    const p = plan(args);
    if (args.dry_run) {
      return { plan: p, dry_run: true };
    }
    const r = await fal.runAndWait(p.endpoint, p.input, {
      webhookUrl: args.webhook_url,
      timeoutMs: (args.poll_timeout_sec || 900) * 1000,
      downloadDir: args.download_dir
    });
    return {
      ...r,
      plan: p
    };
  },

  async fal_seedance_i2v(args) {
    const modelId = "seedance-2.0-i2v";
    const input = buildInput(modelId, args);
    const cost = estimateCost(modelId, Number(args.duration) || 5, args.resolution || "720p");
    const r = await fal.runAndWait(MODELS[modelId].endpoint, input, {
      webhookUrl: args.webhook_url,
      timeoutMs: (args.poll_timeout_sec || 900) * 1000,
      downloadDir: args.download_dir
    });
    return { model_id: modelId, estimated_cost_usd: cost, ...r };
  },

  async fal_seedance_t2v(args) {
    const modelId = "seedance-2.0-t2v";
    const input = buildInput(modelId, args);
    const cost = estimateCost(modelId, Number(args.duration) || 5, args.resolution || "720p");
    const r = await fal.runAndWait(MODELS[modelId].endpoint, input, {
      webhookUrl: args.webhook_url,
      timeoutMs: (args.poll_timeout_sec || 900) * 1000,
      downloadDir: args.download_dir
    });
    return { model_id: modelId, estimated_cost_usd: cost, ...r };
  },

  async fal_seedance_ref2v(args) {
    const modelId = "seedance-2.0-ref2v";
    const input = buildInput(modelId, args);
    const cost = estimateCost(modelId, Number(args.duration) || 5, args.resolution || "720p");
    const r = await fal.runAndWait(MODELS[modelId].endpoint, input, {
      webhookUrl: args.webhook_url,
      timeoutMs: (args.poll_timeout_sec || 900) * 1000,
      downloadDir: args.download_dir
    });
    return { model_id: modelId, estimated_cost_usd: cost, ...r };
  },

  async fal_seedance_fast(args) {
    const modelId = args.image_url ? "seedance-2.0-fast-i2v" : "seedance-2.0-fast-t2v";
    const input = buildInput(modelId, args);
    const cost = estimateCost(modelId, Number(args.duration) || 5, args.resolution || "720p");
    const r = await fal.runAndWait(MODELS[modelId].endpoint, input, {
      timeoutMs: (args.poll_timeout_sec || 600) * 1000,
      downloadDir: args.download_dir
    });
    return { model_id: modelId, estimated_cost_usd: cost, ...r };
  },

  async fal_veo3(args) {
    let modelId;
    if (args.variant === "fast") modelId = "veo-3.1-fast";
    else if (args.image_url) modelId = "veo-3.1-i2v";
    else modelId = "veo-3.1-t2v";
    const input = buildInput(modelId, args);
    const cost = estimateCost(modelId, Number(args.duration) || 5, "720p");
    const r = await fal.runAndWait(MODELS[modelId].endpoint, input, {
      timeoutMs: (args.poll_timeout_sec || 900) * 1000,
      downloadDir: args.download_dir
    });
    return { model_id: modelId, estimated_cost_usd: cost, ...r };
  },

  async fal_sora2(args) {
    let modelId;
    if (args.video_url) modelId = "sora-2-i2v"; // v2v variant — fallback to i2v shape
    else if (args.image_url) modelId = "sora-2-i2v";
    else modelId = "sora-2-t2v";
    const input = buildInput(modelId, args);
    if (args.video_url) input.video_url = args.video_url;
    const cost = estimateCost(modelId, Number(args.duration) || 5, "720p");
    const r = await fal.runAndWait(MODELS[modelId].endpoint, input, {
      timeoutMs: (args.poll_timeout_sec || 900) * 1000,
      downloadDir: args.download_dir
    });
    return { model_id: modelId, estimated_cost_usd: cost, ...r };
  },

  async fal_kling(args) {
    let modelId;
    if (args.video_url) modelId = "kling-o3-pro-v2v";
    else if (args.variant === "o3-pro") modelId = "kling-o3-pro-t2v";
    else modelId = "kling-2.5-turbo-pro-i2v";
    const input = buildInput(modelId, args);
    const cost = estimateCost(modelId, Number(args.duration) || 5, "1080p");
    const r = await fal.runAndWait(MODELS[modelId].endpoint, input, {
      timeoutMs: (args.poll_timeout_sec || 900) * 1000,
      downloadDir: args.download_dir
    });
    return { model_id: modelId, estimated_cost_usd: cost, ...r };
  },

  async fal_video_estimate_cost(args) {
    const cost = estimateCost(args.model_id, args.duration_sec || 5, args.resolution || "720p");
    const m = MODELS[args.model_id];
    return {
      model_id: args.model_id,
      model_name: m?.name,
      duration_sec: args.duration_sec || 5,
      resolution: args.resolution || "720p",
      estimated_cost_usd: cost,
      pricing_per_sec: m?.pricing_per_sec
    };
  },

  async fal_video_status(args) {
    const status = await fal.getStatus(args.status_url, { withLogs: args.with_logs !== false });
    let result = null;
    if (args.response_url && status.status === "COMPLETED") {
      try { result = await fal.getResult(args.response_url); } catch (e) { result = { error: e.message }; }
    }
    return { status, result };
  },

  async fal_upload_file(args) {
    return await fal.uploadFile(args.file_path);
  },

  async fal_list_models(args) {
    return { models: listModels(args || {}) };
  }
};

// ─────────────────────────────────────────────────────────────────
// MCP server boot
// ─────────────────────────────────────────────────────────────────

const server = new Server(
  { name: "fal-video-mcp", version: VERSION },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: TOOLS
}));

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const name = req.params.name;
  const args = req.params.arguments || {};
  const fn = handlers[name];
  if (!fn) {
    return {
      content: [{ type: "text", text: `Unknown tool: ${name}` }],
      isError: true
    };
  }
  try {
    const result = await fn(args);
    return {
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }]
    };
  } catch (err) {
    return {
      content: [{ type: "text", text: `Error in ${name}: ${err.message}\n${err.stack || ""}` }],
      isError: true
    };
  }
});

const transport = new StdioServerTransport();
await server.connect(transport);
// Log to stderr only (stdout is reserved for MCP protocol)
process.stderr.write(`[fal-video-mcp v${VERSION}] connected on stdio. ${TOOLS.length} tools available.\n`);
