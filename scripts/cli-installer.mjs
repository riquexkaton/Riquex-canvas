#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(__dirname, "..");
const bundledPluginDir = path.join(pkgRoot, "plugin");

const PLUGIN_DIR_NAME = "riquex-canvas-design";
const home = process.env.USERPROFILE || process.env.HOME || os.homedir();
const defaultTargetDir = path.join(home, ".gemini", "config", "plugins", PLUGIN_DIR_NAME);
const dataDir = path.join(home, ".riquex-canvas");

function readPkgVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(pkgRoot, "package.json"), "utf-8"));
    return pkg.version || "0.2.0-beta.2";
  } catch {
    return "0.2.0-beta.2";
  }
}

function parseArgs(argv) {
  const opts = {
    mode: "install",
    skipPlaywright: false,
    targetDir: defaultTargetDir
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--uninstall" || arg === "uninstall") opts.mode = "uninstall";
    else if (arg === "--doctor" || arg === "doctor") opts.mode = "doctor";
    else if (arg === "--help" || arg === "-h" || arg === "help") opts.mode = "help";
    else if (arg === "--skip-playwright") opts.skipPlaywright = true;
    else if (arg === "--target" && argv[i + 1]) {
      opts.targetDir = path.resolve(argv[++i]);
    }
  }
  return opts;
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

function cleanTargetPreservingNodeModules(targetDir) {
  if (!fs.existsSync(targetDir)) return;
  const preserveRel = path.join("sidecars", "canvas", "node_modules");
  const preserveAbs = path.resolve(targetDir, preserveRel);

  function removeTreeExcept(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.resolve(dir, entry.name);
      if (full === preserveAbs) continue;
      if (entry.isDirectory() && preserveAbs.startsWith(full + path.sep)) {
        removeTreeExcept(full);
        continue;
      }
      try {
        fs.rmSync(full, { recursive: true, force: true, maxRetries: 4, retryDelay: 180 });
      } catch (err) {
        const code = err && typeof err === "object" ? err.code : "";
        if (code === "EBUSY" || code === "EPERM" || code === "EACCES") {
          // Will overwrite files in place during copyDir
          continue;
        }
        throw err;
      }
    }
  }

  removeTreeExcept(targetDir);
}

function detectBrowser() {
  const envPath = process.env.RIQUEX_BROWSER_PATH || process.env.CHROME_PATH;
  if (envPath && fs.existsSync(envPath)) return envPath;
  const candidates = [];
  if (process.platform === "win32") {
    const pf = process.env.ProgramFiles || "C:\\Program Files";
    const pf86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
    const local = process.env.LocalAppData || "";
    candidates.push(
      path.join(pf, "Google", "Chrome", "Application", "chrome.exe"),
      path.join(pf86, "Google", "Chrome", "Application", "chrome.exe"),
      ...(local ? [path.join(local, "Google", "Chrome", "Application", "chrome.exe")] : []),
      path.join(pf, "Microsoft", "Edge", "Application", "msedge.exe"),
      path.join(pf86, "Microsoft", "Edge", "Application", "msedge.exe"),
      ...(local ? [path.join(local, "Microsoft", "Edge", "Application", "msedge.exe")] : []),
      path.join(pf, "BraveSoftware", "Brave-Browser", "Application", "brave.exe"),
      ...(local ? [path.join(local, "BraveSoftware", "Brave-Browser", "Application", "brave.exe")] : [])
    );
  } else if (process.platform === "darwin") {
    candidates.push(
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
      "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
      "/Applications/Arc.app/Contents/MacOS/Arc",
      "/Applications/Chromium.app/Contents/MacOS/Chromium"
    );
  } else {
    candidates.push(
      "/usr/bin/google-chrome",
      "/usr/bin/google-chrome-stable",
      "/usr/bin/chromium",
      "/usr/bin/chromium-browser",
      "/usr/bin/brave-browser",
      "/usr/bin/microsoft-edge"
    );
  }
  return candidates.find((p) => p && fs.existsSync(p)) || null;
}

function checkNodeVersion() {
  const major = Number(process.versions.node.split(".")[0]);
  return { major, version: process.version, ok: Number.isFinite(major) && major >= 20 };
}

function printHelp(version) {
  console.log(`
Riquex Canvas Design v${version} — Instalador para Google Antigravity

Uso:
  npx riquex-canvas@latest              Instala o actualiza el plugin en Antigravity
  npx riquex-canvas@latest --doctor     Muestra diagnóstico para soporte / reportes de bugs
  npx riquex-canvas@latest --uninstall  Desinstala el plugin (conserva ~/.riquex-canvas)

Opciones:
  --skip-playwright                     Omite la instalación opcional de playwright-core
  --target <ruta>                       Instala en un directorio personalizado
  -h, --help                            Muestra esta ayuda
`);
}

function runUninstall(targetDir) {
  if (!fs.existsSync(targetDir)) {
    console.log(`No se encontró ninguna instalación en: ${targetDir}`);
    return;
  }
  fs.rmSync(targetDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 150 });
  console.log(`✓ Plugin eliminado de: ${targetDir}`);
  console.log(`  Tus diseños y referencias se conservaron en: ${dataDir}`);
}

async function runDoctor(targetDir, version) {
  const node = checkNodeVersion();
  const installed = fs.existsSync(path.join(targetDir, "plugin.json"));
  const serverBundle = path.join(targetDir, "sidecars", "canvas", "dist", "server.mjs");
  const uiIndex = path.join(targetDir, "sidecars", "canvas", "dist", "ui", "index.html");
  const playwrightInstalled = fs.existsSync(
    path.join(targetDir, "sidecars", "canvas", "node_modules", "playwright-core", "package.json")
  );
  const browser = detectBrowser();
  const agentApiPresent =
    fs.existsSync(path.join(home, ".gemini", "antigravity", "bin", "agentapi")) ||
    fs.existsSync(path.join(home, ".gemini", "antigravity", "bin", "agentapi.bat"));

  let runningPort = null;
  let healthOk = false;
  const runtimeFile = path.join(dataDir, "runtime.json");
  if (fs.existsSync(runtimeFile)) {
    try {
      const rt = JSON.parse(fs.readFileSync(runtimeFile, "utf-8"));
      if (typeof rt?.port === "number") {
        runningPort = rt.port;
        const res = await fetch(`http://127.0.0.1:${rt.port}/api/health`, {
          signal: AbortSignal.timeout(1200)
        }).catch(() => null);
        healthOk = Boolean(res && res.ok);
      }
    } catch {
      // ignore
    }
  }

  console.log(`\n=== Diagnóstico Riquex Canvas (v${version}) ===`);
  console.log(`SO / Arch       : ${process.platform} / ${process.arch}`);
  console.log(`Node.js         : ${node.version} (${node.ok ? "OK" : "REQUIERE >= 20"})`);
  console.log(`Plugin instalado: ${installed ? "Sí" : "No"} (${targetDir})`);
  console.log(`Bundle servidor : ${fs.existsSync(serverBundle) ? "OK" : "Falta"}`);
  console.log(`Bundle UI       : ${fs.existsSync(uiIndex) ? "OK" : "Falta"}`);
  console.log(`playwright-core : ${playwrightInstalled ? "Instalado" : "No instalado (opcional)"}`);
  console.log(`Navegador       : ${browser ? path.basename(browser) : "No detectado (opcional)"}`);
  console.log(`agentapi        : ${agentApiPresent ? "Detectado" : "No detectado"}`);
  console.log(
    `Sidecar activo  : ${healthOk ? `Sí (puerto ${runningPort})` : "No responde (abre Riquex Canvas en Antigravity)"}`
  );

  const logFile = path.join(dataDir, ".canvas", "sidecar.log");
  if (fs.existsSync(logFile)) {
    const lines = fs
      .readFileSync(logFile, "utf-8")
      .trim()
      .split(/\r?\n/)
      .slice(-10);
    if (lines.length > 0 && lines[0]) {
      console.log(`\nÚltimas líneas de sidecar.log:`);
      for (const l of lines) console.log(`  ${l}`);
    }
  }
  console.log("");
}

function runInstall(opts, version) {
  console.log(`\nRiquex Canvas Design v${version}`);
  console.log("────────────────────────────────────────");

  const node = checkNodeVersion();
  if (!node.ok) {
    console.error(`✗ Se requiere Node.js >= 20 (tienes ${node.version}).`);
    console.error("  Actualiza Node.js en https://nodejs.org y vuelve a ejecutar este comando.");
    process.exit(1);
  }
  console.log(`✓ Node.js ${node.version}`);

  if (!fs.existsSync(path.join(bundledPluginDir, "plugin.json"))) {
    console.error(`✗ No se encontró el bundle del plugin en: ${bundledPluginDir}`);
    process.exit(1);
  }

  // Clean previous installation cleanly (preserving sidecar node_modules and handling locked files)
  try {
    cleanTargetPreservingNodeModules(opts.targetDir);
    copyDir(bundledPluginDir, opts.targetDir);
  } catch (err) {
    const code = err && typeof err === "object" ? err.code : "";
    if (code === "EBUSY" || code === "EPERM" || code === "EACCES") {
      console.error(`✗ No se pudo actualizar ${opts.targetDir} (${code}).`);
      console.error("  Cierra Antigravity un momento (o desactiva Riquex Canvas en Customizations) y vuelve a ejecutar el comando.");
      process.exit(1);
    }
    throw err;
  }
  fs.mkdirSync(dataDir, { recursive: true });
  console.log(`✓ Plugin instalado en: ${opts.targetDir}`);

  // Install playwright-core (tiny, no browser binaries downloaded)
  if (!opts.skipPlaywright) {
    const sidecarDir = path.join(opts.targetDir, "sidecars", "canvas");
    const existingPw = path.join(sidecarDir, "node_modules", "playwright-core", "package.json");
    if (fs.existsSync(existingPw)) {
      console.log("✓ playwright-core ya instalado");
    } else {
      console.log("… Configurando soporte de extracción de URLs (playwright-core)...");
      const npmRes = spawnSync(
        "npm",
        ["install", "--omit=dev", "--no-audit", "--no-fund", "--loglevel=error"],
        {
          cwd: sidecarDir,
          stdio: "pipe",
          shell: process.platform === "win32"
        }
      );
      if (npmRes.status === 0) {
        console.log("✓ playwright-core listo");
      } else {
        console.warn("⚠ No se pudo instalar playwright-core (el canvas principal funcionará igual).");
      }
    }
  }

  const browser = detectBrowser();
  if (browser) {
    console.log(`✓ Navegador detectado: ${path.basename(browser)}`);
  } else {
    console.log("ℹ No se detectó Chrome/Edge/Brave (opcional, solo para extraer URLs y revisión visual).");
  }

  console.log(`
¡Listo! Siguientes pasos en Antigravity:
  1. Abre (o recarga) Antigravity y revisa Customizations → Installed → Riquex Canvas Design.
  2. En el panel lateral derecho haz clic en "+" → Riquex Canvas.
  3. Prueba pedirle al chat: "Crea una landing page moderna en el canvas"

Si algo falla, ejecuta: npx riquex-canvas@latest --doctor
`);
}

const version = readPkgVersion();
const opts = parseArgs(process.argv.slice(2));

if (opts.mode === "help") {
  printHelp(version);
} else if (opts.mode === "uninstall") {
  runUninstall(opts.targetDir);
} else if (opts.mode === "doctor") {
  await runDoctor(opts.targetDir, version);
} else {
  runInstall(opts, version);
}
