#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CATALOG_PATH = path.resolve(__dirname, "../checklists/rules-catalog.json");

function parseArgs(argv) {
  const args = { input: null, modes: null, lang: null, format: "markdown", out: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--input" && argv[i + 1]) args.input = argv[++i];
    else if (a.startsWith("--input=")) args.input = a.slice(8);
    else if (a === "--modes" && argv[i + 1]) args.modes = argv[++i].split(",").map((s) => s.trim()).filter(Boolean);
    else if (a.startsWith("--modes=")) args.modes = a.slice(8).split(",").map((s) => s.trim()).filter(Boolean);
    else if (a === "--lang" && argv[i + 1]) args.lang = argv[++i];
    else if (a.startsWith("--lang=")) args.lang = a.slice(7);
    else if (a === "--format" && argv[i + 1]) args.format = argv[++i];
    else if (a.startsWith("--format=")) args.format = a.slice(9);
    else if (a === "--out" && argv[i + 1]) args.out = argv[++i];
    else if (a.startsWith("--out=")) args.out = a.slice(6);
  }
  return args;
}

function isRuleApplicable(rule, modes) {
  if (!modes || modes.length === 0) return true;
  if (rule.appliesTo.includes("all")) return true;
  return rule.appliesTo.some((m) => modes.includes(m));
}

function severityRank(sev) {
  if (sev === "P0") return 0;
  if (sev === "P1") return 1;
  return 2;
}

export function evaluateAudit(catalog, inputData, overrideModes = null, langOverride = null) {
  const lang = (langOverride || inputData?.meta?.lang || "pt") === "en" ? "en" : "pt";
  const modes = overrideModes || inputData?.meta?.modes || catalog.validModes;
  const rawResults = inputData?.results || {};
  const evaluated = [];
  const p0Blockers = [];
  const pendingItems = [];

  for (const rule of catalog.rules) {
    const applicable = isRuleApplicable(rule, modes);
    const entry = rawResults[rule.id] || {};
    let status = applicable ? entry.status || "unverified" : "na";
    let note = entry.note || "";
    const evidence = Array.isArray(entry.evidence) ? entry.evidence : [];

    if (!catalog.validStatuses.includes(status)) {
      status = "unverified";
    }
    // Anti-gaming: forbid na on rules marked allowNa: false when applicable
    if (applicable && status === "na" && rule.allowNa === false) {
      status = "unverified";
      note =
        lang === "pt"
          ? "NA proibido nesta regra obrigatória; rebaixado para unverified."
          : "NA is disallowed on this mandatory rule; downgraded to unverified.";
    }

    const item = {
      id: rule.id,
      pillar: rule.pillar,
      severity: rule.severity,
      weight: rule.weight,
      title: rule.title[lang],
      fixGuide: rule.fixGuide[lang],
      status,
      applicable,
      note,
      evidence,
    };
    evaluated.push(item);

    if (applicable && status !== "na" && status !== "pass") {
      pendingItems.push(item);
      if (rule.severity === "P0") {
        p0Blockers.push(item);
      }
    }
  }

  const pillarScores = [];
  let weightedSum = 0;
  let totalPillarWeight = 0;

  for (const pillar of catalog.pillars) {
    const pRules = evaluated.filter((r) => r.pillar === pillar.id && r.status !== "na");
    if (pRules.length === 0) {
      pillarScores.push({
        id: pillar.id,
        title: pillar.title[lang],
        weight: pillar.weight,
        score: null,
        active: false,
        passed: 0,
        total: 0,
      });
      continue;
    }
    const maxW = pRules.reduce((acc, r) => acc + r.weight, 0);
    const earnedW = pRules.reduce((acc, r) => acc + r.weight * (catalog.statusScores[r.status] ?? 0), 0);
    const score = (earnedW / maxW) * 100;
    const passed = pRules.filter((r) => r.status === "pass").length;

    weightedSum += score * pillar.weight;
    totalPillarWeight += pillar.weight;

    pillarScores.push({
      id: pillar.id,
      title: pillar.title[lang],
      weight: pillar.weight,
      score: Math.round(score * 10) / 10,
      active: true,
      passed,
      total: pRules.length,
    });
  }

  const rawScore = totalPillarWeight > 0 ? Math.round(weightedSum / totalPillarWeight) : 0;
  let effectiveScore = rawScore;
  let verdict = "NEEDS_FIXES";

  if (p0Blockers.length > 0) {
    effectiveScore = Math.min(rawScore, catalog.p0Cap);
    verdict = "BLOCKED";
  } else if (pendingItems.length === 0 && rawScore === 100) {
    effectiveScore = 100;
    verdict = "READY_100";
  } else {
    effectiveScore = Math.min(rawScore, 99);
    verdict = "NEEDS_FIXES";
  }

  pendingItems.sort((a, b) => severityRank(a.severity) - severityRank(b.severity) || b.weight - a.weight);

  return {
    lang,
    modes,
    rawScore,
    effectiveScore,
    p0CapApplied: p0Blockers.length > 0,
    p0Cap: catalog.p0Cap,
    verdict,
    p0Blockers,
    pendingItems,
    pillarScores,
    rules: evaluated,
  };
}

function renderMarkdown(report) {
  const isPt = report.lang === "pt";
  const lines = [];
  lines.push(`# ${isPt ? "Relatório de Auditoria — Mercado Pago Checkout" : "Mercado Pago Checkout Audit Report"}`);
  lines.push("");
  lines.push(`- **${isPt ? "Veredito" : "Verdict"}:** \`${report.verdict}\``);
  lines.push(`- **${isPt ? "Score Efetivo" : "Effective Score"}:** **${report.effectiveScore}%** (${isPt ? "bruto" : "raw"}: ${report.rawScore}%)`);
  lines.push(`- **${isPt ? "Modalidades" : "Modes"}:** \`${report.modes.join(", ")}\``);
  lines.push(`- **${isPt ? "Bloqueios P0" : "P0 Blockers"}:** ${report.p0Blockers.length}`);
  if (report.p0CapApplied) {
    lines.push(
      `> ${
        isPt
          ? `Teto P0 aplicado: score limitado a ${report.p0Cap}% até que todos os bloqueios P0 sejam resolvidos.`
          : `P0 cap applied: score capped at ${report.p0Cap}% until all P0 blockers are resolved.`
      }`
    );
  }
  lines.push("");
  lines.push(`## ${isPt ? "Scoreboard por Pilar" : "Pillar Scoreboard"}`);
  lines.push("");
  lines.push(`| ${isPt ? "Pilar" : "Pillar"} | ${isPt ? "Peso" : "Weight"} | ${isPt ? "Regras" : "Rules"} | Score |`);
  lines.push("| :--- | :---: | :---: | :---: |");
  for (const p of report.pillarScores) {
    lines.push(`| ${p.title} (\`${p.id}\`) | ${p.weight} | ${p.active ? `${p.passed}/${p.total}` : "N/A"} | ${p.active ? `${p.score}%` : "—"} |`);
  }
  lines.push("");

  if (report.pendingItems.length > 0) {
    lines.push(`## ${isPt ? "Fila Priorizada de Correções (P0 → P1 → P2)" : "Prioritized Fix Queue (P0 → P1 → P2)"}`);
    lines.push("");
    for (const item of report.pendingItems) {
      lines.push(`### \`${item.id}\` [${item.severity}] — ${item.title} (\`${item.status.toUpperCase()}\`)`);
      if (item.note) lines.push(`- **${isPt ? "Diagnóstico" : "Finding"}:** ${item.note}`);
      lines.push(`- **${isPt ? "Correção" : "Fix"}:** ${item.fixGuide}`);
      if (item.evidence && item.evidence.length > 0) {
        for (const ev of item.evidence.slice(0, 3)) {
          lines.push(`  - \`${ev.file}:${ev.line}\` — \`${ev.snippet}\``);
        }
      }
      lines.push("");
    }
  } else {
    lines.push(`## ${isPt ? "Certificado Pronto" : "Ready for Certification"}`);
    lines.push(
      isPt
        ? "Todas as regras aplicáveis atingiram `PASS` (100%). Prossiga para a Fase 6 e preencha `checklists/pre-homologation-report.md`."
        : "All applicable rules reached `PASS` (100%). Proceed to Phase 6 and fill out `checklists/pre-homologation-report.md`."
    );
  }
  return lines.join("\n") + "\n";
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.input) {
    console.error("Usage: node score-audit.mjs --input <scan.json> [--modes m1,m2] [--lang pt|en] [--format markdown|json] [--out file]");
    process.exit(1);
  }
  const catalog = JSON.parse(fs.readFileSync(CATALOG_PATH, "utf8"));
  const inputData = JSON.parse(fs.readFileSync(path.resolve(args.input), "utf8"));
  const report = evaluateAudit(catalog, inputData, args.modes, args.lang);
  const rendered = args.format === "json" ? JSON.stringify(report, null, 2) + "\n" : renderMarkdown(report);

  if (args.out) {
    const outPath = path.resolve(args.out);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, rendered, "utf8");
  }
  process.stdout.write(rendered);

  if (report.verdict === "READY_100") process.exit(0);
  if (report.verdict === "BLOCKED") process.exit(2);
  process.exit(1);
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  main();
}
