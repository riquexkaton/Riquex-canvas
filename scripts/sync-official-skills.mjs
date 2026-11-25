#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const bundledDir = path.join(repoRoot, "bundled-skills");

// 100% official upstream repositories — zero synthetic/invented skills
const OFFICIAL_SOURCES = [
  {
    repo: "pbakaus/impeccable",
    branch: "main",
    skills: [
      { id: "impeccable", srcPath: ".claude/skills/impeccable" }
    ]
  },
  {
    repo: "anthropics/skills",
    branch: "main",
    skills: [
      { id: "frontend-design", srcPath: "skills/frontend-design" }
    ]
  },
  {
    repo: "emilkowalski/skills",
    branch: "main",
    skills: [
      { id: "emil-design-eng", srcPath: "skills/emil-design-eng" },
      { id: "animate", srcPath: "skills/animate" },
      { id: "mobile-native", srcPath: "skills/mobile-native" },
      { id: "gestures", srcPath: "skills/gestures" },
      { id: "choreograph", srcPath: "skills/choreograph" }
    ]
  },
  {
    repo: "ibelick/ui-skills",
    branch: "main",
    skills: [
      { id: "baseline-ui", srcPath: "skills/baseline-ui" }
    ]
  },
  {
    repo: "vercel-labs/agent-skills",
    branch: "main",
    skills: [
      { id: "web-design-guidelines", srcPath: "skills/web-design-guidelines" }
    ]
  }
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

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "riquex-official-skills-"));
const manifest = {
  generatedAt: new Date().toISOString(),
  policy: "100% official upstream skills only (no invented or manually summarized skills)",
  skills: {}
};

try {
  fs.mkdirSync(bundledDir, { recursive: true });

  for (const source of OFFICIAL_SOURCES) {
    const repoUrl = `https://github.com/${source.repo}.git`;
    const cloneDir = path.join(tmpRoot, source.repo.replace("/", "__"));
    console.log(`[fetch] Cloning ${source.repo} (${source.branch})...`);
    execFileSync(
      "git",
      ["clone", "--depth", "1", "--branch", source.branch, repoUrl, cloneDir],
      { stdio: "pipe", windowsHide: true }
    );
    const commitSha = execFileSync("git", ["-C", cloneDir, "rev-parse", "HEAD"], {
      encoding: "utf-8",
      windowsHide: true
    }).trim();

    for (const item of source.skills) {
      const srcDir = path.join(cloneDir, ...item.srcPath.split("/"));
      const skillMd = path.join(srcDir, "SKILL.md");
      if (!fs.existsSync(skillMd)) {
        throw new Error(`Missing SKILL.md in ${source.repo}/${item.srcPath}`);
      }
      const dstDir = path.join(bundledDir, item.id);
      fs.rmSync(dstDir, { recursive: true, force: true });
      copyFiltered(srcDir, dstDir);
      const bytes = fs.statSync(path.join(dstDir, "SKILL.md")).size;
      manifest.skills[item.id] = {
        repo: source.repo,
        branch: source.branch,
        srcPath: item.srcPath,
        commitSha,
        skillMdBytes: bytes
      };
      console.log(`[ok] ${item.id} <- ${source.repo}/${item.srcPath} (${commitSha.slice(0, 7)}, ${bytes} B)`);
    }
  }

  fs.writeFileSync(
    path.join(bundledDir, "OFFICIAL_SOURCES.json"),
    JSON.stringify(manifest, null, 2) + "\n",
    "utf-8"
  );
  console.log(`[done] Synced ${Object.keys(manifest.skills).length} official upstream skills.`);
} finally {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
}
