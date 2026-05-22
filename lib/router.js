/**
 * Smart router: maps user intent → optimal fal model + parameters.
 * Heuristics tuned for highest cost-quality ratio per task type.
 */

import { MODELS, estimateCost } from "./models.js";

const TYPE_RULES = [
  // [regex, intent_type]
  [/\b(avatar|talking[-\s]?head|lip[-\s]?sync|spokesperson)\b/i, "talking-head"],
  [/\b(product|e[-\s]?commerce|catalog|unboxing|demo|showcase)\b/i, "product"],
  [/\b(cinematic|cinemat|film|movie|trailer|epic|dramatic|dramát|pel[ií]cula)\b/i, "cinematic"],
  [/\b(quick|r[áa]pid|fast|simple|short|corto|preview|test)\b/i, "fast"],
  [/\b(4k|ultra|highest|premium|professional|profesional|top[-\s]?tier|mejor)\b/i, "premium"],
  [/\b(realism|realistic|real[-\s]?life|natural|photoreal)\b/i, "realism"],
  [/\b(multi[-\s]?shot|cut to|escena|scene|secuencia)\b/i, "multi-shot"],
  [/\b(edit|remix|video[-\s]?to[-\s]?video|v2v|modificar)\b/i, "video-edit"]
];

const ROUTING = {
  // intent → [model_id_priority_list]
  "talking-head":   ["seedance-2.0-i2v", "veo-3.1-i2v"],
  "product":        ["seedance-2.0-i2v", "kling-2.5-turbo-pro-i2v"],
  "cinematic":      ["seedance-2.0-i2v", "veo-3.1-i2v", "kling-2.5-turbo-pro-i2v"],
  "fast":           ["seedance-2.0-fast-i2v", "veo-3.1-fast"],
  "premium":        ["veo-3.1-i2v", "seedance-2.0-i2v", "sora-2-i2v"],
  "realism":        ["veo-3.1-i2v", "sora-2-i2v", "seedance-2.0-i2v"],
  "multi-shot":     ["seedance-2.0-t2v", "seedance-2.0-i2v"],
  "video-edit":     ["kling-o3-pro-v2v", "sora-2-i2v"],
  "general-i2v":    ["seedance-2.0-i2v", "veo-3.1-i2v", "kling-2.5-turbo-pro-i2v"],
  "general-t2v":    ["seedance-2.0-t2v", "veo-3.1-t2v", "sora-2-t2v"],
  "general-ref2v":  ["seedance-2.0-ref2v"]
};

/**
 * Detect intent from prompt + provided inputs.
 */
export function detectIntent({ prompt = "", image_url, image_urls, video_url, mode_hint }) {
  // 1) Hard mode hint wins
  if (mode_hint === "video-to-video" || video_url) return "video-edit";
  if (mode_hint === "reference-to-video" || (Array.isArray(image_urls) && image_urls.length > 1)) return "general-ref2v";

  // 2) Prompt-based detection
  for (const [rx, t] of TYPE_RULES) {
    if (rx.test(prompt)) {
      if (t === "video-edit" && !video_url && !image_url) continue;
      return t;
    }
  }

  // 3) Default by available modality
  if (image_url) return "general-i2v";
  return "general-t2v";
}

/**
 * Select the best model given intent + constraints.
 */
export function selectModel({
  prompt = "",
  image_url, image_urls, video_url,
  mode_hint,
  budget_per_second,        // float USD/sec ceiling
  prefer_audio = true,
  require_resolution        // "720p" | "1080p"
} = {}) {
  const intent = detectIntent({ prompt, image_url, image_urls, video_url, mode_hint });
  const candidates = ROUTING[intent] || ROUTING["general-t2v"];

  for (const id of candidates) {
    const m = MODELS[id];
    if (!m) continue;
    if (prefer_audio && !m.audio_native) continue;
    if (require_resolution && !m.resolutions.includes(require_resolution)) continue;
    if (budget_per_second != null) {
      const minRate = Math.min(...Object.values(m.pricing_per_sec || { x: Infinity }));
      if (minRate > budget_per_second) continue;
    }
    return { intent, modelId: id, model: m };
  }

  // Relaxed pass: drop audio constraint
  for (const id of candidates) {
    const m = MODELS[id];
    if (!m) continue;
    if (require_resolution && !m.resolutions.includes(require_resolution)) continue;
    if (budget_per_second != null) {
      const minRate = Math.min(...Object.values(m.pricing_per_sec || { x: Infinity }));
      if (minRate > budget_per_second) continue;
    }
    return { intent, modelId: id, model: m, fallback_reason: "audio-constraint-relaxed" };
  }

  // Final fallback
  return { intent, modelId: candidates[0], model: MODELS[candidates[0]], fallback_reason: "all-constraints-relaxed" };
}

/**
 * Build the input payload for a selected model from generic params.
 */
export function buildInput(modelId, params) {
  const m = MODELS[modelId];
  if (!m) throw new Error(`Unknown model: ${modelId}`);

  const input = { prompt: params.prompt };

  // Modality-specific
  if (m.mode === "image-to-video" && params.image_url) {
    input.image_url = params.image_url;
    if (params.end_image_url) input.end_image_url = params.end_image_url;
  } else if (m.mode === "reference-to-video") {
    if (params.image_urls?.length) input.image_urls = params.image_urls;
    if (params.video_urls?.length) input.video_urls = params.video_urls;
    if (params.audio_urls?.length) input.audio_urls = params.audio_urls;
  } else if (m.mode === "video-to-video" && params.video_url) {
    input.video_url = params.video_url;
  }

  // Common knobs
  if (params.duration != null) input.duration = String(params.duration);
  if (params.resolution) {
    if (m.resolutions.includes(params.resolution)) input.resolution = params.resolution;
  }
  if (params.aspect_ratio) input.aspect_ratio = params.aspect_ratio;
  if (m.audio_native && params.generate_audio != null) input.generate_audio = !!params.generate_audio;
  if (params.seed != null) input.seed = Number(params.seed);
  if (params.negative_prompt) input.negative_prompt = params.negative_prompt;
  if (params.cfg_scale != null) input.cfg_scale = Number(params.cfg_scale);
  if (params.end_user_id) input.end_user_id = params.end_user_id;

  return input;
}

/**
 * Full plan: intent + model + input + cost estimate. Does NOT execute.
 */
export function plan(params) {
  const sel = selectModel(params);
  const input = buildInput(sel.modelId, params);
  const dur = Number(params.duration) || 5;
  const res = input.resolution || sel.model.resolutions[0];
  const cost = estimateCost(sel.modelId, dur, res);
  return {
    intent: sel.intent,
    model_id: sel.modelId,
    endpoint: sel.model.endpoint,
    model_name: sel.model.name,
    fallback_reason: sel.fallback_reason || null,
    input,
    estimated_cost_usd: cost,
    estimated_duration_sec: dur,
    resolution: res,
    notes: sel.model.notes || ""
  };
}
