#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const bundledDir = path.join(repoRoot, "bundled-skills");
const pluginDir = path.join(repoRoot, "antigravity-plugin");
const pluginSkillsDir = path.join(pluginDir, "skills");
const home = process.env.USERPROFILE || process.env.HOME || "";

// Only Impeccable is shipped (as an optional on-demand skill, decoupled from the canvas core)
const CORE_SKILL_FOLDERS = ["impeccable"];

const RETIRED_SKILL_FOLDERS = [
  "frontend-design",
  "emil-design-eng",
  "animate",
  "mobile-native",
  "gestures",
  "choreograph",
  "baseline-ui",
  "web-design-guidelines",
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
  if (fs.existsSync(dst)) rmSafe(dst);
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
    if (fs.existsSync(path.join(candidate, "SKILL.md"))) return candidate;
  }
  return null;
}

fs.mkdirSync(bundledDir, { recursive: true });
fs.mkdirSync(pluginSkillsDir, { recursive: true });

// Remove retired skills & retired mcp_config.json
rmSafe(path.join(pluginDir, "mcp_config.json"));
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

// Mirror skills + rules + plugin metadata to installed Antigravity plugin
const installedPluginDir = path.join(home, ".gemini", "config", "plugins", "riquex-canvas-design");
if (home && fs.existsSync(installedPluginDir)) {
  const installedSkillsDir = path.join(installedPluginDir, "skills");
  fs.mkdirSync(installedSkillsDir, { recursive: true });
  rmSafe(path.join(installedPluginDir, "mcp_config.json"));
  for (const retired of RETIRED_SKILL_FOLDERS) {
    rmSafe(path.join(installedSkillsDir, retired));
  }
  for (const folder of CORE_SKILL_FOLDERS) {
    const src = path.join(bundledDir, folder);
    if (!fs.existsSync(path.join(src, "SKILL.md"))) continue;
    syncDirSafe(src, path.join(installedSkillsDir, folder));
  }

  for (const rel of [
    path.join("rules", "AGENTS.md"),
    "plugin.json",
    path.join("sidecars", "canvas", "sidecar.json")
  ]) {
    const src = path.join(pluginDir, rel);
    const dst = path.join(installedPluginDir, rel);
    if (fs.existsSync(src)) {
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(src, dst);
    }
  }

  console.log(`[sync] Synced ${bundledCount} optional skill (impeccable) + lean plugin files to ${installedPluginDir}`);
}

console.log(`[done] Bundled & synced ${bundledCount}/${CORE_SKILL_FOLDERS.length} skill(s).`);
if (missing.length > 0) {
  console.warn(`[warn] Missing skills: ${missing.join(", ")}`);
  process.exitCode = 1;
}
