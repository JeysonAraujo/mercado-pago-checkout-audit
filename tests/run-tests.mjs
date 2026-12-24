import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { evaluateAudit } from "../skills/mercado-pago-checkout-audit/scripts/score-audit.mjs";
import {
  generateSignature,
  verifySignature,
  runProbe,
} from "../skills/mercado-pago-checkout-audit/scripts/test-webhook-signature.mjs";
import { checkCredentialPair } from "../skills/mercado-pago-checkout-audit/scripts/check-sandbox-api.mjs";
import { exportWebPrompts } from "../scripts/export-web-prompt.mjs";
import { installSkill } from "../scripts/install-skill.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const CATALOG_PATH = path.join(ROOT, "skills/mercado-pago-checkout-audit/checklists/rules-catalog.json");
const SCAN_SCRIPT = path.join(ROOT, "skills/mercado-pago-checkout-audit/scripts/scan-project.mjs");

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`PASS  ${name}`);
  } catch (err) {
    failed++;
    console.error(`FAIL  ${name}\n      ${err.message}`);
  }
}

function runScan(fixtureRel, lang = "pt") {
  const target = path.join(ROOT, fixtureRel);
  const res = spawnSync(process.execPath, [SCAN_SCRIPT, "--target", target, "--lang", lang], {
    encoding: "utf8",
  });
  assert.equal(res.status, 0, `scan failed: ${res.stderr}`);
  return JSON.parse(res.stdout);
}

const catalog = JSON.parse(fs.readFileSync(CATALOG_PATH, "utf8"));

await test("1. rules-catalog integrity (pillars sum = 100, unique IDs, PT/EN complete)", () => {
  const pillarSum = catalog.pillars.reduce((s, p) => s + p.weight, 0);
  assert.equal(pillarSum, 100, `Expected pillars sum 100, got ${pillarSum}`);
  assert.equal(catalog.rules.length, 35, `Expected 35 rules, got ${catalog.rules.length}`);
  const ids = new Set();
  for (const r of catalog.rules) {
    assert.ok(!ids.has(r.id), `Duplicate rule id ${r.id}`);
    ids.add(r.id);
    assert.ok(r.title.pt && r.title.en, `Missing title translation on ${r.id}`);
    assert.ok(r.why.pt && r.why.en, `Missing why translation on ${r.id}`);
    assert.ok(r.passCriteria.pt && r.passCriteria.en, `Missing passCriteria translation on ${r.id}`);
    assert.ok(r.fixGuide.pt && r.fixGuide.en, `Missing fixGuide translation on ${r.id}`);
    assert.ok(catalog.pillars.some((p) => p.id === r.pillar), `Unknown pillar ${r.pillar} on ${r.id}`);
  }
});

await test("2. broken-app is BLOCKED with effectiveScore <= 69 and catches critical P0s", () => {
  const scan = runScan("tests/fixtures/broken-app", "pt");
  const report = evaluateAudit(catalog, scan);
  assert.equal(report.verdict, "BLOCKED");
  assert.ok(report.effectiveScore <= 69, `Expected <= 69, got ${report.effectiveScore}`);
  const blockerIds = new Set(report.p0Blockers.map((b) => b.id));
  for (const mustCatch of ["SEC-01", "SEC-02", "SEC-03", "SEC-04", "SEC-05", "ARCH-01", "QUAL-01", "IDEM-01", "WH-02", "WH-03"]) {
    assert.ok(blockerIds.has(mustCatch), `Expected P0 blocker ${mustCatch}, got ${[...blockerIds].join(", ")}`);
  }
});

await test("3. ready-app without UX-06 confirmed stays NEEDS_FIXES (< 100%)", () => {
  const scan = runScan("tests/fixtures/ready-app", "en");
  const report = evaluateAudit(catalog, scan);
  assert.equal(report.p0Blockers.length, 0, `Unexpected P0 blockers: ${report.p0Blockers.map((b) => b.id).join(", ")}`);
  assert.equal(report.verdict, "NEEDS_FIXES");
  assert.ok(report.effectiveScore < 100, `Expected < 100 before UX-06, got ${report.effectiveScore}`);
  assert.ok(report.pendingItems.some((i) => i.id === "UX-06"));
});

await test("4. ready-app with UX-06 verified reaches READY_100 (100%)", () => {
  const scan = runScan("tests/fixtures/ready-app", "pt");
  scan.results["UX-06"] = { status: "pass", note: "Verified E2E in Sandbox" };
  const report = evaluateAudit(catalog, scan);
  if (report.pendingItems.length > 0) {
    assert.fail(`Unexpected pending items: ${report.pendingItems.map((i) => `${i.id}:${i.status}`).join(", ")}`);
  }
  assert.equal(report.verdict, "READY_100");
  assert.equal(report.effectiveScore, 100);
});

await test("5. anti-gaming blocks na on allowNa: false rule", () => {
  const scan = runScan("tests/fixtures/ready-app", "pt");
  scan.results["SEC-01"] = { status: "na" };
  scan.results["UX-06"] = { status: "pass" };
  const report = evaluateAudit(catalog, scan);
  assert.equal(report.verdict, "BLOCKED");
  assert.ok(report.effectiveScore <= 69);
  assert.ok(report.p0Blockers.some((b) => b.id === "SEC-01"));
});

await test("6. webhook signature generate/verify (numeric, uppercase alphanumeric, omitted field, invalid)", () => {
  const secret = "test_webhook_secret_123";
  // Numeric
  const s1 = generateSignature({ secret, dataId: "12345678", requestId: "req-1", ts: "1742505638683" });
  assert.equal(s1.manifest, "id:12345678;request-id:req-1;ts:1742505638683;");
  assert.equal(verifySignature({ secret, xSignature: s1.header, dataId: "12345678", requestId: "req-1" }).valid, true);

  // Uppercase alphanumeric normalized to lowercase
  const s2 = generateSignature({ secret, dataId: "ORD01JQ4S4KY8HWQ6NA5PXB65B3D3", requestId: "req-2", ts: "1742505638683" });
  assert.equal(s2.manifest, "id:ord01jq4s4ky8hwq6na5pxb65b3d3;request-id:req-2;ts:1742505638683;");
  assert.equal(verifySignature({ secret, xSignature: s2.header, dataId: "ORD01JQ4S4KY8HWQ6NA5PXB65B3D3", requestId: "req-2" }).valid, true);
  assert.equal(verifySignature({ secret, xSignature: s2.header, dataId: "ord01jq4s4ky8hwq6na5pxb65b3d3", requestId: "req-2" }).valid, true);

  // Omitted request-id
  const s3 = generateSignature({ secret, dataId: "999", requestId: null, ts: "1700000000000" });
  assert.equal(s3.manifest, "id:999;ts:1700000000000;");
  assert.equal(verifySignature({ secret, xSignature: s3.header, dataId: "999", requestId: null }).valid, true);

  // Invalid signature
  assert.equal(verifySignature({ secret: "wrong", xSignature: s1.header, dataId: "12345678", requestId: "req-1" }).valid, false);
});

await test("7. webhook probe passes 4/4 against local ephemeral server", async () => {
  const secret = "probe_secret_abc";
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    const check = verifySignature({
      secret,
      xSignature: req.headers["x-signature"],
      dataId: url.searchParams.get("data.id"),
      requestId: req.headers["x-request-id"],
    });
    if (!check.valid) {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "unauthorized" }));
      return;
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const { port } = server.address();
    const probe = await runProbe({ url: `http://127.0.0.1:${port}/webhook`, secret });
    assert.equal(probe.allPassed, true, `Probe failed: ${JSON.stringify(probe.results)}`);
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
});

await test("8. check-sandbox-api validates prefix parity and masks secrets", () => {
  const okRes = checkCredentialPair({
    accessToken: "TEST-1234567890-abcdef",
    publicKey: "TEST-0987654321-zyxwvu",
    expectedEnv: "sandbox",
    lang: "pt",
  });
  assert.equal(okRes.ok, true);
  assert.ok(!okRes.accessToken.includes("1234567890"), "Secret must be masked");

  const mismatch = checkCredentialPair({
    accessToken: "APP_USR-1234567890-abcdef",
    publicKey: "TEST-0987654321-zyxwvu",
    expectedEnv: "sandbox",
    lang: "en",
  });
  assert.equal(mismatch.ok, false);
  assert.ok(mismatch.issues.some((i) => i.code === "ENV_PREFIX_MISMATCH"));
  assert.ok(mismatch.issues.some((i) => i.code === "APP_USR_IN_SANDBOX"));
});

await test("9. export-web-prompt generates PT and EN bundles", () => {
  const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), "mp-web-export-"));
  try {
    const files = exportWebPrompts(tmpOut);
    assert.equal(files.length, 2);
    for (const f of files) {
      const content = fs.readFileSync(f, "utf8");
      assert.ok(content.includes("SEC-01") && content.includes("WH-02") && content.includes("UX-06"));
      assert.ok(content.length > 10000);
    }
  } finally {
    fs.rmSync(tmpOut, { recursive: true, force: true });
  }
});

await test("10. install-skill copies skill cleanly to destination", () => {
  const tmpDest = fs.mkdtempSync(path.join(os.tmpdir(), "mp-skill-install-"));
  try {
    const installed = installSkill({ dest: tmpDest });
    assert.equal(installed.length, 1);
    assert.ok(fs.existsSync(path.join(tmpDest, "SKILL.md")));
    assert.ok(fs.existsSync(path.join(tmpDest, "checklists/rules-catalog.json")));
    assert.ok(fs.existsSync(path.join(tmpDest, "scripts/scan-project.mjs")));
    assert.ok(fs.existsSync(path.join(tmpDest, "orchestrator/STATE_MACHINE.md")));
  } finally {
    fs.rmSync(tmpDest, { recursive: true, force: true });
  }
});

console.log(`\nSummary: ${passed} passed, ${failed} failed`);
process.exitCode = failed === 0 ? 0 : 1;
