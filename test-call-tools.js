/**
 * E2E smoke: invoke tools/call for cost estimate + list_models + dry_run plan.
 * No credits consumed.
 */
import { spawn } from "node:child_process";

const proc = spawn("node", ["index.js"], {
  stdio: ["pipe", "pipe", "pipe"],
  env: { ...process.env, FAL_KEY: process.env.FAL_KEY || "test" }
});

let stdout = "";
proc.stdout.on("data", (d) => { stdout += d.toString(); });
proc.stderr.on("data", (d) => process.stderr.write(`[server] ${d}`));

const calls = [
  { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "smoke", version: "1.0" } } },
  { jsonrpc: "2.0", method: "notifications/initialized" },
  { jsonrpc: "2.0", id: 100, method: "tools/call", params: { name: "fal_video_estimate_cost", arguments: { model_id: "seedance-2.0-i2v", duration_sec: 10, resolution: "1080p" } } },
  { jsonrpc: "2.0", id: 101, method: "tools/call", params: { name: "fal_list_models", arguments: { mode: "image-to-video", audio_required: true } } },
  { jsonrpc: "2.0", id: 102, method: "tools/call", params: { name: "fal_video_generate", arguments: { prompt: "cinematic shot of a cat turning its head", image_url: "https://example.com/cat.jpg", duration: "5", dry_run: true } } }
];

for (const m of calls) proc.stdin.write(JSON.stringify(m) + "\n");

setTimeout(() => {
  proc.kill();
  const responses = {};
  for (const ln of stdout.split("\n").filter(Boolean)) {
    try {
      const o = JSON.parse(ln);
      if (o.id) responses[o.id] = o;
    } catch {}
  }
  console.log("=== id=100 estimate_cost ===");
  console.log(responses[100]?.result?.content?.[0]?.text || "MISSING");
  console.log("\n=== id=101 list_models (i2v + audio) ===");
  const list = JSON.parse(responses[101]?.result?.content?.[0]?.text || "{}");
  for (const m of list.models || []) console.log(`  ${m.id} → ${m.name} (${m.vendor}, audio=${m.audio_native})`);
  console.log("\n=== id=102 fal_video_generate dry_run ===");
  const plan = JSON.parse(responses[102]?.result?.content?.[0]?.text || "{}");
  console.log("intent:", plan.plan?.intent);
  console.log("model:", plan.plan?.model_id, "→", plan.plan?.endpoint);
  console.log("cost:", `$${plan.plan?.estimated_cost_usd}`);
  console.log("input:", JSON.stringify(plan.plan?.input));
  process.exit(0);
}, 2000);
