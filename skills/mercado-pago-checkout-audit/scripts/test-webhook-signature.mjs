#!/usr/bin/env node
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function buildManifest({ dataId, requestId, ts }) {
  const segments = [];
  if (dataId !== undefined && dataId !== null && String(dataId) !== "") {
    segments.push(`id:${String(dataId).toLowerCase()}`);
  }
  if (requestId !== undefined && requestId !== null && String(requestId) !== "") {
    segments.push(`request-id:${String(requestId)}`);
  }
  if (ts !== undefined && ts !== null && String(ts) !== "") {
    segments.push(`ts:${String(ts)}`);
  }
  return segments.join(";") + ";";
}

export function generateSignature({ secret, dataId, requestId, ts = String(Date.now()) }) {
  const manifest = buildManifest({ dataId, requestId, ts });
  const v1 = crypto.createHmac("sha256", secret).update(manifest).digest("hex");
  return {
    ts: String(ts),
    v1,
    manifest,
    header: `ts=${ts},v1=${v1}`,
  };
}

export function parseXSignature(header) {
  const parts = {};
  if (!header || typeof header !== "string") return parts;
  for (const chunk of header.split(",")) {
    const idx = chunk.indexOf("=");
    if (idx <= 0) continue;
    const key = chunk.slice(0, idx).trim();
    const val = chunk.slice(idx + 1).trim();
    parts[key] = val;
  }
  return parts;
}

export function verifySignature({ secret, xSignature, dataId, requestId }) {
  const parts = parseXSignature(xSignature);
  const { ts, v1 } = parts;
  if (!secret || !ts || !v1) {
    return { valid: false, reason: "missing_params", manifest: null };
  }
  const manifest = buildManifest({ dataId, requestId, ts });
  const computed = crypto.createHmac("sha256", secret).update(manifest).digest("hex");
  let bufA;
  let bufB;
  try {
    bufA = Buffer.from(computed, "hex");
    bufB = Buffer.from(v1, "hex");
  } catch {
    return { valid: false, reason: "invalid_hex", manifest };
  }
  if (bufA.length === 0 || bufA.length !== bufB.length) {
    return { valid: false, reason: "length_mismatch", manifest };
  }
  const valid = crypto.timingSafeEqual(bufA, bufB);
  return { valid, reason: valid ? "ok" : "signature_mismatch", manifest };
}

async function sendProbe({ url, secret, dataId, requestId, topic, tamper = false }) {
  const ts = String(Date.now());
  const sig = generateSignature({ secret, dataId, requestId, ts });
  const targetUrl = new URL(url);
  targetUrl.searchParams.set("data.id", dataId);
  targetUrl.searchParams.set("type", topic);

  const signatureHeader = tamper
    ? `ts=${sig.ts},v1=${sig.v1.replace(/^./, (c) => (c === "0" ? "1" : "0"))}`
    : sig.header;

  const start = Date.now();
  const res = await fetch(targetUrl, {
    method: "POST",
    signal: AbortSignal.timeout(5000),
    headers: {
      "Content-Type": "application/json",
      "x-signature": signatureHeader,
      "x-request-id": requestId,
    },
    body: JSON.stringify({
      type: topic,
      action: topic === "order" ? "order.processed" : "payment.updated",
      data: { id: dataId },
    }),
  });
  const latencyMs = Date.now() - start;
  return { status: res.status, latencyMs };
}

export async function runProbe({ url, secret, dataId = "1234567890" }) {
  const results = [];

  // 1. Valid numeric ID
  const r1 = await sendProbe({
    url,
    secret,
    dataId,
    requestId: crypto.randomUUID(),
    topic: "payment",
  });
  results.push({
    test: "valid_numeric_signature",
    passed: r1.status >= 200 && r1.status < 300,
    status: r1.status,
    latencyMs: r1.latencyMs,
    expected: "2xx",
  });

  // 2. Valid uppercase alphanumeric ID (tests mandatory lowercase manifest rule)
  const alphaId = "ORD01JQ4S4KY8HWQ6NA5PXB65B3D3";
  const r2 = await sendProbe({
    url,
    secret,
    dataId: alphaId,
    requestId: crypto.randomUUID(),
    topic: "order",
  });
  results.push({
    test: "valid_alphanumeric_uppercase_lowercase_rule",
    passed: r2.status >= 200 && r2.status < 300,
    status: r2.status,
    latencyMs: r2.latencyMs,
    expected: "2xx",
  });

  // 3. Tampered signature must be rejected with 401/403
  const r3 = await sendProbe({
    url,
    secret,
    dataId,
    requestId: crypto.randomUUID(),
    topic: "payment",
    tamper: true,
  });
  results.push({
    test: "tampered_signature_rejected",
    passed: r3.status === 401 || r3.status === 403,
    status: r3.status,
    latencyMs: r3.latencyMs,
    expected: "401 or 403",
  });

  // 4. Duplicate replay + latency check (< 3000ms)
  const replayReqId = crypto.randomUUID();
  const r4a = await sendProbe({ url, secret, dataId, requestId: replayReqId, topic: "payment" });
  const r4b = await sendProbe({ url, secret, dataId, requestId: replayReqId, topic: "payment" });
  const fastEnough = r4a.latencyMs < 3000 && r4b.latencyMs < 3000;
  results.push({
    test: "duplicate_replay_and_latency",
    passed: r4a.status >= 200 && r4a.status < 300 && r4b.status >= 200 && r4b.status < 300 && fastEnough,
    status: `${r4a.status} / ${r4b.status}`,
    latencyMs: Math.max(r4a.latencyMs, r4b.latencyMs),
    expected: "2xx / 2xx (<3000ms)",
  });

  return {
    allPassed: results.every((r) => r.passed),
    results,
  };
}

function parseArgs(argv) {
  const args = { mode: "verify", secret: null, dataId: null, requestId: null, ts: null, signature: null, url: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--mode" && argv[i + 1]) args.mode = argv[++i];
    else if (a.startsWith("--mode=")) args.mode = a.slice(7);
    else if (a === "--secret" && argv[i + 1]) args.secret = argv[++i];
    else if (a.startsWith("--secret=")) args.secret = a.slice(9);
    else if (a === "--data-id" && argv[i + 1]) args.dataId = argv[++i];
    else if (a.startsWith("--data-id=")) args.dataId = a.slice(10);
    else if (a === "--request-id" && argv[i + 1]) args.requestId = argv[++i];
    else if (a.startsWith("--request-id=")) args.requestId = a.slice(13);
    else if (a === "--ts" && argv[i + 1]) args.ts = argv[++i];
    else if (a.startsWith("--ts=")) args.ts = a.slice(5);
    else if (a === "--signature" && argv[i + 1]) args.signature = argv[++i];
    else if (a.startsWith("--signature=")) args.signature = a.slice(12);
    else if (a === "--url" && argv[i + 1]) args.url = argv[++i];
    else if (a.startsWith("--url=")) args.url = a.slice(6);
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.secret) {
    console.error("Usage: node test-webhook-signature.mjs --mode generate|verify|probe --secret <sec> ...");
    process.exit(1);
  }
  if (args.mode === "generate") {
    const out = generateSignature({
      secret: args.secret,
      dataId: args.dataId,
      requestId: args.requestId,
      ts: args.ts || String(Date.now()),
    });
    console.log(JSON.stringify(out, null, 2));
    return;
  }
  if (args.mode === "verify") {
    const out = verifySignature({
      secret: args.secret,
      xSignature: args.signature,
      dataId: args.dataId,
      requestId: args.requestId,
    });
    console.log(JSON.stringify(out, null, 2));
    process.exit(out.valid ? 0 : 1);
  }
  if (args.mode === "probe") {
    if (!args.url) {
      console.error("Missing --url for probe mode.");
      process.exit(1);
    }
    const out = await runProbe({ url: args.url, secret: args.secret, dataId: args.dataId || "1234567890" });
    console.log(JSON.stringify(out, null, 2));
    process.exit(out.allPassed ? 0 : 1);
  }
  console.error(`Unknown mode: ${args.mode}`);
  process.exit(1);
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  main();
}
