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
    const conversationId =
      typeof payload?.conversationId === "string" ? payload.conversationId.trim() : "";
    const lastUserInput =
      typeof payload?.lastUserInput === "string" ? payload.lastUserInput : "";

    if (!conversationId || !lastUserInput.trim()) {
      process.stdout.write("{}\n");
      return;
    }

    const ports = findRuntimePorts();
    if (ports.length === 0) {
      process.stdout.write("{}\n");
      return;
    }

    const body = JSON.stringify({
      conversationId,
      artifactDirectoryPath:
        typeof payload?.artifactDirectoryPath === "string" ? payload.artifactDirectoryPath : null,
      lastUserInput,
      invocationNum: typeof payload?.invocationNum === "number" ? payload.invocationNum : 1,
      initialNumSteps: typeof payload?.initialNumSteps === "number" ? payload.initialNumSteps : 0
    });

    for (const port of ports) {
      try {
        const res = await fetch(`http://127.0.0.1:${port}/api/hooks/pre-invocation`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
          signal: AbortSignal.timeout(3200)
        });
        if (!res.ok) continue;
        const data = await res.json().catch(() => null);
        if (data && Array.isArray(data.injectSteps) && data.injectSteps.length > 0) {
          process.stdout.write(JSON.stringify({ injectSteps: data.injectSteps }) + "\n");
          return;
        }
        process.stdout.write("{}\n");
        return;
      } catch {
        // try next port or fall through safely
      }
    }
  } catch {
    // never fail or block model invocation
  }
  process.stdout.write("{}\n");
}

await main();
