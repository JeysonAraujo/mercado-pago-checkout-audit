#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function maskSecret(value) {
  if (!value) return "<missing>";
  const m = value.match(/^(APP_USR-|TEST-)/);
  const prefix = m ? m[1] : "";
  const tail = value.length > 4 ? value.slice(-4) : "****";
  return `${prefix}****${tail}`;
}

export function parseEnvFile(filePath) {
  const vars = {};
  if (!filePath || !fs.existsSync(filePath)) return vars;
  const text = fs.readFileSync(filePath, "utf8");
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const idx = line.indexOf("=");
    if (idx <= 0) continue;
    const k = line.slice(0, idx).trim();
    const v = line.slice(idx + 1).trim().replace(/^["']|["']$/g, "");
    vars[k] = v;
  }
  return vars;
}

export function classifyPrefix(value) {
  if (!value) return "missing";
  if (value.startsWith("TEST-")) return "TEST";
  if (value.startsWith("APP_USR-")) return "APP_USR";
  return "unknown";
}

export function checkCredentialPair({ accessToken, publicKey, expectedEnv = "sandbox", lang = "pt" }) {
  const isPt = lang === "pt";
  const t = (pt, en) => (isPt ? pt : en);
  const issues = [];
  const warnings = [];
  const atType = classifyPrefix(accessToken);
  const pkType = classifyPrefix(publicKey);

  if (atType === "missing") {
    issues.push({ code: "MISSING_ACCESS_TOKEN", message: t("Access Token ausente.", "Access Token is missing.") });
  }
  if (pkType === "missing") {
    warnings.push({ code: "MISSING_PUBLIC_KEY", message: t("Public Key não informada.", "Public Key not provided.") });
  }
  if (atType === "unknown") {
    issues.push({ code: "INVALID_ACCESS_TOKEN_PREFIX", message: t("Access Token deve iniciar com TEST- ou APP_USR-.", "Access Token must start with TEST- or APP_USR-.") });
  }
  if (pkType === "unknown") {
    issues.push({ code: "INVALID_PUBLIC_KEY_PREFIX", message: t("Public Key deve iniciar com TEST- ou APP_USR-.", "Public Key must start with TEST- or APP_USR-.") });
  }

  if ((atType === "TEST" && pkType === "APP_USR") || (atType === "APP_USR" && pkType === "TEST")) {
    issues.push({
      code: "ENV_PREFIX_MISMATCH",
      message: t(
        "Conflito grave: Public Key e Access Token pertencem a ambientes diferentes (TEST- vs APP_USR-).",
        "Critical mismatch: Public Key and Access Token belong to different environments (TEST- vs APP_USR-)."
      ),
    });
  }

  if (expectedEnv === "sandbox" && atType === "APP_USR") {
    issues.push({
      code: "APP_USR_IN_SANDBOX",
      message: t(
        "Token APP_USR- detectado em modo sandbox. Use credenciais de teste ou confirme que pertencem a uma Conta Teste (Test User).",
        "APP_USR- token detected in sandbox mode. Use TEST- credentials or verify it belongs to a Test User."
      ),
    });
  }
  if (expectedEnv === "production" && atType === "TEST") {
    issues.push({
      code: "TEST_IN_PRODUCTION",
      message: t(
        "Token TEST- detectado em modo production. Troque para credenciais APP_USR- de produção.",
        "TEST- token detected in production mode. Switch to production APP_USR- credentials."
      ),
    });
  }

  return {
    ok: issues.length === 0,
    expectedEnv,
    accessToken: maskSecret(accessToken),
    publicKey: maskSecret(publicKey),
    accessTokenPrefix: atType,
    publicKeyPrefix: pkType,
    issues,
    warnings,
  };
}

async function checkLiveUser(accessToken) {
  const res = await fetch("https://api.mercadopago.com/users/me", {
    method: "GET",
    signal: AbortSignal.timeout(10_000),
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    return { ok: false, status: res.status };
  }
  const data = await res.json();
  const tags = Array.isArray(data.tags) ? data.tags : [];
  return {
    ok: true,
    status: res.status,
    site_id: data.site_id || null,
    is_test_user: tags.includes("test_user"),
    country_id: data.country_id || null,
  };
}

function parseArgs(argv) {
  const args = {
    envFile: null,
    tokenEnv: "MP_ACCESS_TOKEN",
    publicKeyEnv: "MP_PUBLIC_KEY",
    env: "sandbox",
    live: false,
    lang: "pt",
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--env-file" && argv[i + 1]) args.envFile = argv[++i];
    else if (a.startsWith("--env-file=")) args.envFile = a.slice(11);
    else if (a === "--token-env" && argv[i + 1]) args.tokenEnv = argv[++i];
    else if (a.startsWith("--token-env=")) args.tokenEnv = a.slice(12);
    else if (a === "--public-key-env" && argv[i + 1]) args.publicKeyEnv = argv[++i];
    else if (a.startsWith("--public-key-env=")) args.publicKeyEnv = a.slice(17);
    else if (a === "--env" && argv[i + 1]) args.env = argv[++i];
    else if (a.startsWith("--env=")) args.env = a.slice(6);
    else if (a === "--live") args.live = true;
    else if (a === "--lang" && argv[i + 1]) args.lang = argv[++i];
    else if (a.startsWith("--lang=")) args.lang = a.slice(7);
  }
  args.lang = args.lang === "en" ? "en" : "pt";
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const fileVars = args.envFile ? parseEnvFile(path.resolve(args.envFile)) : {};
  const accessToken = fileVars[args.tokenEnv] ?? process.env[args.tokenEnv] ?? "";
  const publicKey = fileVars[args.publicKeyEnv] ?? process.env[args.publicKeyEnv] ?? "";

  const report = checkCredentialPair({
    accessToken,
    publicKey,
    expectedEnv: args.env,
    lang: args.lang,
  });

  if (args.live && accessToken) {
    try {
      report.liveCheck = await checkLiveUser(accessToken);
      if (!report.liveCheck.ok) {
        report.ok = false;
      }
    } catch (err) {
      report.liveCheck = { ok: false, error: err.message };
      report.ok = false;
    }
  }

  console.log(JSON.stringify(report, null, 2));
  process.exit(report.ok ? 0 : 1);
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  main();
}
