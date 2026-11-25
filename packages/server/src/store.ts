import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import {
  CanvasComment,
  CanvasCommentSchema,
  ClarificationAnswer,
  ClarificationSession,
  ClarificationSessionSchema,
  ClarificationStatus,
  CommentStatus,
  CreateClarificationInput,
  CreateCommentInput,
  CreatePrototypeInput,
  DesignSkillRef,
  DesignSystemRef,
  PrototypeMeta,
  PrototypeMetaSchema,
  VIEWPORT_DIMENSIONS
} from "@riquex/shared";

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const MORPH_SHAPES = [
  "M84.0 50.0 C84.0 52.9 83.6 56.0 82.8 58.8 C82.1 61.6 80.9 64.5 79.4 67.0 C78.0 69.5 76.1 72.0 74.0 74.0 C72.0 76.1 69.5 78.0 67.0 79.4 C64.5 80.9 61.6 82.1 58.8 82.8 C56.0 83.6 52.9 84.0 50.0 84.0 C47.1 84.0 44.0 83.6 41.2 82.8 C38.4 82.1 35.5 80.9 33.0 79.4 C30.5 78.0 28.0 76.1 26.0 74.0 C23.9 72.0 22.0 69.5 20.6 67.0 C19.1 64.5 17.9 61.6 17.2 58.8 C16.4 56.0 16.0 52.9 16.0 50.0 C16.0 47.1 16.4 44.0 17.2 41.2 C17.9 38.4 19.1 35.5 20.6 33.0 C22.0 30.5 23.9 28.0 26.0 26.0 C28.0 23.9 30.5 22.0 33.0 20.6 C35.5 19.1 38.4 17.9 41.2 17.2 C44.0 16.4 47.1 16.0 50.0 16.0 C52.9 16.0 56.0 16.4 58.8 17.2 C61.6 17.9 64.5 19.1 67.0 20.6 C69.5 22.0 72.0 23.9 74.0 26.0 C76.1 28.0 78.0 30.5 79.4 33.0 C80.9 35.5 82.1 38.4 82.8 41.2 C83.6 44.0 84.0 47.1 84.0 50.0 Z",
  "M88.2 50.0 C88.2 53.0 85.8 56.7 83.4 59.0 C81.0 61.2 76.5 62.4 73.7 63.7 C71.0 65.0 68.5 65.2 66.8 66.8 C65.2 68.5 65.0 71.0 63.7 73.7 C62.4 76.5 61.2 81.0 59.0 83.4 C56.7 85.8 53.0 88.2 50.0 88.2 C47.0 88.2 43.3 85.8 41.0 83.4 C38.8 81.0 37.6 76.5 36.3 73.7 C35.0 71.0 34.8 68.5 33.2 66.8 C31.5 65.2 29.0 65.0 26.3 63.7 C23.5 62.4 19.0 61.2 16.6 59.0 C14.2 56.7 11.8 53.0 11.8 50.0 C11.8 47.0 14.2 43.3 16.6 41.0 C19.0 38.8 23.5 37.6 26.3 36.3 C29.0 35.0 31.5 34.8 33.2 33.2 C34.8 31.5 35.0 29.0 36.3 26.3 C37.6 23.5 38.8 19.0 41.0 16.6 C43.3 14.2 47.0 11.8 50.0 11.8 C53.0 11.8 56.7 14.2 59.0 16.6 C61.2 19.0 62.4 23.5 63.7 26.3 C65.0 29.0 65.2 31.5 66.8 33.2 C68.5 34.8 71.0 35.0 73.7 36.3 C76.5 37.6 81.0 38.8 83.4 41.0 C85.8 43.3 88.2 47.0 88.2 50.0 Z",
  "M80.2 50.0 C80.2 52.8 80.9 55.3 81.0 58.3 C81.2 61.3 81.8 64.9 81.1 67.9 C80.4 71.0 78.9 74.5 76.7 76.7 C74.5 78.9 71.0 80.4 68.0 81.1 C64.9 81.8 61.3 81.2 58.3 81.0 C55.3 80.9 52.8 80.2 50.0 80.2 C47.2 80.2 44.7 80.9 41.7 81.0 C38.7 81.2 35.1 81.8 32.1 81.1 C29.0 80.4 25.5 78.9 23.3 76.7 C21.1 74.5 19.6 71.0 18.9 67.9 C18.2 64.9 18.8 61.3 19.0 58.3 C19.1 55.3 19.8 52.8 19.8 50.0 C19.8 47.2 19.1 44.7 19.0 41.7 C18.8 38.7 18.2 35.1 18.9 32.0 C19.6 29.0 21.1 25.5 23.3 23.3 C25.5 21.1 29.0 19.6 32.0 18.9 C35.1 18.2 38.7 18.8 41.7 19.0 C44.7 19.1 47.2 19.8 50.0 19.8 C52.8 19.8 55.3 19.1 58.3 19.0 C61.3 18.8 64.9 18.2 68.0 18.9 C71.0 19.6 74.5 21.1 76.7 23.3 C78.9 25.5 80.4 29.0 81.1 32.0 C81.8 35.1 81.2 38.7 81.0 41.7 C80.9 44.7 80.2 47.2 80.2 50.0 Z",
  "M88.1 50.0 C88.1 52.8 83.9 56.2 81.4 58.4 C78.9 60.7 74.7 61.0 73.3 63.4 C71.9 65.9 73.7 69.7 73.0 73.0 C72.3 76.2 71.5 81.6 69.1 83.0 C66.6 84.4 61.6 82.4 58.4 81.4 C55.2 80.4 52.8 76.9 50.0 76.9 C47.2 76.9 44.8 80.4 41.6 81.4 C38.4 82.4 33.4 84.4 31.0 83.0 C28.5 81.6 27.7 76.2 27.0 73.0 C26.3 69.7 28.1 65.9 26.7 63.4 C25.3 61.0 21.1 60.7 18.6 58.4 C16.1 56.2 11.9 52.8 11.9 50.0 C11.9 47.2 16.1 43.8 18.6 41.6 C21.1 39.3 25.3 39.0 26.7 36.5 C28.1 34.1 26.3 30.3 27.0 27.0 C27.7 23.8 28.5 18.4 30.9 17.0 C33.4 15.6 38.4 17.6 41.6 18.6 C44.8 19.6 47.2 23.1 50.0 23.1 C52.8 23.1 55.2 19.6 58.4 18.6 C61.6 17.6 66.6 15.6 69.1 17.0 C71.5 18.4 72.3 23.8 73.0 27.0 C73.7 30.3 71.9 34.1 73.3 36.5 C74.7 39.0 78.9 39.3 81.4 41.6 C83.9 43.8 88.1 47.2 88.1 50.0 Z",
  "M87.9 50.0 C87.9 53.1 86.6 56.7 84.8 59.3 C83.0 61.9 79.9 64.1 77.3 65.8 C74.7 67.4 71.5 68.1 69.1 69.1 C66.6 70.1 64.6 70.6 62.6 71.7 C60.5 72.9 59.1 74.4 57.0 76.1 C54.9 77.7 52.7 80.0 50.0 81.5 C47.3 83.0 43.8 84.6 40.7 84.8 C37.5 85.0 33.7 84.4 31.1 82.8 C28.4 81.3 25.9 78.3 24.5 75.5 C23.1 72.6 22.8 68.8 22.7 65.8 C22.6 62.7 23.6 59.6 23.9 57.0 C24.3 54.4 24.9 52.3 24.9 50.0 C24.9 47.7 24.3 45.6 23.9 43.0 C23.6 40.4 22.6 37.3 22.7 34.2 C22.8 31.2 23.1 27.4 24.5 24.5 C25.9 21.7 28.4 18.7 31.0 17.2 C33.7 15.6 37.5 15.0 40.7 15.2 C43.8 15.4 47.3 17.0 50.0 18.5 C52.7 20.0 54.9 22.3 57.0 23.9 C59.1 25.6 60.5 27.1 62.6 28.3 C64.6 29.4 66.6 29.9 69.1 30.9 C71.5 31.9 74.7 32.6 77.3 34.2 C79.9 35.9 83.0 38.1 84.8 40.7 C86.6 43.3 87.9 46.9 87.9 50.0 Z"
];

export function buildSkeletonHtml(
  title: string,
  opts?: { subtitle?: string; viewport?: "desktop" | "tablet" | "mobile" | "custom" }
): string {
  const isMobile = opts?.viewport === "mobile";
  const stageSize = isMobile ? 98 : 128;
  const morphValues = [...MORPH_SHAPES, MORPH_SHAPES[0]].join(";");

  return `<!doctype html>
<html lang="es">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(title)}</title>
    <script>
      (function () {
        try {
          var hue = Number(localStorage.getItem("rq_accent_hue"));
          var intensity = Number(localStorage.getItem("rq_accent_intensity"));
          var root = document.documentElement;
          if (Number.isFinite(hue) && hue >= 0 && hue <= 360) {
            root.style.setProperty("--cs-hue", String(Math.round(hue)));
          }
          if (Number.isFinite(intensity) && intensity >= 0 && intensity <= 100) {
            root.style.setProperty("--cs-chroma", ((intensity / 100) * 0.115).toFixed(4));
          }
        } catch (e) {}
      })();
    </script>
    <style>
      :root {
        color-scheme: dark;
        --cs-hue: 290;
        --cs-chroma: 0.0828;
        --cs-canvas: oklch(0.152 calc(var(--cs-chroma) * 0.24) var(--cs-hue));
        --cs-secondary-container: oklch(0.30 calc(var(--cs-chroma) * 0.55) var(--cs-hue));
        --cs-ink: oklch(0.935 calc(var(--cs-chroma) * 0.22) var(--cs-hue));
        --cs-ink-2: oklch(0.72 calc(var(--cs-chroma) * 0.28) var(--cs-hue));
        --cs-primary: oklch(0.875 calc(var(--cs-chroma) * 1.15) var(--cs-hue));
      }

      *, *::before, *::after {
        box-sizing: border-box;
        margin: 0;
        padding: 0;
      }

      body {
        min-height: 100vh;
        display: grid;
        place-items: center;
        background-color: var(--cs-canvas);
        color: var(--cs-ink-2);
        font-family: "Google Sans Flex", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        padding: 24px;
        overflow: hidden;
        -webkit-font-smoothing: antialiased;
      }

      .stage {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 22px;
      }

      .morph-ring {
        width: ${stageSize}px;
        height: ${stageSize}px;
        display: grid;
        place-items: center;
      }

      @keyframes rq-morph-spin {
        0%   { transform: rotate(0deg) scale(1); }
        20%  { transform: rotate(72deg) scale(0.95); }
        40%  { transform: rotate(144deg) scale(1.02); }
        60%  { transform: rotate(216deg) scale(0.96); }
        80%  { transform: rotate(288deg) scale(1.01); }
        100% { transform: rotate(360deg) scale(1); }
      }

      .morph-svg {
        width: 88%;
        height: 88%;
        overflow: visible;
        animation: rq-morph-spin 4.5s cubic-bezier(0.35, 0, 0.25, 1) infinite;
      }

      .morph-shape {
        fill: var(--cs-primary);
      }

      .stage-meta {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 6px;
        text-align: center;
        max-width: 340px;
      }

      .stage-title {
        font-size: 14px;
        font-weight: 600;
        letter-spacing: -0.015em;
        color: var(--cs-ink);
      }

      .stage-subtitle {
        font-size: 12px;
        line-height: 1.45;
        color: var(--cs-ink-2);
      }
    </style>
  </head>
  <body>
    <main class="stage" data-rq-loader="true" aria-busy="true" aria-label="${escapeHtml(title)}">
      <div class="morph-ring" aria-hidden="true">
        <svg class="morph-svg" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
          <path class="morph-shape" d="${MORPH_SHAPES[0]}">
            <animate
              attributeName="d"
              dur="4.5s"
              repeatCount="indefinite"
              calcMode="spline"
              keyTimes="0;0.2;0.4;0.6;0.8;1"
              keySplines="0.45 0 0.2 1;0.45 0 0.2 1;0.45 0 0.2 1;0.45 0 0.2 1;0.45 0 0.2 1"
              values="${morphValues}"
            />
          </path>
        </svg>
      </div>
      <div class="stage-meta">
        <p class="stage-title">${escapeHtml(title)}</p>
        <p class="stage-subtitle" id="rq-loader-subtitle">${escapeHtml(opts?.subtitle || "Generando diseño…")}</p>
      </div>
    </main>
    <script>
      window.addEventListener("message", function (ev) {
        var d = ev.data;
        if (!d || typeof d !== "object") return;
        if (d.type === "rq:set-stage" && typeof d.label === "string") {
          var sub = document.getElementById("rq-loader-subtitle");
          if (sub) sub.textContent = d.label;
          return;
        }
        if (d.type !== "rq:set-theme") return;
        var root = document.documentElement;
        if (typeof d.hue === "number") {
          root.style.setProperty("--cs-hue", String(((Math.round(d.hue) % 360) + 360) % 360));
        }
        if (typeof d.intensity === "number") {
          var clamped = Math.max(0, Math.min(100, Math.round(d.intensity)));
          root.style.setProperty("--cs-chroma", ((clamped / 100) * 0.115).toFixed(4));
        }
      });
    </script>
  </body>
</html>
`;
}

function slugify(input: string): string {
  const base = input
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return base || `proto-${crypto.randomBytes(3).toString("hex")}`;
}

export class CanvasStore {
  readonly workspaceDir: string;
  readonly prototypesDir: string;
  readonly canvasDir: string;
  readonly capturesDir: string;
  readonly commentsFile: string;
  readonly clarificationsFile: string;
  readonly designSystemDir: string;
  readonly designSystemsDir: string;
  readonly workspaceSkillsDir: string;

  constructor(workspaceDir: string) {
    this.workspaceDir = workspaceDir;
    this.prototypesDir = path.join(workspaceDir, "prototypes");
    this.canvasDir = path.join(workspaceDir, ".canvas");
    this.capturesDir = path.join(this.canvasDir, "captures");
    this.commentsFile = path.join(this.canvasDir, "comments.json");
    this.clarificationsFile = path.join(this.canvasDir, "clarifications.json");
    this.designSystemDir = path.join(workspaceDir, "design-system");
    this.designSystemsDir = path.join(this.designSystemDir, "systems");
    this.workspaceSkillsDir = path.join(this.canvasDir, "skills");
  }

  async init(): Promise<void> {
    await fs.mkdir(this.prototypesDir, { recursive: true });
    await fs.mkdir(this.capturesDir, { recursive: true });
    await fs.mkdir(this.designSystemDir, { recursive: true });
    await fs.mkdir(this.designSystemsDir, { recursive: true });
    await fs.mkdir(this.workspaceSkillsDir, { recursive: true });
    try {
      await fs.access(this.commentsFile);
    } catch {
      await fs.writeFile(this.commentsFile, "[]\n", "utf-8");
    }
    try {
      await fs.access(this.clarificationsFile);
    } catch {
      await fs.writeFile(this.clarificationsFile, "[]\n", "utf-8");
    }
  }

  prototypeDir(id: string): string {
    return path.join(this.prototypesDir, id);
  }

  prototypeHtmlPath(id: string): string {
    return path.join(this.prototypeDir(id), "index.html");
  }

  prototypeMetaPath(id: string): string {
    return path.join(this.prototypeDir(id), "prototype.json");
  }

  async listPrototypes(): Promise<PrototypeMeta[]> {
    await fs.mkdir(this.prototypesDir, { recursive: true });
    const entries = await fs.readdir(this.prototypesDir, { withFileTypes: true });
    const list: PrototypeMeta[] = [];

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const meta = await this.getPrototype(entry.name);
      if (meta) list.push(meta);
    }
    return list.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async getPrototype(id: string): Promise<PrototypeMeta | null> {
    const dir = this.prototypeDir(id);
    const metaPath = this.prototypeMetaPath(id);
    try {
      const raw = await fs.readFile(metaPath, "utf-8");
      const parsed = PrototypeMetaSchema.parse(JSON.parse(raw));
      return parsed;
    } catch {
      try {
        await fs.access(path.join(dir, "index.html"));
        const now = new Date().toISOString();
        const fallback: PrototypeMeta = {
          id,
          title: id,
          x: 80,
          y: 80,
          width: 1200,
          height: 780,
          viewport: "desktop",
          linkedConversationId: null,
          generationStatus: "ready",
          createdAt: now,
          updatedAt: now
        };
        await fs.writeFile(metaPath, JSON.stringify(fallback, null, 2) + "\n", "utf-8");
        return fallback;
      } catch {
        return null;
      }
    }
  }

  async createPrototype(input: CreatePrototypeInput): Promise<PrototypeMeta> {
    const existing = await this.listPrototypes();
    let id = input.id ? slugify(input.id) : slugify(input.title);
    const ids = new Set(existing.map((p) => p.id));
    if (ids.has(id)) {
      let suffix = 2;
      while (ids.has(`${id}-v${suffix}`)) suffix++;
      id = `${id}-v${suffix}`;
    }

    const presetDims =
      input.viewport !== "custom"
        ? VIEWPORT_DIMENSIONS[input.viewport]
        : { width: 1200, height: 780 };
    const width = input.width ?? presetDims.width;
    const height = input.height ?? presetDims.height;

    const maxRight = existing.reduce((acc, p) => Math.max(acc, p.x + p.width), 0);
    const x = input.x ?? (existing.length === 0 ? 80 : maxRight + 100);
    const y = input.y ?? 80;

    const now = new Date().toISOString();
    const meta: PrototypeMeta = {
      id,
      title: input.title,
      description: input.description,
      x,
      y,
      width,
      height,
      viewport: input.viewport,
      linkedConversationId: input.linkedConversationId ?? null,
      designSkill: input.designSkill ?? null,
      designSystem: input.designSystem ?? null,
      lastAudit: null,
      generationStatus: input.generationStatus ?? "ready",
      generationLabel: input.generationLabel,
      createdAt: now,
      updatedAt: now
    };

    const dir = this.prototypeDir(id);
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(this.prototypeMetaPath(id), JSON.stringify(meta, null, 2) + "\n", "utf-8");
    await fs.writeFile(
      this.prototypeHtmlPath(id),
      input.html?.trim()
        ? input.html
        : buildSkeletonHtml(meta.title, {
            viewport: meta.viewport,
            subtitle: input.generationLabel
          }),
      "utf-8"
    );
    return meta;
  }

  async updatePrototype(
    id: string,
    patch: Partial<
      Pick<
        PrototypeMeta,
        | "title"
        | "description"
        | "x"
        | "y"
        | "width"
        | "height"
        | "viewport"
        | "linkedConversationId"
        | "designSkill"
        | "designSystem"
        | "lastAudit"
        | "generationStatus"
        | "generationLabel"
      >
    >
  ): Promise<PrototypeMeta | null> {
    const current = await this.getPrototype(id);
    if (!current) return null;
    const updated: PrototypeMeta = {
      ...current,
      ...patch,
      updatedAt: new Date().toISOString()
    };
    await fs.writeFile(this.prototypeMetaPath(id), JSON.stringify(updated, null, 2) + "\n", "utf-8");
    return updated;
  }

  async updatePrototypeHtml(
    id: string,
    html: string,
    metaPatch?: Partial<
      Pick<
        PrototypeMeta,
        | "title"
        | "description"
        | "viewport"
        | "width"
        | "height"
        | "linkedConversationId"
        | "designSkill"
        | "designSystem"
        | "generationStatus"
        | "generationLabel"
      >
    >
  ): Promise<PrototypeMeta | null> {
    const current = await this.getPrototype(id);
    if (!current) return null;
    await fs.writeFile(this.prototypeHtmlPath(id), html, "utf-8");
    const nextAudit = current.lastAudit ? { ...current.lastAudit, stale: true } : current.lastAudit;
    const nextGenerationStatus = metaPatch?.generationStatus ?? "ready";
    const nextGenerationLabel =
      nextGenerationStatus === "ready" ? undefined : metaPatch?.generationLabel;
    return this.updatePrototype(id, {
      ...(metaPatch ?? {}),
      generationStatus: nextGenerationStatus,
      generationLabel: nextGenerationLabel,
      lastAudit: nextAudit
    });
  }

  async savePrototypeAsset(
    id: string,
    fileName: string,
    data: Buffer
  ): Promise<{ relativeUrl: string; absolutePath: string } | null> {
    const proto = await this.getPrototype(id);
    if (!proto) return null;
    const cleanBase = path
      .basename(fileName)
      .replace(/[^a-zA-Z0-9._-]/g, "-")
      .replace(/^-+/, "");
    if (!cleanBase || cleanBase === "." || cleanBase === "..") {
      throw new Error("Nombre de archivo inválido para el asset.");
    }
    const assetsDir = path.join(this.prototypeDir(id), "assets");
    await fs.mkdir(assetsDir, { recursive: true });
    const absPath = path.join(assetsDir, cleanBase);
    await fs.writeFile(absPath, data);
    return {
      relativeUrl: `./assets/${cleanBase}`,
      absolutePath: absPath.replace(/\\/g, "/")
    };
  }

  async duplicatePrototype(
    sourceId: string,
    newTitle?: string,
    overrides?: {
      designSkill?: DesignSkillRef | null;
      designSystem?: DesignSystemRef | null;
    }
  ): Promise<PrototypeMeta | null> {
    const source = await this.getPrototype(sourceId);
    if (!source) return null;
    const html = await fs.readFile(this.prototypeHtmlPath(sourceId), "utf-8").catch(() => "");
    const created = await this.createPrototype({
      title: newTitle || `${source.title} (Copy)`,
      description: source.description,
      html,
      viewport: source.viewport,
      width: source.width,
      height: source.height,
      x: source.x + source.width + 80,
      y: source.y,
      linkedConversationId: source.linkedConversationId,
      designSkill:
        overrides?.designSkill !== undefined ? overrides.designSkill : source.designSkill ?? null,
      designSystem:
        overrides?.designSystem !== undefined
          ? overrides.designSystem
          : source.designSystem ?? null
    });
    const srcAssets = path.join(this.prototypeDir(sourceId), "assets");
    const dstAssets = path.join(this.prototypeDir(created.id), "assets");
    try {
      await fs.access(srcAssets);
      await fs.cp(srcAssets, dstAssets, { recursive: true, force: true });
    } catch {
      // source has no assets/ directory
    }
    return created;
  }

  async deletePrototype(id: string): Promise<boolean> {
    const dir = this.prototypeDir(id);
    try {
      await fs.rm(dir, { recursive: true, force: true });
      const comments = await this.listComments();
      const filtered = comments.filter((c) => c.prototypeId !== id);
      if (filtered.length !== comments.length) {
        await this.saveComments(filtered);
      }
      return true;
    } catch {
      return false;
    }
  }

  async listComments(): Promise<CanvasComment[]> {
    try {
      const raw = await fs.readFile(this.commentsFile, "utf-8");
      const arr = JSON.parse(raw);
      if (!Array.isArray(arr)) return [];
      return arr
        .map((item) => CanvasCommentSchema.safeParse(item))
        .filter((r) => r.success)
        .map((r) => r.data);
    } catch {
      return [];
    }
  }

  private async saveComments(comments: CanvasComment[]): Promise<void> {
    await fs.mkdir(this.canvasDir, { recursive: true });
    await fs.writeFile(this.commentsFile, JSON.stringify(comments, null, 2) + "\n", "utf-8");
  }

  async getComment(id: string): Promise<CanvasComment | null> {
    const comments = await this.listComments();
    return comments.find((c) => c.id === id) ?? null;
  }

  async createComment(input: CreateCommentInput): Promise<CanvasComment> {
    const id = `cmt_${crypto.randomBytes(5).toString("hex")}`;
    const now = new Date().toISOString();

    let linkedConversationId: string | null = null;
    if (input.prototypeId) {
      const proto = await this.getPrototype(input.prototypeId);
      linkedConversationId = proto?.linkedConversationId ?? null;
    } else if (input.activeConversationId) {
      const prototypes = await this.listPrototypes();
      const hasLinkedArtifact = prototypes.some(
        (p) => p.linkedConversationId === input.activeConversationId
      );
      if (hasLinkedArtifact) {
        linkedConversationId = input.activeConversationId;
      }
    }

    let captureUrl: string | undefined;
    let capturePath: string | undefined;
    if (input.captureDataUrl?.startsWith("data:image/png;base64,")) {
      const base64 = input.captureDataUrl.slice("data:image/png;base64,".length);
      const fileName = `${id}.png`;
      capturePath = path.join(this.capturesDir, fileName);
      await fs.writeFile(capturePath, Buffer.from(base64, "base64"));
      captureUrl = `/captures/${fileName}`;
    }

    const status: CommentStatus = !linkedConversationId
      ? "unlinked"
      : input.autoDispatch
        ? "queued"
        : "pending";

    const comment: CanvasComment = {
      id,
      anchorType: input.anchorType,
      prototypeId: input.prototypeId,
      linkedConversationId,
      x: input.x,
      y: input.y,
      body: input.body,
      status,
      dom: input.dom,
      captureUrl,
      capturePath,
      replies: [],
      createdAt: now,
      updatedAt: now
    };

    const comments = await this.listComments();
    comments.push(comment);
    await this.saveComments(comments);
    return comment;
  }

  async updateComment(
    id: string,
    patch: {
      status?: CommentStatus;
      reply?: { author: "user" | "antigravity"; body: string };
      lastError?: string;
      linkedConversationId?: string | null;
    }
  ): Promise<CanvasComment | null> {
    const comments = await this.listComments();
    const idx = comments.findIndex((c) => c.id === id);
    if (idx === -1) return null;

    const current = comments[idx];
    const replies = [...current.replies];
    if (patch.reply) {
      replies.push({
        id: `rep_${crypto.randomBytes(4).toString("hex")}`,
        author: patch.reply.author,
        body: patch.reply.body,
        createdAt: new Date().toISOString()
      });
    }

    const updated: CanvasComment = {
      ...current,
      status: patch.status ?? current.status,
      linkedConversationId:
        patch.linkedConversationId !== undefined
          ? patch.linkedConversationId
          : current.linkedConversationId,
      lastError: patch.lastError !== undefined ? patch.lastError : current.lastError,
      replies,
      updatedAt: new Date().toISOString()
    };

    comments[idx] = updated;
    await this.saveComments(comments);
    return updated;
  }

  async deleteComment(id: string): Promise<boolean> {
    const comments = await this.listComments();
    const filtered = comments.filter((c) => c.id !== id);
    if (filtered.length === comments.length) return false;
    await this.saveComments(filtered);
    return true;
  }

  // ── Interactive AI Design Clarifications ──

  async listClarifications(): Promise<ClarificationSession[]> {
    try {
      const raw = await fs.readFile(this.clarificationsFile, "utf-8");
      const arr = JSON.parse(raw);
      if (!Array.isArray(arr)) return [];
      const out: ClarificationSession[] = [];
      for (const item of arr) {
        const parsed = ClarificationSessionSchema.safeParse(item);
        if (parsed.success) out.push(parsed.data);
      }
      return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    } catch {
      return [];
    }
  }

  private async saveClarifications(sessions: ClarificationSession[]): Promise<void> {
    await fs.mkdir(this.canvasDir, { recursive: true });
    await fs.writeFile(
      this.clarificationsFile,
      JSON.stringify(sessions.slice(0, 30), null, 2) + "\n",
      "utf-8"
    );
  }

  async getClarification(id: string): Promise<ClarificationSession | null> {
    const all = await this.listClarifications();
    return all.find((c) => c.id === id) ?? null;
  }

  async createClarification(
    input: CreateClarificationInput
  ): Promise<ClarificationSession> {
    const now = new Date().toISOString();
    const session: ClarificationSession = ClarificationSessionSchema.parse({
      id: `clr_${crypto.randomBytes(5).toString("hex")}`,
      title: input.title,
      context: input.context,
      targetKind: input.targetKind ?? "frame",
      targetId: input.targetId ?? null,
      conversationId: input.conversationId ?? null,
      originalPrompt: input.originalPrompt,
      designSkillId: input.designSkillId ?? null,
      designSystemId: input.designSystemId ?? null,
      questions: input.questions,
      status: "pending",
      answers: [],
      createdAt: now,
      updatedAt: now
    });
    const all = await this.listClarifications();
    all.unshift(session);
    await this.saveClarifications(all);
    return session;
  }

  async updateClarification(
    id: string,
    patch: { status?: ClarificationStatus; answers?: ClarificationAnswer[] }
  ): Promise<ClarificationSession | null> {
    const all = await this.listClarifications();
    const idx = all.findIndex((c) => c.id === id);
    if (idx === -1) return null;
    const current = all[idx];
    const updated: ClarificationSession = {
      ...current,
      status: patch.status ?? current.status,
      answers: patch.answers ?? current.answers,
      updatedAt: new Date().toISOString()
    };
    all[idx] = updated;
    await this.saveClarifications(all);
    return updated;
  }

  async deleteClarification(id: string): Promise<boolean> {
    const all = await this.listClarifications();
    const filtered = all.filter((c) => c.id !== id);
    if (filtered.length === all.length) return false;
    await this.saveClarifications(filtered);
    return true;
  }
}
