#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SKILL_DIR = path.resolve(__dirname, "../skills/mercado-pago-checkout-audit");
const DIST_DIR = path.resolve(__dirname, "../dist");

function readSkillFile(rel) {
  return fs.readFileSync(path.join(SKILL_DIR, rel), "utf8").trim();
}

function buildRulesTable(catalog, lang) {
  const isPt = lang === "pt";
  const lines = [];
  lines.push(`| ID | ${isPt ? "Pilar" : "Pillar"} | ${isPt ? "Sev." : "Sev."} | ${isPt ? "Peso" : "Wt"} | ${isPt ? "Modalidades" : "Modes"} | ${isPt ? "NA?" : "NA?"} | ${isPt ? "Título & Critério de Aprovação" : "Title & Pass Criteria"} |`);
  lines.push("| :--- | :--- | :---: | :---: | :--- | :---: | :--- |");
  for (const r of catalog.rules) {
    lines.push(
      `| \`${r.id}\` | \`${r.pillar}\` | ${r.severity} | ${r.weight} | \`${r.appliesTo.join(",")}\` | ${r.allowNa ? "yes" : "no"} | **${r.title[lang]}** — ${r.passCriteria[lang]} |`
    );
  }
  return lines.join("\n");
}

function buildBundle(lang) {
  const isPt = lang === "pt";
  const catalog = JSON.parse(readSkillFile("checklists/rules-catalog.json"));
  const sections = [
    isPt
      ? `# Mercado Pago Checkout Audit — Prompt Autossuficiente para IAs Web (PT-BR)

> Cole este documento inteiro no ChatGPT, Claude Web, Gemini Web ou qualquer outra IA sem acesso ao terminal.
> Esta versão usa exatamente a mesma matriz de 35 regras, pesos e trava P0 (<= 69%) da CLI oficial.

**Instrução inicial para a IA:** ative o **Modo Web** descrito abaixo, responda em **PT-BR** mantendo os nomes oficiais de campos, headers e endpoints da API do Mercado Pago em inglês, e inicie pela **Fase 0** solicitando os arquivos do usuário (com segredos mascarados).`
      : `# Mercado Pago Checkout Audit — Self-Contained Web AI Prompt (EN)

> Paste this entire document into ChatGPT, Claude Web, Gemini Web, or any other AI without terminal access.
> This bundle uses the exact same 35-rule matrix, pillar weights, and P0 cap (<= 69%) as the local CLI.

**Initial instruction for the AI:** activate **Web Mode** below, respond in **English**, and start at **Phase 0** by requesting the user's relevant files (with all secrets masked).`,
    "---\n\n" + readSkillFile("SKILL.md"),
    "---\n\n" + readSkillFile("orchestrator/STATE_MACHINE.md"),
    "---\n\n" + readSkillFile("orchestrator/SCORING_ENGINE.md"),
    "---\n\n" + readSkillFile("orchestrator/TROUBLESHOOTING_MATRIX.md"),
    `---\n\n## ${isPt ? "Catálogo Oficial das 35 Regras" : "Official 35-Rule Catalog"} (v${catalog.version})\n\n` + buildRulesTable(catalog, lang),
    "---\n\n" + readSkillFile("references/01-integration-modes.md"),
    "---\n\n" + readSkillFile("references/02-credentials-and-sandbox.md"),
    "---\n\n" + readSkillFile("references/03-webhooks-and-security.md"),
    "---\n\n" + readSkillFile("references/04-quality-homologation.md"),
    "---\n\n" + readSkillFile("references/05-stack-patterns.md"),
    "---\n\n" + readSkillFile("checklists/pre-homologation-report.md"),
  ];
  return sections.join("\n\n") + "\n";
}

export function exportWebPrompts(outDir = DIST_DIR) {
  fs.mkdirSync(outDir, { recursive: true });
  const outputs = [];
  for (const lang of ["pt", "en"]) {
    const filePath = path.join(outDir, `mercado-pago-checkout-audit-web-${lang}.md`);
    fs.writeFileSync(filePath, buildBundle(lang), "utf8");
    outputs.push(filePath);
  }
  return outputs;
}

function main() {
  const outputs = exportWebPrompts();
  console.log(JSON.stringify({ ok: true, outputs }, null, 2));
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  main();
}
