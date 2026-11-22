import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const workspaceDir = "C:\\Users\\Windows 11 Pro\\Documents\\Riquex\\riquex-canvas-design";
process.env.RIQUEX_WORKSPACE_DIR = process.env.RIQUEX_WORKSPACE_DIR || workspaceDir;

try {
  process.chdir(workspaceDir);
} catch {
  // Ignore chdir error; server resolves paths independently of cwd
}

const logFile = path.join(workspaceDir, ".canvas", "sidecar.log");
fs.mkdirSync(path.dirname(logFile), { recursive: true });
const log = (msg) => {
  try {
    fs.appendFileSync(logFile, `[${new Date().toISOString()}] ${msg}\n`);
  } catch {
    // Ignore log errors
  }
};

log(
  `Starting sidecar port=${process.env.ANTIGRAVITY_SIDECAR_WEB_PORT || "default"} cwd=${process.cwd()}`
);

process.on("uncaughtException", (err) => {
  log(`UNCAUGHT: ${err?.stack || err}`);
});
process.on("unhandledRejection", (err) => {
  log(`UNHANDLED: ${err?.stack || err}`);
});

const serverEntry = `${workspaceDir}\\packages\\server\\dist\\index.js`;
await import(pathToFileURL(serverEntry).href);
