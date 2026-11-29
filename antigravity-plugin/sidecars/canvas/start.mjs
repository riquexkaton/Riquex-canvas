import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pluginRoot = path.resolve(__dirname, "..", "..");
const defaultWorkspace = path.join(os.homedir(), ".riquex-canvas");
const workspaceDir = process.env.RIQUEX_WORKSPACE_DIR || defaultWorkspace;

process.env.RIQUEX_WORKSPACE_DIR = workspaceDir;
process.env.RIQUEX_PLUGIN_ROOT = process.env.RIQUEX_PLUGIN_ROOT || pluginRoot;

fs.mkdirSync(workspaceDir, { recursive: true });
try {
  process.chdir(workspaceDir);
} catch {
  // Ignore chdir error; server resolves paths independently of cwd
}

const logFile = path.join(workspaceDir, ".canvas", "sidecar.log");
fs.mkdirSync(path.dirname(logFile), { recursive: true });
try {
  if (fs.existsSync(logFile) && fs.statSync(logFile).size > 256 * 1024) {
    fs.writeFileSync(logFile, "");
  }
} catch {
  // Ignore log rotation errors
}

const log = (msg) => {
  try {
    fs.appendFileSync(logFile, `[${new Date().toISOString()}] ${msg}\n`);
  } catch {
    // Ignore log errors
  }
};

log(
  `Starting sidecar port=${process.env.ANTIGRAVITY_SIDECAR_WEB_PORT || "default"} workspace=${workspaceDir} node=${process.version}`
);

process.on("uncaughtException", (err) => {
  log(`UNCAUGHT: ${err?.stack || err}`);
});
process.on("unhandledRejection", (err) => {
  log(`UNHANDLED: ${err?.stack || err}`);
});

const candidates = [
  path.join(__dirname, "dist", "server.mjs"),
  path.resolve(pluginRoot, "..", "packages", "server", "dist", "index.js")
];

const serverEntry = candidates.find((p) => fs.existsSync(p));
if (!serverEntry) {
  const errMsg = `Riquex Canvas server bundle not found. Checked: ${candidates.join(", ")}`;
  log(`FATAL: ${errMsg}`);
  console.error(errMsg);
  process.exit(1);
}

await import(pathToFileURL(serverEntry).href);
