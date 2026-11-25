#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const bundledDir = path.join(repoRoot, "bundled-skills");
const pluginSkillsDir = path.join(repoRoot, "antigravity-plugin", "skills");
const home = process.env.USERPROFILE || process.env.HOME || "";

// Core bundled skills: 100% official upstream skills (zero invented/synthetic skills)
const CORE_SKILL_FOLDERS = [
  "impeccable",
  "frontend-design",
  "emil-design-eng",
  "animate",
  "mobile-native",
  "gestures",
  "choreograph",
  "baseline-ui",
  "web-design-guidelines"
];

// Retired / synthetic skills removed from bundled-skills, antigravity-plugin/skills, and installed plugin
const RETIRED_SKILL_FOLDERS = [
  "emil-motion",
  "art-director-stack",
  "riquex-design-core",
  "curate-reference",
  "design-md",
  "extract-design",
  "canvas-designer",
  "oil-ui",
  "ui-ux-pro-max",
  "design-taste-frontend",
  "build-awwwards-quality-sites",
  "humanizer"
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

function rmSafe(target) {
  try {
    fs.rmSync(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  } catch (err) {
    if (err && (err.code === "EPERM" || err.code === "EBUSY" || err.code === "ENOENT")) {
      return false;
    }
    throw err;
  }
  return true;
}

function syncDirSafe(src, dst) {
  // Prefer clean replacement; if Windows holds a watcher lock on the directory, mirror files in-place.
  if (fs.existsSync(dst)) {
    rmSafe(dst);
  }
  copyFiltered(src, dst);
}

function findLocalSkill(folder) {
  const roots = [
    pluginSkillsDir,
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

// Remove retired skills from bundled-skills and antigravity-plugin/skills
for (const retired of RETIRED_SKILL_FOLDERS) {
  rmSafe(path.join(bundledDir, retired));
  rmSafe(path.join(pluginSkillsDir, retired));
}

let bundledCount = 0;
const missing = [];

for (const folder of CORE_SKILL_FOLDERS) {
  const targetInBundled = path.join(bundledDir, folder);
  const pluginTarget = path.join(pluginSkillsDir, folder);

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

  syncDirSafe(targetInBundled, pluginTarget);
  bundledCount++;
}

// Mirror antigravity-plugin/skills/* + rules into local installed Antigravity plugin if present
const installedPluginDir = path.join(home, ".gemini", "config", "plugins", "riquex-canvas-design");
if (home && fs.existsSync(installedPluginDir)) {
  const installedSkillsDir = path.join(installedPluginDir, "skills");
  fs.mkdirSync(installedSkillsDir, { recursive: true });
  for (const retired of RETIRED_SKILL_FOLDERS) {
    rmSafe(path.join(installedSkillsDir, retired));
  }
  for (const folder of CORE_SKILL_FOLDERS) {
    const src = path.join(bundledDir, folder);
    if (!fs.existsSync(path.join(src, "SKILL.md"))) continue;
    const dst = path.join(installedSkillsDir, folder);
    syncDirSafe(src, dst);
  }
  const rulesSrc = path.join(repoRoot, "antigravity-plugin", "rules", "AGENTS.md");
  const rulesDst = path.join(installedPluginDir, "rules", "AGENTS.md");
  if (fs.existsSync(rulesSrc)) {
    fs.mkdirSync(path.dirname(rulesDst), { recursive: true });
    fs.copyFileSync(rulesSrc, rulesDst);
  }
  console.log(`[sync] Synced ${bundledCount} core skill(s) + rules to ${installedPluginDir}`);
}

console.log(`[done] Bundled & synced ${bundledCount}/${CORE_SKILL_FOLDERS.length} core skill(s).`);
if (missing.length > 0) {
  console.warn(`[warn] Missing skills: ${missing.join(", ")}`);
  process.exitCode = 1;
}
