import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const __skillsDirname = path.dirname(fileURLToPath(import.meta.url));
const BUNDLED_SKILLS_CANDIDATES = [
  path.resolve(__skillsDirname, "..", "..", "..", "bundled-skills"),
  path.resolve(__skillsDirname, "..", "..", "..", "antigravity-plugin", "skills")
];
import {
  DesignSkillDescriptor,
  DesignSkillOrigin,
  DesignSkillRef,
  DesignSkillSource,
  SkillCatalogItem,
  SkillsConfig,
  SkillsConfigSchema,
  SkillsResponse,
  SkillValidationCheck,
  SkillValidationReport
} from "@riquex/shared";
import { CanvasStore } from "./store.js";

interface CuratedSkillDef {
  id: string;
  name: string;
  tagline: string;
  packageSpec: string;
  skillFlag?: string;
  repoUrl: string;
  matchIds: string[];
}

const CURATED_DESIGN_SKILLS: CuratedSkillDef[] = [
  {
    id: "impeccable",
    name: "Impeccable",
    tagline: "Vocabulario completo de diseño, OKLCH, anti-slop y comandos de pulido.",
    packageSpec: "pbakaus/impeccable",
    repoUrl: "https://github.com/pbakaus/impeccable",
    matchIds: ["impeccable"]
  },
  {
    id: "oil-ui",
    name: "Oil UI",
    tagline: "Divergencia de direcciones, sustracción visual e iteración con capturas.",
    packageSpec: "oil-oil/oil-ui",
    repoUrl: "https://github.com/oil-oil/oil-ui",
    matchIds: ["oil-ui", "oilui"]
  },
  {
    id: "frontend-design",
    name: "Frontend Design",
    tagline: "Estándar de Anthropic: dirección estética audaz y layouts sin clichés.",
    packageSpec: "anthropics/skills",
    skillFlag: "frontend-design",
    repoUrl: "https://github.com/anthropics/skills",
    matchIds: ["frontend-design"]
  },
  {
    id: "ui-ux-pro-max",
    name: "UI/UX Pro Max",
    tagline: "Sistemas de diseño, paletas y patrones por industria para apps y SaaS.",
    packageSpec: "nextlevelbuilder/ui-ux-pro-max-skill",
    repoUrl: "https://github.com/nextlevelbuilder/ui-ux-pro-max-skill",
    matchIds: ["ui-ux-pro-max", "ui-ux-pro-max-skill"]
  },
  {
    id: "taste-skill",
    name: "Taste Skill",
    tagline: "Dirección de arte boutique con control de varianza, densidad y motion.",
    packageSpec: "Leonxlnx/taste-skill",
    repoUrl: "https://github.com/Leonxlnx/taste-skill",
    matchIds: ["taste-skill", "design-taste-frontend", "design-taste"]
  },
  {
    id: "web-design-guidelines",
    name: "Web Design Guidelines",
    tagline: "Guías de Vercel para rigor técnico, accesibilidad WCAG y composición.",
    packageSpec: "vercel-labs/agent-skills",
    skillFlag: "web-design-guidelines",
    repoUrl: "https://github.com/vercel-labs/agent-skills",
    matchIds: ["web-design-guidelines"]
  },
  {
    id: "build-awwwards-quality-sites",
    name: "Awwwards Quality",
    tagline: "Sitios nivel Awwwards (Meng To): heroes de impacto, GSAP, smooth scroll y dirección editorial.",
    packageSpec: "mengto/skills",
    skillFlag: "build-awwwards-quality-sites",
    repoUrl: "https://github.com/MengTo/Skills",
    matchIds: ["build-awwwards-quality-sites", "awwwards-quality-sites", "awwwards"]
  },
  {
    id: "humanizer",
    name: "Humanizer",
    tagline: "Elimina patrones de texto robótico de IA (blader/humanizer) para copy natural y creíble.",
    packageSpec: "blader/humanizer",
    repoUrl: "https://github.com/blader/humanizer",
    matchIds: ["humanizer"]
  },
  {
    id: "design-md",
    name: "Design MD (Google Stitch)",
    tagline: "Guía de Google Labs para sintetizar Design Systems semánticos (DESIGN.md + tokens).",
    packageSpec: "google-labs-code/stitch-skills",
    skillFlag: "design-md",
    repoUrl: "https://github.com/google-labs-code/stitch-skills",
    matchIds: ["design-md", "design-system"]
  },
  {
    id: "emil-design-eng",
    name: "Emil Design Eng",
    tagline: "Design engineering y micro-interacciones táctiles (Emil Kowalski — curvas, duraciones y pulido tipo Linear/Vercel).",
    packageSpec: "emilkowalski/skills",
    skillFlag: "emil-design-eng",
    repoUrl: "https://github.com/emilkowalski/skills",
    matchIds: ["emil-design-eng", "emilkowalski"]
  },
  {
    id: "designlang",
    name: "Designlang (Extract URL)",
    tagline: "Extrae el Design System real (colores, fuentes, radios, sombras y tokens W3C) de cualquier sitio web existente.",
    packageSpec: "Manavarya09/design-extract",
    skillFlag: "extract-design",
    repoUrl: "https://github.com/Manavarya09/design-extract",
    matchIds: ["extract-design", "designlang", "design-extract"]
  }
];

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
    const catalog: SkillCatalogItem[] = [];

    for (const def of CURATED_DESIGN_SKILLS) {
      const located = this.locateCuratedSkill(def);
      const installed = Boolean(located);

      catalog.push({
        id: def.id,
        name: def.name,
        tagline: def.tagline,
        packageSpec: def.packageSpec,
        skillFlag: def.skillFlag,
        repoUrl: def.repoUrl,
        installed
      });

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
      skills.unshift(...customSkills);
    }

    const installedIds = new Set(skills.map((s) => s.id));
    const validDefault =
      config.defaultSkillId && installedIds.has(config.defaultSkillId)
        ? config.defaultSkillId
        : installedIds.has("impeccable")
          ? "impeccable"
          : skills[0]?.id ?? null;

    return {
      skills,
      defaultSkillId: validDefault,
      pinnedSkillIds: [],
      hiddenSkillIds: config.hiddenSkillIds,
      catalog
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

  async installSkill(input: {
    catalogId?: string;
    packageSpec?: string;
    skillFlag?: string;
  }): Promise<{ ok: boolean; message: string; output?: string }> {
    const entry = input.catalogId
      ? CURATED_DESIGN_SKILLS.find((c) => c.id === input.catalogId)
      : null;

    if (!entry) {
      return { ok: false, message: `Skill desconocida: ${input.catalogId ?? "(vacía)"}` };
    }

    const args = ["--yes", "skills", "add", entry.packageSpec];
    if (entry.skillFlag) {
      args.push("--skill", entry.skillFlag);
    }
    args.push("-g", "-a", "claude-code", "-y");

    const command = process.platform === "win32" ? process.env.ComSpec || "cmd.exe" : "npx";
    const spawnArgs = process.platform === "win32" ? ["/d", "/s", "/c", "npx", ...args] : args;

    return new Promise((resolve) => {
      const child = spawn(command, spawnArgs, {
        cwd: this.store.workspaceDir,
        env: { ...process.env, CI: "1" },
        shell: false,
        windowsHide: true
      });
      let stdout = "";
      let stderr = "";
      const timeout = setTimeout(() => {
        try {
          child.kill();
        } catch {
          // ignore
        }
        resolve({
          ok: false,
          message: "Tiempo agotado instalando la skill (90s).",
          output: (stderr || stdout).slice(-600)
        });
      }, 90_000);

      child.stdout?.on("data", (d) => {
        stdout += String(d);
      });
      child.stderr?.on("data", (d) => {
        stderr += String(d);
      });
      child.on("error", (err) => {
        clearTimeout(timeout);
        resolve({ ok: false, message: err.message });
      });
      child.on("close", (code) => {
        clearTimeout(timeout);
        const combined = (stdout + "\n" + stderr).trim();
        if (code === 0) {
          resolve({
            ok: true,
            message: `${entry.name} instalada correctamente.`,
            output: combined.slice(-600)
          });
        } else {
          resolve({
            ok: false,
            message:
              stderr.trim().split(/\r?\n/).slice(-2).join(" ") ||
              `npx skills salió con código ${code}`,
            output: combined.slice(-600)
          });
        }
      });
    });
  }
}
