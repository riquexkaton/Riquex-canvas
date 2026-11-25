import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import {
  CuratedReferenceMatch,
  DesignReferenceEntry,
  DesignReferenceEntrySchema,
  ExtractUrlInput,
  ReferenceCategory,
  ReferencesConfig,
  ReferencesConfigSchema,
  SaveReferenceInput,
  SearchReferencesInput,
  UrlExtractionResult,
  UrlExtractionResultSchema
} from "@riquex/shared";
import { extractUrlSections } from "./urlExtractor.js";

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
            .map((e) => DesignReferenceEntrySchema.safeParse(e))
            .filter((r) => r.success)
            .map((r) => r.data);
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
      const metaPath = path.join(this.itemsDir, d.name, "meta.json");
      try {
        if (!fs.existsSync(metaPath)) continue;
        const raw = await fsp.readFile(metaPath, "utf-8");
        const parsed = DesignReferenceEntrySchema.safeParse(JSON.parse(raw));
        if (parsed.success) entries.push(parsed.data);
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
        `No se encontró la extracción "${input.extractionId}". Ejecuta primero canvas_extract_url_sections.`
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
    if (input.skeletonHtml && input.skeletonHtml.trim().length > 0) {
      const skelFile = path.join(itemDir, "skeleton.html");
      await fsp.writeFile(skelFile, input.skeletonHtml.trim() + "\n", "utf-8");
      skeletonPath = normalizePosix(skelFile);
    }

    const now = new Date().toISOString();
    const tone = input.tone ?? extraction.paletteSummary.tone ?? "light";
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
      createdAt: now,
      updatedAt: now,
      usageCount: 0,
      lastUsedAt: null
    };

    const notesMd = [
      `# ${entry.title}`,
      ``,
      `- **Fuente:** ${entry.sourceHostname} (${entry.sourceUrl})`,
      `- **Categoría:** \`${entry.category}\` · **Registro:** \`${entry.register}\` · **Tono:** \`${entry.tone}\` · **Densidad:** \`${entry.density}\``,
      entry.industries.length > 0 ? `- **Industrias:** ${entry.industries.join(", ")}` : null,
      entry.tags.length > 0 ? `- **Tags:** ${entry.tags.join(", ")}` : null,
      ``,
      `## Anatomía estructural`,
      entry.layoutAnatomy,
      ``,
      `## Por qué funciona (Dirección de Arte)`,
      ...entry.whyItWorks.map((w) => `- ${w}`),
      ...(entry.avoidCopying.length > 0
        ? [``, `## Qué NO copiar literalmente`, ...entry.avoidCopying.map((a) => `- ${a}`)]
        : []),
      ...(entry.userNotes ? [``, `## Notas del curador`, entry.userNotes] : []),
      ``,
      `## Métricas computadas del DOM`,
      `- Dimensiones: ${entry.metrics.width}×${entry.metrics.height}px (paddingY: ${entry.metrics.paddingY}px, maxWidth: ${entry.metrics.maxWidth})`,
      `- Layout: \`${entry.metrics.layoutType}\`${entry.metrics.gridColumns ? ` · cols: \`${entry.metrics.gridColumns}\`` : ""}${entry.metrics.gap ? ` · gap: \`${entry.metrics.gap}\`` : ""}`,
      `- Tipografía: ${entry.metrics.fontFamilies.join(", ") || "N/A"} (H: ${entry.metrics.headingPx ?? "?"}px / Body: ${entry.metrics.bodyPx ?? "?"}px)`,
      `- Colores: bg \`${entry.metrics.backgroundColor || "n/a"}\` · ink \`${entry.metrics.textColor || "n/a"}\` · accent \`${entry.metrics.accentColor || "n/a"}\` · radius \`${entry.metrics.borderRadius}\``
    ]
      .filter((line): line is string => line !== null)
      .join("\n");

    await fsp.writeFile(notesFile, notesMd + "\n", "utf-8");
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

    const itemDir = path.join(this.itemsDir, path.basename(id));
    await fsp.rm(itemDir, { recursive: true, force: true }).catch(() => {});
    await this.writeIndex(entries.filter((e) => e.id !== id));
    return true;
  }

  async markUsed(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    const entries = await this.readIndex();
    const now = new Date().toISOString();
    let changed = false;

    for (const entry of entries) {
      if (!idSet.has(entry.id)) continue;
      entry.usageCount = (entry.usageCount ?? 0) + 1;
      entry.lastUsedAt = now;
      entry.updatedAt = now;
      changed = true;
      const metaPath = path.join(this.itemsDir, path.basename(entry.id), "meta.json");
      await fsp.writeFile(metaPath, JSON.stringify(entry, null, 2) + "\n", "utf-8").catch(() => {});
    }

    if (changed) {
      await this.writeIndex(entries);
    }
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

      scored.push({
        id: entry.id,
        title: entry.title,
        sourceHostname: entry.sourceHostname,
        sourceUrl: entry.sourceUrl,
        category: entry.category,
        register: entry.register,
        tone: entry.tone,
        density: entry.density,
        industries: entry.industries,
        tags: entry.tags,
        layoutAnatomy: entry.layoutAnatomy,
        whyItWorks: entry.whyItWorks,
        avoidCopying: entry.avoidCopying,
        desktopImagePath: entry.desktopImagePath,
        notesFile: entry.notesFile,
        skeletonHtmlPath: entry.skeletonHtmlPath,
        matchScore: score,
        matchReasons: reasons
      });
    }

    scored.sort((a, b) => b.matchScore - a.matchScore);
    return scored.slice(0, input.limit);
  }

  /**
   * Matches curated references for a user prompt (pinned refs always win, plus optional
   * automatic affinity matching with anti-repetition rotation across categories).
   */
  async matchForPrompt(params: {
    prompt: string;
    pinnedReferenceIds?: string[];
    onlyPinned?: boolean;
    limit?: number;
  }): Promise<CuratedReferenceMatch[]> {
    const entries = await this.readIndex();
    if (entries.length === 0) return [];

    const limit = params.limit ?? 2;
    const pinnedSet = new Set(params.pinnedReferenceIds ?? []);
    if (params.onlyPinned && pinnedSet.size === 0) return [];

    const promptNorm = normalizeSearchText(params.prompt);
    const promptWords = promptNorm.split(/[^a-z0-9]+/).filter((w) => w.length >= 3);

    const scored: CuratedReferenceMatch[] = [];

    for (const entry of entries) {
      const isPinned = pinnedSet.has(entry.id);
      if (params.onlyPinned && !isPinned) continue;

      let score = 0;
      const reasons: string[] = [];

      if (isPinned) {
        score += 100;
        reasons.push("fijada por el usuario");
      }

      const entryBlob = normalizeSearchText(
        [
          entry.title,
          entry.sourceHostname,
          entry.category,
          entry.register,
          entry.tone,
          entry.industries.join(" "),
          entry.tags.join(" "),
          entry.layoutAnatomy,
          entry.whyItWorks.join(" "),
          entry.userNotes
        ].join(" ")
      );

      let promptHits = 0;
      for (const w of promptWords) {
        if (entryBlob.includes(w)) promptHits++;
      }
      if (promptHits > 0) {
        score += Math.min(promptHits * 6, 28);
        reasons.push(`afinidad con brief (${promptHits})`);
      }

      if (!isPinned && entry.usageCount > 0) {
        score -= Math.min(entry.usageCount * 2, 10);
      }

      if (isPinned || score >= 6) {
        scored.push({
          id: entry.id,
          title: entry.title,
          sourceHostname: entry.sourceHostname,
          sourceUrl: entry.sourceUrl,
          category: entry.category,
          register: entry.register,
          tone: entry.tone,
          density: entry.density,
          industries: entry.industries,
          tags: entry.tags,
          layoutAnatomy: entry.layoutAnatomy,
          whyItWorks: entry.whyItWorks,
          avoidCopying: entry.avoidCopying,
          desktopImagePath: entry.desktopImagePath,
          notesFile: entry.notesFile,
          skeletonHtmlPath: entry.skeletonHtmlPath,
          matchScore: score,
          matchReasons: reasons
        });
      }
    }

    scored.sort((a, b) => b.matchScore - a.matchScore);

    const selected: CuratedReferenceMatch[] = [];
    const seenCategories = new Set<ReferenceCategory>();
    for (const cand of scored) {
      if (selected.length >= limit) break;
      if (!pinnedSet.has(cand.id) && seenCategories.has(cand.category) && scored.length > limit) {
        continue;
      }
      selected.push(cand);
      seenCategories.add(cand.category);
    }

    return selected;
  }
}
