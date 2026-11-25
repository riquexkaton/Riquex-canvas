import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  IMPECCABLE_COMMANDS,
  type ImpeccableFinding,
  type ImpeccableRunInput,
  type ImpeccableScanResult,
  type PrototypeMeta
} from "@riquex/shared";
import { CanvasStore } from "./store.js";

const __impDirname = path.dirname(fileURLToPath(import.meta.url));

function resolveImpeccableRoot(): string {
  const home = process.env.USERPROFILE || process.env.HOME || "";
  const candidates = [
    path.resolve(__impDirname, "..", "..", "..", "bundled-skills", "impeccable"),
    path.resolve(__impDirname, "..", "..", "..", "antigravity-plugin", "skills", "impeccable"),
    ...(home
      ? [
          path.join(home, ".claude", "skills", "impeccable"),
          path.join(home, ".gemini", "antigravity", "skills", "impeccable"),
          path.join(home, ".agents", "skills", "impeccable")
        ]
      : [])
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, "SKILL.md"))) {
      return candidate;
    }
  }
  return candidates[0];
}

function runNodeScript(
  scriptPath: string,
  args: string[],
  cwd: string
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    if (!fs.existsSync(scriptPath)) {
      resolve({ code: 1, stdout: "", stderr: `Script not found: ${scriptPath}` });
      return;
    }
    const child = spawn(process.execPath, [scriptPath, ...args], {
      cwd,
      shell: false,
      windowsHide: true
    });
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (d) => {
      stdout += String(d);
    });
    child.stderr?.on("data", (d) => {
      stderr += String(d);
    });
    child.on("error", (err) => {
      resolve({ code: 1, stdout, stderr: err.message });
    });
    child.on("close", (code) => {
      resolve({ code: code ?? 0, stdout: stdout.trim(), stderr: stderr.trim() });
    });
  });
}

/**
 * Runs Impeccable's deterministic zero-token detector (`detect.mjs --json`)
 * on a prototype's HTML file and reads any persisted critique score trend.
 */
export async function scanPrototypeWithImpeccable(
  store: CanvasStore,
  prototype: PrototypeMeta,
  opts?: { includeTrend?: boolean }
): Promise<ImpeccableScanResult> {
  const skillRoot = resolveImpeccableRoot();
  const detectScript = path.join(skillRoot, "scripts", "detect.mjs");
  const critiqueScript = path.join(skillRoot, "scripts", "critique-storage.mjs");
  const protoDir = path.join(store.prototypesDir, prototype.id);
  const tsxCandidate = path.join(protoDir, "App.tsx");
  const htmlCandidate = path.join(protoDir, "index.html");
  // Scan App.tsx when React mode is active (index.html is only a thin shell)
  const targetFile = fs.existsSync(tsxCandidate) ? tsxCandidate : htmlCandidate;

  const includeTrend = opts?.includeTrend === true;
  const [detectRes, slugRes] = await Promise.all([
    runNodeScript(detectScript, ["--json", targetFile], store.workspaceDir),
    includeTrend
      ? runNodeScript(critiqueScript, ["slug", targetFile], store.workspaceDir)
      : Promise.resolve({ code: 1, stdout: "", stderr: "" })
  ]);

  let findings: ImpeccableFinding[] = [];
  if (detectRes.stdout) {
    try {
      const parsed = JSON.parse(detectRes.stdout);
      if (Array.isArray(parsed)) {
        findings = parsed.map((item) => ({
          antipattern: String(item.antipattern || "unknown"),
          name: String(item.name || item.antipattern || "Hallazgo"),
          description: String(item.description || ""),
          severity: String(item.severity || "warning"),
          file: item.file ? String(item.file) : undefined,
          line: typeof item.line === "number" ? item.line : undefined,
          snippet: item.snippet ? String(item.snippet) : undefined
        }));
      }
    } catch {
      // Ignore malformed JSON output
    }
  }

  let trendScores: number[] = [];
  const slug = slugRes.code === 0 && slugRes.stdout ? slugRes.stdout.split(/\r?\n/)[0].trim() : "";
  if (slug) {
    const trendRes = await runNodeScript(
      critiqueScript,
      ["trend", slug, "5"],
      store.workspaceDir
    );
    if (trendRes.code === 0 && trendRes.stdout) {
      try {
        const entries = JSON.parse(trendRes.stdout);
        if (Array.isArray(entries)) {
          trendScores = entries
            .map((e) => Number(e.total_score))
            .filter((n) => Number.isFinite(n));
        }
      } catch {
        // Ignore trend parse errors
      }
    }
  }

  return {
    prototypeId: prototype.id,
    prototypeTitle: prototype.title,
    findings,
    scannedAt: new Date().toISOString(),
    trendScores
  };
}

/**
 * Formats a rich, deterministic prompt for Antigravity to execute an Impeccable
 * skill command (`audit`, `critique`, `polish`, `distill`, `bolder`, `variants`, etc.)
 * against a specific prototype frame or DOM element.
 */
export function formatImpeccableDispatchPrompt(params: {
  input: ImpeccableRunInput;
  prototype: PrototypeMeta | null;
  store: CanvasStore;
  savedCapturePath?: string;
  deterministicFindings?: ImpeccableFinding[];
}): string {
  const { input, prototype, store, savedCapturePath, deterministicFindings } = params;
  const skillRoot = resolveImpeccableRoot().replace(/\\/g, "/");
  const cmdInfo =
    IMPECCABLE_COMMANDS.find((c) => c.id === input.command) || IMPECCABLE_COMMANDS[0];
  const refPath = `${skillRoot}/reference/${cmdInfo.referenceFile}`;
  const skillMdPath = `${skillRoot}/SKILL.md`;
  const protoRelFile = prototype ? `prototypes/${prototype.id}/index.html` : null;
  const protoAbsFile = prototype
    ? path.join(store.prototypesDir, prototype.id, "index.html")
    : null;

  const lines: string[] = [
    `[Riquex Canvas Design — Impeccable: /${input.command}]`,
    `command: ${input.command} (${cmdInfo.label})`,
    `skillFile: ${skillMdPath}`,
    `referenceFile: ${refPath}`
  ];

  if (prototype && protoRelFile && protoAbsFile) {
    lines.push(
      `prototypeId: ${prototype.id}`,
      `prototypeTitle: "${prototype.title}"`,
      `prototypeFile: ${protoRelFile}`,
      `prototypeAbsolutePath: ${protoAbsFile}`,
      `viewport: ${prototype.viewport} (${prototype.width}x${prototype.height})`,
      `linkedConversationId: ${prototype.linkedConversationId ?? "null"}`
    );
  }

  if (input.dom) {
    lines.push(
      `targetScope: elemento DOM específico`,
      `domSelector: ${input.dom.selector}`,
      `domTag: <${input.dom.tagName}>`,
      `domAncestors: ${input.dom.ancestors.join(" > ")}`,
      `domOuterHTML: ${input.dom.outerHTML}`
    );
  } else if (prototype) {
    lines.push(`targetScope: frame completo (${protoRelFile})`);
  }

  if (savedCapturePath) {
    lines.push(`capturePath: ${savedCapturePath}`);
  }

  const findings = input.findings ?? deterministicFindings ?? [];
  if (findings.length > 0) {
    lines.push(
      ``,
      `Hallazgos del detector determinista Impeccable (detect.mjs):`
    );
    for (const f of findings) {
      lines.push(
        `- [${f.antipattern}] ${f.name}${f.line ? ` (línea ${f.line})` : ""}${
          f.snippet ? ` — "${f.snippet}"` : ""
        }: ${f.description}`
      );
    }
  } else if (prototype) {
    lines.push(
      ``,
      `Detector determinista Impeccable (detect.mjs): 0 anti-patrones estáticos detectados.`
    );
  }

  if (input.customPrompt?.trim()) {
    lines.push(``, `Instrucción adicional del usuario:`, input.customPrompt.trim());
  }

  lines.push(``, `Instrucciones de ejecución con Impeccable:`);
  lines.push(
    `1. Lee "${skillMdPath}" y "${refPath}" para aplicar estrictamente la metodología y las prohibiciones anti-slop de Impeccable (OKLCH, contraste >= 4.5:1, cero gradient-text, cero side-stripe borders, cero glassmorphism decorativo).`
  );

  if (input.command === "audit") {
    lines.push(
      `2. Inspecciona "${protoAbsFile ?? "el proyecto"}" y genera en el chat el reporte estructurado de Auditoría Técnica (/20 puntos: Accessibility, Performance, Theming, Responsive, Anti-Patterns con severidad P0–P3 y comandos recomendados) sin modificar el código todavía.`
    );
  } else if (input.command === "critique") {
    lines.push(
      `2. Inspecciona "${protoAbsFile ?? "el proyecto"}" y genera en el chat la Crítica UX completa (/40 puntos en las 10 heurísticas de Nielsen, veredicto Anti-Patterns, carga cognitiva, personas y problemas prioritarios P0–P3).`,
      `3. Guarda el snapshot de la crítica ejecutando critique-storage.mjs como indica "${refPath}".`
    );
  } else if (input.command === "variants" && prototype) {
    lines.push(
      `2. Extrae primero la oración de Identity Lock de "${protoAbsFile}" (Phase A de live.md: colores dominantes, tipografía, topología y tratamiento de superficie).`,
      `3. Crea 3 variantes distintas lado a lado en el canvas usando la herramienta MCP "canvas_duplicate_prototype" o "canvas_create_prototype" (pasando siempre linkedConversationId: "${prototype.linkedConversationId}"), donde cada variante explore un eje ortogonal distinto (v1: Jerarquía, v2: Topología de Layout, v3: Densidad / Estrategia de Color) preservando la identidad y respetando design-system/tokens.css.`
    );
  } else if (input.command === "fix-slop" && prototype) {
    lines.push(
      `2. Corrige directamente en "${protoAbsFile}" todos los hallazgos reportados arriba por detect.mjs, respetando design-system/tokens.css. Al guardar, el canvas recargará el frame en vivo.`
    );
  } else if (input.dom && prototype) {
    lines.push(
      `2. Aplica la transformación "/impeccable ${input.command}" enfocándote específicamente en el elemento "${input.dom.selector}" dentro de "${protoAbsFile}"${
        savedCapturePath ? ` (puedes ver su captura visual con read_file en "${savedCapturePath}")` : ""
      }, manteniendo coherencia con el resto del frame y design-system/tokens.css.`
    );
  } else if (prototype) {
    lines.push(
      `2. Aplica la transformación "/impeccable ${input.command}" directamente sobre "${protoAbsFile}" respetando design-system/tokens.css. Al guardar, el canvas recargará el frame automáticamente.`
    );
  }

  return lines.join("\n");
}
