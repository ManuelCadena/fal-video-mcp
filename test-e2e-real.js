/**
 * REAL E2E test — consumes fal credits.
 * Spawns the MCP server, sends a real fal_seedance_i2v call, waits for completion.
 */
import { spawn } from "node:child_process";
import dotenv from "dotenv";
dotenv.config({ path: "/Users/manuelcadena/chatita-local/.env" });

const proc = spawn("node", ["index.js"], {
  stdio: ["pipe", "pipe", "pipe"],
  env: { ...process.env, FAL_KEY: process.env.FAL_API_KEY }
});

let stdout = "";
proc.stdout.on("data", d => { stdout += d.toString(); });
proc.stderr.on("data", d => process.stderr.write(`[server] ${d}`));

const TEST_IMAGE = "https://images.unsplash.com/photo-1518791841217-8f162f1e1131?w=1280";
const start = Date.now();

const calls = [
  { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "e2e-real", version: "1.0" } } },
  { jsonrpc: "2.0", method: "notifications/initialized" },
  {
    jsonrpc: "2.0", id: 200, method: "tools/call",
    params: {
      name: "fal_seedance_i2v",
      arguments: {
        image_url: TEST_IMAGE,
        prompt: "the cat slowly turns its head, fur ruffling in a gentle breeze, cinematic close-up",
        duration: "5",
        resolution: "720p",
        aspect_ratio: "16:9",
        download_dir: "/tmp/fal-mcp-e2e",
        poll_timeout_sec: 600
      }
    }
  }
];

console.log("=== E2E Real Test — Seedance 2.0 i2v ===");
console.log(`Image: ${TEST_IMAGE}`);
console.log("Expected cost: ~$0.70 (720p × 5s)\n");
console.log("Submitting via MCP protocol...\n");

for (const m of calls) proc.stdin.write(JSON.stringify(m) + "\n");

// Wait up to 5 min for completion
const TIMEOUT = 5 * 60 * 1000;
const checkInterval = setInterval(() => {
  const elapsed = Math.floor((Date.now() - start) / 1000);
  console.log(`  [t+${elapsed}s] waiting for MCP response...`);
}, 30000);

setTimeout(() => {
  clearInterval(checkInterval);
  proc.kill();
  const elapsed = Math.floor((Date.now() - start) / 1000);
  console.log(`\n=== Result after ${elapsed}s ===`);
  let resp = null;
  for (const ln of stdout.split("\n").filter(Boolean)) {
    try {
      const o = JSON.parse(ln);
      if (o.id === 200) resp = o;
    } catch {}
  }
  if (!resp) {
    console.error("FAIL: no response captured");
    console.error("STDOUT:", stdout.slice(-3000));
    process.exit(1);
  }
  if (resp.result?.isError) {
    console.error("MCP returned error:");
    console.error(resp.result.content?.[0]?.text);
    process.exit(1);
  }
  const payload = JSON.parse(resp.result.content[0].text);
  console.log("model:", payload.model_id);
  console.log("cost:", `$${payload.estimated_cost_usd}`);
  console.log("request_id:", payload.request_id);
  console.log("video URL:", payload.result?.video?.url || "MISSING");
  console.log("local file:", payload.local_file?.path || "MISSING");
  console.log("size:", payload.local_file?.bytes ? `${(payload.local_file.bytes / 1024 / 1024).toFixed(2)} MB` : "n/a");
  console.log("\nPASS ✅");
  process.exit(0);
}, TIMEOUT);
