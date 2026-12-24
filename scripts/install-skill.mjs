#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SKILL_NAME = "mercado-pago-checkout-audit";
const SOURCE_DIR = path.resolve(__dirname, "../skills", SKILL_NAME);

const TARGET_MAP = {
  antigravity: {
    project: path.join(".agents", "skills", SKILL_NAME),
    global: path.join(os.homedir(), ".gemini", "config", "skills", SKILL_NAME),
  },
  claude: {
    project: path.join(".claude", "skills", SKILL_NAME),
    global: path.join(os.homedir(), ".claude", "skills", SKILL_NAME),
  },
  cursor: {
    project: path.join(".cursor", "skills", SKILL_NAME),
    global: path.join(os.homedir(), ".cursor", "skills", SKILL_NAME),
  },
  codex: {
    project: path.join(".codex", "skills", SKILL_NAME),
    global: path.join(os.homedir(), ".codex", "skills", SKILL_NAME),
  },
  gemini: {
    project: path.join(".agents", "skills", SKILL_NAME),
    global: path.join(os.homedir(), ".agents", "skills", SKILL_NAME),
  },
};

function parseArgs(argv) {
  const args = { target: "antigravity", scope: "project", cwd: process.cwd(), dest: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--target" && argv[i + 1]) args.target = argv[++i];
    else if (a.startsWith("--target=")) args.target = a.slice(9);
    else if (a === "--scope" && argv[i + 1]) args.scope = argv[++i];
    else if (a.startsWith("--scope=")) args.scope = a.slice(8);
    else if (a === "--cwd" && argv[i + 1]) args.cwd = argv[++i];
    else if (a.startsWith("--cwd=")) args.cwd = a.slice(6);
    else if (a === "--dest" && argv[i + 1]) args.dest = argv[++i];
    else if (a.startsWith("--dest=")) args.dest = a.slice(7);
  }
  return args;
}

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else if (entry.isFile()) fs.copyFileSync(s, d);
  }
}

export function installSkill({ target = "antigravity", scope = "project", cwd = process.cwd(), dest = null }) {
  if (!fs.existsSync(SOURCE_DIR)) {
    throw new Error(`Source skill directory missing: ${SOURCE_DIR}`);
  }
  const destinations = [];
  if (dest) {
    destinations.push(path.resolve(dest));
  } else {
    const keys = target === "all" ? Object.keys(TARGET_MAP) : [target];
    const seen = new Set();
    for (const k of keys) {
      const cfg = TARGET_MAP[k];
      if (!cfg) {
        throw new Error(`Unknown target "${k}". Use: ${Object.keys(TARGET_MAP).join(", ")}, all`);
      }
      const p = scope === "global" ? cfg.global : path.resolve(cwd, cfg.project);
      if (!seen.has(p)) {
        seen.add(p);
        destinations.push(p);
      }
    }
  }

  for (const dst of destinations) {
    copyDir(SOURCE_DIR, dst);
  }
  return destinations;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const installed = installSkill(args);
  console.log(JSON.stringify({ ok: true, skill: SKILL_NAME, installed }, null, 2));
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  main();
}
