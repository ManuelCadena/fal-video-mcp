/**
 * Smoke test: spawn the MCP server, send tools/list, validate response.
 * Run: node test-list-tools.js
 */
import { spawn } from "node:child_process";

const proc = spawn("node", ["index.js"], {
  stdio: ["pipe", "pipe", "pipe"],
  env: { ...process.env, FAL_KEY: process.env.FAL_KEY || "test" }
});

let stdout = "";
proc.stdout.on("data", (d) => { stdout += d.toString(); });
proc.stderr.on("data", (d) => process.stderr.write(`[server] ${d}`));

const msgs = [
  { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "smoke", version: "1.0" } } },
  { jsonrpc: "2.0", method: "notifications/initialized" },
  { jsonrpc: "2.0", id: 2, method: "tools/list" }
];

for (const m of msgs) proc.stdin.write(JSON.stringify(m) + "\n");

setTimeout(() => {
  proc.kill();
  const lines = stdout.split("\n").filter(Boolean);
  let foundTools = null;
  for (const ln of lines) {
    try {
      const obj = JSON.parse(ln);
      if (obj.id === 2 && obj.result?.tools) foundTools = obj.result.tools;
    } catch {}
  }
  if (!foundTools) {
    console.error("FAIL: no tools/list response");
    console.error("RAW STDOUT:", stdout.slice(0, 2000));
    process.exit(1);
  }
  console.log(`PASS: ${foundTools.length} tools registered`);
  for (const t of foundTools) console.log(`  - ${t.name}: ${t.description.slice(0, 70)}...`);
  process.exit(0);
}, 1500);
