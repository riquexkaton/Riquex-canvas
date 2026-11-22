#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const bundledDir = path.join(repoRoot, "bundled-skills");
const pluginSkillsDir = path.join(repoRoot, "antigravity-plugin", "skills");
const home = process.env.USERPROFILE || process.env.HOME || "";

const CORE_SKILL_FOLDERS = [
  "impeccable",
  "oil-ui",
  "frontend-design",
  "ui-ux-pro-max",
  "design-taste-frontend",
  "web-design-guidelines",
  "build-awwwards-quality-sites",
  "humanizer",
  "design-md",
  "emil-design-eng",
  "extract-design"
];

const IGNORE_NAMES = new Set([".git", "node_modules", ".DS_Store", "__pycache__", ".venv"]);

function copyFiltered(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (IGNORE_NAMES.has(entry.name)) continue;
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) {
      copyFiltered(s, d);
    } else if (entry.isFile()) {
      fs.copyFileSync(s, d);
    }
  }
}

function findLocalSkill(folder) {
  const roots = [
    path.join(home, ".claude", "skills"),
    path.join(home, ".agents", "skills"),
    path.join(home, ".gemini", "config", "skills"),
    path.join(home, ".gemini", "antigravity", "skills")
  ];
  for (const root of roots) {
    const candidate = path.join(root, folder);
    if (fs.existsSync(path.join(candidate, "SKILL.md"))) {
      return candidate;
    }
  }
  return null;
}

fs.mkdirSync(bundledDir, { recursive: true });
fs.mkdirSync(pluginSkillsDir, { recursive: true });

let bundledCount = 0;
const missing = [];

for (const folder of CORE_SKILL_FOLDERS) {
  const targetInBundled = path.join(bundledDir, folder);
  if (!fs.existsSync(path.join(targetInBundled, "SKILL.md"))) {
    const found = findLocalSkill(folder);
    if (found) {
      copyFiltered(found, targetInBundled);
      console.log(`[bundle] Copied ${folder} <- ${found}`);
    } else {
      missing.push(folder);
      continue;
    }
  }
  // Sync bundled skill into antigravity-plugin/skills/<folder>
  const pluginTarget = path.join(pluginSkillsDir, folder);
  fs.rmSync(pluginTarget, { recursive: true, force: true });
  copyFiltered(targetInBundled, pluginTarget);
  bundledCount++;
}

// Mirror antigravity-plugin/skills/* into local installed Antigravity plugin if present
const installedPluginDir = path.join(home, ".gemini", "config", "plugins", "riquex-canvas-design");
if (home && fs.existsSync(installedPluginDir)) {
  const installedSkillsDir = path.join(installedPluginDir, "skills");
  fs.mkdirSync(installedSkillsDir, { recursive: true });
  for (const folder of CORE_SKILL_FOLDERS) {
    const src = path.join(bundledDir, folder);
    if (!fs.existsSync(path.join(src, "SKILL.md"))) continue;
    const dst = path.join(installedSkillsDir, folder);
    fs.rmSync(dst, { recursive: true, force: true });
    copyFiltered(src, dst);
  }
  const rulesSrc = path.join(repoRoot, "antigravity-plugin", "rules", "AGENTS.md");
  const rulesDst = path.join(installedPluginDir, "rules", "AGENTS.md");
  if (fs.existsSync(rulesSrc)) {
    fs.mkdirSync(path.dirname(rulesDst), { recursive: true });
    fs.copyFileSync(rulesSrc, rulesDst);
  }
  console.log(`[sync] Synced ${bundledCount} bundled skills + rules to ${installedPluginDir}`);
}

console.log(`[done] Bundled & synced ${bundledCount}/${CORE_SKILL_FOLDERS.length} core skills.`);
if (missing.length > 0) {
  console.warn(`[warn] Missing skills: ${missing.join(", ")}`);
  process.exitCode = 1;
}
