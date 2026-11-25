import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import {
  DesignSystemDescriptor,
  DesignSystemDescriptorSchema,
  DesignSystemMode,
  DesignSystemOrigin,
  DesignSystemPreview,
  DesignSystemPreviewSchema,
  DesignSystemRef,
  DesignSystemsConfig,
  DesignSystemsConfigSchema,
  DesignSystemsResponse,
  DesignSystemValidationCheck,
  DesignSystemValidationReport,
  SampledImagePalette,
  SampledImagePaletteSchema
} from "@riquex/shared";
import { CanvasStore } from "./store.js";

const REQUIRED_DS_TOKENS = [
  "--ds-bg",
  "--ds-surface",
  "--ds-surface-high",
  "--ds-ink",
  "--ds-ink-2",
  "--ds-accent",
  "--ds-on-accent",
  "--ds-border",
  "--ds-radius",
  "--ds-font-display",
  "--ds-font-sans",
  "--ds-font-mono"
] as const;

function oklchToRgb(l: number, c: number, hDeg: number): { r: number; g: number; b: number } {
  const hRad = (hDeg * Math.PI) / 180;
  const a = c * Math.cos(hRad);
  const b = c * Math.sin(hRad);

  const l_ = l + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = l - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = l - 0.0894841775 * a - 1.291485548 * b;

  const l3 = l_ * l_ * l_;
  const m3 = m_ * m_ * m_;
  const s3 = s_ * s_ * s_;

  const linR = +4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3;
  const linG = -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3;
  const linB = -0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3;

  const toSrgb = (v: number) => {
    const clamped = Math.max(0, Math.min(1, v));
    return clamped <= 0.0031308
      ? 12.92 * clamped
      : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
  };

  return {
    r: Math.round(toSrgb(linR) * 255),
    g: Math.round(toSrgb(linG) * 255),
    b: Math.round(toSrgb(linB) * 255)
  };
}

function parseHexColor(raw: string): { r: number; g: number; b: number } | null {
  const clean = raw.trim();
  const hexMatch = clean.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hexMatch) {
    let h = hexMatch[1];
    if (h.length === 3) {
      h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    }
    return {
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16)
    };
  }
  const rgbMatch = clean.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
  if (rgbMatch) {
    return {
      r: Number(rgbMatch[1]),
      g: Number(rgbMatch[2]),
      b: Number(rgbMatch[3])
    };
  }
  const oklchMatch = clean.match(/^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)/i);
  if (oklchMatch) {
    const rawL = Number(oklchMatch[1]);
    const l = oklchMatch[2] === "%" ? rawL / 100 : rawL;
    const c = Number(oklchMatch[3]);
    const h = Number(oklchMatch[4]);
    return oklchToRgb(l, c, h);
  }
  return null;
}

function relativeLuminance(rgb: { r: number; g: number; b: number }): number {
  const lin = (c: number) => {
    const s = Math.max(0, Math.min(255, c)) / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(rgb.r) + 0.7152 * lin(rgb.g) + 0.0722 * lin(rgb.b);
}

function contrastRatioHex(a: string, b: string): number | null {
  const ca = parseHexColor(a);
  const cb = parseHexColor(b);
  if (!ca || !cb) return null;
  const la = relativeLuminance(ca);
  const lb = relativeLuminance(cb);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function extractCssVars(tokensCss: string): Record<string, string> {
  const map: Record<string, string> = {};
  const regex = /(--ds-[a-z0-9-]+)\s*:\s*([^;]+);/gi;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(tokensCss)) !== null) {
    map[m[1].toLowerCase()] = m[2].trim();
  }
  return map;
}

function cleanPrimaryFont(stack: string | undefined): string | undefined {
  if (!stack) return undefined;
  const first = stack.split(",")[0]?.trim().replace(/^["']|["']$/g, "");
  return first || undefined;
}

function derivePreviewFromTokensCss(tokensCss: string): Partial<DesignSystemPreview> {
  const vars = extractCssVars(tokensCss);
  const derived: Partial<DesignSystemPreview> = {};
  if (vars["--ds-bg"]) derived.bg = vars["--ds-bg"];
  if (vars["--ds-surface"]) derived.surface = vars["--ds-surface"];
  if (vars["--ds-ink"]) derived.ink = vars["--ds-ink"];
  if (vars["--ds-accent"]) derived.accent = vars["--ds-accent"];
  if (vars["--ds-accent-2"]) derived.accent2 = vars["--ds-accent-2"];
  const fontDisplay = cleanPrimaryFont(vars["--ds-font-display"]);
  if (fontDisplay) derived.fontDisplay = fontDisplay;
  const fontSans = cleanPrimaryFont(vars["--ds-font-sans"]);
  if (fontSans) derived.fontSans = fontSans;
  const fontMono = cleanPrimaryFont(vars["--ds-font-mono"]);
  if (fontMono) derived.fontMono = fontMono;
  if (vars["--ds-radius"]) derived.radius = vars["--ds-radius"];
  return derived;
}

function normalizePosix(p: string): string {
  return p.replace(/\\/g, "/");
}

function slugify(input: string): string {
  const base = input
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 42);
  return base || `ds-${crypto.randomBytes(3).toString("hex")}`;
}

const DEFAULT_TOKENS_CSS = (name: string, mode: DesignSystemMode) => `/* Design System: ${name} */
:root {
  color-scheme: ${mode === "light" ? "light" : "dark"};
  --ds-bg: ${mode === "light" ? "#faf9f6" : "#0d0c0e"};
  --ds-surface: ${mode === "light" ? "#f1efe9" : "#161418"};
  --ds-surface-high: ${mode === "light" ? "#e5e2da" : "#201d23"};
  --ds-ink: ${mode === "light" ? "#161514" : "#f4f0eb"};
  --ds-ink-2: ${mode === "light" ? "#5a5650" : "#a8a099"};
  --ds-accent: #e8502c;
  --ds-on-accent: #0d0c0e;
  --ds-border: ${mode === "light" ? "rgba(22, 21, 20, 0.12)" : "rgba(244, 240, 235, 0.12)"};
  --ds-radius: 14px;
  --ds-font-display: Georgia, serif;
  --ds-font-sans: system-ui, -apple-system, sans-serif;
  --ds-font-mono: ui-monospace, SFMono-Regular, monospace;
}
`;

export class DesignSystemRegistry {
  private store: CanvasStore;
  readonly configFile: string;
  readonly systemsDir: string;

  constructor(store: CanvasStore) {
    this.store = store;
    this.configFile = path.join(store.canvasDir, "design-systems-config.json");
    this.systemsDir = store.designSystemsDir;
  }

  private safeSystemDir(id: string): string | null {
    const clean = id.replace(/[^a-z0-9-]/gi, "");
    if (!clean || clean !== id) return null;
    const full = path.resolve(this.systemsDir, clean);
    if (!full.startsWith(path.resolve(this.systemsDir))) return null;
    return full;
  }

  async readConfig(): Promise<DesignSystemsConfig> {
    try {
      const raw = await fsp.readFile(this.configFile, "utf-8");
      const parsed = DesignSystemsConfigSchema.safeParse(JSON.parse(raw));
      if (parsed.success) return parsed.data;
    } catch {
      // default
    }
    return { activeSystemId: null };
  }

  async updateConfig(patch: Partial<DesignSystemsConfig>): Promise<DesignSystemsConfig> {
    const current = await this.readConfig();
    const next: DesignSystemsConfig = {
      activeSystemId:
        patch.activeSystemId !== undefined ? patch.activeSystemId : current.activeSystemId
    };
    await fsp.mkdir(this.store.canvasDir, { recursive: true });
    await fsp.writeFile(this.configFile, JSON.stringify(next, null, 2) + "\n", "utf-8");
    return next;
  }

  async getSystem(id: string): Promise<DesignSystemDescriptor | null> {
    const dir = this.safeSystemDir(id);
    if (!dir) return null;
    const metaPath = path.join(dir, "system.json");
    const tokensFile = normalizePosix(path.join(dir, "tokens.css"));
    const docFile = normalizePosix(path.join(dir, "DESIGN.md"));
    const tokensUrl = `/design-system/systems/${id}/tokens.css`;

    if (!fs.existsSync(metaPath) && !fs.existsSync(path.join(dir, "tokens.css"))) {
      return null;
    }

    try {
      const raw = await fsp.readFile(metaPath, "utf-8");
      const json = JSON.parse(raw);
      const previewParsed = DesignSystemPreviewSchema.safeParse(json.preview ?? {});
      const preview: DesignSystemPreview = previewParsed.success
        ? previewParsed.data
        : DesignSystemPreviewSchema.parse({});

      const rawOrigin = json.origin;
      const origin: DesignSystemOrigin =
        rawOrigin === "frame" || rawOrigin === "images" || rawOrigin === "url"
          ? rawOrigin
          : "prompt";
      const sampledParsed = json.sampledPalette
        ? SampledImagePaletteSchema.safeParse(json.sampledPalette)
        : null;
      const referenceImages = Array.isArray(json.referenceImages)
        ? json.referenceImages.filter((x: unknown): x is string => typeof x === "string")
        : [];

      const now = new Date().toISOString();
      const merged = {
        id,
        name: typeof json.name === "string" && json.name.trim() ? json.name.trim() : id,
        description: typeof json.description === "string" ? json.description : "",
        mode: json.mode === "light" || json.mode === "auto" ? json.mode : "dark",
        status: json.status === "generating" ? "generating" : "ready",
        origin,
        sourceUrl: typeof json.sourceUrl === "string" ? json.sourceUrl : null,
        sourcePrototypeId:
          typeof json.sourcePrototypeId === "string" ? json.sourcePrototypeId : null,
        specimenPrototypeId:
          typeof json.specimenPrototypeId === "string" ? json.specimenPrototypeId : null,
        referenceImages,
        sampledPalette: sampledParsed?.success ? sampledParsed.data : null,
        tokensFile,
        docFile,
        tokensUrl,
        accentPreview: preview.accent,
        preview,
        createdAt: typeof json.createdAt === "string" ? json.createdAt : now,
        updatedAt: typeof json.updatedAt === "string" ? json.updatedAt : now
      };
      return DesignSystemDescriptorSchema.parse(merged);
    } catch {
      const now = new Date().toISOString();
      return DesignSystemDescriptorSchema.parse({
        id,
        name: id,
        description: "",
        mode: "dark",
        status: "ready",
        origin: "prompt",
        sourceUrl: null,
        tokensFile,
        docFile,
        tokensUrl,
        accentPreview: "#e8502c",
        preview: DesignSystemPreviewSchema.parse({}),
        createdAt: now,
        updatedAt: now
      });
    }
  }

  async listSystems(): Promise<DesignSystemsResponse> {
    await fsp.mkdir(this.systemsDir, { recursive: true });
    const config = await this.readConfig();
    const entries = await fsp.readdir(this.systemsDir, { withFileTypes: true });
    const systems: DesignSystemDescriptor[] = [];

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const sys = await this.getSystem(entry.name);
      if (sys) {
        if (sys.status === "ready") {
          sys.validation = await this.validateSystem(sys.id);
        }
        systems.push(sys);
      }
    }

    systems.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const validActive =
      config.activeSystemId && systems.some((s) => s.id === config.activeSystemId)
        ? config.activeSystemId
        : null;

    return {
      systems,
      activeSystemId: validActive
    };
  }

  async resolveSystemRef(systemId: string | null | undefined): Promise<DesignSystemRef | null> {
    if (!systemId) return null;
    const clean = systemId.trim().toLowerCase();
    if (!clean || clean === "none") return null;
    const sys = await this.getSystem(clean);
    if (!sys) return null;
    return {
      id: sys.id,
      name: sys.name,
      tokensFile: sys.tokensFile,
      docFile: sys.docFile,
      tokensUrl: sys.tokensUrl,
      accentPreview: sys.preview.accent
    };
  }

  async createSystemStub(input: {
    name: string;
    description?: string;
    mode: DesignSystemMode;
    origin: DesignSystemOrigin;
    sourceUrl?: string | null;
    sourcePrototypeId?: string | null;
    specimenPrototypeId?: string | null;
    images?: Array<{ name: string; label?: string; dataUrl: string }>;
    sampledPalette?: SampledImagePalette | null;
    status?: "ready" | "generating";
    setAsActive?: boolean;
  }): Promise<{
    system: DesignSystemDescriptor;
    savedReferences: Array<{ name: string; label?: string; filePath: string }>;
  }> {
    await fsp.mkdir(this.systemsDir, { recursive: true });
    let id = slugify(input.name);
    let suffix = 2;
    while (fs.existsSync(path.join(this.systemsDir, id))) {
      id = `${slugify(input.name)}-${suffix++}`;
    }

    const dir = path.join(this.systemsDir, id);
    await fsp.mkdir(dir, { recursive: true });

    const savedReferences: Array<{ name: string; label?: string; filePath: string }> = [];
    if (input.images && input.images.length > 0) {
      const refsDir = path.join(dir, "references");
      await fsp.mkdir(refsDir, { recursive: true });
      for (let i = 0; i < input.images.length && i < 6; i++) {
        const img = input.images[i];
        const match = img.dataUrl.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/);
        if (!match) continue;
        const rawExt = match[1].toLowerCase();
        const ext =
          rawExt === "jpeg" || rawExt === "jpg"
            ? "jpg"
            : rawExt === "webp"
              ? "webp"
              : rawExt === "gif"
                ? "gif"
                : "png";
        const fileName = `ref-${i + 1}.${ext}`;
        const absFile = path.join(refsDir, fileName);
        await fsp.writeFile(absFile, Buffer.from(match[2], "base64"));
        savedReferences.push({
          name: img.name || fileName,
          label: img.label?.trim() || undefined,
          filePath: normalizePosix(absFile)
        });
      }
    }

    const now = new Date().toISOString();
    const effectiveMode: DesignSystemMode =
      input.sampledPalette?.detectedMode && input.origin === "images"
        ? input.sampledPalette.detectedMode
        : input.mode;
    const isLight = effectiveMode === "light";
    const sp = input.sampledPalette;
    const preview: DesignSystemPreview = {
      bg: sp?.bg || (isLight ? "#faf9f6" : "#0d0c0e"),
      surface: sp?.surface || (isLight ? "#f1efe9" : "#161418"),
      ink: sp?.ink || (isLight ? "#161514" : "#f4f0eb"),
      accent: sp?.accent || "#e8502c",
      accent2: sp?.accent2,
      fontDisplay: "Georgia",
      fontSans: "System UI",
      fontMono: "Monospace",
      radius: "14px"
    };

    const meta = {
      id,
      name: input.name.trim(),
      description: input.description?.trim() || "",
      mode: effectiveMode,
      status: input.status ?? "generating",
      origin: input.origin,
      sourceUrl: input.sourceUrl ?? null,
      sourcePrototypeId: input.sourcePrototypeId ?? null,
      specimenPrototypeId: input.specimenPrototypeId ?? null,
      referenceImages: savedReferences.map((r) => r.filePath),
      sampledPalette: sp ?? null,
      preview,
      createdAt: now,
      updatedAt: now
    };

    await fsp.writeFile(path.join(dir, "system.json"), JSON.stringify(meta, null, 2) + "\n", "utf-8");
    await fsp.writeFile(
      path.join(dir, "tokens.css"),
      DEFAULT_TOKENS_CSS(meta.name, meta.mode),
      "utf-8"
    );
    await fsp.writeFile(
      path.join(dir, "DESIGN.md"),
      `# ${meta.name}\n\n${meta.description || "Design System generado desde Riquex Canvas Design."}\n`,
      "utf-8"
    );

    if (input.setAsActive) {
      await this.updateConfig({ activeSystemId: id });
    }

    const created = await this.getSystem(id);
    if (!created) throw new Error("No se pudo crear el Design System.");
    return { system: created, savedReferences };
  }

  /**
   * Runs `npx --yes designlang <url> --out <dir>` to deterministically extract
   * real CSS variables, W3C tokens, and design-language.md from a live website.
   * Fails gracefully (never throws) so the agent can fall back cleanly if blocked.
   */
  async extractWithDesignlang(
    systemId: string,
    sourceUrl: string,
    mode: DesignSystemMode
  ): Promise<{
    ok: boolean;
    outputDir: string;
    designLanguageFile?: string;
    variablesCssFile?: string;
    tokensJsonFile?: string;
    note?: string;
  }> {
    const outDir = path.join(this.systemsDir, systemId, "designlang");
    await fsp.mkdir(outDir, { recursive: true });
    const relOutDir = path.relative(this.store.workspaceDir, outDir) || outDir;
    const safeOutArg = /\s/.test(relOutDir) ? `"${relOutDir}"` : relOutDir;
    const args = ["--yes", "designlang", sourceUrl, "--out", safeOutArg];
    if (mode === "dark") args.push("--dark");

    const runResult = await new Promise<{ code: number; stderr: string }>((resolve) => {
      let settled = false;
      const done = (code: number, stderr: string) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({ code, stderr });
      };
      const child = spawn("npx", args, {
        cwd: this.store.workspaceDir,
        shell: process.platform === "win32",
        windowsHide: true
      });
      let stderr = "";
      child.stderr?.on("data", (d) => {
        stderr += String(d);
      });
      child.on("error", (err) => done(1, err.message));
      child.on("close", (code) => done(code ?? 1, stderr.trim()));
      const timer = setTimeout(() => {
        try {
          child.kill();
        } catch {
          // ignore
        }
        done(1, "designlang timeout (45s)");
      }, 45000);
    });

    try {
      const files = await fsp.readdir(outDir);
      const findBySuffix = (suffix: string) => {
        const hit = files.find((f) => f.toLowerCase().endsWith(suffix));
        return hit ? normalizePosix(path.join(outDir, hit)) : undefined;
      };
      const designLanguageFile = findBySuffix("-design-language.md");
      const variablesCssFile = findBySuffix("-variables.css");
      const tokensJsonFile = findBySuffix("-design-tokens.json");
      if (designLanguageFile || variablesCssFile || tokensJsonFile) {
        return {
          ok: true,
          outputDir: normalizePosix(outDir),
          designLanguageFile,
          variablesCssFile,
          tokensJsonFile
        };
      }
      return {
        ok: false,
        outputDir: normalizePosix(outDir),
        note: runResult.stderr || "designlang no produjo archivos de salida"
      };
    } catch (err) {
      return {
        ok: false,
        outputDir: normalizePosix(outDir),
        note: err instanceof Error ? err.message : String(err)
      };
    }
  }

  async validateSystem(id: string): Promise<DesignSystemValidationReport | null> {
    const files = await this.readSystemFiles(id);
    if (!files) return null;
    const vars = extractCssVars(files.tokensCss);
    const missingTokens = REQUIRED_DS_TOKENS.filter((t) => !vars[t]);
    const checks: DesignSystemValidationCheck[] = [];

    checks.push({
      id: "required-tokens",
      label: "Tokens obligatorios",
      ok: missingTokens.length === 0,
      severity: "blocking",
      detail:
        missingTokens.length === 0
          ? `Todos los ${REQUIRED_DS_TOKENS.length} tokens base presentes`
          : `Faltan: ${missingTokens.join(", ")}`
    });

    const bg = vars["--ds-bg"] || files.system.preview.bg;
    const surface = vars["--ds-surface"] || files.system.preview.surface;
    const ink = vars["--ds-ink"] || files.system.preview.ink;
    const accent = vars["--ds-accent"] || files.system.preview.accent;
    const onAccent = vars["--ds-on-accent"] || "";

    const inkBgRatio = contrastRatioHex(ink, bg);
    if (inkBgRatio !== null) {
      checks.push({
        id: "contrast-ink-bg",
        label: "Contraste texto / fondo",
        ok: inkBgRatio >= 4.5,
        severity: "blocking",
        detail: `${inkBgRatio.toFixed(2)}:1 (${inkBgRatio >= 4.5 ? "WCAG AA OK" : "Requiere >= 4.5:1"})`
      });
    }

    const inkSurfaceRatio = contrastRatioHex(ink, surface);
    if (inkSurfaceRatio !== null) {
      checks.push({
        id: "contrast-ink-surface",
        label: "Contraste texto / superficie",
        ok: inkSurfaceRatio >= 4.5,
        severity: "blocking",
        detail: `${inkSurfaceRatio.toFixed(2)}:1 (${inkSurfaceRatio >= 4.5 ? "WCAG AA OK" : "Requiere >= 4.5:1"})`
      });
    }

    if (onAccent) {
      const accentRatio = contrastRatioHex(onAccent, accent);
      if (accentRatio !== null) {
        checks.push({
          id: "contrast-on-accent",
          label: "Contraste botón primario",
          ok: accentRatio >= 4.5,
          severity: "blocking",
          detail: `${accentRatio.toFixed(2)}:1 (${accentRatio >= 4.5 ? "WCAG AA OK" : "Requiere >= 4.5:1"})`
        });
      }
    }

    const declaredFonts = `${vars["--ds-font-display"] ?? ""} ${vars["--ds-font-sans"] ?? ""}`;
    const usesOnlySystemFonts =
      /^(system-ui|-apple-system|georgia|serif|sans-serif|monospace|ui-monospace|segoe ui|arial|helvetica|times|,\s*|\s)+$/i.test(
        declaredFonts.replace(/["']/g, "").trim()
      );
    const hasFontImport = /@import\s+url\(|@font-face\s*\{/i.test(files.tokensCss);
    checks.push({
      id: "webfonts",
      label: "Fuentes / @import en tokens.css",
      ok: usesOnlySystemFonts || hasFontImport,
      severity: "warning",
      detail: hasFontImport
        ? "@import / @font-face declarado en tokens.css"
        : usesOnlySystemFonts
          ? "Usa fuentes de sistema"
          : "Se declaran fuentes custom sin @import url(...) en tokens.css"
    });

    const docTrimmed = files.designMd.trim();
    const docDims: Array<{ label: string; re: RegExp }> = [
      { label: "Atmósfera/Tema", re: /\b(atm[oó]sfera|atmosphere|theme|tema|est[eé]tica|mood|filosof)\b/i },
      { label: "Paleta y Roles", re: /\b(paleta|palette|color|colores|roles)\b/i },
      { label: "Tipografía", re: /\b(tipograf|typography|fuente|font)\b/i },
      { label: "Componentes", re: /\b(component|bot[oó]n|button|card|tarjeta|input)\b/i },
      { label: "Layout/Espaciado", re: /\b(layout|espaciado|spacing|grid|margen|margin|densidad|density|do'?s|principios)\b/i }
    ];
    const missingDocDims = docDims.filter((d) => !d.re.test(docTrimmed)).map((d) => d.label);
    const docHasExactCodes = /(#[0-9a-f]{3,6}|oklch\()/i.test(docTrimmed);
    const docOk = docTrimmed.length >= 300 && missingDocDims.length === 0 && docHasExactCodes;
    checks.push({
      id: "design-doc",
      label: "Contrato semántico DESIGN.md",
      ok: docOk,
      severity: "blocking",
      detail: docOk
        ? `${docTrimmed.length} chars · 5 pilares semánticos + códigos exactos`
        : docTrimmed.length < 300
          ? `DESIGN.md demasiado breve (${docTrimmed.length} chars; requiere >= 300)`
          : !docHasExactCodes
            ? "DESIGN.md debe incluir códigos de color exactos (#hex / oklch) junto a sus nombres descriptivos"
            : `Faltan pilares semánticos en DESIGN.md: ${missingDocDims.join(", ")}`
    });

    const metaOk =
      files.system.status === "ready" && files.system.description.trim().length >= 12;
    checks.push({
      id: "system-meta",
      label: "Metadatos system.json",
      ok: metaOk,
      severity: "blocking",
      detail: metaOk
        ? "status: ready · descripción definida"
        : files.system.status !== "ready"
          ? `status sigue en "${files.system.status}" (debe ser "ready")`
          : "Falta description concisa (>= 12 chars) en system.json"
    });

    if (files.system.specimenPrototypeId) {
      const specHtmlPath = this.store.prototypeHtmlPath(files.system.specimenPrototypeId);
      const specHtml = await fsp.readFile(specHtmlPath, "utf-8").catch(() => "");
      const specReady =
        specHtml.length > 400 &&
        !specHtml.includes('data-rq-loader="true"') &&
        specHtml.includes(files.system.tokensUrl);
      checks.push({
        id: "specimen-styleguide",
        label: "Style Guide vivo en canvas",
        ok: specReady,
        severity: "blocking",
        detail: specReady
          ? `Style Guide "${files.system.specimenPrototypeId}" enlazado a tokens.css`
          : specHtml.includes('data-rq-loader="true"')
            ? "El frame Style Guide sigue en estado loader"
            : `El Style Guide debe enlazar ${files.system.tokensUrl}`
      });
    }

    const blockingReasons = checks
      .filter((c) => !c.ok && c.severity === "blocking")
      .map((c) => `${c.label}: ${c.detail}`);
    const warningCount = checks.filter((c) => !c.ok && c.severity === "warning").length;
    const score = Math.max(
      0,
      Math.round(100 - missingTokens.length * 6 - blockingReasons.length * 16 - warningCount * 6)
    );

    return {
      ok: blockingReasons.length === 0,
      mustFixBeforeFinish: blockingReasons.length > 0,
      score,
      blockingReasons,
      missingTokens: [...missingTokens],
      checks
    };
  }

  async extractTokensSummary(id: string, maxChars = 900): Promise<string | null> {
    const files = await this.readSystemFiles(id);
    if (!files || !files.tokensCss.trim()) return null;
    const rootMatch = files.tokensCss.match(/:root\s*\{[\s\S]*?\}/i);
    const block = (rootMatch ? rootMatch[0] : files.tokensCss).trim();
    return block.length > maxChars ? `${block.slice(0, maxChars)}\n/* ... */` : block;
  }

  async readSystemFiles(id: string): Promise<{
    system: DesignSystemDescriptor;
    tokensCss: string;
    designMd: string;
  } | null> {
    const system = await this.getSystem(id);
    if (!system) return null;
    const dir = this.safeSystemDir(id);
    if (!dir) return null;
    const tokensCss = await fsp.readFile(path.join(dir, "tokens.css"), "utf-8").catch(() => "");
    const designMd = await fsp.readFile(path.join(dir, "DESIGN.md"), "utf-8").catch(() => "");
    return { system, tokensCss, designMd };
  }

  async saveSystemFiles(
    id: string,
    patch: {
      name?: string;
      description?: string;
      mode?: DesignSystemMode;
      tokensCss?: string;
      designMd?: string;
      preview?: Partial<DesignSystemPreview>;
      specimenPrototypeId?: string | null;
      status?: "ready" | "generating";
    }
  ): Promise<DesignSystemDescriptor | null> {
    const current = await this.getSystem(id);
    const dir = this.safeSystemDir(id);
    if (!current || !dir) return null;

    let derivedFromCss: Partial<DesignSystemPreview> = {};
    if (patch.tokensCss !== undefined) {
      await fsp.writeFile(path.join(dir, "tokens.css"), patch.tokensCss, "utf-8");
      derivedFromCss = derivePreviewFromTokensCss(patch.tokensCss);
    }
    if (patch.designMd !== undefined) {
      await fsp.writeFile(path.join(dir, "DESIGN.md"), patch.designMd, "utf-8");
    }

    const nextPreview: DesignSystemPreview = {
      ...current.preview,
      ...derivedFromCss,
      ...(patch.preview ?? {})
    };
    const nextMeta = {
      id: current.id,
      name: patch.name !== undefined ? patch.name.trim() || current.name : current.name,
      description: patch.description !== undefined ? patch.description : current.description,
      mode: patch.mode ?? current.mode,
      status: patch.status ?? "ready",
      origin: current.origin,
      sourceUrl: current.sourceUrl ?? null,
      sourcePrototypeId: current.sourcePrototypeId ?? null,
      specimenPrototypeId:
        patch.specimenPrototypeId !== undefined
          ? patch.specimenPrototypeId
          : current.specimenPrototypeId ?? null,
      referenceImages: current.referenceImages ?? [],
      sampledPalette: current.sampledPalette ?? null,
      preview: nextPreview,
      createdAt: current.createdAt,
      updatedAt: new Date().toISOString()
    };
    await fsp.writeFile(
      path.join(dir, "system.json"),
      JSON.stringify(nextMeta, null, 2) + "\n",
      "utf-8"
    );
    return this.getSystem(id);
  }

  async deleteSystem(id: string): Promise<boolean> {
    const dir = this.safeSystemDir(id);
    if (!dir || !fs.existsSync(dir)) return false;
    await fsp.rm(dir, { recursive: true, force: true });
    const config = await this.readConfig();
    if (config.activeSystemId === id) {
      await this.updateConfig({ activeSystemId: null });
    }
    return true;
  }
}
