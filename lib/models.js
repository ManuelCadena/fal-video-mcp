/**
 * fal.ai Video Model Catalog
 * Single source of truth for endpoints, pricing, capabilities, schemas.
 * Verified against fal.ai/docs/llms.txt and fal.ai/learn/tools/* (2026-05-22).
 */

export const MODELS = {
  // ─────────────────────────────────────────────────────────────
  // SEEDANCE 2.0 (ByteDance) — preferred per Manny
  // ─────────────────────────────────────────────────────────────
  "seedance-2.0-i2v": {
    endpoint: "bytedance/seedance-2.0/image-to-video",
    family: "seedance",
    name: "Seedance 2.0 — Image-to-Video",
    vendor: "ByteDance",
    mode: "image-to-video",
    requires: ["image_url", "prompt"],
    optional: ["end_image_url", "resolution", "duration", "aspect_ratio", "generate_audio", "seed"],
    resolutions: ["480p", "720p", "1080p"],
    durations: ["auto", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14", "15"],
    aspect_ratios: ["auto", "21:9", "16:9", "4:3", "1:1", "3:4", "9:16"],
    audio_native: true,
    pricing_per_sec: { "480p": 0.065, "720p": 0.140, "1080p": 0.349 },
    avg_latency_sec: { "5": 180, "10": 360 },
    strengths: ["cinematic", "audio-sync", "physics", "multi-shot", "director-camera"],
    notes: "Top-tier i2v. Audio gratis. Soporta start+end frame para transiciones controladas."
  },
  "seedance-2.0-t2v": {
    endpoint: "bytedance/seedance-2.0/text-to-video",
    family: "seedance",
    name: "Seedance 2.0 — Text-to-Video",
    vendor: "ByteDance",
    mode: "text-to-video",
    requires: ["prompt"],
    optional: ["resolution", "duration", "aspect_ratio", "generate_audio", "seed"],
    resolutions: ["480p", "720p", "1080p"],
    durations: ["auto", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14", "15"],
    aspect_ratios: ["auto", "21:9", "16:9", "4:3", "1:1", "3:4", "9:16"],
    audio_native: true,
    pricing_per_sec: { "480p": 0.065, "720p": 0.140, "1080p": 0.349 },
    avg_latency_sec: { "5": 180, "10": 360 },
    strengths: ["cinematic", "audio-sync", "physics", "multi-shot"],
    notes: "Genera escenas completas desde texto. Soporta multi-shot con 'Cut scene to...'"
  },
  "seedance-2.0-ref2v": {
    endpoint: "bytedance/seedance-2.0/reference-to-video",
    family: "seedance",
    name: "Seedance 2.0 — Reference-to-Video",
    vendor: "ByteDance",
    mode: "reference-to-video",
    requires: ["prompt"],
    optional: ["image_urls", "video_urls", "audio_urls", "resolution", "duration", "aspect_ratio", "generate_audio", "seed"],
    resolutions: ["480p", "720p", "1080p"],
    durations: ["auto", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14", "15"],
    aspect_ratios: ["auto", "21:9", "16:9", "4:3", "1:1", "3:4", "9:16"],
    audio_native: true,
    pricing_per_sec: { "480p": 0.065, "720p": 0.140, "1080p": 0.349 },
    multi_modal_limits: { images: 9, videos: 3, audios: 3, total_files: 12, video_duration_sec: 15, audio_duration_sec: 15 },
    strengths: ["multi-reference", "character-consistency", "scene-composition"],
    notes: "Hasta 9 imgs + 3 videos + 3 audios. Refer en prompt como @Image1, @Video1, @Audio1."
  },
  "seedance-2.0-fast-i2v": {
    endpoint: "bytedance/seedance-2.0/fast/image-to-video",
    family: "seedance",
    name: "Seedance 2.0 Fast — Image-to-Video",
    vendor: "ByteDance",
    mode: "image-to-video",
    requires: ["image_url", "prompt"],
    optional: ["end_image_url", "resolution", "duration", "aspect_ratio", "generate_audio", "seed"],
    resolutions: ["480p", "720p"],
    durations: ["auto", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14", "15"],
    aspect_ratios: ["auto", "21:9", "16:9", "4:3", "1:1", "3:4", "9:16"],
    audio_native: true,
    pricing_per_sec: { "480p": 0.052, "720p": 0.112 },
    avg_latency_sec: { "5": 90, "10": 180 },
    strengths: ["fast", "cost-efficient"],
    notes: "20% más barato y rápido. Cap 720p."
  },
  "seedance-2.0-fast-t2v": {
    endpoint: "bytedance/seedance-2.0/fast/text-to-video",
    family: "seedance",
    name: "Seedance 2.0 Fast — Text-to-Video",
    vendor: "ByteDance",
    mode: "text-to-video",
    requires: ["prompt"],
    optional: ["resolution", "duration", "aspect_ratio", "generate_audio", "seed"],
    resolutions: ["480p", "720p"],
    durations: ["auto", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14", "15"],
    aspect_ratios: ["auto", "21:9", "16:9", "4:3", "1:1", "3:4", "9:16"],
    audio_native: true,
    pricing_per_sec: { "480p": 0.052, "720p": 0.112 },
    avg_latency_sec: { "5": 90, "10": 180 },
    strengths: ["fast", "cost-efficient"],
    notes: "20% más barato y rápido. Cap 720p."
  },

  // ─────────────────────────────────────────────────────────────
  // VEO 3.1 (Google DeepMind)
  // ─────────────────────────────────────────────────────────────
  "veo-3.1-t2v": {
    endpoint: "fal-ai/veo3.1",
    family: "veo",
    name: "Veo 3.1 — Text-to-Video",
    vendor: "Google",
    mode: "text-to-video",
    requires: ["prompt"],
    optional: ["aspect_ratio", "duration", "generate_audio", "seed"],
    resolutions: ["720p"],
    durations: ["4", "5", "6", "7", "8"],
    aspect_ratios: ["16:9", "9:16"],
    audio_native: true,
    pricing_per_sec: { "720p": 0.40 },
    strengths: ["fidelity", "realism", "audio-sync", "world-model"],
    notes: "Highest fidelity overall. Premium pricing."
  },
  "veo-3.1-i2v": {
    endpoint: "fal-ai/veo3.1/image-to-video",
    family: "veo",
    name: "Veo 3.1 — Image-to-Video",
    vendor: "Google",
    mode: "image-to-video",
    requires: ["image_url", "prompt"],
    optional: ["aspect_ratio", "duration", "generate_audio", "seed"],
    resolutions: ["720p"],
    durations: ["4", "5", "6", "7", "8"],
    aspect_ratios: ["16:9", "9:16"],
    audio_native: true,
    pricing_per_sec: { "720p": 0.40 },
    strengths: ["fidelity", "realism", "audio-sync"]
  },
  "veo-3.1-fast": {
    endpoint: "fal-ai/veo3.1/fast",
    family: "veo",
    name: "Veo 3.1 Fast",
    vendor: "Google",
    mode: "text-to-video",
    requires: ["prompt"],
    optional: ["aspect_ratio", "duration", "generate_audio", "seed"],
    resolutions: ["720p"],
    durations: ["4", "5", "6", "7", "8"],
    audio_native: true,
    pricing_per_sec: { "720p": 0.20 },
    strengths: ["fast", "cost-efficient", "fidelity"]
  },

  // ─────────────────────────────────────────────────────────────
  // SORA 2 (OpenAI)
  // ─────────────────────────────────────────────────────────────
  "sora-2-t2v": {
    endpoint: "fal-ai/sora-2/text-to-video",
    family: "sora",
    name: "Sora 2 — Text-to-Video",
    vendor: "OpenAI",
    mode: "text-to-video",
    requires: ["prompt"],
    optional: ["aspect_ratio", "duration", "seed"],
    resolutions: ["720p"],
    durations: ["5", "10"],
    audio_native: true,
    pricing_per_sec: { "720p": 0.30 },
    strengths: ["dynamic", "rich-detail", "natural-language"]
  },
  "sora-2-i2v": {
    endpoint: "fal-ai/sora-2/image-to-video",
    family: "sora",
    name: "Sora 2 — Image-to-Video",
    vendor: "OpenAI",
    mode: "image-to-video",
    requires: ["image_url", "prompt"],
    optional: ["aspect_ratio", "duration", "seed"],
    resolutions: ["720p"],
    durations: ["5", "10"],
    audio_native: true,
    pricing_per_sec: { "720p": 0.30 },
    strengths: ["dynamic", "rich-detail"]
  },

  // ─────────────────────────────────────────────────────────────
  // KLING (Kuaishou)
  // ─────────────────────────────────────────────────────────────
  "kling-2.5-turbo-pro-i2v": {
    endpoint: "fal-ai/kling-video/v2.5-turbo/pro/image-to-video",
    family: "kling",
    name: "Kling 2.5 Turbo Pro — Image-to-Video",
    vendor: "Kuaishou",
    mode: "image-to-video",
    requires: ["image_url", "prompt"],
    optional: ["duration", "aspect_ratio", "negative_prompt", "cfg_scale"],
    resolutions: ["1080p"],
    durations: ["5", "10"],
    aspect_ratios: ["16:9", "9:16", "1:1"],
    audio_native: false,
    pricing_per_sec: { "1080p": 0.168 },
    strengths: ["motion-fluidity", "cinematic", "prompt-precision"]
  },
  "kling-o3-pro-t2v": {
    endpoint: "fal-ai/kling-video/o3/pro/text-to-video",
    family: "kling",
    name: "Kling O3 Pro — Text-to-Video",
    vendor: "Kuaishou",
    mode: "text-to-video",
    requires: ["prompt"],
    optional: ["duration", "aspect_ratio"],
    resolutions: ["1080p"],
    durations: ["5", "10"],
    audio_native: false,
    pricing_per_sec: { "1080p": 0.168 },
    strengths: ["realism", "complex-motion"]
  },
  "kling-o3-pro-v2v": {
    endpoint: "fal-ai/kling-video/o3/pro/video-to-video",
    family: "kling",
    name: "Kling O3 Pro — Video-to-Video",
    vendor: "Kuaishou",
    mode: "video-to-video",
    requires: ["video_url", "prompt"],
    audio_native: false,
    pricing_per_sec: { "1080p": 0.168 },
    strengths: ["video-edit", "style-transfer"]
  }
};

/**
 * Compute estimated cost for a generation request.
 * Returns USD float.
 */
export function estimateCost(modelId, durationSec, resolution = "720p") {
  const model = MODELS[modelId];
  if (!model) throw new Error(`Unknown model: ${modelId}`);
  const rate = model.pricing_per_sec?.[resolution];
  if (!rate) {
    const fallback = Object.values(model.pricing_per_sec || {})[0];
    if (!fallback) return null;
    return +(fallback * Number(durationSec || 5)).toFixed(4);
  }
  return +(rate * Number(durationSec || 5)).toFixed(4);
}

/**
 * List models filtered by capability.
 */
export function listModels({ mode, family, max_cost_per_sec, audio_required } = {}) {
  return Object.entries(MODELS)
    .filter(([_, m]) => !mode || m.mode === mode)
    .filter(([_, m]) => !family || m.family === family)
    .filter(([_, m]) => audio_required == null || m.audio_native === audio_required)
    .filter(([_, m]) => {
      if (!max_cost_per_sec) return true;
      const minRate = Math.min(...Object.values(m.pricing_per_sec || { x: Infinity }));
      return minRate <= max_cost_per_sec;
    })
    .map(([id, m]) => ({
      id, endpoint: m.endpoint, name: m.name, vendor: m.vendor, mode: m.mode,
      pricing_per_sec: m.pricing_per_sec, strengths: m.strengths,
      audio_native: m.audio_native
    }));
}
