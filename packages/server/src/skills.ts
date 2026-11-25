import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import {
  DesignSkillDescriptor,
  DesignSkillOrigin,
  DesignSkillRef,
  DesignSkillSource,
  SkillsConfig,
  SkillsConfigSchema,
  SkillsResponse,
  SkillValidationCheck,
  SkillValidationReport
} from "@riquex/shared";
import { CanvasStore } from "./store.js";

const __skillsDirname = path.dirname(fileURLToPath(import.meta.url));
const BUNDLED_SKILLS_CANDIDATES = [
  path.resolve(__skillsDirname, "..", "..", "..", "bundled-skills"),
  path.resolve(__skillsDirname, "..", "..", "..", "antigravity-plugin", "skills")
];

interface CuratedSkillDef {
  id: string;
  name: string;
  tagline: string;
  matchIds: string[];
}

// Core 100% oficial: skills populares seleccionables en el Canvas (cero skills inventadas)
const CURATED_DESIGN_SKILLS: CuratedSkillDef[] = [
  {
    id: "impeccable",
    name: "Impeccable",
    tagline:
      "Oficial (pbakaus/impeccable): criterio visual, tipografía, color OKLCH, auditoría anti-slop (detect.mjs) y comandos (/polish, /distill, /critique, /variants).",
    matchIds: ["impeccable"]
  },
  {
    id: "frontend-design",
    name: "Frontend Design (Anthropic)",
    tagline:
      "Oficial (anthropics/skills): dirección estética audaz, composición editorial distintiva y cero estética genérica de IA.",
    matchIds: ["frontend-design"]
  },
  {
    id: "emil-design-eng",
    name: "Emil Design Eng",
    tagline:
      "Oficial (emilkowalski/skills): ingeniería de diseño completa de Emil Kowalski — sombras semitransparentes, alineación óptica, estados táctiles y motion.",
    matchIds: ["emil-design-eng"]
  }
];

const cachedSkillText = new Map<string, { mtimeMs: number; body: string }>();

function readSkillBodyCached(filePath: string): string | null {
  try {
    const st = fs.statSync(filePath);
    const prev = cachedSkillText.get(filePath);
    if (prev && prev.mtimeMs === st.mtimeMs) return prev.body;
    const raw = fs.readFileSync(filePath, "utf-8");
    const body = raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "").trim();
    cachedSkillText.set(filePath, { mtimeMs: st.mtimeMs, body });
    return body;
  } catch {
    return null;
  }
}

export function locateBundledOfficialSkill(skillId: string): string | null {
  for (const dir of BUNDLED_SKILLS_CANDIDATES) {
    const candidate = path.join(dir, skillId, "SKILL.md");
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

/**
 * Builds a fast-path official skills context block for Canvas dispatches so the agent
 * does not spend 1–2 extra LLM turns reading core official markdown files before writing TSX.
 * Uses ONLY unmodified upstream official skills (zero synthetic summaries).
 */
export function buildOfficialFastPathSkillBlock(params: {
  primarySkill: DesignSkillRef | null;
  prompt: string;
  viewport?: string;
}): string[] {
  const { primarySkill, prompt, viewport } = params;
  const sections: string[] = [];
  const loadedNames: string[] = [];

  if (primarySkill && fs.existsSync(primarySkill.skillFile)) {
    const body = readSkillBodyCached(primarySkill.skillFile);
    if (body) {
      // Inline primary official skill when reasonably sized (<= 16 KB); otherwise provide direct path
      if (body.length <= 16500) {
        loadedNames.push(`${primarySkill.id} (inline)`);
        sections.push(
          `### Skill Principal Oficial: ${primarySkill.name} (${primarySkill.skillFile})`,
          body
        );
      } else {
        sections.push(
          `### Skill Principal Oficial: ${primarySkill.name}`,
          `Lee \`${primarySkill.skillFile}\` en 1 llamada antes de generar el código.`
        );
      }
    }

    // If Impeccable, point directly to the exact register reference without guessing
    if (primarySkill.id === "impeccable") {
      const isProduct =
        /\b(dashboard|admin|saas|crm|analytics|metric|table|kanban|settings|app shell|inbox|calendar|panel|workspace|erp|billing|chart|kpi)\b/i.test(
          prompt
        );
      const regName = isProduct ? "product.md" : "brand.md";
      const regPath = path.join(primarySkill.skillDir, "reference", regName);
      if (fs.existsSync(regPath)) {
        sections.push(
          `### Registro Impeccable Detectado: \`${regName}\``,
          `Referencia oficial: \`${regPath.replace(/\\/g, "/")}\``
        );
      }
    }
  }

  // Always inline the two ultra-lightweight official checklists (ibelick/baseline-ui + vercel/web-design-guidelines, ~5.4 KB total)
  for (const guardId of ["baseline-ui", "web-design-guidelines"] as const) {
    const file = locateBundledOfficialSkill(guardId);
    if (!file) continue;
    const body = readSkillBodyCached(file);
    if (body && body.length <= 5000) {
      loadedNames.push(`${guardId} (inline)`);
      sections.push(`### Guardarraíl Oficial: \`${guardId}\``, body);
    }
  }

  // Conditional official skills from emilkowalski/skills (activated ONLY when relevant)
  const needsMotion =
    /\b(animat|motion|micro[- ]?interac|spring|hover|transition|parallax|scroll|gsap|lenis|framer|reveal|morph|interactive|drawer|modal|tab|carousel|hover)\b/i.test(
      prompt
    );
  const needsGestures =
    /\b(drawer|sheet|swipe|drag|gesture|vaul|pull[- ]to|slider|bottom sheet)\b/i.test(prompt);
  const needsChoreograph =
    /\b(hero|landing|editorial|story|sequence|stagger|showcase|timeline|choreograph|bento)\b/i.test(
      prompt
    );
  const needsMobile =
    viewport === "mobile" ||
    /\b(mobile|m[oó]vil|iphone|ios|android|phone|390px|responsive|app m[oó]vil)\b/i.test(prompt);

  const conditionalPointers: string[] = [];
  if (needsMotion) {
    const animFile = locateBundledOfficialSkill("animate");
    if (animFile) {
      const animBody = readSkillBodyCached(animFile);
      if (animBody && animBody.length <= 13500) {
        loadedNames.push("animate (inline)");
        sections.push(`### Skill Oficial de Motion: \`emilkowalski/skills → animate\``, animBody);
      } else {
        conditionalPointers.push(`- Motion (\`animate\`): \`${animFile.replace(/\\/g, "/")}\``);
      }
      const recipes = path.join(path.dirname(animFile), "RECIPES.md");
      if (fs.existsSync(recipes)) {
        conditionalPointers.push(`- Recetas Motion (\`animate/RECIPES.md\`): \`${recipes.replace(/\\/g, "/")}\``);
      }
    }
  }
  if (needsGestures) {
    const gestFile = locateBundledOfficialSkill("gestures");
    if (gestFile) {
      conditionalPointers.push(`- Gestos 1:1 / Drawers (\`gestures\`): \`${gestFile.replace(/\\/g, "/")}\``);
    }
  }
  if (needsChoreograph) {
    const choreoFile = locateBundledOfficialSkill("choreograph");
    if (choreoFile) {
      conditionalPointers.push(`- Coreografía multi-elemento (\`choreograph\`): \`${choreoFile.replace(/\\/g, "/")}\``);
    }
  }
  if (needsMobile) {
    const mobFile = locateBundledOfficialSkill("mobile-native");
    if (mobFile) {
      conditionalPointers.push(`- Experiencia Móvil Nativa (\`mobile-native\`): \`${mobFile.replace(/\\/g, "/")}\``);
    }
  }

  if (conditionalPointers.length > 0) {
    sections.push(
      `### Skills Oficiales Condicionales Disponibles (leer con \`read_file\` solo si las necesitas)`,
      ...conditionalPointers
    );
  }

  if (sections.length === 0) return [];
  return [
    ``,
    `## Reglas Oficiales Pre-cargadas (${loadedNames.join(", ") || "referencias directas"})`,
    `> **Fast-Path:** Las skills marcadas como \`(inline)\` ya están cargadas aquí íntegras desde sus repos oficiales — NO gastes turnos extra releyéndolas con \`read_file\`.`,
    ...sections
  ];
}

/**
 * Extracts a compact, token-efficient digest of a SKILL.md (or reference .md)
 * so the dispatcher can embed the non-negotiable rules directly into the prompt.
 */
export function extractSkillContractDigest(
  skillFile: string,
  maxChars = 1100
): string | null {
  try {
    if (!skillFile || !fs.existsSync(skillFile)) return null;
    const raw = fs.readFileSync(skillFile, "utf-8");
    const body = raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "").trim();
    if (!body) return null;

    const lines = body.split(/\r?\n/);
    const kept: string[] = [];
    let total = 0;

    for (const line of lines) {
      const t = line.trim();
      if (!t) continue;
      const isHeading = /^#{1,3}\s+/.test(t);
      const isBullet = /^[-*•]\s+|^\d+\.\s+/.test(t);
      const isRule =
        /\b(NEVER|ALWAYS|MUST|PROHIBID|OBLIGATORI|DON'T|DO NOT|AVOID|EVITA|NO:|RULE|CONTRAST|WCAG|OKLCH)\b/i.test(
          t
        );

      if (isHeading || isBullet || isRule || kept.length < 3) {
        const compact = t.length > 180 ? `${t.slice(0, 177)}…` : t;
        if (total + compact.length + 1 > maxChars) break;
        kept.push(compact);
        total += compact.length + 1;
      }
    }

    return kept.length > 0 ? kept.join("\n") : body.slice(0, maxChars);
  } catch {
    return null;
  }
}

export function evaluateSkillMarkdown(raw: string): SkillValidationReport {
  const fmMatch = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const fmBlock = fmMatch?.[1] ?? "";
  const body = (fmMatch ? raw.slice(fmMatch[0].length) : raw).trim();

  const readFm = (key: string): string => {
    const m = fmBlock.match(new RegExp(`^${key}\\s*:\\s*(.+)$`, "mi"));
    if (!m) return "";
    return m[1].trim().replace(/^["']|["']$/g, "");
  };

  const name = readFm("name");
  const description = readFm("description");
  const status = readFm("status") || "ready";

  const checks: SkillValidationCheck[] = [];

  const fmOk = Boolean(fmMatch && name.length >= 2 && description.length >= 20 && status === "ready");
  checks.push({
    id: "frontmatter",
    label: "Frontmatter YAML y estado",
    ok: fmOk,
    severity: "blocking",
    detail: fmOk
      ? `Válido ("${name}", status: ready)`
      : !fmMatch
        ? "Falta bloque frontmatter YAML (--- ... ---)"
        : status !== "ready"
          ? `Estado aún en "${status}" (debe ser "ready")`
          : description.length < 20
            ? "La descripción debe tener al menos 20 caracteres"
            : "Falta name o description válidos"
  });

  const headings = body.match(/^#{2,3}\s+.+/gm) ?? [];
  const depthOk = body.length >= 600 && headings.length >= 4;
  checks.push({
    id: "structure-depth",
    label: "Profundidad y estructura",
    ok: depthOk,
    severity: "blocking",
    detail: depthOk
      ? `${body.length} caracteres · ${headings.length} secciones`
      : `Requiere >= 600 caracteres y >= 4 secciones ## (actual: ${body.length} chars, ${headings.length} secciones)`
  });

  const hasConcreteSpecs =
    /(#[0-9a-f]{3,6}|oklch\(|rgba?\(|\b\d+(?:px|rem|em|%)\b|4\.5:1|clamp\(|font-family|@import)/i.test(
      body
    );
  checks.push({
    id: "concrete-specs",
    label: "Reglas medibles y concretas",
    ok: hasConcreteSpecs,
    severity: "blocking",
    detail: hasConcreteSpecs
      ? "Incluye valores técnicos concretos (colores, medidas, contraste o tipografía)"
      : "Faltan valores concretos (px/rem, hex/OKLCH, ratios de contraste o familias tipográficas)"
  });

  const dims: Array<{ label: string; re: RegExp }> = [
    { label: "estética/dirección", re: /\b(est[eé]tica|direcci[oó]n|filosof|atm[oó]sfera|identidad|visual|aesthetic|mood)\b/i },
    { label: "tipografía", re: /\b(tipograf|fuente|font|display|serif|sans|mono|escala|hierarchy)\b/i },
    { label: "color/contraste", re: /\b(color|paleta|contraste|wcag|oklch|superficie|surface|accent)\b/i },
    { label: "layout/componentes", re: /\b(layout|composici[oó]n|espaciado|spacing|grid|card|bot[oó]n|componente|radio|radius)\b/i },
    { label: "prohibiciones/anti-patrones", re: /\b(prohibid|evita|nunca|no usar|anti[- ]?patr|don'?t|never|avoid|slop)\b/i }
  ];
  const missingDims = dims.filter((d) => !d.re.test(body)).map((d) => d.label);
  const dimsOk = missingDims.length === 0;
  checks.push({
    id: "five-dimensions",
    label: "Cobertura de 5 dimensiones",
    ok: dimsOk,
    severity: missingDims.includes("prohibiciones/anti-patrones") ? "blocking" : "warning",
    detail: dimsOk
      ? "Cubre estética, tipografía, color, layout y prohibiciones"
      : `Falta cubrir: ${missingDims.join(", ")}`
  });

  const hasStub =
    /\b(?:TODO|TBD)\b/.test(body) ||
    /\b(placeholder|escribe aqu[ií]|pendiente de redactar|lorem ipsum)\b/i.test(body);
  checks.push({
    id: "no-placeholders",
    label: "Sin texto plantilla / TODO",
    ok: !hasStub,
    severity: "blocking",
    detail: !hasStub ? "Contenido 100% redactado" : "Contiene placeholders o TODO pendientes"
  });

  const blockingReasons = checks
    .filter((c) => !c.ok && c.severity === "blocking")
    .map((c) => `${c.label}: ${c.detail}`);
  const warningCount = checks.filter((c) => !c.ok && c.severity === "warning").length;
  const score = Math.max(
    0,
    Math.round(100 - blockingReasons.length * 22 - warningCount * 8)
  );

  return {
    ok: blockingReasons.length === 0,
    mustFixBeforeFinish: blockingReasons.length > 0,
    score,
    blockingReasons,
    checks
  };
}

function normalizePosix(p: string): string {
  return p.replace(/\\/g, "/");
}

function slugifySkill(input: string): string {
  const base = input
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 42);
  return base || `skill-${crypto.randomBytes(3).toString("hex")}`;
}

function parseSimpleFrontmatter(raw: string): Record<string, string> {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return {};
  const result: Record<string, string> = {};
  for (const line of match[1].split(/\r?\n/)) {
    const idx = line.indexOf(":");
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim();
    let val = line.slice(idx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (key) result[key] = val;
  }
  return result;
}

function yamlEscape(value: string): string {
  return JSON.stringify(value.replace(/\r?\n/g, " ").trim());
}

export class DesignSkillRegistry {
  private store: CanvasStore;
  readonly configFile: string;
  readonly workspaceSkillsDir: string;

  constructor(store: CanvasStore) {
    this.store = store;
    this.configFile = path.join(store.canvasDir, "skills-config.json");
    this.workspaceSkillsDir = path.join(store.canvasDir, "skills");
  }

  private getLookupRoots(): Array<{ dir: string; source: DesignSkillSource }> {
    const home = process.env.USERPROFILE || process.env.HOME || "";
    const roots: Array<{ dir: string; source: DesignSkillSource }> = [
      { dir: this.workspaceSkillsDir, source: "workspace" }
    ];
    for (const bundled of BUNDLED_SKILLS_CANDIDATES) {
      if (fs.existsSync(bundled)) {
        roots.push({ dir: bundled, source: "bundled" });
        break;
      }
    }
    if (home) {
      roots.push(
        { dir: path.join(home, ".claude", "skills"), source: "claude" },
        { dir: path.join(home, ".gemini", "antigravity", "skills"), source: "antigravity" },
        { dir: path.join(home, ".agents", "skills"), source: "agents" }
      );
    }
    return roots;
  }

  private locateCuratedSkill(
    def: CuratedSkillDef
  ): { skillDir: string; skillFile: string; source: DesignSkillSource } | null {
    for (const root of this.getLookupRoots()) {
      for (const folderName of def.matchIds) {
        const skillDir = path.join(root.dir, folderName);
        const skillFile = path.join(skillDir, "SKILL.md");
        if (fs.existsSync(skillFile)) {
          return {
            skillDir: normalizePosix(skillDir),
            skillFile: normalizePosix(skillFile),
            source: root.source
          };
        }
      }
    }
    return null;
  }

  async readConfig(): Promise<SkillsConfig> {
    try {
      const raw = await fsp.readFile(this.configFile, "utf-8");
      const parsed = SkillsConfigSchema.safeParse(JSON.parse(raw));
      if (parsed.success) return parsed.data;
    } catch {
      // default config
    }
    return {
      defaultSkillId: "impeccable",
      pinnedSkillIds: [],
      hiddenSkillIds: []
    };
  }

  async updateConfig(patch: Partial<SkillsConfig>): Promise<SkillsConfig> {
    const current = await this.readConfig();
    const next: SkillsConfig = {
      defaultSkillId:
        patch.defaultSkillId !== undefined ? patch.defaultSkillId : current.defaultSkillId,
      pinnedSkillIds:
        patch.pinnedSkillIds !== undefined
          ? Array.from(new Set(patch.pinnedSkillIds))
          : current.pinnedSkillIds,
      hiddenSkillIds:
        patch.hiddenSkillIds !== undefined
          ? Array.from(new Set(patch.hiddenSkillIds))
          : current.hiddenSkillIds
    };
    await fsp.mkdir(this.store.canvasDir, { recursive: true });
    await fsp.writeFile(this.configFile, JSON.stringify(next, null, 2) + "\n", "utf-8");
    return next;
  }

  async listSkills(): Promise<SkillsResponse> {
    const config = await this.readConfig();
    const hiddenSet = new Set(config.hiddenSkillIds);
    const skills: DesignSkillDescriptor[] = [];

    for (const def of CURATED_DESIGN_SKILLS) {
      const located = this.locateCuratedSkill(def);
      if (located) {
        const hasReferences =
          fs.existsSync(path.join(located.skillDir, "reference")) ||
          fs.existsSync(path.join(located.skillDir, "references"));
        const hasScripts = fs.existsSync(path.join(located.skillDir, "scripts"));

        skills.push({
          id: def.id,
          name: def.name,
          description: def.tagline,
          skillFile: located.skillFile,
          skillDir: located.skillDir,
          source: located.source,
          category: "design",
          isCustom: false,
          origin: "curated",
          sourcePrototypeId: null,
          status: "ready",
          pinned: false,
          hidden: hiddenSet.has(def.id),
          capabilities: {
            isImpeccable: def.id === "impeccable",
            hasReferences,
            hasScripts
          }
        });
      }
    }

    // Load user-created custom skills strictly from <workspace>/.canvas/skills/<slug>/SKILL.md
    const curatedIdSet = new Set(CURATED_DESIGN_SKILLS.flatMap((c) => [c.id, ...c.matchIds]));
    if (fs.existsSync(this.workspaceSkillsDir)) {
      const entries = await fsp.readdir(this.workspaceSkillsDir, { withFileTypes: true }).catch(() => []);
      const customSkills: DesignSkillDescriptor[] = [];
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const folderId = entry.name;
        if (curatedIdSet.has(folderId)) continue;
        const skillDir = path.join(this.workspaceSkillsDir, folderId);
        const skillFile = path.join(skillDir, "SKILL.md");
        if (!fs.existsSync(skillFile)) continue;

        const raw = await fsp.readFile(skillFile, "utf-8").catch(() => "");
        const fm = parseSimpleFrontmatter(raw);
        const rawOrigin = fm.origin;
        const origin: DesignSkillOrigin =
          rawOrigin === "frame" || rawOrigin === "manual" || rawOrigin === "prompt"
            ? rawOrigin
            : "manual";
        const status = fm.status === "generating" ? "generating" : "ready";
        const hasReferences =
          fs.existsSync(path.join(skillDir, "reference")) ||
          fs.existsSync(path.join(skillDir, "references"));
        const hasScripts = fs.existsSync(path.join(skillDir, "scripts"));

        customSkills.push({
          id: folderId,
          name: fm.name?.trim() || folderId,
          description: fm.description?.trim() || "Skill de diseño creada por el usuario.",
          skillFile: normalizePosix(skillFile),
          skillDir: normalizePosix(skillDir),
          source: "custom",
          category: "design",
          isCustom: true,
          origin,
          sourcePrototypeId: fm.sourcePrototypeId?.trim() || null,
          status,
          pinned: false,
          hidden: hiddenSet.has(folderId),
          validation: status === "ready" ? evaluateSkillMarkdown(raw) : null,
          capabilities: {
            isImpeccable: false,
            hasReferences,
            hasScripts
          }
        });
      }
      customSkills.sort((a, b) => a.name.localeCompare(b.name));
      skills.push(...customSkills);
    }

    const installedIds = new Set(skills.map((s) => s.id));
    const validDefault =
      config.defaultSkillId === null
        ? null
        : config.defaultSkillId && installedIds.has(config.defaultSkillId)
          ? config.defaultSkillId
          : installedIds.has("impeccable")
            ? "impeccable"
            : skills[0]?.id ?? null;

    return {
      skills,
      defaultSkillId: validDefault,
      pinnedSkillIds: [],
      hiddenSkillIds: config.hiddenSkillIds
    };
  }

  private safeCustomSkillDir(id: string): string | null {
    const clean = id.replace(/[^a-z0-9-]/gi, "");
    if (!clean || clean !== id) return null;
    const full = path.resolve(this.workspaceSkillsDir, clean);
    if (!full.startsWith(path.resolve(this.workspaceSkillsDir))) return null;
    return full;
  }

  async createCustomSkillStub(input: {
    name: string;
    description?: string;
    origin: "prompt" | "frame" | "manual";
    sourcePrototypeId?: string | null;
    markdown?: string;
    status?: "ready" | "generating";
    setAsDefault?: boolean;
    exportGlobal?: boolean;
  }): Promise<DesignSkillDescriptor> {
    await fsp.mkdir(this.workspaceSkillsDir, { recursive: true });
    const reserved = new Set(CURATED_DESIGN_SKILLS.flatMap((c) => [c.id, ...c.matchIds]));
    const baseSlug = slugifySkill(input.name);
    let id = reserved.has(baseSlug) ? `${baseSlug}-custom` : baseSlug;
    let suffix = 2;
    while (fs.existsSync(path.join(this.workspaceSkillsDir, id)) || reserved.has(id)) {
      id = `${baseSlug}-${suffix++}`;
    }

    const skillDir = path.join(this.workspaceSkillsDir, id);
    const skillFile = path.join(skillDir, "SKILL.md");
    await fsp.mkdir(skillDir, { recursive: true });

    const status = input.status ?? (input.origin === "manual" ? "ready" : "generating");
    const description =
      input.description?.trim() ||
      (input.origin === "frame"
        ? `Skill de diseño extraída del frame ${input.sourcePrototypeId || "origen"}.`
        : `Skill de diseño personalizada: ${input.name.trim()}.`);

    let content: string;
    if (input.markdown?.trim()) {
      const trimmed = input.markdown.trim();
      if (trimmed.startsWith("---")) {
        content = trimmed + "\n";
      } else {
        content = [
          "---",
          `name: ${yamlEscape(input.name.trim())}`,
          `description: ${yamlEscape(description)}`,
          `origin: ${input.origin}`,
          ...(input.sourcePrototypeId ? [`sourcePrototypeId: ${yamlEscape(input.sourcePrototypeId)}`] : []),
          `status: ${status}`,
          "---",
          "",
          trimmed,
          ""
        ].join("\n");
      }
    } else {
      content = [
        "---",
        `name: ${yamlEscape(input.name.trim())}`,
        `description: ${yamlEscape(description)}`,
        `origin: ${input.origin}`,
        ...(input.sourcePrototypeId ? [`sourcePrototypeId: ${yamlEscape(input.sourcePrototypeId)}`] : []),
        `status: ${status}`,
        "---",
        "",
        `# ${input.name.trim()}`,
        "",
        status === "generating"
          ? "Antigravity está redactando esta skill de diseño…"
          : description,
        ""
      ].join("\n");
    }

    await fsp.writeFile(skillFile, content, "utf-8");

    if (input.setAsDefault) {
      await this.updateConfig({ defaultSkillId: id });
    }
    if (input.exportGlobal && status === "ready") {
      await this.exportCustomSkillToGlobal(id);
    }

    const { skills } = await this.listSkills();
    const created = skills.find((s) => s.id === id);
    if (!created) throw new Error("No se pudo registrar la skill creada.");
    return created;
  }

  async readSkillMarkdown(id: string): Promise<{ skill: DesignSkillDescriptor; markdown: string } | null> {
    const { skills } = await this.listSkills();
    const skill = skills.find((s) => s.id === id);
    if (!skill) return null;
    const markdown = await fsp.readFile(skill.skillFile, "utf-8").catch(() => "");
    return { skill, markdown };
  }

  async validateCustomSkill(id: string): Promise<SkillValidationReport | null> {
    const found = await this.readSkillMarkdown(id);
    if (!found) return null;
    return evaluateSkillMarkdown(found.markdown);
  }

  async saveCustomSkillMarkdown(id: string, markdown: string): Promise<DesignSkillDescriptor | null> {
    const dir = this.safeCustomSkillDir(id);
    if (!dir) return null;
    const file = path.join(dir, "SKILL.md");
    if (!fs.existsSync(file)) return null;
    await fsp.writeFile(file, markdown, "utf-8");
    const { skills } = await this.listSkills();
    return skills.find((s) => s.id === id) ?? null;
  }

  async deleteCustomSkill(id: string): Promise<boolean> {
    const dir = this.safeCustomSkillDir(id);
    if (!dir || !fs.existsSync(dir)) return false;
    await fsp.rm(dir, { recursive: true, force: true });
    const config = await this.readConfig();
    const patch: Partial<SkillsConfig> = {};
    if (config.defaultSkillId === id) {
      patch.defaultSkillId = "impeccable";
    }
    if (config.hiddenSkillIds?.includes(id)) {
      patch.hiddenSkillIds = config.hiddenSkillIds.filter((x) => x !== id);
    }
    if (config.pinnedSkillIds?.includes(id)) {
      patch.pinnedSkillIds = config.pinnedSkillIds.filter((x) => x !== id);
    }
    if (Object.keys(patch).length > 0) {
      await this.updateConfig(patch);
    }
    return true;
  }

  async exportCustomSkillToGlobal(id: string): Promise<{ ok: boolean; targetDir?: string; message: string }> {
    const dir = this.safeCustomSkillDir(id);
    if (!dir || !fs.existsSync(path.join(dir, "SKILL.md"))) {
      return { ok: false, message: "Skill personalizada no encontrada." };
    }
    const home = process.env.USERPROFILE || process.env.HOME || "";
    if (!home) {
      return { ok: false, message: "No se pudo resolver el directorio HOME del usuario." };
    }
    const targetDir = path.join(home, ".claude", "skills", id);
    await fsp.mkdir(targetDir, { recursive: true });
    await fsp.cp(dir, targetDir, { recursive: true, force: true });
    return {
      ok: true,
      targetDir: normalizePosix(targetDir),
      message: `Skill exportada a ~/.claude/skills/${id}`
    };
  }

  async resolveSkillRef(skillId: string | null | undefined): Promise<DesignSkillRef | null> {
    if (!skillId) return null;
    const normalized = skillId.trim().toLowerCase();
    if (!normalized || normalized === "none" || normalized === "free") return null;
    const { skills } = await this.listSkills();
    const match = skills.find((s) => s.id === normalized);
    if (!match) return null;
    return {
      id: match.id,
      name: match.name,
      skillFile: match.skillFile,
      skillDir: match.skillDir,
      source: match.source
    };
  }
}
