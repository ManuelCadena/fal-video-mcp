/**
 * Thin client over fal.ai Queue API.
 * - submit + poll + result
 * - file upload to fal storage
 * - cancel
 * - download result to disk
 * Uses native fetch (Node 20+).
 */

import fs from "node:fs/promises";
import { createWriteStream, statSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import mime from "mime-types";

const QUEUE_BASE = "https://queue.fal.run";
const RUN_BASE = "https://fal.run";
const STORAGE_BASE = "https://rest.alpha.fal.ai/storage";

function getKey() {
  const k = process.env.FAL_KEY || process.env.FAL_API_KEY;
  if (!k) throw new Error("FAL_KEY (or FAL_API_KEY) env var is required");
  return k;
}

function authHeaders() {
  return {
    "Authorization": `Key ${getKey()}`,
    "Content-Type": "application/json"
  };
}

/**
 * Submit a request to the fal queue.
 * @returns {Promise<{request_id, status_url, response_url, cancel_url}>}
 */
export async function submit(endpointId, input, { webhookUrl } = {}) {
  let url = `${QUEUE_BASE}/${endpointId}`;
  if (webhookUrl) url += `?fal_webhook=${encodeURIComponent(webhookUrl)}`;
  const res = await fetch(url, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(input || {})
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`fal submit ${res.status}: ${body.slice(0, 500)}`);
  }
  return res.json();
}

/**
 * Get status of a submitted request.
 * @returns {Promise<{status, request_id, logs?, metrics?}>}
 */
export async function getStatus(statusUrl, { withLogs = false } = {}) {
  const url = withLogs ? `${statusUrl}?logs=1` : statusUrl;
  const res = await fetch(url, { headers: authHeaders() });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`fal status ${res.status}: ${body.slice(0, 500)}`);
  }
  return res.json();
}

/**
 * Get result of a completed request.
 */
export async function getResult(responseUrl) {
  const res = await fetch(responseUrl, { headers: authHeaders() });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`fal result ${res.status}: ${body.slice(0, 500)}`);
  }
  return res.json();
}

/**
 * Cancel a queued request.
 */
export async function cancel(cancelUrl) {
  const res = await fetch(cancelUrl, {
    method: "PUT",
    headers: authHeaders()
  });
  return { http_status: res.status, body: await res.text() };
}

/**
 * Block until completion (or timeout). Polls every `intervalMs`.
 * @returns final response_url body
 */
export async function waitForCompletion(submitResponse, {
  pollIntervalMs = 5000,
  timeoutMs = 15 * 60 * 1000,
  onProgress = null
} = {}) {
  const { status_url, response_url, request_id } = submitResponse;
  const start = Date.now();
  let lastStatus = null;
  while (Date.now() - start < timeoutMs) {
    const s = await getStatus(status_url, { withLogs: true });
    if (s.status !== lastStatus) {
      lastStatus = s.status;
      if (onProgress) onProgress({ status: s.status, request_id, elapsed_sec: Math.floor((Date.now() - start) / 1000) });
    }
    if (s.status === "COMPLETED") return await getResult(response_url);
    if (s.status === "FAILED" || s.status === "ERROR") {
      throw new Error(`fal request failed (${request_id}): ${JSON.stringify(s).slice(0, 500)}`);
    }
    await new Promise(r => setTimeout(r, pollIntervalMs));
  }
  throw new Error(`fal request timeout after ${timeoutMs}ms (request_id=${request_id})`);
}

/**
 * Upload a local file to fal storage and return its public URL.
 * Resolves both relative paths and ~/ home expansions.
 */
export async function uploadFile(filePath) {
  const resolved = filePath.startsWith("~/")
    ? path.join(os.homedir(), filePath.slice(2))
    : path.resolve(filePath);
  const buf = await fs.readFile(resolved);
  const fileName = path.basename(resolved);
  const contentType = mime.lookup(resolved) || "application/octet-stream";

  // Step 1: get signed upload URL from fal
  const initRes = await fetch(`${STORAGE_BASE}/upload/initiate`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ content_type: contentType, file_name: fileName })
  });
  if (!initRes.ok) {
    const body = await initRes.text();
    throw new Error(`fal storage initiate ${initRes.status}: ${body.slice(0, 500)}`);
  }
  const { upload_url, file_url } = await initRes.json();

  // Step 2: PUT bytes
  const putRes = await fetch(upload_url, {
    method: "PUT",
    headers: { "Content-Type": contentType },
    body: buf
  });
  if (!putRes.ok) throw new Error(`fal storage PUT ${putRes.status}`);

  return { url: file_url, file_name: fileName, content_type: contentType, size: buf.length };
}

/**
 * Download a video URL to a local path.
 * Returns absolute path.
 */
export async function downloadToFile(url, destDir) {
  const dir = destDir || path.join(os.tmpdir(), "fal-video-mcp");
  await fs.mkdir(dir, { recursive: true });
  const fileName = `video_${Date.now()}_${path.basename(new URL(url).pathname) || "out.mp4"}`;
  const dest = path.join(dir, fileName);

  const res = await fetch(url);
  if (!res.ok) throw new Error(`download ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  await fs.writeFile(dest, buf);
  return { path: dest, bytes: buf.length };
}

/**
 * One-shot helper: submit + wait + optionally download.
 */
export async function runAndWait(endpointId, input, opts = {}) {
  const sub = await submit(endpointId, input, opts);
  const result = await waitForCompletion(sub, {
    pollIntervalMs: opts.pollIntervalMs,
    timeoutMs: opts.timeoutMs,
    onProgress: opts.onProgress
  });
  let local = null;
  if (opts.downloadDir && result?.video?.url) {
    try { local = await downloadToFile(result.video.url, opts.downloadDir); }
    catch (e) { local = { error: e.message }; }
  }
  return {
    request_id: sub.request_id,
    status_url: sub.status_url,
    response_url: sub.response_url,
    result,
    local_file: local
  };
}
