import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import chokidar, { type FSWatcher } from "chokidar";
import {
  CuratedReferenceMatch,
  DEFAULT_REFERENCE_METRICS,
  DesignReferenceEntry,
  DesignReferenceEntrySchema,
  ExtractUrlInput,
  PageDesignTokens,
  PageDesignTokensSchema,
  PrototypeMeta,
  REFERENCE_CATEGORIES,
  ReferenceCategory,
  ReferenceRegister,
  ReferencesConfig,
  ReferencesConfigSchema,
  ReferenceTone,
  SaveFullPageReferenceInput,
  SaveReferenceInput,
  SearchReferencesInput,
  UpdateReferenceInput,
  UploadReferenceInput,
  UrlExtractionResult,
  UrlExtractionResultSchema
} from "@riquex/shared";
import { captureLocalPreviewScreenshot, extractUrlSections } from "./urlExtractor.js";

const VALID_CATEGORY_SET = new Set<string>(REFERENCE_CATEGORIES);

function coerceCategory(raw: unknown): ReferenceCategory {
  if (typeof raw === "string") {
    const clean = raw.trim().toLowerCase().replace(/[\s_]+/g, "-");
    if (VALID_CATEGORY_SET.has(clean)) return clean as ReferenceCategory;
    if (/^(mobile|mobile-app|app|app-ui|screen|screens|page|landing|fullpage|website|web)$/.test(clean)) {
      return "full-page";
    }
    if (/^(nav|header|navigation|topbar|menu)$/.test(clean)) return "navbar";
    if (/^(feature|features|section|benefits|value-prop)$/.test(clean)) return "feature-band";
    if (/^(bento-grid|grid)$/.test(clean)) return "bento";
    if (/^(editorial|index|archive|manifesto)$/.test(clean)) return "editorial-index";
    if (/^(price|plans|tiers)$/.test(clean)) return "pricing";
    if (/^(testimonials?|reviews?|logos|clients?)$/.test(clean)) return "social-proof";
    if (/^(call-to-action|contact|banner)$/.test(clean)) return "cta";
    if (/^(dashboard|admin|workspace|panel|shell)$/.test(clean)) return "dashboard-shell";
    if (/^(table|datagrid|list|crud)$/.test(clean)) return "data-table";
    if (/^(cards?|catalog|gallery|feed|profile)$/.test(clean)) return "card-system";
    if (/^(widget|calculator|modal|form|component)$/.test(clean)) return "interactive-widget";
  }
  return "other";
}

function coerceRegister(raw: unknown): ReferenceRegister {
  if (raw === "brand" || raw === "product") return raw;
  if (typeof raw === "string" && /product|app|ui|saas|dashboard|mobile|tool|admin/i.test(raw)) {
    return "product";
  }
  return "brand";
}

function coerceTone(raw: unknown): ReferenceTone {
  if (raw === "light" || raw === "dark" || raw === "tinted") return raw;
  if (typeof raw === "string") {
    if (/oscuro|dark|black|night|noir/i.test(raw)) return "dark";
    if (/claro|light|white|paper/i.test(raw)) return "light";
    if (/tint|warm|cream|pastel|beige/i.test(raw)) return "tinted";
  }
  return "dark";
}

function coerceDensity(raw: unknown): "airy" | "balanced" | "dense" {
  if (raw === "airy" || raw === "balanced" || raw === "dense") return raw;
  if (typeof raw === "string") {
    if (/air|spacious|open|minimal/i.test(raw)) return "airy";
    if (/dens|compact|tight/i.test(raw)) return "dense";
  }
  return "balanced";
}

function coerceCuratedBy(raw: unknown): "auto" | "user" | "ai" {
  if (raw === "auto" || raw === "user" || raw === "ai") return raw;
  if (typeof raw === "string") {
    if (/ai|ia|agent|antigravity/i.test(raw)) return "ai";
    if (/auto/i.test(raw)) return "auto";
  }
  return "user";
}

function coerceSourceType(raw: unknown): "url" | "upload" | "canvas-frame" {
  if (raw === "url" || raw === "upload" || raw === "canvas-frame") return raw;
  return "upload";
}

function coerceStringList(raw: unknown, lowercase = false): string[] {
  const arr = Array.isArray(raw)
    ? raw
    : typeof raw === "string"
      ? raw.split(",")
      : [];
  const items = arr
    .filter((x): x is string | number => typeof x === "string" || typeof x === "number")
    .map((x) => String(x).trim())
    .map((x) => (lowercase ? x.toLowerCase() : x))
    .filter(Boolean);
  return Array.from(new Set(items));
}

function coerceFiniteNumber(raw: unknown, fallback: number): number {
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw === "string") {
    const m = raw.trim().match(/-?\d+(?:\.\d+)?/);
    if (m) {
      const n = Number(m[0]);
      if (Number.isFinite(n)) return n;
    }
  }
  return fallback;
}

function coerceNullableNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw === "string") {
    const m = raw.trim().match(/-?\d+(?:\.\d+)?/);
    if (m) {
      const n = Number(m[0]);
      if (Number.isFinite(n)) return n;
    }
  }
  return null;
}

function coerceString(raw: unknown, fallback = ""): string {
  if (typeof raw === "string") return raw;
  if (typeof raw === "number" && Number.isFinite(raw)) return String(raw);
  return fallback;
}

function normalizeMetrics(raw: unknown, fallbackTone: ReferenceTone) {
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const layoutRaw = typeof src.layoutType === "string" ? src.layoutType.trim().toLowerCase() : "";
  const layoutType: "grid" | "flex" | "block" =
    layoutRaw === "grid" || layoutRaw === "flex" || layoutRaw === "block"
      ? layoutRaw
      : DEFAULT_REFERENCE_METRICS.layoutType;

  return {
    ...DEFAULT_REFERENCE_METRICS,
    width: coerceFiniteNumber(src.width, DEFAULT_REFERENCE_METRICS.width),
    height: coerceFiniteNumber(src.height, DEFAULT_REFERENCE_METRICS.height),
    paddingY: coerceFiniteNumber(src.paddingY, DEFAULT_REFERENCE_METRICS.paddingY),
    paddingTop: coerceFiniteNumber(src.paddingTop, DEFAULT_REFERENCE_METRICS.paddingTop),
    paddingBottom: coerceFiniteNumber(src.paddingBottom, DEFAULT_REFERENCE_METRICS.paddingBottom),
    paddingX: coerceFiniteNumber(src.paddingX, DEFAULT_REFERENCE_METRICS.paddingX),
    maxWidth: coerceString(src.maxWidth, DEFAULT_REFERENCE_METRICS.maxWidth),
    layoutType,
    gridColumns: coerceString(src.gridColumns, ""),
    gap: coerceString(src.gap, ""),
    fontFamilies: coerceStringList(src.fontFamilies, false),
    googleFontsUrls: coerceStringList(src.googleFontsUrls, false),
    headingPx: coerceNullableNumber(src.headingPx),
    headingWeight: coerceString(src.headingWeight, ""),
    headingLineHeight: coerceString(src.headingLineHeight, ""),
    headingLetterSpacing: coerceString(src.headingLetterSpacing, ""),
    bodyPx: coerceNullableNumber(src.bodyPx),
    eyebrowFont: coerceString(src.eyebrowFont, ""),
    eyebrowPx: coerceNullableNumber(src.eyebrowPx),
    buttonFont: coerceString(src.buttonFont, ""),
    buttonPx: coerceNullableNumber(src.buttonPx),
    borderRadius: coerceString(src.borderRadius, DEFAULT_REFERENCE_METRICS.borderRadius),
    backgroundColor: coerceString(src.backgroundColor, ""),
    backgroundGradient: coerceString(src.backgroundGradient, ""),
    textColor: coerceString(src.textColor, ""),
    mutedTextColor: coerceString(src.mutedTextColor, ""),
    accentColor: coerceString(src.accentColor, ""),
    borderColor: coerceString(src.borderColor, ""),
    boxShadow: coerceString(src.boxShadow, ""),
    sectionTone: src.sectionTone !== undefined ? coerceTone(src.sectionTone) : fallbackTone,
    hasMedia: typeof src.hasMedia === "boolean" ? src.hasMedia : DEFAULT_REFERENCE_METRICS.hasMedia,
    hasInteractive:
      typeof src.hasInteractive === "boolean"
        ? src.hasInteractive
        : DEFAULT_REFERENCE_METRICS.hasInteractive,
    truncated:
      typeof src.truncated === "boolean" ? src.truncated : DEFAULT_REFERENCE_METRICS.truncated
  };
}

function parseReferenceEntryResilient(
  raw: unknown,
  itemDir?: string
): { entry: DesignReferenceEntry; normalized: boolean } | null {
  if (!raw || typeof raw !== "object") return null;
  const strict = DesignReferenceEntrySchema.safeParse(raw);
  if (strict.success) {
    return { entry: strict.data, normalized: false };
  }

  const obj = raw as Record<string, unknown>;
  const idFromDir = itemDir ? path.basename(itemDir) : "";
  const id = coerceString(obj.id, idFromDir).trim();
  if (!id) return null;

  const tone = coerceTone(obj.tone);
  const category = coerceCategory(obj.category);
  const now = new Date().toISOString();

  let desktopImagePath = coerceString(obj.desktopImagePath, "").trim();
  if (!desktopImagePath && itemDir) {
    for (const ext of ["png", "jpg", "jpeg", "webp", "gif"]) {
      const cand = path.join(itemDir, `desktop.${ext}`);
      if (fs.existsSync(cand)) {
        desktopImagePath = normalizePosix(cand);
        break;
      }
    }
  }
  const notesFile =
    coerceString(obj.notesFile, "").trim() ||
    (itemDir ? normalizePosix(path.join(itemDir, "notes.md")) : "");

  if (!desktopImagePath || !notesFile) return null;

  const candidate = {
    id,
    title: coerceString(obj.title, id).trim() || id,
    sourceUrl: coerceString(obj.sourceUrl, ""),
    sourceHostname: coerceString(obj.sourceHostname, "captura-local") || "captura-local",
    category,
    register: coerceRegister(obj.register),
    tone,
    density: coerceDensity(obj.density),
    curatedBy: coerceCuratedBy(obj.curatedBy),
    sourceType: coerceSourceType(obj.sourceType),
    industries: coerceStringList(obj.industries, true),
    tags: coerceStringList(obj.tags, true),
    layoutAnatomy:
      coerceString(obj.layoutAnatomy, "").trim() ||
      `Referencia visual (${category}, tono ${tone}).`,
    whyItWorks: coerceStringList(obj.whyItWorks, false),
    avoidCopying: coerceStringList(obj.avoidCopying, false),
    userNotes: coerceString(obj.userNotes, "").trim(),
    metrics: normalizeMetrics(obj.metrics, tone),
    desktopImagePath,
    mobileImagePath:
      typeof obj.mobileImagePath === "string" && obj.mobileImagePath.trim()
        ? obj.mobileImagePath.trim()
        : null,
    notesFile,
    skeletonHtmlPath:
      typeof obj.skeletonHtmlPath === "string" && obj.skeletonHtmlPath.trim()
        ? obj.skeletonHtmlPath.trim()
        : null,
    designTokensPath:
      typeof obj.designTokensPath === "string" && obj.designTokensPath.trim()
        ? obj.designTokensPath.trim()
        : null,
    sectionImagePaths: coerceStringList(obj.sectionImagePaths, false),
    createdAt: coerceString(obj.createdAt, now) || now,
    updatedAt: coerceString(obj.updatedAt, now) || now,
    usageCount: Math.max(0, Math.round(coerceFiniteNumber(obj.usageCount, 0))),
    lastUsedAt:
      typeof obj.lastUsedAt === "string" && obj.lastUsedAt.trim() ? obj.lastUsedAt.trim() : null
  };

  const reparsed = DesignReferenceEntrySchema.safeParse(candidate);
  if (!reparsed.success) return null;
  return { entry: reparsed.data, normalized: true };
}

export interface ReferenceWatchChange {
  updatedIds: string[];
  deletedIds: string[];
  configChanged?: boolean;
}

function normalizePosix(p: string): string {
  return p.replace(/\\/g, "/");
}

function normalizeSearchText(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function slugify(input: string, maxLen = 40): string {
  return (
    normalizeSearchText(input)
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, maxLen) || "ref"
  );
}

const STOPWORDS = new Set([
  // Spanish common words & generic prompt verbs/nouns
  "para", "con", "sin", "por", "del", "las", "los", "una", "uno", "unos", "unas",
  "que", "como", "esta", "este", "esto", "estos", "estas", "ese", "esa", "esos",
  "esas", "sobre", "entre", "hacia", "desde", "hasta", "pero", "mas", "muy",
  "tambien", "solo", "todo", "toda", "todos", "todas", "cada", "otro", "otra",
  "otros", "otras", "donde", "cuando", "porque", "aunque", "tiene", "tienen",
  "puede", "pueden", "debe", "deben", "hace", "hacer", "haz", "hazme", "crea",
  "creame", "disena", "disename", "genera", "generame", "quiero", "necesito",
  "usa", "usando", "usar", "estilo", "diseno", "pagina", "web", "vista", "frame",
  "pantalla", "seccion", "bloque", "moderno", "moderna", "limpio", "limpia",
  "simple", "bonito", "bonita", "buen", "buena", "bien", "tipo", "aqui", "asi",
  // English stopwords & generic prompt words
  "the", "and", "for", "with", "without", "from", "that", "this", "these", "those",
  "into", "onto", "your", "our", "their", "have", "has", "had", "are", "was",
  "were", "will", "would", "should", "could", "can", "make", "create", "design",
  "build", "generate", "want", "need", "use", "using", "page", "section", "screen",
  "view", "layout", "style", "modern", "clean", "simple", "nice", "good", "best",
  "like", "about", "more", "very", "just", "some", "also", "only"
]);

const CATEGORY_HINTS: Array<{ category: ReferenceCategory; pattern: RegExp }> = [
  { category: "hero", pattern: /\b(hero|portada|above[\s-]the[\s-]fold|apertura)\b/i },
  { category: "navbar", pattern: /\b(navbar|nav|navegaci[oó]n|header|men[uú]\s+superior)\b/i },
  { category: "pricing", pattern: /\b(pricing|precios|planes|tarifas|suscripci[oó]n)\b/i },
  { category: "footer", pattern: /\b(footer|pie\s+de\s+p[aá]gina)\b/i },
  { category: "bento", pattern: /\b(bento|bento[\s-]grid)\b/i },
  {
    category: "editorial-index",
    pattern: /\b(editorial|manifiesto|manifesto|[ií]ndice|acorde[oó]n|archivo|archive|swiss)\b/i
  },
  {
    category: "social-proof",
    pattern: /\b(testimonios|testimonials|reviews|rese[nñ]as|social[\s-]proof|clientes|logos)\b/i
  },
  { category: "cta", pattern: /\b(cta|call[\s-]to[\s-]action|contacto|contact|cierre)\b/i },
  {
    category: "dashboard-shell",
    pattern: /\b(dashboard|panel|anal[ií]ticas|analytics|admin|workspace|crm|erp|kpi)\b/i
  },
  { category: "data-table", pattern: /\b(tabla|table|listado|datagrid|crud|registros)\b/i },
  { category: "card-system", pattern: /\b(cards|tarjetas|cat[aá]logo|catalog|marketplace|grid\s+de\s+productos)\b/i },
  { category: "interactive-widget", pattern: /\b(widget|calculadora|simulador|stepper|wizard)\b/i },
  { category: "full-page", pattern: /\b(landing\s+completa|p[aá]gina\s+completa|sitio\s+completo|full[\s-]page|web\s+completa)\b/i }
];

function inferPromptSignals(promptNorm: string): {
  tone: ReferenceTone | null;
  register: ReferenceRegister | null;
  categories: ReferenceCategory[];
  meaningfulTokens: string[];
} {
  let tone: ReferenceTone | null = null;
  if (/\b(oscur[oa]s?|dark|negro|black|nocturn[oa]|obsidian|midnight|modo\s+oscuro)\b/i.test(promptNorm)) {
    tone = "dark";
  } else if (
    /\b(clar[oa]s?|light|blanc[oa]|white|papel|paper|modo\s+claro|minimal\s+claro|limpio\s+claro)\b/i.test(
      promptNorm
    )
  ) {
    tone = "light";
  } else if (/\b(tintad[oa]|tinted|pastel|crema|beige|marfil|warm|calid[oa])\b/i.test(promptNorm)) {
    tone = "tinted";
  }

  let register: ReferenceRegister | null = null;
  const productHit =
    /\b(dashboard|panel|admin|saas|crm|erp|analiticas|analytics|tabla|table|workspace|backoffice|kanban|inbox|calendario|calendar|inventario|facturacion|clinica|hospital|app\s+interna|herramienta|plataforma)\b/i.test(
      promptNorm
    );
  const brandHit =
    /\b(landing|hero|portafolio|portfolio|agencia|agency|estudio|studio|manifiesto|showcase|editorial|arquitectura|fotografia|restaurante|marca|brand)\b/i.test(
      promptNorm
    );
  if (productHit && !brandHit) register = "product";
  else if (brandHit && !productHit) register = "brand";

  const categories = CATEGORY_HINTS.filter((h) => h.pattern.test(promptNorm)).map(
    (h) => h.category
  );

  const meaningfulTokens = Array.from(
    new Set(
      promptNorm
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 3 && !STOPWORDS.has(w))
    )
  );

  return { tone, register, categories, meaningfulTokens };
}

function buildNotesMarkdown(
  entry: DesignReferenceEntry,
  designTokens?: PageDesignTokens | null
): string {
  const lines: Array<string | null> = [
    `# ${entry.title}`,
    ``,
    `- **Fuente:** ${entry.sourceHostname}${entry.sourceUrl ? ` (${entry.sourceUrl})` : ""}`,
    `- **Categoría:** \`${entry.category}\` · **Registro:** \`${entry.register}\` · **Tono:** \`${entry.tone}\` · **Densidad:** \`${entry.density}\` · **Curación:** \`${entry.curatedBy}\``,
    entry.industries.length > 0 ? `- **Industrias:** ${entry.industries.join(", ")}` : null,
    entry.tags.length > 0 ? `- **Tags:** ${entry.tags.join(", ")}` : null,
    ``,
    `## Anatomía estructural`,
    entry.layoutAnatomy,
    ``,
    `## Por qué funciona (Dirección de Arte)`,
    ...(entry.whyItWorks.length > 0
      ? entry.whyItWorks.map((w) => `- ${w}`)
      : [`- Composición capturada para referencia visual y estructural`]),
    ...(entry.avoidCopying.length > 0
      ? [``, `## Qué NO copiar literalmente`, ...entry.avoidCopying.map((a) => `- ${a}`)]
      : []),
    ...(entry.userNotes ? [``, `## Notas del curador`, entry.userNotes] : []),
    ``,
    `## Métricas computadas del DOM`,
    `- Dimensiones: ${entry.metrics.width}×${entry.metrics.height}px (paddingY: ${entry.metrics.paddingY}px, paddingX: ${entry.metrics.paddingX}px, maxWidth: ${entry.metrics.maxWidth})`,
    `- Layout: \`${entry.metrics.layoutType}\`${entry.metrics.gridColumns ? ` · cols: \`${entry.metrics.gridColumns}\`` : ""}${entry.metrics.gap ? ` · gap: \`${entry.metrics.gap}\`` : ""}`,
    `- Tipografía: ${entry.metrics.fontFamilies.join(", ") || "N/A"} (H: ${entry.metrics.headingPx ?? "?"}px${entry.metrics.headingWeight ? `/${entry.metrics.headingWeight}` : ""} · Body: ${entry.metrics.bodyPx ?? "?"}px${entry.metrics.eyebrowFont ? ` · Mono/Eyebrow: ${entry.metrics.eyebrowFont} ${entry.metrics.eyebrowPx ?? ""}px` : ""})`,
    entry.metrics.googleFontsUrls.length > 0
      ? `- Google Fonts: ${entry.metrics.googleFontsUrls.join(" | ")}`
      : null,
    `- Colores: bg \`${entry.metrics.backgroundColor || "n/a"}\` · ink \`${entry.metrics.textColor || "n/a"}\`${entry.metrics.mutedTextColor ? ` · muted \`${entry.metrics.mutedTextColor}\`` : ""}${entry.metrics.accentColor ? ` · accent \`${entry.metrics.accentColor}\`` : ""}${entry.metrics.borderColor ? ` · border \`${entry.metrics.borderColor}\`` : ""} · radius \`${entry.metrics.borderRadius}\``
  ];

  if (designTokens && designTokens.sectionsOutline.length > 0) {
    lines.push(
      ``,
      `## Mapa de secciones de la página (${designTokens.sectionsOutline.length})`,
      ...designTokens.sectionsOutline.map(
        (s, idx) =>
          `${idx + 1}. **${s.title}** (\`${s.category}\` · ${s.tone} · ${s.layoutType} · ${s.height}px)${s.headingText ? ` — "${s.headingText.slice(0, 70)}"` : ""}`
      )
    );
  }

  return lines.filter((line): line is string => line !== null).join("\n") + "\n";
}

interface ReferenceIndexFile {
  version: 1;
  updatedAt: string;
  entries: DesignReferenceEntry[];
}

export class ReferenceLibraryRegistry {
  readonly rootDir: string;
  readonly itemsDir: string;
  readonly stagingDir: string;
  readonly indexFile: string;
  readonly configFile: string;
  private watcher: FSWatcher | null = null;
  private suppressedMeta = new Map<string, number>();
  private suppressedConfigUntil = 0;
  private pendingItemTimers = new Map<string, NodeJS.Timeout>();
  private pendingItemChanges = new Map<string, Set<string>>();

  constructor(customRootDir?: string) {
    const home = process.env.USERPROFILE || process.env.HOME || os.homedir();
    this.rootDir =
      customRootDir ||
      process.env.RIQUEX_REFERENCES_DIR ||
      path.join(home, ".riquex-canvas", "references");
    this.itemsDir = path.join(this.rootDir, "items");
    this.stagingDir = path.join(this.rootDir, "_staging");
    this.indexFile = path.join(this.rootDir, "index.json");
    this.configFile = path.join(this.rootDir, "config.json");
  }

  private suppressWatcherFor(id: string, ms = 1200): void {
    this.suppressedMeta.set(id, Date.now() + ms);
  }

  private isWatcherSuppressed(id: string): boolean {
    const until = this.suppressedMeta.get(id);
    if (!until) return false;
    if (Date.now() > until) {
      this.suppressedMeta.delete(id);
      return false;
    }
    return true;
  }

  private async readTokensForEntry(entry: DesignReferenceEntry): Promise<PageDesignTokens | null> {
    if (!entry.designTokensPath || !fs.existsSync(entry.designTokensPath)) return null;
    try {
      const tRaw = await fsp.readFile(entry.designTokensPath, "utf-8");
      const tParsed = PageDesignTokensSchema.safeParse(tRaw ? JSON.parse(tRaw) : null);
      return tParsed.success ? tParsed.data : null;
    } catch {
      return null;
    }
  }

  private async readJsonWithRetry(filePath: string, retries = 2): Promise<unknown | null> {
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const raw = await fsp.readFile(filePath, "utf-8");
        if (raw.trim()) return JSON.parse(raw);
      } catch {
        // retry on transient partial write
      }
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 100));
      }
    }
    return null;
  }

  private async refreshItemFromDisk(
    itemId: string,
    opts?: { forceBumpUpdatedAt?: boolean }
  ): Promise<DesignReferenceEntry | null> {
    const itemDir = path.join(this.itemsDir, path.basename(itemId));
    const metaPath = path.join(itemDir, "meta.json");
    if (!fs.existsSync(metaPath)) return null;

    const rawObj = await this.readJsonWithRetry(metaPath);
    if (!rawObj) return null;

    const parsed = parseReferenceEntryResilient(rawObj, itemDir);
    if (!parsed) return null;

    const entry = parsed.entry;
    const prevUpdatedAt = entry.updatedAt;
    const prevTs = Date.parse(prevUpdatedAt);
    const shouldBump =
      opts?.forceBumpUpdatedAt === true ||
      !Number.isFinite(prevTs) ||
      Date.now() - prevTs > 1500;

    if (shouldBump) {
      entry.updatedAt = new Date().toISOString();
    }

    if (parsed.normalized || entry.updatedAt !== prevUpdatedAt) {
      this.suppressWatcherFor(itemId, 1200);
      await fsp
        .writeFile(metaPath, JSON.stringify(entry, null, 2) + "\n", "utf-8")
        .catch(() => {});
    }

    const tokens = await this.readTokensForEntry(entry);
    const notesMd = buildNotesMarkdown(entry, tokens);
    await fsp.writeFile(entry.notesFile, notesMd, "utf-8").catch(() => {});
    return entry;
  }

  /**
   * Watches ~/.riquex-canvas/references/ so native edit_file curation, asset updates,
   * config edits, or external deletions immediately regenerate notes.md + index.json
   * and push realtime updates to the Canvas UI.
   */
  startWatcher(onUpdated: (change: ReferenceWatchChange) => void): void {
    if (this.watcher) return;
    fs.mkdirSync(this.itemsDir, { recursive: true });

    const stagingResolved = path.resolve(this.stagingDir);
    const indexResolved = path.resolve(this.indexFile);
    const configResolved = path.resolve(this.configFile);
    const itemsResolved = path.resolve(this.itemsDir);

    this.watcher = chokidar.watch(this.rootDir, {
      ignoreInitial: true,
      depth: 3,
      awaitWriteFinish: { stabilityThreshold: 80, pollInterval: 30 },
      ignored: (filePath: string) => {
        const resolved = path.resolve(filePath);
        if (resolved === stagingResolved || resolved.startsWith(stagingResolved + path.sep)) {
          return true;
        }
        if (resolved === indexResolved) return true;
        if (path.basename(resolved).toLowerCase() === "notes.md") return true;
        return false;
      }
    });

    const scheduleItemFlush = (itemId: string, changeKind: string) => {
      const kinds = this.pendingItemChanges.get(itemId) ?? new Set<string>();
      kinds.add(changeKind);
      this.pendingItemChanges.set(itemId, kinds);

      const existing = this.pendingItemTimers.get(itemId);
      if (existing) clearTimeout(existing);

      this.pendingItemTimers.set(
        itemId,
        setTimeout(async () => {
          this.pendingItemTimers.delete(itemId);
          const pending = this.pendingItemChanges.get(itemId);
          this.pendingItemChanges.delete(itemId);
          if (!pending || pending.size === 0) return;

          const itemDir = path.join(this.itemsDir, path.basename(itemId));
          const metaExists = fs.existsSync(path.join(itemDir, "meta.json"));

          if (!metaExists) {
            await this.rebuildIndex();
            onUpdated({ updatedIds: [], deletedIds: [itemId] });
            return;
          }

          const refreshed = await this.refreshItemFromDisk(itemId, {
            forceBumpUpdatedAt: true
          });
          if (!refreshed) return;
          await this.rebuildIndex();
          onUpdated({ updatedIds: [itemId], deletedIds: [] });
        }, 60)
      );
    };

    const handlePathEvent = (eventName: string, filePath: string) => {
      const resolved = path.resolve(filePath);
      if (resolved === configResolved) {
        if (Date.now() < this.suppressedConfigUntil) return;
        onUpdated({ updatedIds: [], deletedIds: [], configChanged: true });
        return;
      }

      const relToItems = path.relative(itemsResolved, resolved);
      if (!relToItems || relToItems.startsWith("..")) return;
      const segments = relToItems.split(path.sep);
      const itemId = segments[0];
      if (!itemId) return;

      if (this.isWatcherSuppressed(itemId)) return;

      if (eventName === "unlinkDir" && segments.length === 1) {
        scheduleItemFlush(itemId, "delete");
        return;
      }

      const fileName = (segments[segments.length - 1] || "").toLowerCase();
      if (eventName === "unlink" && fileName === "meta.json") {
        scheduleItemFlush(itemId, "delete");
        return;
      }

      if (
        fileName === "meta.json" ||
        fileName === "design-tokens.json" ||
        fileName === "skeleton.html" ||
        /\.(png|jpe?g|webp|gif)$/i.test(fileName)
      ) {
        scheduleItemFlush(itemId, fileName);
      }
    };

    this.watcher.on("change", (p) => handlePathEvent("change", p));
    this.watcher.on("add", (p) => handlePathEvent("add", p));
    this.watcher.on("unlink", (p) => handlePathEvent("unlink", p));
    this.watcher.on("unlinkDir", (p) => handlePathEvent("unlinkDir", p));
  }

  async stopWatcher(): Promise<void> {
    for (const timer of this.pendingItemTimers.values()) {
      clearTimeout(timer);
    }
    this.pendingItemTimers.clear();
    this.pendingItemChanges.clear();
    if (this.watcher) {
      await this.watcher.close();
      this.watcher = null;
    }
  }

  async syncFromDisk(targetIds?: string[]): Promise<DesignReferenceEntry[]> {
    await this.ensureDirs();
    if (targetIds && targetIds.length > 0) {
      for (const id of targetIds) {
        await this.refreshItemFromDisk(id, { forceBumpUpdatedAt: false });
      }
    }
    return this.rebuildIndex();
  }

  async ensureDirs(): Promise<void> {
    await fsp.mkdir(this.itemsDir, { recursive: true });
    await fsp.mkdir(this.stagingDir, { recursive: true });
  }

  async readConfig(): Promise<ReferencesConfig> {
    try {
      const raw = await fsp.readFile(this.configFile, "utf-8");
      const parsed = ReferencesConfigSchema.safeParse(JSON.parse(raw));
      if (parsed.success) return parsed.data;
    } catch {
      // default config
    }
    return { useCuratedReferences: false };
  }

  async updateConfig(patch: Partial<ReferencesConfig>): Promise<ReferencesConfig> {
    await this.ensureDirs();
    const current = await this.readConfig();
    const next: ReferencesConfig = {
      useCuratedReferences:
        typeof patch.useCuratedReferences === "boolean"
          ? patch.useCuratedReferences
          : current.useCuratedReferences
    };
    this.suppressedConfigUntil = Date.now() + 1000;
    await fsp.writeFile(this.configFile, JSON.stringify(next, null, 2) + "\n", "utf-8");
    return next;
  }

  private async readIndex(): Promise<DesignReferenceEntry[]> {
    await this.ensureDirs();
    try {
      if (fs.existsSync(this.indexFile)) {
        const raw = await fsp.readFile(this.indexFile, "utf-8");
        const parsed = JSON.parse(raw) as Partial<ReferenceIndexFile>;
        if (Array.isArray(parsed?.entries)) {
          return parsed.entries
            .map((e) => parseReferenceEntryResilient(e))
            .filter((r): r is NonNullable<typeof r> => Boolean(r))
            .map((r) => r.entry);
        }
      }
    } catch {
      // rebuild from disk below
    }
    return this.rebuildIndex();
  }

  private async writeIndex(entries: DesignReferenceEntry[]): Promise<void> {
    await this.ensureDirs();
    const payload: ReferenceIndexFile = {
      version: 1,
      updatedAt: new Date().toISOString(),
      entries
    };
    await fsp.writeFile(this.indexFile, JSON.stringify(payload, null, 2) + "\n", "utf-8");
  }

  async rebuildIndex(): Promise<DesignReferenceEntry[]> {
    await this.ensureDirs();
    const entries: DesignReferenceEntry[] = [];
    const dirs = await fsp.readdir(this.itemsDir, { withFileTypes: true });
    for (const d of dirs) {
      if (!d.isDirectory()) continue;
      const itemDir = path.join(this.itemsDir, d.name);
      const metaPath = path.join(itemDir, "meta.json");
      try {
        if (!fs.existsSync(metaPath)) continue;
        const raw = await fsp.readFile(metaPath, "utf-8");
        const parsed = parseReferenceEntryResilient(JSON.parse(raw), itemDir);
        if (parsed) {
          entries.push(parsed.entry);
          if (parsed.normalized) {
            this.suppressWatcherFor(parsed.entry.id, 1000);
            await fsp
              .writeFile(metaPath, JSON.stringify(parsed.entry, null, 2) + "\n", "utf-8")
              .catch(() => {});
          }
        }
      } catch {
        // skip corrupted entry
      }
    }
    entries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    await this.writeIndex(entries);
    return entries;
  }

  private async pruneStaging(keepLatest = 15): Promise<void> {
    try {
      const dirs = await fsp.readdir(this.stagingDir, { withFileTypes: true });
      const withMtime = await Promise.all(
        dirs
          .filter((d) => d.isDirectory())
          .map(async (d) => {
            const full = path.join(this.stagingDir, d.name);
            const stat = await fsp.stat(full);
            return { full, mtimeMs: stat.mtimeMs };
          })
      );
      withMtime.sort((a, b) => b.mtimeMs - a.mtimeMs);
      for (const stale of withMtime.slice(keepLatest)) {
        await fsp.rm(stale.full, { recursive: true, force: true }).catch(() => {});
      }
    } catch {
      // non-fatal cleanup
    }
  }

  async extractFromUrl(input: ExtractUrlInput): Promise<UrlExtractionResult> {
    await this.ensureDirs();
    const result = await extractUrlSections(input, this.stagingDir);
    void this.pruneStaging(15);
    return result;
  }

  async getExtraction(extractionId: string): Promise<UrlExtractionResult | null> {
    const safeId = path.basename(extractionId);
    const metaPath = path.join(this.stagingDir, safeId, "extraction.json");
    if (!fs.existsSync(metaPath)) return null;
    try {
      const raw = await fsp.readFile(metaPath, "utf-8");
      const parsed = UrlExtractionResultSchema.safeParse(JSON.parse(raw));
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  }

  async saveFromExtraction(input: SaveReferenceInput): Promise<DesignReferenceEntry> {
    await this.ensureDirs();
    const extraction = await this.getExtraction(input.extractionId);
    if (!extraction) {
      throw new Error(
        `No se encontró la extracción "${input.extractionId}". Vuelve a analizar la URL primero.`
      );
    }

    const candidate = extraction.sections.find((s) => s.sectionId === input.sectionId);
    if (!candidate) {
      throw new Error(
        `No existe la sección "${input.sectionId}" dentro de la extracción "${input.extractionId}".`
      );
    }

    const hostSlug = slugify(extraction.hostname, 24);
    const id = `${hostSlug}--${input.category}--${crypto.randomBytes(3).toString("hex")}`;
    const itemDir = path.join(this.itemsDir, id);
    await fsp.mkdir(itemDir, { recursive: true });

    const desktopDst = path.join(itemDir, "desktop.jpg");
    await fsp.copyFile(candidate.desktopImagePath, desktopDst);

    let mobileDstPath: string | null = null;
    if (candidate.mobileImagePath && fs.existsSync(candidate.mobileImagePath)) {
      const mobileDst = path.join(itemDir, "mobile.jpg");
      await fsp.copyFile(candidate.mobileImagePath, mobileDst);
      mobileDstPath = normalizePosix(mobileDst);
    }

    let skeletonPath: string | null = null;
    const rawSkeleton = (input.skeletonHtml || candidate.skeletonHtml || candidate.cleanHtmlPreview || "").trim();
    if (rawSkeleton.length > 0) {
      const skelFile = path.join(itemDir, "skeleton.html");
      await fsp.writeFile(skelFile, rawSkeleton + "\n", "utf-8");
      skeletonPath = normalizePosix(skelFile);
    }

    const now = new Date().toISOString();
    const tone =
      input.tone ??
      candidate.sectionTone ??
      candidate.metrics.sectionTone ??
      extraction.paletteSummary.tone ??
      "light";
    const notesFile = path.join(itemDir, "notes.md");

    const entry: DesignReferenceEntry = {
      id,
      title: input.title.trim(),
      sourceUrl: extraction.url,
      sourceHostname: extraction.hostname,
      category: input.category,
      register: input.register,
      tone,
      density: input.density,
      curatedBy: input.curatedBy ?? "auto",
      sourceType: "url",
      industries: Array.from(
        new Set(input.industries.map((s) => s.trim().toLowerCase()).filter(Boolean))
      ),
      tags: Array.from(new Set(input.tags.map((s) => s.trim().toLowerCase()).filter(Boolean))),
      layoutAnatomy: input.layoutAnatomy.trim(),
      whyItWorks: input.whyItWorks.map((s) => s.trim()).filter(Boolean),
      avoidCopying: input.avoidCopying.map((s) => s.trim()).filter(Boolean),
      userNotes: input.userNotes.trim(),
      metrics: candidate.metrics,
      desktopImagePath: normalizePosix(desktopDst),
      mobileImagePath: mobileDstPath,
      notesFile: normalizePosix(notesFile),
      skeletonHtmlPath: skeletonPath,
      designTokensPath: null,
      sectionImagePaths: [],
      createdAt: now,
      updatedAt: now,
      usageCount: 0,
      lastUsedAt: null
    };

    this.suppressWatcherFor(id);
    await fsp.writeFile(notesFile, buildNotesMarkdown(entry), "utf-8");
    await fsp.writeFile(
      path.join(itemDir, "meta.json"),
      JSON.stringify(entry, null, 2) + "\n",
      "utf-8"
    );

    const existing = await this.readIndex();
    const next = [entry, ...existing.filter((e) => e.id !== entry.id)];
    await this.writeIndex(next);

    return entry;
  }

  /**
   * Saves an entire extracted webpage as a single `full-page` reference bundling:
   * - `desktop.jpg` (full-page overview)
   * - `sections/sec-XX.jpg` (crisp Retina section crops so long pages stay legible)
   * - `design-tokens.json` (global palette, Google Fonts, type scale, radii & ordered section map)
   * - `skeleton.html` (combined structural blueprint)
   */
  async saveFullPageFromExtraction(
    input: SaveFullPageReferenceInput
  ): Promise<DesignReferenceEntry> {
    await this.ensureDirs();
    const extraction = await this.getExtraction(input.extractionId);
    if (!extraction) {
      throw new Error(
        `No se encontró la extracción "${input.extractionId}". Vuelve a analizar la URL primero.`
      );
    }

    const hostSlug = slugify(extraction.hostname, 24);
    const id = `${hostSlug}--full-page--${crypto.randomBytes(3).toString("hex")}`;
    const itemDir = path.join(this.itemsDir, id);
    const sectionsDir = path.join(itemDir, "sections");
    await fsp.mkdir(sectionsDir, { recursive: true });

    const includedSections =
      input.sectionIds && input.sectionIds.length > 0
        ? extraction.sections.filter((s) => input.sectionIds!.includes(s.sectionId))
        : extraction.sections;

    // Copy full-page overview as desktop.jpg (fallback to first section)
    const desktopDst = path.join(itemDir, "desktop.jpg");
    const overviewSrc =
      extraction.fullPageImagePath && fs.existsSync(extraction.fullPageImagePath)
        ? extraction.fullPageImagePath
        : includedSections[0]?.desktopImagePath;
    if (!overviewSrc || !fs.existsSync(overviewSrc)) {
      throw new Error("La extracción no contiene capturas válidas para guardar la página completa.");
    }
    await fsp.copyFile(overviewSrc, desktopDst);

    // Copy crisp per-section Retina crops
    const sectionImagePaths: string[] = [];
    for (const sec of includedSections.slice(0, 14)) {
      if (!fs.existsSync(sec.desktopImagePath)) continue;
      const dstName = `${sec.sectionId}.jpg`;
      const dstPath = path.join(sectionsDir, dstName);
      await fsp.copyFile(sec.desktopImagePath, dstPath);
      sectionImagePaths.push(normalizePosix(dstPath));
    }

    // Build / persist design-tokens.json
    const baseTokens: PageDesignTokens = extraction.designTokens
      ? {
          ...extraction.designTokens,
          sectionCount: includedSections.length,
          sectionsOutline: includedSections.map((sec) => ({
            sectionId: sec.sectionId,
            index: sec.index,
            category: sec.suggestedCategory,
            title: sec.suggestedTitle,
            tone: sec.sectionTone,
            height: sec.bbox.height,
            layoutType: sec.metrics.layoutType,
            headingText: sec.headingText,
            imageFileName: `${sec.sectionId}.jpg`
          }))
        }
      : {
          googleFontsUrls: extraction.googleFontsUrls,
          fontFamilies: extraction.fontFamilies,
          typeScale: { display: "", h1: "", h2: "", h3: "", body: "", mono: "" },
          palette: {
            bg: extraction.paletteSummary.bg,
            surface: "",
            text: extraction.paletteSummary.text,
            muted: "",
            accent: "",
            border: ""
          },
          radii: { button: "0px", card: "0px" },
          maxWidth: "1440px",
          sectionCount: includedSections.length,
          sectionsOutline: includedSections.map((sec) => ({
            sectionId: sec.sectionId,
            index: sec.index,
            category: sec.suggestedCategory,
            title: sec.suggestedTitle,
            tone: sec.sectionTone,
            height: sec.bbox.height,
            layoutType: sec.metrics.layoutType,
            headingText: sec.headingText,
            imageFileName: `${sec.sectionId}.jpg`
          }))
        };

    const designTokensFile = path.join(itemDir, "design-tokens.json");
    await fsp.writeFile(designTokensFile, JSON.stringify(baseTokens, null, 2) + "\n", "utf-8");

    // Combined compact structural skeleton across all sections
    const skeletonParts = includedSections
      .map(
        (sec, idx) =>
          `<!-- ${String(idx + 1).padStart(2, "0")} [${sec.suggestedCategory}] ${sec.suggestedTitle} (${sec.bbox.width}x${sec.bbox.height}px, ${sec.sectionTone}) -->\n${(sec.skeletonHtml || sec.cleanHtmlPreview || "").slice(0, 900)}`
      )
      .join("\n\n")
      .slice(0, 9500);

    let skeletonPath: string | null = null;
    if (skeletonParts.trim()) {
      const skelFile = path.join(itemDir, "skeleton.html");
      await fsp.writeFile(skelFile, skeletonParts.trim() + "\n", "utf-8");
      skeletonPath = normalizePosix(skelFile);
    }

    const totalHeight = includedSections.reduce((acc, s) => acc + s.bbox.height, 0);
    const avgPadY =
      includedSections.length > 0
        ? Math.round(
            includedSections.reduce((acc, s) => acc + s.metrics.paddingY, 0) /
              includedSections.length
          )
        : 64;
    const heroSec =
      includedSections.find((s) => s.suggestedCategory === "hero") ?? includedSections[0];

    const outlineSummary = includedSections
      .map((s, idx) => `${String(idx + 1).padStart(2, "0")} ${s.suggestedCategory} (${s.suggestedTitle})`)
      .join(" → ");

    const defaultAnatomy =
      `Página completa de ${includedSections.length} bandas (${extraction.hostname}): ${outlineSummary}. ` +
      `Tipografía: ${extraction.fontFamilies.join(" + ") || "Sans"}; paleta base bg ${extraction.paletteSummary.bg || "auto"} / texto ${extraction.paletteSummary.text || "auto"}.`;

    const tone = input.tone ?? extraction.paletteSummary.tone ?? "light";
    const now = new Date().toISOString();
    const notesFile = path.join(itemDir, "notes.md");

    const entry: DesignReferenceEntry = {
      id,
      title: input.title.trim(),
      sourceUrl: extraction.url,
      sourceHostname: extraction.hostname,
      category: "full-page",
      register: input.register,
      tone,
      density: input.density,
      curatedBy: input.curatedBy ?? "auto",
      sourceType: "url",
      industries: Array.from(
        new Set(input.industries.map((s) => s.trim().toLowerCase()).filter(Boolean))
      ),
      tags: Array.from(
        new Set(
          ["full-page", tone, ...input.tags].map((s) => s.trim().toLowerCase()).filter(Boolean)
        )
      ),
      layoutAnatomy: (input.layoutAnatomy?.trim() || defaultAnatomy).slice(0, 1200),
      whyItWorks:
        input.whyItWorks && input.whyItWorks.length > 0
          ? input.whyItWorks.map((s) => s.trim()).filter(Boolean)
          : [
              input.userNotes.trim() ||
                `Sistema completo de ${includedSections.length} secciones coherentes en tono ${tone} capturado desde ${extraction.hostname}`,
              `Incluye design-tokens.json y ${sectionImagePaths.length} recortes Retina por sección para reconstrucción de alta fidelidad`
            ],
      avoidCopying:
        input.avoidCopying && input.avoidCopying.length > 0
          ? input.avoidCopying.map((s) => s.trim()).filter(Boolean)
          : [`No copiar marca, logos ni textos literales de ${extraction.hostname}`],
      userNotes: input.userNotes.trim(),
      metrics: {
        ...DEFAULT_REFERENCE_METRICS,
        width: 1440,
        height: totalHeight || 900,
        paddingY: avgPadY,
        maxWidth: baseTokens.maxWidth,
        layoutType: heroSec?.metrics.layoutType ?? "block",
        fontFamilies: extraction.fontFamilies,
        googleFontsUrls: extraction.googleFontsUrls,
        headingPx: heroSec?.metrics.headingPx ?? null,
        headingWeight: heroSec?.metrics.headingWeight ?? "",
        bodyPx: heroSec?.metrics.bodyPx ?? null,
        borderRadius: baseTokens.radii.button || "0px",
        backgroundColor: baseTokens.palette.bg || extraction.paletteSummary.bg,
        textColor: baseTokens.palette.text || extraction.paletteSummary.text,
        mutedTextColor: baseTokens.palette.muted,
        accentColor: baseTokens.palette.accent,
        borderColor: baseTokens.palette.border,
        sectionTone: tone,
        hasMedia: includedSections.some((s) => s.metrics.hasMedia),
        hasInteractive: includedSections.some((s) => s.metrics.hasInteractive)
      },
      desktopImagePath: normalizePosix(desktopDst),
      mobileImagePath: null,
      notesFile: normalizePosix(notesFile),
      skeletonHtmlPath: skeletonPath,
      designTokensPath: normalizePosix(designTokensFile),
      sectionImagePaths,
      createdAt: now,
      updatedAt: now,
      usageCount: 0,
      lastUsedAt: null
    };

    this.suppressWatcherFor(id);
    await fsp.writeFile(notesFile, buildNotesMarkdown(entry, baseTokens), "utf-8");
    await fsp.writeFile(
      path.join(itemDir, "meta.json"),
      JSON.stringify(entry, null, 2) + "\n",
      "utf-8"
    );

    const existing = await this.readIndex();
    const next = [entry, ...existing.filter((e) => e.id !== entry.id)];
    await this.writeIndex(next);

    return entry;
  }

  async updateReference(
    id: string,
    patch: UpdateReferenceInput
  ): Promise<DesignReferenceEntry | null> {
    const entries = await this.readIndex();
    const current = entries.find((e) => e.id === id);
    if (!current) return null;

    const now = new Date().toISOString();
    const updated: DesignReferenceEntry = {
      ...current,
      title: patch.title !== undefined ? patch.title.trim() : current.title,
      category: patch.category ?? current.category,
      register: patch.register ?? current.register,
      tone: patch.tone ?? current.tone,
      density: patch.density ?? current.density,
      curatedBy: patch.curatedBy ?? "user",
      industries:
        patch.industries !== undefined
          ? Array.from(new Set(patch.industries.map((s) => s.trim().toLowerCase()).filter(Boolean)))
          : current.industries,
      tags:
        patch.tags !== undefined
          ? Array.from(new Set(patch.tags.map((s) => s.trim().toLowerCase()).filter(Boolean)))
          : current.tags,
      layoutAnatomy:
        patch.layoutAnatomy !== undefined ? patch.layoutAnatomy.trim() : current.layoutAnatomy,
      whyItWorks:
        patch.whyItWorks !== undefined
          ? patch.whyItWorks.map((s) => s.trim()).filter(Boolean)
          : current.whyItWorks,
      avoidCopying:
        patch.avoidCopying !== undefined
          ? patch.avoidCopying.map((s) => s.trim()).filter(Boolean)
          : current.avoidCopying,
      userNotes: patch.userNotes !== undefined ? patch.userNotes.trim() : current.userNotes,
      updatedAt: now
    };

    const itemDir = path.join(this.itemsDir, path.basename(id));
    let tokens: PageDesignTokens | null = null;
    if (updated.designTokensPath && fs.existsSync(updated.designTokensPath)) {
      const tRaw = await fsp.readFile(updated.designTokensPath, "utf-8").catch(() => "");
      const tParsed = PageDesignTokensSchema.safeParse(tRaw ? JSON.parse(tRaw) : null);
      if (tParsed.success) tokens = tParsed.data;
    }

    this.suppressWatcherFor(id);
    await fsp.writeFile(updated.notesFile, buildNotesMarkdown(updated, tokens), "utf-8");
    await fsp.writeFile(
      path.join(itemDir, "meta.json"),
      JSON.stringify(updated, null, 2) + "\n",
      "utf-8"
    );

    const next = entries.map((e) => (e.id === id ? updated : e));
    await this.writeIndex(next);
    return updated;
  }

  async saveFromUpload(input: UploadReferenceInput): Promise<DesignReferenceEntry> {
    await this.ensureDirs();
    const match = input.imageDataUrl.match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,(.+)$/i);
    if (!match) {
      throw new Error("Formato de imagen inválido (usa PNG, JPG o WebP).");
    }
    const ext = match[1].toLowerCase() === "jpeg" ? "jpg" : match[1].toLowerCase();
    const buf = Buffer.from(match[2], "base64");
    if (buf.length === 0 || buf.length > 15 * 1024 * 1024) {
      throw new Error("La imagen está vacía o supera los 15 MB.");
    }

    const hostSlug = slugify(input.sourceHostname || input.title, 24);
    const id = `${hostSlug}--${input.category}--${crypto.randomBytes(3).toString("hex")}`;
    const itemDir = path.join(this.itemsDir, id);
    await fsp.mkdir(itemDir, { recursive: true });

    const desktopDst = path.join(itemDir, `desktop.${ext}`);
    await fsp.writeFile(desktopDst, buf);

    const now = new Date().toISOString();
    const notesFile = path.join(itemDir, "notes.md");

    const entry: DesignReferenceEntry = {
      id,
      title: input.title.trim(),
      sourceUrl: input.sourceUrl.trim(),
      sourceHostname: input.sourceHostname.trim() || "captura-local",
      category: input.category,
      register: input.register,
      tone: input.tone,
      density: input.density,
      curatedBy: input.curatedBy ?? "user",
      sourceType: "upload",
      industries: Array.from(
        new Set(input.industries.map((s) => s.trim().toLowerCase()).filter(Boolean))
      ),
      tags: Array.from(
        new Set([input.tone, ...input.tags].map((s) => s.trim().toLowerCase()).filter(Boolean))
      ),
      layoutAnatomy:
        input.layoutAnatomy.trim() ||
        `Referencia visual (${input.category}, tono ${input.tone}) subida desde captura local.`,
      whyItWorks:
        input.whyItWorks.length > 0
          ? input.whyItWorks.map((s) => s.trim()).filter(Boolean)
          : [
              input.userNotes.trim() ||
                "Captura guardada como referencia visual directa de composición, tipografía y color"
            ],
      avoidCopying:
        input.avoidCopying.length > 0
          ? input.avoidCopying.map((s) => s.trim()).filter(Boolean)
          : ["Adaptar marca, copy e imágenes al contexto del nuevo proyecto"],
      userNotes: input.userNotes.trim(),
      metrics: { ...DEFAULT_REFERENCE_METRICS, sectionTone: input.tone },
      desktopImagePath: normalizePosix(desktopDst),
      mobileImagePath: null,
      notesFile: normalizePosix(notesFile),
      skeletonHtmlPath: null,
      designTokensPath: null,
      sectionImagePaths: [],
      createdAt: now,
      updatedAt: now,
      usageCount: 0,
      lastUsedAt: null
    };

    this.suppressWatcherFor(id);
    await fsp.writeFile(notesFile, buildNotesMarkdown(entry), "utf-8");
    await fsp.writeFile(
      path.join(itemDir, "meta.json"),
      JSON.stringify(entry, null, 2) + "\n",
      "utf-8"
    );

    const existing = await this.readIndex();
    await this.writeIndex([entry, ...existing.filter((e) => e.id !== entry.id)]);
    return entry;
  }

  async saveFromPrototype(params: {
    proto: PrototypeMeta;
    previewUrl: string;
    html: string;
    title?: string;
    category?: ReferenceCategory;
    tone?: ReferenceTone;
  }): Promise<DesignReferenceEntry> {
    await this.ensureDirs();
    const category = params.category ?? (params.proto.interactive === false ? "full-page" : "hero");
    const slug = slugify(params.proto.id, 24);
    const id = `canvas-${slug}--${category}--${crypto.randomBytes(3).toString("hex")}`;
    const itemDir = path.join(this.itemsDir, id);
    await fsp.mkdir(itemDir, { recursive: true });

    const desktopDst = path.join(itemDir, "desktop.jpg");
    const shot = await captureLocalPreviewScreenshot({
      url: params.previewUrl,
      outPath: desktopDst,
      width: params.proto.width,
      height: params.proto.height,
      fullPage: params.proto.interactive === false
    });

    const skelFile = path.join(itemDir, "skeleton.html");
    await fsp.writeFile(skelFile, params.html.slice(0, 12000) + "\n", "utf-8");

    const now = new Date().toISOString();
    const notesFile = path.join(itemDir, "notes.md");
    const tone = params.tone ?? "dark";

    const entry: DesignReferenceEntry = {
      id,
      title: (params.title || params.proto.title).trim(),
      sourceUrl: "",
      sourceHostname: "riquex-canvas",
      category,
      register: "brand",
      tone,
      density: "balanced",
      curatedBy: "user",
      sourceType: "canvas-frame",
      industries: [],
      tags: ["canvas-frame", params.proto.viewport, tone],
      layoutAnatomy: `Frame del Canvas "${params.proto.title}" (${shot.width}×${shot.height}px) con código fuente HTML+Tailwind incluido en skeleton.html.`,
      whyItWorks: ["Diseño aprobado del propio Canvas guardado para reutilizar su estructura y estilo"],
      avoidCopying: ["Adaptar copy y contenido al nuevo proyecto"],
      userNotes: params.proto.description || "",
      metrics: {
        ...DEFAULT_REFERENCE_METRICS,
        width: shot.width,
        height: shot.height,
        sectionTone: tone
      },
      desktopImagePath: normalizePosix(desktopDst),
      mobileImagePath: null,
      notesFile: normalizePosix(notesFile),
      skeletonHtmlPath: normalizePosix(skelFile),
      designTokensPath: null,
      sectionImagePaths: [],
      createdAt: now,
      updatedAt: now,
      usageCount: 0,
      lastUsedAt: null
    };

    this.suppressWatcherFor(id);
    await fsp.writeFile(notesFile, buildNotesMarkdown(entry), "utf-8");
    await fsp.writeFile(
      path.join(itemDir, "meta.json"),
      JSON.stringify(entry, null, 2) + "\n",
      "utf-8"
    );

    const existing = await this.readIndex();
    await this.writeIndex([entry, ...existing.filter((e) => e.id !== entry.id)]);
    return entry;
  }

  async getDesignTokens(id: string): Promise<PageDesignTokens | null> {
    const entry = await this.getReference(id);
    if (!entry?.designTokensPath || !fs.existsSync(entry.designTokensPath)) return null;
    try {
      const raw = await fsp.readFile(entry.designTokensPath, "utf-8");
      const parsed = PageDesignTokensSchema.safeParse(JSON.parse(raw));
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  }

  async listReferences(): Promise<DesignReferenceEntry[]> {
    return this.readIndex();
  }

  async getReference(id: string): Promise<DesignReferenceEntry | null> {
    const entries = await this.readIndex();
    return entries.find((e) => e.id === id) ?? null;
  }

  async deleteReference(id: string): Promise<boolean> {
    const entries = await this.readIndex();
    const exists = entries.some((e) => e.id === id);
    if (!exists) return false;

    this.suppressWatcherFor(id, 1200);
    const itemDir = path.join(this.itemsDir, path.basename(id));
    await fsp.rm(itemDir, { recursive: true, force: true }).catch(() => {});
    await this.writeIndex(entries.filter((e) => e.id !== id));
    return true;
  }

  async markUsed(ids: string[]): Promise<string[]> {
    if (ids.length === 0) return [];
    const idSet = new Set(ids);
    const entries = await this.readIndex();
    const now = new Date().toISOString();
    const updatedIds: string[] = [];

    for (const entry of entries) {
      if (!idSet.has(entry.id)) continue;
      entry.usageCount = (entry.usageCount ?? 0) + 1;
      entry.lastUsedAt = now;
      entry.updatedAt = now;
      updatedIds.push(entry.id);
      this.suppressWatcherFor(entry.id);
      const metaPath = path.join(this.itemsDir, path.basename(entry.id), "meta.json");
      await fsp.writeFile(metaPath, JSON.stringify(entry, null, 2) + "\n", "utf-8").catch(() => {});
    }

    if (updatedIds.length > 0) {
      await this.writeIndex(entries);
    }
    return updatedIds;
  }

  private toMatch(
    entry: DesignReferenceEntry,
    score: number,
    reasons: string[]
  ): CuratedReferenceMatch {
    return {
      id: entry.id,
      title: entry.title,
      sourceHostname: entry.sourceHostname,
      sourceUrl: entry.sourceUrl,
      category: entry.category,
      register: entry.register,
      tone: entry.tone,
      density: entry.density,
      curatedBy: entry.curatedBy,
      industries: entry.industries,
      tags: entry.tags,
      layoutAnatomy: entry.layoutAnatomy,
      whyItWorks: entry.whyItWorks,
      avoidCopying: entry.avoidCopying,
      metrics: entry.metrics,
      desktopImagePath: entry.desktopImagePath,
      notesFile: entry.notesFile,
      skeletonHtmlPath: entry.skeletonHtmlPath,
      designTokensPath: entry.designTokensPath,
      sectionImagePaths: entry.sectionImagePaths,
      matchScore: score,
      matchReasons: reasons
    };
  }

  async searchReferences(input: SearchReferencesInput): Promise<CuratedReferenceMatch[]> {
    const entries = await this.readIndex();
    if (entries.length === 0) return [];

    const queryTokens = input.query
      ? normalizeSearchText(input.query)
          .split(/\s+/)
          .filter((t) => t.length >= 2)
      : [];
    const industryNeedle = input.industry ? normalizeSearchText(input.industry) : null;
    const tagNeedle = input.tag ? normalizeSearchText(input.tag) : null;

    const scored: CuratedReferenceMatch[] = [];

    for (const entry of entries) {
      if (input.category && entry.category !== input.category) continue;
      if (input.register && entry.register !== input.register) continue;
      if (input.tone && entry.tone !== input.tone) continue;
      if (
        industryNeedle &&
        !entry.industries.some((i) => normalizeSearchText(i).includes(industryNeedle))
      ) {
        continue;
      }
      if (tagNeedle && !entry.tags.some((t) => normalizeSearchText(t).includes(tagNeedle))) {
        continue;
      }

      let score = 10;
      const reasons: string[] = [];

      if (input.category) reasons.push(`categoría:${entry.category}`);
      if (input.register) reasons.push(`registro:${entry.register}`);
      if (input.tone) reasons.push(`tono:${entry.tone}`);

      if (queryTokens.length > 0) {
        const haystack = normalizeSearchText(
          [
            entry.title,
            entry.sourceHostname,
            entry.category,
            entry.layoutAnatomy,
            entry.industries.join(" "),
            entry.tags.join(" "),
            entry.whyItWorks.join(" "),
            entry.userNotes
          ].join(" ")
        );
        let hits = 0;
        for (const token of queryTokens) {
          if (haystack.includes(token)) {
            hits++;
            score += 8;
          }
        }
        if (hits === 0) continue;
        reasons.push(`${hits}/${queryTokens.length} términos coinciden`);
      }

      scored.push(this.toMatch(entry, score, reasons));
    }

    scored.sort((a, b) => b.matchScore - a.matchScore);
    return scored.slice(0, input.limit);
  }

  /**
   * Weighted, stopword-free prompt matching:
   * - Pinned references ALWAYS win and are never silently dropped (up to 3).
   * - Automatic matching requires genuine signal alignment (category/tone/register/tags)
   *   with a strict threshold (>= 18) and penalizes tone/register mismatches.
   */
  async matchForPrompt(params: {
    prompt: string;
    pinnedReferenceIds?: string[];
    onlyPinned?: boolean;
    limit?: number;
  }): Promise<CuratedReferenceMatch[]> {
    const entries = await this.readIndex();
    if (entries.length === 0) return [];

    const pinnedList = (params.pinnedReferenceIds ?? []).slice(0, 3);
    const pinnedSet = new Set(pinnedList);
    const effectiveLimit = Math.max(params.limit ?? 2, pinnedSet.size);
    if (params.onlyPinned && pinnedSet.size === 0) return [];

    const promptNorm = normalizeSearchText(params.prompt);
    const signals = inferPromptSignals(promptNorm);

    const scored: CuratedReferenceMatch[] = [];

    for (const entry of entries) {
      const isPinned = pinnedSet.has(entry.id);
      if (params.onlyPinned && !isPinned) continue;

      let score = 0;
      const reasons: string[] = [];

      if (isPinned) {
        score += 200;
        reasons.push("fijada por el usuario");
      } else {
        // Explicit category match
        if (signals.categories.includes(entry.category)) {
          score += 24;
          reasons.push(`categoría:${entry.category}`);
        }

        // Tone alignment / conflict penalty
        if (signals.tone) {
          if (entry.tone === signals.tone) {
            score += 18;
            reasons.push(`tono:${entry.tone}`);
          } else {
            score -= 22;
          }
        }

        // Register alignment / conflict penalty
        if (signals.register) {
          if (entry.register === signals.register) {
            score += 14;
            reasons.push(`registro:${entry.register}`);
          } else {
            score -= 16;
          }
        }

        // Weighted field token matching (stopwords excluded)
        const structuredBlob = normalizeSearchText(
          [...entry.tags, ...entry.industries, entry.sourceHostname].join(" ")
        );
        const titleBlob = normalizeSearchText(entry.title);
        const proseBlob = normalizeSearchText(
          [entry.layoutAnatomy, ...entry.whyItWorks, entry.userNotes].join(" ")
        );

        let structuredHits = 0;
        let titleHits = 0;
        let proseHits = 0;
        for (const token of signals.meaningfulTokens) {
          if (structuredBlob.includes(token)) structuredHits++;
          else if (titleBlob.includes(token)) titleHits++;
          else if (proseBlob.includes(token)) proseHits++;
        }

        if (structuredHits > 0) {
          score += Math.min(structuredHits * 12, 30);
          reasons.push(`tags/industria (${structuredHits})`);
        }
        if (titleHits > 0) {
          score += Math.min(titleHits * 8, 16);
          reasons.push(`título (${titleHits})`);
        }
        if (proseHits > 0) {
          score += Math.min(proseHits * 3, 12);
        }

        if (entry.usageCount > 0) {
          score -= Math.min(entry.usageCount * 2, 10);
        }
      }

      if (isPinned || score >= 18) {
        scored.push(this.toMatch(entry, score, reasons));
      }
    }

    scored.sort((a, b) => b.matchScore - a.matchScore);

    const selected: CuratedReferenceMatch[] = [];
    const seenCategories = new Set<ReferenceCategory>();
    for (const cand of scored) {
      if (selected.length >= effectiveLimit) break;
      const isPinned = pinnedSet.has(cand.id);
      if (!isPinned && seenCategories.has(cand.category) && scored.length > effectiveLimit) {
        continue;
      }
      selected.push(cand);
      seenCategories.add(cand.category);
    }

    return selected;
  }
}
