#!/usr/bin/env node
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const bridgeRequire = createRequire(path.join(repoRoot, "packages", "bridge", "package.json"));
const esbuild = bridgeRequire("esbuild");

const pluginSrcDir = path.join(repoRoot, "antigravity-plugin");
const outRoot = path.join(repoRoot, "dist", "npm-package");
const outPluginDir = path.join(outRoot, "plugin");
const outSidecarDir = path.join(outPluginDir, "sidecars", "canvas");
const outSidecarDistDir = path.join(outSidecarDir, "dist");

const IGNORE_NAMES = new Set([".git", "node_modules", ".DS_Store", "__pycache__", ".venv", "dist"]);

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

function getDirSizeBytes(dir) {
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) total += getDirSizeBytes(full);
    else if (entry.isFile()) total += fs.statSync(full).size;
  }
  return total;
}

function assertExists(target, hint) {
  if (!fs.existsSync(target)) {
    throw new Error(`Missing required build artifact: ${target}\n${hint}`);
  }
}

const serverEntry = path.join(repoRoot, "packages", "server", "dist", "index.js");
const uiDistDir = path.join(repoRoot, "packages", "canvas-ui", "dist");
const bridgeFile = path.join(repoRoot, "packages", "bridge", "dist", "inspector-bridge.js");
const kitDistDir = path.join(repoRoot, "packages", "prototype-kit", "dist");

assertExists(serverEntry, "Run `pnpm build` first.");
assertExists(path.join(uiDistDir, "index.html"), "Run `pnpm build` first.");
assertExists(bridgeFile, "Run `pnpm build` first.");
assertExists(path.join(kitDistDir, "tailwind-browser.js"), "Run `pnpm build` first.");

const pluginManifest = JSON.parse(
  fs.readFileSync(path.join(pluginSrcDir, "plugin.json"), "utf-8")
);
const serverPkg = JSON.parse(
  fs.readFileSync(path.join(repoRoot, "packages", "server", "package.json"), "utf-8")
);
const version = pluginManifest.version || "0.2.0-beta.2";

console.log(`[pack] Building self-contained Riquex Canvas plugin v${version}...`);

fs.rmSync(outRoot, { recursive: true, force: true });
fs.mkdirSync(outSidecarDistDir, { recursive: true });

// 1. Copy clean plugin skeleton (plugin.json, README.md, assets/, rules/, hooks/, skills/, sidecars/canvas/sidecar.json & start.mjs)
copyFiltered(pluginSrcDir, outPluginDir);
if (fs.existsSync(path.join(repoRoot, "LICENSE"))) {
  fs.copyFileSync(path.join(repoRoot, "LICENSE"), path.join(outPluginDir, "LICENSE"));
}

// 2. Bundle server into a single ESM file with esbuild (keeping playwright-core & fsevents external)
const esbuildOut = path.join(outSidecarDistDir, "server.mjs");
await esbuild.build({
  entryPoints: [serverEntry],
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
  external: ["playwright-core", "fsevents"],
  banner: {
    js: 'import { createRequire as __rqCreateRequire } from "node:module"; const require = __rqCreateRequire(import.meta.url);'
  },
  outfile: esbuildOut
});

// 3. Copy static UI, inspector bridge, and prototype kit assets next to server.mjs
copyFiltered(uiDistDir, path.join(outSidecarDistDir, "ui"));
fs.mkdirSync(path.join(outSidecarDistDir, "bridge"), { recursive: true });
fs.copyFileSync(bridgeFile, path.join(outSidecarDistDir, "bridge", "inspector-bridge.js"));
copyFiltered(kitDistDir, path.join(outSidecarDistDir, "kit"));

// 4. Write minimal runtime package.json for optional playwright-core install
const sidecarPkg = {
  name: "riquex-canvas-sidecar",
  private: true,
  type: "module",
  dependencies: {
    "playwright-core": serverPkg.dependencies?.["playwright-core"] || "^1.65.1"
  }
};
fs.writeFileSync(
  path.join(outSidecarDir, "package.json"),
  JSON.stringify(sidecarPkg, null, 2) + "\n"
);

// 5. Assemble publishable npm CLI installer package (dist/npm-package)
fs.mkdirSync(path.join(outRoot, "bin"), { recursive: true });
const cliSrc = path.join(repoRoot, "scripts", "cli-installer.mjs");
const cliDst = path.join(outRoot, "bin", "cli.mjs");
fs.copyFileSync(cliSrc, cliDst);
try {
  fs.chmodSync(cliDst, 0o755);
} catch {
  // Windows ignores chmod
}

if (fs.existsSync(path.join(repoRoot, "README.md"))) {
  fs.copyFileSync(path.join(repoRoot, "README.md"), path.join(outRoot, "README.md"));
}
if (fs.existsSync(path.join(repoRoot, "LICENSE"))) {
  fs.copyFileSync(path.join(repoRoot, "LICENSE"), path.join(outRoot, "LICENSE"));
}

const npmPkg = {
  name: "riquex-canvas",
  version,
  description:
    "Instalador de Riquex Canvas Design — canvas infinito HTML + Tailwind v4 + Lucide + Chart.js para Google Antigravity.",
  type: "module",
  bin: {
    "riquex-canvas": "bin/cli.mjs"
  },
  files: ["bin/", "plugin/", "README.md", "LICENSE"],
  engines: {
    node: ">=20.0.0"
  },
  keywords: ["antigravity", "plugin", "canvas", "tailwind", "ui", "design"],
  author: "Riquex",
  license: "MIT",
  homepage: "https://github.com/riquexkaton/Riquex-canvas",
  repository: {
    type: "git",
    url: "git+https://github.com/riquexkaton/Riquex-canvas.git"
  }
};
fs.writeFileSync(path.join(outRoot, "package.json"), JSON.stringify(npmPkg, null, 2) + "\n");

const totalMb = (getDirSizeBytes(outRoot) / (1024 * 1024)).toFixed(2);
const serverKb = (fs.statSync(esbuildOut).size / 1024).toFixed(1);
console.log(`[pack] OK! server.mjs=${serverKb} KB | total package=${totalMb} MB`);
console.log(`[pack] Output ready at: ${outRoot}`);
console.log(`[pack] Test locally: node "${cliDst}" --doctor`);
console.log(`[pack] Publish beta: cd "${outRoot}" && npm publish --tag beta`);
