#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CATALOG_PATH = path.resolve(__dirname, "../checklists/rules-catalog.json");

const IGNORE_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  ".next",
  "out",
  "vendor",
  "venv",
  ".venv",
  "__pycache__",
  "coverage",
  ".mp-audit",
  ".cache",
  ".turbo",
]);

const CODE_EXTS = new Set([
  ".js",
  ".mjs",
  ".cjs",
  ".ts",
  ".tsx",
  ".jsx",
  ".vue",
  ".svelte",
  ".py",
  ".php",
  ".java",
  ".go",
  ".rb",
  ".cs",
  ".html",
  ".htm",
]);

const CONFIG_EXTS = new Set([".json", ".toml", ".yaml", ".yml", ".xml"]);

function parseArgs(argv) {
  const args = { target: ".", modes: null, lang: "pt", out: null, format: "json" };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--target" && argv[i + 1]) args.target = argv[++i];
    else if (a.startsWith("--target=")) args.target = a.slice(9);
    else if (a === "--modes" && argv[i + 1]) args.modes = argv[++i].split(",").map((s) => s.trim()).filter(Boolean);
    else if (a.startsWith("--modes=")) args.modes = a.slice(8).split(",").map((s) => s.trim()).filter(Boolean);
    else if (a === "--lang" && argv[i + 1]) args.lang = argv[++i];
    else if (a.startsWith("--lang=")) args.lang = a.slice(7);
    else if (a === "--out" && argv[i + 1]) args.out = argv[++i];
    else if (a.startsWith("--out=")) args.out = a.slice(6);
    else if (a === "--format" && argv[i + 1]) args.format = argv[++i];
    else if (a.startsWith("--format=")) args.format = a.slice(9);
  }
  args.lang = args.lang === "en" ? "en" : "pt";
  return args;
}

function toPosix(rel) {
  return rel.replace(/\\/g, "/");
}

function isCommentLine(line) {
  const t = line.trim();
  return t.startsWith("//") || t.startsWith("/*") || t.startsWith("*") || t.startsWith("#") || t.startsWith("<!--");
}

function isFrontendPath(rel) {
  return /(^|\/)(frontend|client|web|public|components|pages|app|views|ui|hooks)\//i.test(rel) ||
    /\.(tsx|jsx|vue|svelte|html|htm)$/i.test(rel);
}

function isBackendPath(rel) {
  return /(^|\/)(backend|server|api|routes|controllers|services|lib|handlers|webhooks|jobs|workers)\//i.test(rel) ||
    /(route|controller|service|server|webhook|payment|order|checkout)\.(js|mjs|cjs|ts|py|php|go|java|rb|cs)$/i.test(rel);
}

function isEnvExample(rel) {
  return /(^|\/)\.env\.(example|sample|template)$/i.test(rel);
}

function isEnvFile(rel) {
  const base = path.posix.basename(rel);
  return /^\.env(\..+)?$/i.test(base) && !isEnvExample(rel);
}

function maskToken(value) {
  if (!value || value.length < 10) return "****";
  const prefixMatch = value.match(/^(APP_USR-|TEST-)/);
  const prefix = prefixMatch ? prefixMatch[1] : "";
  const tail = value.slice(-4);
  return `${prefix}****${tail}`;
}

function walkFiles(rootDir, baseDir = rootDir, list = []) {
  if (!fs.existsSync(rootDir)) return list;
  const entries = fs.readdirSync(rootDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (IGNORE_DIRS.has(entry.name)) continue;
      walkFiles(path.join(rootDir, entry.name), baseDir, list);
    } else if (entry.isFile()) {
      const full = path.join(rootDir, entry.name);
      const rel = toPosix(path.relative(baseDir, full));
      list.push({ full, rel, name: entry.name, ext: path.extname(entry.name).toLowerCase() });
    }
  }
  return list;
}

function findMatches(files, regex, filterFn = null) {
  const hits = [];
  for (const f of files) {
    if (filterFn && !filterFn(f)) continue;
    const lines = f.lines;
    for (let i = 0; i < lines.length; i++) {
      if (regex.test(lines[i])) {
        hits.push({
          file: f.rel,
          line: i + 1,
          snippet: lines[i].trim().slice(0, 140),
        });
      }
      regex.lastIndex = 0;
    }
  }
  return hits;
}

function detectStackAndSdk(files, pkgJson) {
  const stack = new Set();
  let sdk = { name: null, version: null, modern: false };
  if (pkgJson) {
    stack.add("node");
    const deps = { ...(pkgJson.dependencies || {}), ...(pkgJson.devDependencies || {}) };
    if (deps.next) stack.add("nextjs");
    if (deps.react) stack.add("react");
    if (deps.vue) stack.add("vue");
    if (deps.express) stack.add("express");
    if (deps.fastify) stack.add("fastify");
    if (deps.mercadopago) {
      const ver = String(deps.mercadopago);
      const majorMatch = ver.match(/(\d+)/);
      const major = majorMatch ? Number(majorMatch[1]) : 0;
      sdk = { name: "mercadopago", version: ver, modern: major >= 2 };
    }
    if (deps["@mercadopago/sdk-react"] || deps["@mercadopago/sdk-js"]) {
      stack.add("mercadopago-frontend-sdk");
    }
  }
  if (files.some((f) => f.ext === ".py")) stack.add("python");
  if (files.some((f) => f.ext === ".php")) stack.add("php");
  if (files.some((f) => f.ext === ".go")) stack.add("go");
  if (files.some((f) => f.ext === ".java")) stack.add("java");
  return { stack: Array.from(stack), sdk };
}

function detectModes(allContent, overrideModes) {
  if (overrideModes && overrideModes.length > 0) return overrideModes;
  const modes = new Set();
  if (/\/checkout\/preferences|\bPreference\b|init_point|sandbox_init_point/i.test(allContent)) {
    modes.add("checkout_pro");
  }
  if (/bricks\s*\(|\.create\s*\(\s*["'](payment|cardPayment|wallet|statusScreen)["']|@mercadopago\/sdk-react/i.test(allContent)) {
    modes.add("checkout_bricks");
  }
  if (/\/v1\/orders|\bnew Order\b|order\.create\s*\(/i.test(allContent)) {
    modes.add("checkout_api_orders");
  }
  if (/\/v1\/payments|\bnew Payment\b|payment\.create\s*\(/i.test(allContent)) {
    modes.add("checkout_api_payments");
  }
  if (/payment_method_id["']?\s*[:=]\s*["']pix["']|qr_code_base64|point_of_interaction/i.test(allContent)) {
    modes.add("pix");
  }
  if (/payment_method_id["']?\s*[:=]\s*["'](bolbradesco|pec|boleto)["']|external_resource_url|digitable_line|linha_digitavel/i.test(allContent)) {
    modes.add("boleto");
  }
  if (modes.size === 0) {
    modes.add("checkout_pro");
  }
  return Array.from(modes);
}

function isRuleApplicable(rule, modes) {
  if (rule.appliesTo.includes("all")) return true;
  return rule.appliesTo.some((m) => modes.includes(m));
}

function parseEnvVars(text) {
  const vars = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const idx = line.indexOf("=");
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim();
    const val = line.slice(idx + 1).trim().replace(/^["']|["']$/g, "");
    vars[key] = val;
  }
  return vars;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const targetDir = path.resolve(args.target);
  if (!fs.existsSync(targetDir)) {
    console.error(`Target directory not found: ${targetDir}`);
    process.exit(1);
  }

  const catalog = JSON.parse(fs.readFileSync(CATALOG_PATH, "utf8"));
  const rawFiles = walkFiles(targetDir);
  const codeFiles = [];
  const envFiles = [];
  let gitignoreContent = "";
  let pkgJson = null;

  for (const f of rawFiles) {
    try {
      const stat = fs.statSync(f.full);
      if (stat.size > 1_000_000) continue;
      if (f.rel === ".gitignore" || f.name === ".gitignore") {
        gitignoreContent += "\n" + fs.readFileSync(f.full, "utf8");
        continue;
      }
      if (f.name === "package.json" && !pkgJson) {
        pkgJson = JSON.parse(fs.readFileSync(f.full, "utf8"));
      }
      if (isEnvFile(f.rel) || isEnvExample(f.rel)) {
        const content = fs.readFileSync(f.full, "utf8");
        envFiles.push({ ...f, content, isExample: isEnvExample(f.rel), vars: parseEnvVars(content) });
        continue;
      }
      if (CODE_EXTS.has(f.ext) || CONFIG_EXTS.has(f.ext)) {
        const content = fs.readFileSync(f.full, "utf8");
        codeFiles.push({ ...f, content, lines: content.split(/\r?\n/) });
      }
    } catch {
      // skip unreadable files
    }
  }

  const allCode = codeFiles.filter((f) => CODE_EXTS.has(f.ext));
  const frontendFiles = allCode.filter((f) => isFrontendPath(f.rel));
  const backendFiles = allCode.filter((f) => isBackendPath(f.rel) || !isFrontendPath(f.rel));
  const webhookFiles = backendFiles.filter((f) =>
    /webhook|notification|ipn|mercadopago/i.test(f.rel) || /x-signature|notification_url|merchant_order/i.test(f.content)
  );
  const allContent = allCode.map((f) => f.content).join("\n");
  const { stack, sdk } = detectStackAndSdk(allCode, pkgJson);
  const modes = detectModes(allContent, args.modes);
  const isPt = args.lang === "pt";
  const t = (pt, en) => (isPt ? pt : en);

  const results = {};
  const setResult = (id, status, note, evidence = []) => {
    results[id] = { status, note, evidence: evidence.slice(0, 8) };
  };

  // --- SEC-01: Zero Access Token in frontend or hardcoded ---
  const publicTokenEnvHits = [];
  for (const f of allCode) {
    for (let i = 0; i < f.lines.length; i++) {
      const line = f.lines[i];
      if (/(NEXT_PUBLIC_|VITE_|REACT_APP_|NUXT_PUBLIC_)[A-Z0-9_]*ACCESS_TOKEN/i.test(line)) {
        publicTokenEnvHits.push({ file: f.rel, line: i + 1, snippet: line.trim().slice(0, 120) });
      }
      if (/['"`](APP_USR-|TEST-)[A-Za-z0-9-]{24,}['"`]/.test(line) && !/public[_-]?key/i.test(line)) {
        const masked = line.replace(/(APP_USR-|TEST-)[A-Za-z0-9-]{24,}/g, (m) => maskToken(m));
        publicTokenEnvHits.push({ file: f.rel, line: i + 1, snippet: masked.trim().slice(0, 120) });
      }
      if (isFrontendPath(f.rel) && /ACCESS_TOKEN|Authorization["']?\s*[:=]\s*["'`]Bearer\s+/i.test(line) && !isCommentLine(line)) {
        publicTokenEnvHits.push({ file: f.rel, line: i + 1, snippet: line.trim().slice(0, 120) });
      }
    }
  }
  for (const ef of envFiles.filter((e) => !e.isExample)) {
    for (const [k, v] of Object.entries(ef.vars)) {
      if (/(NEXT_PUBLIC_|VITE_|REACT_APP_|NUXT_PUBLIC_).*ACCESS_TOKEN/i.test(k) && v) {
        publicTokenEnvHits.push({ file: ef.rel, line: 1, snippet: `${k}=${maskToken(v)}` });
      }
    }
  }
  if (publicTokenEnvHits.length > 0) {
    setResult(
      "SEC-01",
      "fail",
      t("Access Token exposto no frontend, em prefixo público ou hardcoded.", "Access Token exposed in frontend, public env prefix, or hardcoded."),
      publicTokenEnvHits
    );
  } else {
    setResult("SEC-01", "pass", t("Nenhum Access Token exposto detectado no código.", "No exposed Access Token detected in source code."));
  }

  // --- SEC-02: Env vars & .env protected in .gitignore ---
  const realEnvFiles = envFiles.filter((e) => !e.isExample);
  const envIgnored = /(^|\r?\n)\s*\.env(\b|\.\*)?\s*(\r?\n|$)/m.test(gitignoreContent);
  const usesEnvVars = /process\.env\.|import\.meta\.env\.|os\.getenv|os\.environ|getenv\(|env\(/i.test(allContent);
  if (realEnvFiles.length > 0 && !envIgnored) {
    setResult(
      "SEC-02",
      "fail",
      t("Arquivo .env encontrado sem proteção no .gitignore.", ".env file present without protection in .gitignore."),
      realEnvFiles.map((e) => ({ file: e.rel, line: 1, snippet: ".env missing from .gitignore" }))
    );
  } else if (usesEnvVars && envIgnored) {
    setResult("SEC-02", "pass", t("Variáveis de ambiente usadas e .env protegido no .gitignore.", "Environment variables used and .env ignored in .gitignore."));
  } else if (usesEnvVars && !envIgnored && realEnvFiles.length === 0) {
    setResult(
      "SEC-02",
      "partial",
      t("Variáveis de ambiente usadas, mas .gitignore não lista .env explicitamente.", "Environment variables used, but .gitignore does not explicitly list .env.")
    );
  } else {
    setResult("SEC-02", "unverified", t("Não foi possível confirmar uso de variáveis de ambiente e .gitignore.", "Could not confirm environment variable usage and .gitignore."));
  }

  // --- SEC-03: Strict Sandbox vs Production segregation ---
  const envMismatchHits = [];
  for (const ef of realEnvFiles) {
    const pkEntry = Object.entries(ef.vars).find(([k]) => /MP_PUBLIC_KEY|MERCADO.*PUBLIC_KEY/i.test(k));
    const atEntry = Object.entries(ef.vars).find(([k]) => /MP_ACCESS_TOKEN|MERCADO.*ACCESS_TOKEN/i.test(k));
    const mpEnv = (ef.vars.MP_ENV || ef.vars.NODE_ENV || "").toLowerCase();
    if (pkEntry && atEntry && pkEntry[1] && atEntry[1]) {
      const pkTest = pkEntry[1].startsWith("TEST-");
      const atTest = atEntry[1].startsWith("TEST-");
      const pkProd = pkEntry[1].startsWith("APP_USR-");
      const atProd = atEntry[1].startsWith("APP_USR-");
      if ((pkTest && atProd) || (pkProd && atTest)) {
        envMismatchHits.push({
          file: ef.rel,
          line: 1,
          snippet: `${pkEntry[0]}=${maskToken(pkEntry[1])} vs ${atEntry[0]}=${maskToken(atEntry[1])}`,
        });
      }
      if (mpEnv === "sandbox" && atProd) {
        envMismatchHits.push({
          file: ef.rel,
          line: 1,
          snippet: `MP_ENV=sandbox with ${atEntry[0]}=${maskToken(atEntry[1])}`,
        });
      }
    }
  }
  if (envMismatchHits.length > 0) {
    setResult(
      "SEC-03",
      "fail",
      t("Mistura ou conflito entre credenciais TEST- e APP_USR-.", "Mismatch or conflict between TEST- and APP_USR- credentials."),
      envMismatchHits
    );
  } else if (realEnvFiles.length > 0) {
    setResult("SEC-03", "pass", t("Nenhum conflito de prefixos detectado nos arquivos .env.", "No credential prefix mismatch detected in .env files."));
  } else {
    setResult(
      "SEC-03",
      "pass",
      t("Nenhum .env real com mistura de chaves encontrado; confirme em produção com check-sandbox-api.mjs.", "No conflicting real .env found; verify live pairs with check-sandbox-api.mjs.")
    );
  }

  // --- SEC-04: HTTPS enforced ---
  const httpHits = findMatches(
    backendFiles,
    /(notification_url|back_urls|success|pending|failure)["']?\s*[:=]\s*["'`]http:\/\/(?!localhost|127\.0\.0\.1)/i
  );
  const httpLocalNoGuard = findMatches(
    backendFiles,
    /(notification_url|back_urls|success|pending|failure)["']?\s*[:=]\s*["'`]http:\/\/(localhost|127\.0\.0\.1)/i
  ).filter((h) => !/development|dev|sandbox|localhost.*env/i.test(h.snippet));
  const combinedHttp = [...httpHits, ...httpLocalNoGuard];
  if (combinedHttp.length > 0) {
    setResult(
      "SEC-04",
      "fail",
      t("URL HTTP insegura detectada em back_urls ou notification_url.", "Insecure HTTP URL detected in back_urls or notification_url."),
      combinedHttp
    );
  } else if (/https:\/\//i.test(allContent)) {
    setResult("SEC-04", "pass", t("Nenhuma URL HTTP insegura em endpoints de pagamento/retorno.", "No insecure HTTP URLs found in payment/callback endpoints."));
  } else {
    setResult("SEC-04", "unverified", t("Confirme manualmente que checkout, back_urls e notification_url usam HTTPS.", "Manually confirm checkout, back_urls, and notification_url enforce HTTPS."));
  }

  // --- SEC-05: PCI-DSS SAQ A ---
  const rawCardHits = findMatches(
    backendFiles,
    /\b(card_number|cardNumber|pan_number|cvv|security_code|securityCode)\b\s*[:=]|req\.body\.(card_number|cardNumber|cvv|security_code)/i,
    (f) => !isFrontendPath(f.rel)
  ).filter((h) => !isCommentLine(h.snippet));
  if (rawCardHits.length > 0) {
    setResult(
      "SEC-05",
      "fail",
      t("Possível manipulação de dados brutos de cartão no backend (risco PCI-DSS).", "Possible raw card data handling on backend (PCI-DSS risk)."),
      rawCardHits
    );
  } else {
    setResult("SEC-05", "pass", t("Nenhum dado bruto de cartão manipulado no backend.", "No raw card data handling detected on backend."));
  }

  // --- SEC-06: Safe logging ---
  const logLeakHits = findMatches(
    allCode,
    /(console\.(log|info|warn|error)|logger\.(log|info|warn|error))\s*\([^)]*(access[_-]?token|webhook[_-]?secret|authorization|x-signature|card[_-]?token)/i
  );
  if (logLeakHits.length > 0) {
    setResult(
      "SEC-06",
      "fail",
      t("Possível vazamento de credenciais ou tokens em logs.", "Potential credential or token leak in log statements."),
      logLeakHits
    );
  } else {
    setResult("SEC-06", "pass", t("Nenhum log explícito de segredos detectado.", "No explicit secret logging detected."));
  }

  // --- ARCH-01: Server-side creation & price recalculation ---
  const clientPriceHits = findMatches(
    backendFiles,
    /(transaction_amount|unit_price|total_amount)\s*:\s*(Number\s*\(\s*)?req\.body\./i
  );
  const clientPriceVarHits = findMatches(
    backendFiles,
    /const\s+\{[^}]*\b(amount|transaction_amount|price|unit_price|total_amount)\b[^}]*\}\s*=\s*req\.body/i
  );
  const frontCreateHits = findMatches(
    frontendFiles,
    /api\.mercadopago\.com\/(v1\/(orders|payments)|checkout\/preferences)/i
  );
  if (clientPriceHits.length > 0 || frontCreateHits.length > 0) {
    setResult(
      "ARCH-01",
      "fail",
      t("Valor do pagamento vindo do req.body ou chamada direta à API MP pelo frontend.", "Payment amount taken from req.body or direct MP API call from frontend."),
      [...clientPriceHits, ...frontCreateHits]
    );
  } else if (clientPriceVarHits.length > 0) {
    setResult(
      "ARCH-01",
      "partial",
      t("Destructuring de valor/preço detectado em req.body; confirme se o backend recalcula a partir do BD.", "Amount/price destructured from req.body; verify server recalculates from DB."),
      clientPriceVarHits
    );
  } else if (/price|unit_price|total/i.test(backendFiles.map((f) => f.content).join("\n"))) {
    setResult("ARCH-01", "pass", t("Criação no backend sem confiar em preços diretos de req.body.", "Server-side creation without trusting direct req.body prices."));
  } else {
    setResult("ARCH-01", "unverified", t("Confirme que o valor final é recalculado no backend.", "Confirm final payment amount is recalculated server-side."));
  }

  // --- ARCH-02: Official SDK up-to-date ---
  if (sdk.name === "mercadopago") {
    if (sdk.modern) {
      setResult("ARCH-02", "pass", t(`SDK oficial mercadopago ${sdk.version} detectado.`, `Official mercadopago SDK ${sdk.version} detected.`));
    } else {
      setResult("ARCH-02", "partial", t(`SDK mercadopago legado (${sdk.version}) detectado; atualize para v2+.`, `Legacy mercadopago SDK (${sdk.version}) detected; upgrade to v2+.`));
    }
  } else if (/api\.mercadopago\.com/i.test(allContent)) {
    setResult("ARCH-02", "partial", t("Uso direto de REST sem SDK oficial detectado; avalie adotar o SDK oficial v2+.", "Direct REST usage without official SDK detected; consider official SDK v2+."));
  } else {
    setResult("ARCH-02", "unverified", t("SDK do Mercado Pago não identificado automaticamente.", "Mercado Pago SDK not automatically detected."));
  }

  // --- ARCH-03: Orders API adoption ---
  if (modes.includes("checkout_api_orders") || /\/v1\/orders|\bnew Order\b/i.test(allContent)) {
    setResult("ARCH-03", "pass", t("Uso da Orders API (/v1/orders) detectado.", "Orders API (/v1/orders) usage detected."));
  } else if (modes.includes("checkout_api_payments")) {
    setResult(
      "ARCH-03",
      "partial",
      t("Uso da Payments API legada (/v1/payments). Considere migrar ou planejar coexistência com /v1/orders.", "Legacy Payments API (/v1/payments) detected. Consider migrating or planning coexistence with /v1/orders.")
    );
  } else {
    setResult("ARCH-03", "na", t("Não aplicável à modalidade atual.", "Not applicable to current mode."));
  }

  // --- ARCH-04: Timeout HTTP & error handling ---
  const hasTimeout = /AbortSignal\.timeout|timeout\s*[:=]\s*\d+|setTimeout\s*\([^)]*abort|options\s*:\s*\{\s*timeout/i.test(backendFiles.map((f) => f.content).join("\n"));
  const hasErrorHandling = /try\s*\{/.test(backendFiles.map((f) => f.content).join("\n")) &&
    /\bcatch\s*(\(|{)/.test(backendFiles.map((f) => f.content).join("\n"));
  if (hasTimeout && hasErrorHandling) {
    setResult("ARCH-04", "pass", t("Timeout HTTP e tratamento try/catch detectados.", "HTTP timeout and try/catch error handling detected."));
  } else if (hasErrorHandling) {
    setResult("ARCH-04", "partial", t("try/catch presente, mas timeout HTTP explícito (10–15s) não encontrado.", "try/catch present, but explicit HTTP timeout (10-15s) not found."));
  } else {
    setResult("ARCH-04", "fail", t("Ausência de timeout HTTP e tratamento robusto de erros.", "Missing HTTP timeout and robust error handling."));
  }

  // --- ARCH-05: Dedicated payment service layer ---
  const hasServiceFile = backendFiles.some((f) => /(service|client|gateway|provider)/i.test(f.rel) && /mercadopago|\/v1\/(orders|payments)|preferences/i.test(f.content));
  if (hasServiceFile) {
    setResult("ARCH-05", "pass", t("Integração encapsulada em serviço/módulo dedicado.", "Integration encapsulated in a dedicated service/module."));
  } else {
    setResult("ARCH-05", "partial", t("Considere isolar a integração em um arquivo de serviço dedicado.", "Consider isolating the integration into a dedicated service file."));
  }

  // --- QUAL-01: external_reference ---
  const extRefHits = findMatches(backendFiles, /external_reference/);
  if (extRefHits.length > 0) {
    setResult("QUAL-01", "pass", t("external_reference presente no payload backend.", "external_reference present in backend payload."), extRefHits);
  } else {
    setResult("QUAL-01", "fail", t("external_reference não encontrado na criação de preferência/order/payment.", "external_reference missing from preference/order/payment creation."));
  }

  // --- QUAL-02: statement_descriptor (<= 13 chars) ---
  const stmtHits = findMatches(backendFiles, /statement_descriptor["']?\s*[:=]\s*["'`]([^"'`]+)["'`]/);
  if (stmtHits.length > 0) {
    const valMatch = stmtHits[0].snippet.match(/statement_descriptor["']?\s*[:=]\s*["'`]([^"'`]+)["'`]/);
    const len = valMatch ? valMatch[1].length : 0;
    if (len > 13) {
      setResult("QUAL-02", "fail", t(`statement_descriptor excede 13 caracteres (${len}).`, `statement_descriptor exceeds 13 characters (${len}).`), stmtHits);
    } else {
      setResult("QUAL-02", "pass", t("statement_descriptor presente e dentro do limite de 13 caracteres.", "statement_descriptor present and within 13 characters."), stmtHits);
    }
  } else if (/statement_descriptor/.test(backendFiles.map((f) => f.content).join("\n"))) {
    setResult("QUAL-02", "pass", t("statement_descriptor presente (verifique limite de 13 caracteres em runtime).", "statement_descriptor present (verify <= 13 chars at runtime)."));
  } else {
    setResult("QUAL-02", "fail", t("statement_descriptor ausente.", "statement_descriptor missing."));
  }

  // --- QUAL-03: items[] with category_id ---
  const backendAll = backendFiles.map((f) => f.content).join("\n");
  const hasCategoryId = /category_id/.test(backendAll);
  const hasItems = /\bitems\s*:/.test(backendAll);
  if (hasItems && hasCategoryId) {
    setResult("QUAL-03", "pass", t("items[] com category_id detectado.", "items[] with category_id detected."));
  } else if (hasItems) {
    setResult("QUAL-03", "partial", t("items[] presente, mas category_id ausente.", "items[] present, but category_id missing."));
  } else {
    setResult("QUAL-03", "fail", t("items[] e category_id ausentes.", "items[] and category_id missing."));
  }

  // --- QUAL-04: enriched payer ---
  const hasPayer = /\bpayer\s*:/.test(backendAll);
  const payerSignals = ["email", "first_name", "last_name", "identification", "phone", "address"].filter((k) =>
    new RegExp(`\\b${k}\\b`).test(backendAll)
  );
  if (hasPayer && payerSignals.length >= 4) {
    setResult("QUAL-04", "pass", t(`Objeto payer enriquecido (${payerSignals.join(", ")}).`, `Enriched payer object (${payerSignals.join(", ")}).`));
  } else if (hasPayer) {
    setResult("QUAL-04", "partial", t(`Objeto payer presente, mas incompleto (${payerSignals.join(", ") || "apenas básico"}).`, `payer object present, but incomplete (${payerSignals.join(", ") || "basic only"}).`));
  } else {
    setResult("QUAL-04", "fail", t("Objeto payer ausente no payload.", "payer object missing from payload."));
  }

  // --- QUAL-05: Device ID & X-meli-session-id ---
  const hasDeviceScript = /mercadopago\.com\/v2\/security\.js|@mercadopago\/sdk-js|sdk\.mercadopago\.com\/js\/v2|MP_DEVICE_SESSION_ID/i.test(allContent);
  const hasSessionHeader = /X-meli-session-id/i.test(backendAll);
  if (isRuleApplicable(catalog.rules.find((r) => r.id === "QUAL-05"), modes)) {
    if (hasDeviceScript && hasSessionHeader) {
      setResult("QUAL-05", "pass", t("Coleta de Device ID e header X-meli-session-id detectados.", "Device ID collection and X-meli-session-id header detected."));
    } else if (hasDeviceScript || hasSessionHeader) {
      setResult("QUAL-05", "partial", t("Device ID parcialmente implementado; garanta coleta no front e envio em X-meli-session-id.", "Device ID partially implemented; ensure frontend collection and X-meli-session-id forwarding."));
    } else {
      setResult("QUAL-05", "fail", t("Device ID (security.js / sdk-js) e X-meli-session-id ausentes.", "Device ID (security.js / sdk-js) and X-meli-session-id missing."));
    }
  } else {
    setResult("QUAL-05", "na", t("Não aplicável apenas ao Checkout Pro hospedado.", "Not applicable to hosted Checkout Pro only."));
  }

  // --- QUAL-06: additional_info ---
  if (isRuleApplicable(catalog.rules.find((r) => r.id === "QUAL-06"), modes)) {
    if (/additional_info/.test(backendAll)) {
      setResult("QUAL-06", "pass", t("Bloco additional_info detectado.", "additional_info block detected."));
    } else {
      setResult("QUAL-06", "fail", t("Bloco additional_info ausente.", "additional_info block missing."));
    }
  } else {
    setResult("QUAL-06", "na", t("Não aplicável à modalidade atual.", "Not applicable to current mode."));
  }

  // --- QUAL-07: binary_mode / date_of_expiration ---
  if (/date_of_expiration|expiration_date_to|expiration_time|binary_mode/.test(backendAll)) {
    setResult("QUAL-07", "pass", t("Configuração de expiração ou binary_mode detectada.", "Expiration or binary_mode configuration detected."));
  } else {
    setResult("QUAL-07", "partial", t("Considere configurar date_of_expiration e avaliar binary_mode.", "Consider setting date_of_expiration and evaluating binary_mode."));
  }

  // --- IDEM-01: X-Idempotency-Key ---
  if (isRuleApplicable(catalog.rules.find((r) => r.id === "IDEM-01"), modes)) {
    const idemHits = findMatches(backendFiles, /X-Idempotency-Key|idempotencyKey/i);
    if (idemHits.length > 0) {
      setResult("IDEM-01", "pass", t("Header X-Idempotency-Key / idempotencyKey detectado.", "X-Idempotency-Key / idempotencyKey header detected."), idemHits);
    } else {
      setResult("IDEM-01", "fail", t("Header obrigatório X-Idempotency-Key não encontrado.", "Mandatory X-Idempotency-Key header not found."));
    }
  } else {
    setResult("IDEM-01", "na", t("Não aplicável apenas ao Checkout Pro.", "Not applicable to Checkout Pro only."));
  }

  // --- IDEM-02: Amount & currency cross-check (semantic assisted) ---
  const hasAmountCheck = /(transaction_amount|total_amount|paidAmount|mpAmount)[\s\S]{0,120}(order\.total|dbOrder\.total|expectedAmount|expectedTotal)|Math\.abs\([^)]*(amount|total)/i.test(backendAll);
  const hasCurrencyCheck = /currency_id|currency\s*[!=]==/i.test(backendAll);
  if (hasAmountCheck && hasCurrencyCheck) {
    setResult("IDEM-02", "pass", t("Cross-check de valor e moeda detectado no código.", "Amount and currency cross-check detected in code."));
  } else if (hasAmountCheck) {
    setResult("IDEM-02", "partial", t("Cross-check de valor encontrado; valide também currency_id.", "Amount cross-check found; also validate currency_id."));
  } else {
    setResult("IDEM-02", "unverified", t("Revisão semântica necessária: confirmar comparação de valor e moeda contra o BD antes de aprovar.", "Semantic review required: confirm amount and currency check against DB before fulfilling."));
  }

  // --- IDEM-03: Idempotent DB status update (semantic assisted) ---
  const hasDbIdem = /(processedEvent|processed_event|event_id|idempotency|alreadyProcessed|WHERE\s+status\s*!=\s*['"]paid['"]|status\s*===\s*['"]paid['"]\s*\)?\s*return)/i.test(backendAll);
  if (hasDbIdem) {
    setResult("IDEM-03", "pass", t("Guarda idempotente de transição de status/evento detectada.", "Idempotent status/event guard detected."));
  } else {
    setResult("IDEM-03", "unverified", t("Revisão semântica necessária: confirmar lock/transação atômica ou tabela de eventos processados.", "Semantic review required: confirm atomic transaction/lock or processed events table."));
  }

  // --- IDEM-04: Full lifecycle statuses ---
  const statuses = ["approved", "pending", "rejected", "cancelled", "refunded", "charged_back"];
  const foundStatuses = statuses.filter((s) => new RegExp(`["']${s}["']|\\b${s}\\s*:`).test(allContent));
  if (foundStatuses.length >= 5) {
    setResult("IDEM-04", "pass", t(`Ciclo de vida coberto (${foundStatuses.join(", ")}).`, `Lifecycle statuses covered (${foundStatuses.join(", ")}).`));
  } else if (foundStatuses.length >= 2) {
    setResult("IDEM-04", "partial", t(`Apenas parte dos status tratada (${foundStatuses.join(", ")}).`, `Only partial statuses handled (${foundStatuses.join(", ")}).`));
  } else {
    setResult("IDEM-04", "fail", t("Tratamento explícito de status do ciclo de vida não encontrado.", "Explicit lifecycle status handling not found."));
  }

  // --- IDEM-05: Persist official IDs ---
  if (/(mp_payment_id|mp_order_id|payment_id|merchant_order_id|order_id)/.test(backendAll)) {
    setResult("IDEM-05", "pass", t("Referência a IDs oficiais do Mercado Pago para persistência detectada.", "Mercado Pago official ID persistence fields detected."));
  } else {
    setResult("IDEM-05", "unverified", t("Confirme que payment_id/order_id são persistidos no banco.", "Confirm payment_id/order_id are persisted in database."));
  }

  // --- WH-01: Webhook endpoint configured ---
  const hasWebhookRoute = webhookFiles.length > 0 || /notification_url/.test(backendAll);
  if (hasWebhookRoute) {
    setResult("WH-01", "pass", t("Rota de webhook / notification_url detectada.", "Webhook route / notification_url detected."), webhookFiles.map((f) => ({ file: f.rel, line: 1, snippet: "webhook handler" })));
  } else {
    setResult("WH-01", "fail", t("Nenhum endpoint de webhook ou notification_url detectado.", "No webhook endpoint or notification_url detected."));
  }

  // --- WH-02: HMAC-SHA256 x-signature validation ---
  const whText = webhookFiles.map((f) => f.content).join("\n");
  const hasSigHeader = /x-signature/i.test(whText);
  const hasHmac = /createHmac\s*\(\s*["']sha256["']|hmac\.new|hash_hmac\s*\(\s*["']sha256["']/i.test(whText);
  const hasTimingSafe = /timingSafeEqual|compare_digest|hash_equals/i.test(whText);
  const hasLowercase = /toLowerCase\s*\(|\.lower\s*\(|strtolower\s*\(/i.test(whText);
  if (hasSigHeader && hasHmac && hasTimingSafe && hasLowercase) {
    setResult("WH-02", "pass", t("Validação HMAC-SHA256 de x-signature com toLowerCase() e timing-safe detectada.", "HMAC-SHA256 x-signature validation with lowercase and timing-safe compare detected."));
  } else if (hasSigHeader && hasHmac) {
    const missing = [];
    if (!hasTimingSafe) missing.push("timingSafeEqual/compare_digest/hash_equals");
    if (!hasLowercase) missing.push("toLowerCase() on data.id");
    setResult("WH-02", "partial", t(`Validação x-signature incompleta; faltando: ${missing.join(", ")}.`, `Incomplete x-signature validation; missing: ${missing.join(", ")}.`));
  } else {
    setResult("WH-02", "fail", t("Validação criptográfica de x-signature (HMAC-SHA256) ausente no webhook.", "Missing HMAC-SHA256 x-signature verification in webhook handler."));
  }

  // --- WH-03: Authoritative re-fetch on MP API ---
  const hasRefetch = /\/v1\/(payments|orders)\/|payment\.get\s*\(|order\.get\s*\(|fetchMercadoPago(Payment|Order)|getPayment\s*\(|getOrder\s*\(/i.test(whText);
  if (hasRefetch) {
    setResult("WH-03", "pass", t("Reconsulta autoritativa na API MP detectada no webhook.", "Authoritative MP API re-fetch detected in webhook."));
  } else if (webhookFiles.length > 0) {
    setResult("WH-03", "fail", t("Webhook aparenta confiar no body sem reconsultar GET /v1/payments ou /v1/orders.", "Webhook appears to trust payload body without re-fetching GET /v1/payments or /v1/orders."));
  } else {
    setResult("WH-03", "unverified", t("Handler de webhook não encontrado para validar reconsulta.", "Webhook handler not found to verify authoritative re-fetch."));
  }

  // --- WH-04: Fast HTTP 200 OK ---
  const returns200 = /status\s*\(\s*200\s*\)|sendStatus\s*\(\s*200\s*\)|status:\s*200|status_code\s*=\s*200|response\([^)]*200/i.test(whText);
  if (returns200) {
    setResult("WH-04", "pass", t("Resposta explícita HTTP 200 detectada no webhook.", "Explicit HTTP 200 response detected in webhook."));
  } else {
    setResult("WH-04", "unverified", t("Confirme que o webhook responde HTTP 200 OK em menos de 3s.", "Confirm webhook responds HTTP 200 OK in under 3s."));
  }

  // --- WH-05: Topic/event filtering ---
  const hasTopicFilter = /(\btopic\b|\btype\b|body\.type|query\.topic)[\s\S]{0,120}(payment|order|merchant_order|chargebacks)/i.test(whText);
  if (hasTopicFilter) {
    setResult("WH-05", "pass", t("Filtro de tópicos/eventos detectado no webhook.", "Topic/event filtering detected in webhook."));
  } else {
    setResult("WH-05", "fail", t("Filtro explícito de tópicos (payment, order, merchant_order) não encontrado no webhook.", "Explicit topic filter (payment, order, merchant_order) missing in webhook."));
  }

  // --- WH-06: Reconciliation / polling fallback ---
  const hasCron = /reconcil|cron|schedule|setInterval|pollPending/i.test(backendAll);
  if (hasCron) {
    setResult("WH-06", "pass", t("Rotina de reconciliação/polling detectada.", "Reconciliation/polling routine detected."));
  } else {
    setResult("WH-06", "partial", t("Rotina de fallback para pedidos pending não detectada (recomendado).", "Fallback job for pending orders not detected (recommended)."));
  }

  // --- UX-01: Checkout Pro back_urls & auto_return ---
  if (isRuleApplicable(catalog.rules.find((r) => r.id === "UX-01"), modes)) {
    const hasBackUrls = /back_urls/.test(backendAll) && /success/.test(backendAll) && /pending/.test(backendAll) && /failure/.test(backendAll);
    const hasAutoReturn = /auto_return/.test(backendAll);
    if (hasBackUrls && hasAutoReturn) {
      setResult("UX-01", "pass", t("back_urls completas e auto_return detectados.", "Complete back_urls and auto_return detected."));
    } else if (hasBackUrls) {
      setResult("UX-01", "partial", t("back_urls presentes; avalie configurar auto_return com URL HTTPS.", "back_urls present; consider setting auto_return with HTTPS URL."));
    } else {
      setResult("UX-01", "fail", t("back_urls (success/pending/failure) ausentes no Checkout Pro.", "back_urls (success/pending/failure) missing for Checkout Pro."));
    }
  } else {
    setResult("UX-01", "na", t("Não aplicável sem Checkout Pro.", "Not applicable without Checkout Pro."));
  }

  // --- UX-02: Checkout Bricks cleanup ---
  if (isRuleApplicable(catalog.rules.find((r) => r.id === "UX-02"), modes)) {
    const frontAll = frontendFiles.map((f) => f.content).join("\n");
    const hasBrickInit = /bricks\s*\(|\.create\s*\(\s*["'](payment|cardPayment|wallet|statusScreen)["']|@mercadopago\/sdk-react/i.test(frontAll);
    const hasUnmount = /\.unmount\s*\(|@mercadopago\/sdk-react/i.test(frontAll);
    if (hasBrickInit && hasUnmount) {
      setResult("UX-02", "pass", t("Inicialização de Bricks com cleanup (unmount) detectada.", "Bricks initialization with unmount cleanup detected."));
    } else if (hasBrickInit) {
      setResult("UX-02", "partial", t("Brick detectado sem cleanup explícito (controller.unmount()).", "Brick detected without explicit cleanup (controller.unmount())."));
    } else {
      setResult("UX-02", "unverified", t("Confirme inicialização e unmount() dos Bricks.", "Confirm Bricks initialization and unmount() cleanup."));
    }
  } else {
    setResult("UX-02", "na", t("Não aplicável sem Checkout Bricks.", "Not applicable without Checkout Bricks."));
  }

  // --- UX-03: Double-submit guard & status_detail mapping ---
  const frontAll = frontendFiles.map((f) => f.content).join("\n");
  const hasSubmitGuard = /isSubmitting|disabled\s*=|loading/i.test(frontAll);
  const hasStatusDetailMap = /cc_rejected_|status_detail/i.test(allContent);
  if (hasSubmitGuard && hasStatusDetailMap) {
    setResult("UX-03", "pass", t("Proteção de duplo envio e mapeamento de status_detail detectados.", "Double-submit guard and status_detail mapping detected."));
  } else if (hasSubmitGuard || hasStatusDetailMap) {
    setResult("UX-03", "partial", t("Implemente tanto disabled/loading no botão quanto tradução de status_detail.", "Implement both submit disabled/loading state and friendly status_detail mapping."));
  } else {
    setResult("UX-03", "fail", t("Proteção contra duplo envio e mensagens amigáveis de status_detail ausentes.", "Missing double-submit guard and friendly status_detail error mapping."));
  }

  // --- UX-04: Pix flow ---
  if (isRuleApplicable(catalog.rules.find((r) => r.id === "UX-04"), modes)) {
    const hasQrBase64 = /qr_code_base64/.test(allContent);
    const hasQrCopy = /qr_code/.test(allContent);
    if (hasQrBase64 && hasQrCopy) {
      setResult("UX-04", "pass", t("Fluxo Pix com QR Code base64 e Copia e Cola detectado.", "Pix flow with base64 QR code and copy-paste code detected."));
    } else {
      setResult("UX-04", "partial", t("Garanta exibição de qr_code_base64, qr_code (Copia e Cola) e expiração.", "Ensure qr_code_base64, qr_code (copy-paste), and expiration are rendered."));
    }
  } else {
    setResult("UX-04", "na", t("Pix não está nas modalidades ativas.", "Pix is not in active modes."));
  }

  // --- UX-05: Boleto flow ---
  if (isRuleApplicable(catalog.rules.find((r) => r.id === "UX-05"), modes)) {
    const hasPdf = /external_resource_url/.test(allContent);
    const hasBarcode = /barcode|digitable_line|linha_digitavel/i.test(allContent);
    if (hasPdf && hasBarcode) {
      setResult("UX-05", "pass", t("Fluxo Boleto com PDF e linha digitável detectado.", "Boleto flow with PDF URL and barcode/digitable line detected."));
    } else {
      setResult("UX-05", "partial", t("Garanta exibição de external_resource_url (PDF), linha digitável e vencimento.", "Ensure external_resource_url (PDF), barcode, and due date are rendered."));
    }
  } else {
    setResult("UX-05", "na", t("Boleto não está nas modalidades ativas.", "Boleto is not in active modes."));
  }

  // --- UX-06: E2E Sandbox validation (always runtime / unverified by static scan) ---
  setResult(
    "UX-06",
    "unverified",
    t(
      "Validação runtime obrigatória: execute compra APRO e recusa FUND/OTHE em Sandbox com Conta Teste Comprador + teste webhook probe.",
      "Runtime verification required: run APRO approved and FUND/OTHE rejected Sandbox flows with Test Buyer + webhook probe."
    )
  );

  const output = {
    meta: {
      scannedAt: new Date().toISOString(),
      target: toPosix(targetDir),
      lang: args.lang,
      filesScanned: allCode.length,
      envFilesFound: realEnvFiles.map((e) => e.rel),
      stack,
      sdk,
      modes,
      catalogVersion: catalog.version,
    },
    results,
  };

  if (args.out) {
    const outPath = path.resolve(args.out);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(output, null, 2), "utf8");
  }

  if (args.format === "text") {
    console.log(`Mercado Pago Scan (${output.meta.target})`);
    console.log(`Modes: ${modes.join(", ")} | Stack: ${stack.join(", ") || "unknown"} | Files: ${allCode.length}`);
    for (const r of catalog.rules) {
      const res = results[r.id];
      console.log(`[${res.status.toUpperCase().padEnd(10)}] ${r.id} (${r.severity}): ${res.note}`);
    }
  } else {
    console.log(JSON.stringify(output, null, 2));
  }
}

main();
