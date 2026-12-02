import fs from "node:fs";
import os from "node:os";
import path from "node:path";

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  }
  return Buffer.concat(chunks).toString("utf-8").trim();
}

function findRuntimePorts() {
  const ports = new Set();
  const home = os.homedir();
  const candidates = [
    path.join(home, ".riquex-canvas", "runtime.json"),
    path.join(home, ".riquex-canvas", ".canvas", "runtime.json"),
    ...(process.env.RIQUEX_WORKSPACE_DIR
      ? [path.join(process.env.RIQUEX_WORKSPACE_DIR, ".canvas", "runtime.json")]
      : [])
  ];
  for (const file of candidates) {
    try {
      if (!fs.existsSync(file)) continue;
      const parsed = JSON.parse(fs.readFileSync(file, "utf-8"));
      if (typeof parsed?.port === "number" && parsed.port > 0) {
        ports.add(parsed.port);
      }
    } catch {
      // ignore invalid runtime file
    }
  }
  return Array.from(ports);
}

async function main() {
  try {
    const raw = await readStdin();
    const payload = raw ? JSON.parse(raw) : {};
    const body = JSON.stringify({
      conversationId: typeof payload?.conversationId === "string" ? payload.conversationId : null,
      artifactDirectoryPath:
        typeof payload?.artifactDirectoryPath === "string" ? payload.artifactDirectoryPath : null,
      terminationReason:
        typeof payload?.terminationReason === "string" ? payload.terminationReason : "NO_TOOL_CALL",
      fullyIdle: payload?.fullyIdle !== false
    });

    const ports = findRuntimePorts();
    await Promise.all(
      ports.map((port) =>
        fetch(`http://127.0.0.1:${port}/api/hooks/agent-stop`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
          signal: AbortSignal.timeout(3200)
        }).catch(() => {})
      )
    );
  } catch {
    // never fail or block agent stop
  }
  process.stdout.write("{}\n");
}

await main();
