import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  CanvasComment,
  CuratedReferenceMatch,
  DesignReferenceEntry,
  IMPECCABLE_COMMANDS,
  ImpeccableRunInput,
  PrototypeMeta,
  REFERENCE_CATEGORIES,
  ReferenceMode,
  VisualReviewMode,
  VisualReviewReport
} from "@riquex/shared";
import { CanvasStore } from "./store.js";
import type { BrainBridge } from "./brainBridge.js";

const __dispDirname = path.dirname(fileURLToPath(import.meta.url));

export function resolveImpeccableRoot(): string {
  const home = process.env.USERPROFILE || process.env.HOME || "";
  const pluginRoot = process.env.RIQUEX_PLUGIN_ROOT || "";
  const candidates = [
    ...(pluginRoot ? [path.join(pluginRoot, "skills", "impeccable")] : []),
    path.resolve(__dispDirname, "..", "..", "..", "skills", "impeccable"),
    path.resolve(__dispDirname, "..", "..", "skills", "impeccable"),
    path.resolve(__dispDirname, "..", "..", "..", "bundled-skills", "impeccable"),
    path.resolve(__dispDirname, "..", "..", "..", "antigravity-plugin", "skills", "impeccable"),
    ...(home
      ? [
          path.join(home, ".gemini", "config", "plugins", "riquex-canvas-design", "skills", "impeccable"),
          path.join(home, ".claude", "skills", "impeccable"),
          path.join(home, ".gemini", "antigravity", "skills", "impeccable")
        ]
      : [])
  ];
  for (const c of candidates) {
    if (fs.existsSync(path.join(c, "SKILL.md"))) return c.replace(/\\/g, "/");
  }
  return candidates[0].replace(/\\/g, "/");
}

function formatMetricsCompact(ref: CuratedReferenceMatch): string | null {
  const m = ref.metrics;
  if (!m) return null;
  const parts: string[] = [];
  if (m.fontFamilies.length > 0) parts.push(`Fuentes: ${m.fontFamilies.slice(0, 3).join(", ")}`);
  if (m.headingPx || m.bodyPx) {
    parts.push(
      `Escala: H ${m.headingPx ?? "?"}px${m.headingWeight ? `/${m.headingWeight}` : ""}${m.headingLetterSpacing ? ` ls:${m.headingLetterSpacing}` : ""} · Body ${m.bodyPx ?? "?"}px`
    );
  }
  if (m.backgroundColor || m.textColor || m.accentColor) {
    parts.push(
      `Colores: bg ${m.backgroundColor || "auto"} · ink ${m.textColor || "auto"}${m.mutedTextColor ? ` · muted ${m.mutedTextColor}` : ""}${m.accentColor ? ` · accent ${m.accentColor}` : ""}${m.borderColor ? ` · border ${m.borderColor}` : ""}`
    );
  }
  if (m.layoutType) {
    parts.push(
      `Layout: ${m.layoutType}${m.gridColumns ? ` (${m.gridColumns})` : ""}${m.gap ? ` gap:${m.gap}` : ""} · padY:${m.paddingY}px · maxW:${m.maxWidth} · radius:${m.borderRadius}`
    );
  }
  return parts.length > 0 ? parts.join(" | ") : null;
}

export function formatCuratedReferencesBlock(
  refs: CuratedReferenceMatch[],
  mode: ReferenceMode = "inspire"
): string[] {
  if (!refs || refs.length === 0) return [];
  const isFaithful = mode === "faithful";

  return [
    ``,
    isFaithful
      ? `## Referencias Fijadas — MODO FIEL (${refs.length})`
      : `## Referencias de tu Biblioteca — Inspiración (${refs.length})`,
    isFaithful
      ? `INSTRUCCIÓN DE ALTA FIDELIDAD: Lee OBLIGATORIAMENTE todas las capturas listadas abajo con \`read_file\` en paralelo antes de escribir código. Reproduce con máxima fidelidad la composición, proporciones, escala tipográfica, Google Fonts, paleta, espaciado, bordes/hairlines y estructura (adapta texto/marca solo si el usuario pidió otro tema).`
      : `Usa estas referencias como inspiración estructural (ritmo, proporciones y jerarquía; sin copiar marca ni copy literal):`,
    ...refs.flatMap((ref, idx) => {
      const tokensLine = formatMetricsCompact(ref);
      const googleFonts = ref.metrics?.googleFontsUrls ?? [];
      const sectionImages = (ref.sectionImagePaths ?? []).slice(0, 6);
      const lines: string[] = [
        `${idx + 1}. **${ref.title}** (\`${ref.category}\` · ${ref.sourceHostname} · ${ref.tone}/${ref.density})`,
        `   - Anatomía: ${ref.layoutAnatomy}`
      ];
      if (tokensLine) lines.push(`   - Tokens reales: ${tokensLine}`);
      if (googleFonts.length > 0) {
        lines.push(`   - Google Fonts (cargar en <head>): ${googleFonts.slice(0, 2).join(" | ")}`);
      }
      if (ref.whyItWorks.length > 0) {
        lines.push(`   - Por qué funciona: ${ref.whyItWorks.join(" | ")}`);
      }
      if (!isFaithful && ref.avoidCopying.length > 0) {
        lines.push(`   - Evitar copiar: ${ref.avoidCopying.join(" | ")}`);
      }
      lines.push(
        isFaithful
          ? `   - Captura principal (LEER con read_file): ${ref.desktopImagePath}`
          : `   - Captura (${ref.curatedBy === "auto" ? "recomendado read_file" : "opcional read_file"}): ${ref.desktopImagePath}`
      );
      if (isFaithful && sectionImages.length > 0) {
        lines.push(
          `   - Recortes Retina por sección (LEER con read_file en paralelo para detalle fiel):`,
          ...sectionImages.map((img, i) => `     - Banda ${i + 1}: ${img}`)
        );
      }
      if (isFaithful && ref.designTokensPath) {
        lines.push(`   - Design Tokens completos (leer con read_file): ${ref.designTokensPath}`);
      }
      if (isFaithful && ref.skeletonHtmlPath) {
        lines.push(`   - Blueprint estructural (leer con read_file): ${ref.skeletonHtmlPath}`);
      }
      return lines;
    })
  ];
}

export interface DispatchResult {
  dispatched: boolean;
  reason?: string;
  conversationId?: string;
  startedNewConversation?: boolean;
}

function extractConversationId(stdout: string): string | null {
  const trimmed = stdout.trim();
  if (!trimmed) return null;
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    const resp =
      parsed && typeof parsed.response === "object" && parsed.response !== null
        ? (parsed.response as Record<string, unknown>)
        : null;
    const candidates = [
      parsed.conversationId,
      parsed.conversation_id,
      parsed.cascadeId,
      parsed.cascade_id,
      parsed.id,
      resp?.conversationId,
      resp?.conversation_id,
      resp?.cascadeId,
      resp?.cascade_id,
      resp?.id
    ];
    for (const c of candidates) {
      if (typeof c === "string" && c.trim().length > 0) return c.trim();
    }
  } catch {
    // fallback UUID regex
  }
  const uuidMatch = trimmed.match(
    /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
  );
  return uuidMatch ? uuidMatch[0] : null;
}

export class AntigravityDispatcher {
  private queues = new Map<string, Promise<void>>();
  private store: CanvasStore;
  private onCommentChanged: (comment: CanvasComment) => void;
  private bridge?: BrainBridge;
  private onPrototypeCommentDispatched?: (
    prototypeId: string,
    conversationId: string
  ) => Promise<void> | void;

  constructor(
    store: CanvasStore,
    onCommentChanged: (comment: CanvasComment) => void,
    bridge?: BrainBridge,
    hooks?: {
      onPrototypeCommentDispatched?: (
        prototypeId: string,
        conversationId: string
      ) => Promise<void> | void;
    }
  ) {
    this.store = store;
    this.onCommentChanged = onCommentChanged;
    this.bridge = bridge;
    this.onPrototypeCommentDispatched = hooks?.onPrototypeCommentDispatched;
  }

  isAgentApiAvailable(): boolean {
    if (process.env.ANTIGRAVITY_AGENTAPI_EXE && fs.existsSync(process.env.ANTIGRAVITY_AGENTAPI_EXE)) {
      return true;
    }
    const home = process.env.USERPROFILE || process.env.HOME || "";
    const defaultBat = path.join(home, ".gemini", "antigravity", "bin", "agentapi.bat");
    const defaultBin = path.join(home, ".gemini", "antigravity", "bin", "agentapi");
    return fs.existsSync(defaultBat) || fs.existsSync(defaultBin);
  }

  private resolveAgentApiInvocation(args: string[]): { command: string; args: string[]; shell: boolean } {
    if (process.env.ANTIGRAVITY_AGENTAPI_EXE && fs.existsSync(process.env.ANTIGRAVITY_AGENTAPI_EXE)) {
      return {
        command: process.env.ANTIGRAVITY_AGENTAPI_EXE,
        args: ["agentapi", ...args],
        shell: false
      };
    }
    return {
      command: "agentapi",
      args,
      shell: process.platform === "win32"
    };
  }

  private runAgentApi(args: string[]): Promise<{ stdout: string; stderr: string }> {
    return new Promise((resolve, reject) => {
      const inv = this.resolveAgentApiInvocation(args);
      const child = spawn(inv.command, inv.args, {
        cwd: this.store.workspaceDir,
        env: process.env,
        shell: inv.shell,
        windowsHide: true
      });
      let stdout = "";
      let stderr = "";
      child.stdout?.on("data", (chunk) => {
        stdout += String(chunk);
      });
      child.stderr?.on("data", (chunk) => {
        stderr += String(chunk);
      });
      child.on("error", reject);
      child.on("close", (code) => {
        if (code === 0) {
          resolve({ stdout, stderr });
        } else {
          reject(new Error(stderr.trim() || stdout.trim() || `agentapi exited with code ${code}`));
        }
      });
    });
  }

  private formatCommentEntry(comment: CanvasComment, index?: number): string {
    const prefix = index !== undefined ? `### Comentario #${index + 1}` : `## Comentario`;
    const lines: string[] = [prefix, comment.body];

    if (comment.replies.length > 0) {
      lines.push(`Hilo previo:`);
      for (const r of comment.replies) {
        lines.push(`- ${r.author}: ${r.body}`);
      }
    }

    if (comment.dom) {
      const htmlSnippet =
        comment.dom.outerHTML.length > 420
          ? `${comment.dom.outerHTML.slice(0, 420)}…`
          : comment.dom.outerHTML;
      lines.push(
        `Elemento: <${comment.dom.tagName}> | selector: \`${comment.dom.selector}\`${
          comment.dom.textSnippet ? ` | texto: "${comment.dom.textSnippet.slice(0, 100)}"` : ""
        }`,
        `HTML: \`${htmlSnippet}\``
      );
    }

    return lines.join("\n");
  }

  private buildCommentsPrompt(
    comments: CanvasComment[],
    prototype: PrototypeMeta | null,
    stagedFilePath?: string | null,
    stagedFramesDir?: string | null
  ): string {
    const filePath =
      stagedFilePath ??
      (prototype ? this.store.prototypeHtmlPath(prototype.id).replace(/\\/g, "/") : null);
    const framesDir = stagedFramesDir ?? this.store.prototypesDir.replace(/\\/g, "/");

    const lines: string[] = [
      `[Riquex Canvas — ${comments.length > 1 ? `Lote de ${comments.length} comentarios` : "Comentario"}]`,
      filePath
        ? `Archivo: ${filePath} (frame "${prototype!.title}", ${prototype!.viewport} ${prototype!.width}x${prototype!.height})`
        : `Directorio de frames: ${framesDir}`,
      ``,
      ...comments.map((c, idx) =>
        this.formatCommentEntry(c, comments.length > 1 ? idx : undefined)
      ),
      ``,
      filePath
        ? `Aplica ${comments.length > 1 ? "todos estos cambios" : "el cambio"} directamente en \`${filePath}\` con \`edit_file\` (en 1 turno; el canvas recarga y resuelve el comentario automáticamente al guardar).`
        : `Aplica el cambio solicitado sobre el archivo HTML del frame correspondiente usando \`edit_file\`.`
    ];

    return lines.join("\n");
  }

  async dispatchComment(commentId: string): Promise<DispatchResult> {
    return this.dispatchCommentsGroup([commentId]);
  }

  async dispatchBatch(commentIds: string[]): Promise<DispatchResult[]> {
    if (commentIds.length === 0) return [];
    const loaded: CanvasComment[] = [];
    for (const id of commentIds) {
      const c = await this.store.getComment(id);
      if (c) loaded.push(c);
    }

    const groups = new Map<string, string[]>();
    for (const c of loaded) {
      const key = c.prototypeId || "__canvas__";
      const arr = groups.get(key) ?? [];
      arr.push(c.id);
      groups.set(key, arr);
    }

    const results: DispatchResult[] = [];
    for (const ids of groups.values()) {
      results.push(await this.dispatchCommentsGroup(ids));
    }
    return results;
  }

  private async dispatchCommentsGroup(commentIds: string[]): Promise<DispatchResult> {
    const comments: CanvasComment[] = [];
    for (const id of commentIds) {
      const c = await this.store.getComment(id);
      if (c) comments.push(c);
    }
    if (comments.length === 0) {
      return { dispatched: false, reason: "Comentario no encontrado" };
    }

    const protoId = comments[0].prototypeId;
    const prototype = protoId ? await this.store.getPrototype(protoId) : null;
    const targetConversationId =
      prototype?.linkedConversationId ?? comments[0].linkedConversationId ?? null;

    if (!targetConversationId) {
      for (const c of comments) {
        const updated = await this.store.updateComment(c.id, {
          status: "unlinked",
          lastError: "Sin conversación vinculada a este frame."
        });
        if (updated) this.onCommentChanged(updated);
      }
      return {
        dispatched: false,
        reason: "Sin frame vinculado a una conversación de Antigravity."
      };
    }

    for (const c of comments) {
      const queued = await this.store.updateComment(c.id, {
        status: "queued",
        linkedConversationId: targetConversationId,
        lastError: ""
      });
      if (queued) this.onCommentChanged(queued);
    }

    const queueKey = protoId || "canvas-global";
    const prev = this.queues.get(queueKey) ?? Promise.resolve();

    const task = prev
      .catch(() => {})
      .then(async () => {
        const latestList: CanvasComment[] = [];
        for (const c of comments) {
          const fresh = await this.store.getComment(c.id);
          if (!fresh) continue;
          const inProg = await this.store.updateComment(fresh.id, { status: "in_progress" });
          if (inProg) {
            this.onCommentChanged(inProg);
            latestList.push(inProg);
          }
        }
        if (latestList.length === 0) return;

        let stagedFilePath: string | null = null;
        let stagedFramesDir: string | null = null;
        if (this.bridge?.isValidConversationId(targetConversationId)) {
          if (prototype) {
            stagedFilePath = await this.bridge.stagePrototype(targetConversationId, prototype.id);
          } else {
            await this.bridge.watchConversation(targetConversationId);
            stagedFramesDir = this.bridge.framesDir(targetConversationId).replace(/\\/g, "/");
          }
        }

        const prompt = this.buildCommentsPrompt(
          latestList,
          prototype,
          stagedFilePath,
          stagedFramesDir
        );
        const title = prototype ? `Canvas: ${prototype.title}` : `Canvas: Comentario`;

        try {
          if (prototype) {
            await this.onPrototypeCommentDispatched?.(prototype.id, targetConversationId);
          }
          await this.runAgentApi([
            "send-message",
            `--title=${title}`,
            targetConversationId,
            prompt
          ]);
          // Free canvas pins have no prototype file to watch; resolve once delivered so they never spin forever
          if (!prototype) {
            for (const c of latestList) {
              const resolved = await this.store.updateComment(c.id, { status: "resolved" });
              if (resolved) this.onCommentChanged(resolved);
            }
          }
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          for (const c of latestList) {
            const errored = await this.store.updateComment(c.id, {
              status: "error",
              lastError: message
            });
            if (errored) this.onCommentChanged(errored);
          }
        }
      });

    this.queues.set(queueKey, task);
    return { dispatched: true, conversationId: targetConversationId };
  }

  async dispatchCanvasPrompt(
    conversationId: string | null,
    promptText: string,
    options?: {
      selectedPrototype?: PrototypeMeta | null;
      sourcePrototype?: PrototypeMeta | null;
      targetPrototype?: PrototypeMeta | null;
      targetPrototypes?: PrototypeMeta[];
      availablePrototypes?: PrototypeMeta[];
      selectedHintId?: string | null;
      defaultViewport?: "desktop" | "tablet" | "mobile";
      defaultInteractive?: boolean;
      attachments?: Array<{ name: string; filePath: string }>;
      curatedReferences?: CuratedReferenceMatch[];
      referenceMode?: ReferenceMode;
    }
  ): Promise<DispatchResult> {
    const startingNewConversation = !conversationId;
    if (startingNewConversation && !this.isAgentApiAvailable()) {
      return {
        dispatched: false,
        reason: "Esta conversación no está vinculada y agentapi no está disponible."
      };
    }

    const targets =
      options?.targetPrototypes && options.targetPrototypes.length > 0
        ? options.targetPrototypes
        : options?.targetPrototype
          ? [options.targetPrototype]
          : [];
    const targetProto = targets[0] ?? null;
    const selectedProto = options?.selectedPrototype ?? null;
    const sourceProto = options?.sourcePrototype ?? null;
    const availablePrototypes = options?.availablePrototypes ?? [];
    const selectedHintId = options?.selectedHintId ?? null;
    const activeProto = targetProto ?? selectedProto;
    const rawAttachments = options?.attachments ?? [];
    const rawCuratedReferences = options?.curatedReferences ?? [];
    const referenceMode: ReferenceMode = options?.referenceMode ?? "inspire";
    const hasFaithfulFullPage =
      referenceMode === "faithful" && rawCuratedReferences.some((r) => r.category === "full-page");

    const useBridge = Boolean(
      this.bridge && conversationId && this.bridge.isValidConversationId(conversationId)
    );
    const useNewConvScratchHint = Boolean(this.bridge && startingNewConversation);

    const stagedTargetPaths = new Map<string, string>();
    if (useBridge && this.bridge && conversationId) {
      for (const tp of targets) {
        stagedTargetPaths.set(tp.id, await this.bridge.stagePrototype(conversationId, tp.id));
      }
      for (const ap of availablePrototypes) {
        stagedTargetPaths.set(ap.id, await this.bridge.stagePrototype(conversationId, ap.id));
      }
    }

    const attachments =
      useBridge && this.bridge && conversationId
        ? await Promise.all(
            rawAttachments.map(async (a) => ({
              ...a,
              filePath: await this.bridge!.stageAttachmentFile(conversationId, a.filePath)
            }))
          )
        : useNewConvScratchHint
          ? rawAttachments.map((a) => ({
              ...a,
              filePath: `<Artifact Directory Path>/scratch/riquex-canvas/attachments/${path.basename(a.filePath)}`
            }))
          : rawAttachments;

    const curatedReferences =
      useBridge && this.bridge && conversationId
        ? await Promise.all(
            rawCuratedReferences.map((r) =>
              this.bridge!.stageCuratedReferenceMatch(conversationId, r)
            )
          )
        : useNewConvScratchHint
          ? rawCuratedReferences.map((r) => ({
              ...r,
              desktopImagePath: `<Artifact Directory Path>/scratch/riquex-canvas/refs/${r.id}/desktop${path.extname(r.desktopImagePath) || ".png"}`,
              sectionImagePaths: (r.sectionImagePaths ?? [])
                .slice(0, 6)
                .map(
                  (s) =>
                    `<Artifact Directory Path>/scratch/riquex-canvas/refs/${r.id}/sections/${path.basename(s)}`
                ),
              designTokensPath: r.designTokensPath
                ? `<Artifact Directory Path>/scratch/riquex-canvas/refs/${r.id}/${path.basename(r.designTokensPath)}`
                : undefined,
              skeletonHtmlPath: r.skeletonHtmlPath
                ? `<Artifact Directory Path>/scratch/riquex-canvas/refs/${r.id}/${path.basename(r.skeletonHtmlPath)}`
                : undefined
            }))
          : rawCuratedReferences;

    const resolveTargetPath = (tp: PrototypeMeta): string => {
      if (stagedTargetPaths.has(tp.id)) return stagedTargetPaths.get(tp.id)!;
      if (useNewConvScratchHint) {
        return `<Artifact Directory Path>/scratch/riquex-canvas/frames/${tp.id}/index.html`;
      }
      return this.store.prototypeHtmlPath(tp.id).replace(/\\/g, "/");
    };

    let filePath: string | null = null;
    if (activeProto) {
      if (stagedTargetPaths.has(activeProto.id)) {
        filePath = stagedTargetPaths.get(activeProto.id)!;
      } else if (useBridge && this.bridge && conversationId) {
        filePath = await this.bridge.stagePrototype(conversationId, activeProto.id);
      } else if (useNewConvScratchHint) {
        filePath = `<Artifact Directory Path>/scratch/riquex-canvas/frames/${activeProto.id}/index.html`;
      } else {
        filePath = this.store.prototypeHtmlPath(activeProto.id).replace(/\\/g, "/");
      }
    }

    let sourceFilePath: string | null = null;
    if (sourceProto) {
      sourceFilePath =
        useBridge && this.bridge && conversationId
          ? await this.bridge.stagePrototype(conversationId, sourceProto.id)
          : useNewConvScratchHint
            ? `<Artifact Directory Path>/scratch/riquex-canvas/frames/${sourceProto.id}/index.html`
            : this.store.prototypeHtmlPath(sourceProto.id).replace(/\\/g, "/");
    }

    const fallbackFramesDir =
      useBridge && this.bridge && conversationId
        ? this.bridge.framesDir(conversationId).replace(/\\/g, "/")
        : useNewConvScratchHint
          ? `<Artifact Directory Path>/scratch/riquex-canvas/frames`
          : this.store.prototypesDir.replace(/\\/g, "/");
    const actionFile =
      useBridge && this.bridge && conversationId
        ? this.bridge.actionFilePath(conversationId).replace(/\\/g, "/")
        : useNewConvScratchHint
          ? `<Artifact Directory Path>/scratch/riquex-canvas/action.json`
          : null;

    const isMulti = targets.length > 1;
    const isAiDecides = !activeProto && availablePrototypes.length > 0;
    const headerLabel = isMulti
      ? `${targets.length} nuevos frames en paralelo`
      : targetProto
        ? "Nuevo frame"
        : isAiDecides
          ? "Decide crear o modificar"
          : "Editar frame";

    const defVp = options?.defaultViewport ?? "desktop";
    const defInteractive = options?.defaultInteractive !== false;

    const lines: string[] = [
      `[Riquex Canvas — ${headerLabel}]`,
      ...(useNewConvScratchHint
        ? [
            `Nota de ruta: sustituye \`<Artifact Directory Path>\` por tu ruta real de \`Artifact Directory Path\` en \`<user_information>\` (así escribes dentro de tu directorio scratch sin pedir permisos).`
          ]
        : []),
      ...(isMulti
        ? [
            `Frames con loader activo en el canvas (${targets.length}):`,
            ...targets.map(
              (tp, idx) =>
                `${idx + 1}. ${resolveTargetPath(tp)} (${tp.viewport} ${tp.width}x${tp.height} · ${
                  tp.interactive === false ? "Estático" : "Interactivo"
                })`
            )
          ]
        : isAiDecides
          ? [
              `Frames activos en esta conversación (${availablePrototypes.length}):`,
              ...availablePrototypes.map(
                (cp, idx) =>
                  `${idx + 1}. "${cp.title}" (\`${cp.id}\`, ${cp.viewport} ${cp.width}x${cp.height}, ${
                    cp.interactive === false ? "Estático" : "Interactivo"
                  })${selectedHintId === cp.id ? " [SELECCIONADO]" : ""} → ${resolveTargetPath(cp)}`
              ),
              `Directorio para nuevo frame: ${fallbackFramesDir} (defaults barra: viewport=${defVp}, interactive=${defInteractive})`,
              ...(actionFile ? [`Archivo de acciones/loaders: ${actionFile}`] : [])
            ]
          : activeProto && filePath
            ? [
                `Archivo${targetProto ? " (loader ya activo en el canvas — NO escribas start_create en action.json)" : " (loader ya activo en el canvas — NO escribas start_edit en action.json)"}: ${filePath}`,
                `Viewport: ${activeProto.viewport} (${activeProto.width}x${activeProto.height}) · Modo: ${
                  activeProto.interactive === false ? "Estático (página completa visible)" : "Interactivo"
                }`
              ]
            : [`Directorio: ${fallbackFramesDir}`]),
      ...(sourceProto && sourceFilePath
        ? [
            `Frame base de referencia (NO lo modifiques, léelo con read_file): ${sourceFilePath} ("${sourceProto.title}")`
          ]
        : []),
      ...(attachments.length > 0
        ? [
            `Imágenes de referencia (inspecciona con read_file en paralelo):`,
            ...attachments.map((a, i) => `${i + 1}. ${a.filePath}`)
          ]
        : []),
      ``,
      promptText,
      ...formatCuratedReferencesBlock(curatedReferences, referenceMode),
      ``,
      isMulti
        ? `Los ${targets.length} loaders ya están activos en el canvas (NO escribas \`start_create\` en \`action.json\`). Genera los ${targets.length} frames en paralelo en un mismo turno llamando múltiples \`write_file\` (Overwrite: true) en paralelo directamente desde esta conversación (NO delegues a subagentes \`self\` para evitar bloqueos de permisos en otro \`conversationId\`). Cada archivo es un HTML autocontenido (Tailwind v4 + Lucide + Chart.js locales inyectados automáticamente); cada loader del canvas desaparecerá al guardarse su archivo.`
        : isAiDecides
          ? `Flujo inteligente (tú decides):\n1. Determina qué quiere el usuario:\n   - **Si quiere CREAR frame(s) nuevo(s):** primero escribe en \`${actionFile ?? "action.json"}\` (Overwrite: true) \`{"action":"start_create","slug":"<slug-nuevo>","title":"<Título>","viewport":"${defVp}","interactive":${defInteractive}}\` (o un array para varios frames) para mostrar el loader al instante en el canvas; luego escribe el HTML autocontenido en \`${fallbackFramesDir}/<slug-nuevo>/index.html\` con \`write_file\` (Overwrite: true).\n   - **Si quiere MODIFICAR un frame existente:** escribe en \`${actionFile ?? "action.json"}\` \`{"action":"start_edit","prototypeId":"<id>","label":"Editando…"}\` en paralelo con \`read_file\` del frame para mostrar el loader en ese frame; luego aplica \`edit_file\` sobre su \`index.html\` (NO crees un frame duplicado).\n   - **Si es genuinamente ambiguo** entre varios frames sin pista en el historial, pregúntale brevemente cuál modificar sin tocar \`action.json\`.`
          : targetProto && filePath
            ? `El loader de este frame ya está activo en el canvas (NO escribas \`start_create\` en \`action.json\` para este frame). Escribe directamente un único HTML autocontenido (Tailwind v4, \`<i data-lucide="...">\` para iconos y \`Chart.js\` si lleva gráficas; el canvas inyecta esos scripts locales automáticamente) en \`${filePath}\` usando \`write_file\` (Overwrite: true).${
                targetProto.interactive === false
                  ? " Frame no interactivo: no hace falta JS interactivo, enfócate en el diseño visual completo de la página."
                  : ""
              }${
                hasFaithfulFullPage
                  ? " Referencia de página completa en MODO FIEL: reproduce TODAS las secciones del mapa con fidelidad visual, tipográfica y cromática completa (no recortes secciones por el límite v1)."
                  : " Mantén la v1 limpia y concisa (~120–240 líneas, sin SVGs inline largos ni datasets gigantes)."
              }`
            : filePath
              ? `El loader de edición ya está activo en el canvas (NO escribas \`start_edit\` en \`action.json\`). Aplica los cambios solicitados en \`${filePath}\` usando \`edit_file\` (o \`write_file\` solo si es un rediseño completo). El canvas recarga automáticamente al guardar.`
              : `Guarda el diseño en \`${fallbackFramesDir}/<slug>/index.html\` con \`write_file\`.`
    ];

    const title = activeProto ? `Canvas: ${activeProto.title}` : "Riquex Canvas";

    try {
      if (startingNewConversation) {
        const { stdout } = await this.runAgentApi([
          "new-conversation",
          `--title=${title}`,
          lines.join("\n")
        ]);
        const newConvId = extractConversationId(stdout);
        if (newConvId && this.bridge) {
          void (async () => {
            await this.bridge!.watchConversation(newConvId);
            await Promise.all([
              ...targets.map((tp) => this.bridge!.stagePrototype(newConvId, tp.id)),
              ...(sourceProto ? [this.bridge!.stagePrototype(newConvId, sourceProto.id)] : []),
              ...rawAttachments.map((a) => this.bridge!.stageAttachmentFile(newConvId, a.filePath)),
              ...rawCuratedReferences.map((r) =>
                this.bridge!.stageCuratedReferenceMatch(newConvId, r)
              )
            ]);
          })().catch(() => {});
        }
        return {
          dispatched: true,
          conversationId: newConvId ?? undefined,
          startedNewConversation: true
        };
      }

      await this.runAgentApi([
        "send-message",
        `--title=${title}`,
        conversationId!,
        lines.join("\n")
      ]);
      return { dispatched: true, conversationId: conversationId! };
    } catch (err) {
      return {
        dispatched: false,
        reason: err instanceof Error ? err.message : String(err)
      };
    }
  }

  /**
   * On-demand Impeccable skill command dispatch (outside the core generation loop).
   */
  async dispatchImpeccable(
    input: ImpeccableRunInput,
    options?: {
      isNewFrame?: boolean;
      availablePrototypes?: PrototypeMeta[];
      selectedHintId?: string | null;
      defaultViewport?: "desktop" | "tablet" | "mobile";
      defaultInteractive?: boolean;
    }
  ): Promise<DispatchResult> {
    const prototype = input.prototypeId ? await this.store.getPrototype(input.prototypeId) : null;
    const targetConversationId =
      input.conversationId ?? prototype?.linkedConversationId ?? null;

    if (!targetConversationId) {
      return {
        dispatched: false,
        reason: "Vincula primero un frame al chat para ejecutar comandos de Impeccable."
      };
    }

    const rawSkillRoot = resolveImpeccableRoot();
    const cmdInfo =
      IMPECCABLE_COMMANDS.find((c) => c.id === input.command) || IMPECCABLE_COMMANDS[0];
    const useBridge = Boolean(this.bridge?.isValidConversationId(targetConversationId));
    const isNewFrame = Boolean(options?.isNewFrame && prototype);
    const availablePrototypes = options?.availablePrototypes ?? [];
    const selectedHintId = options?.selectedHintId ?? null;
    const defVp = options?.defaultViewport ?? "desktop";
    const defInteractive = options?.defaultInteractive !== false;

    let skillRoot = rawSkillRoot;
    let skillMdPath = `${rawSkillRoot}/SKILL.md`;
    let refPath = `${rawSkillRoot}/reference/${cmdInfo.referenceFile}`;
    let craftFloorPath = `${rawSkillRoot}/reference/craft-floor.md`;
    let filePath = prototype
      ? this.store.prototypeHtmlPath(prototype.id).replace(/\\/g, "/")
      : null;
    let framesDir = this.store.prototypesDir.replace(/\\/g, "/");
    let actionFile: string | null = null;
    const stagedAvailable = new Map<string, string>();

    if (useBridge && this.bridge) {
      const filesToStage = ["SKILL.md", `reference/${cmdInfo.referenceFile}`];
      if (input.command === "fix-slop") {
        filesToStage.push("reference/craft-floor.md");
      }
      const stagedSkill = await this.bridge.stageImpeccableFiles(
        targetConversationId,
        rawSkillRoot,
        filesToStage
      );
      skillRoot = stagedSkill.skillRoot;
      skillMdPath = stagedSkill.files["SKILL.md"] ?? skillMdPath;
      refPath = stagedSkill.files[`reference/${cmdInfo.referenceFile}`] ?? refPath;
      craftFloorPath = stagedSkill.files["reference/craft-floor.md"] ?? craftFloorPath;
      if (prototype) {
        filePath = await this.bridge.stagePrototype(targetConversationId, prototype.id);
      } else {
        await this.bridge.watchConversation(targetConversationId);
        for (const ap of availablePrototypes) {
          stagedAvailable.set(ap.id, await this.bridge.stagePrototype(targetConversationId, ap.id));
        }
      }
      framesDir = this.bridge.framesDir(targetConversationId).replace(/\\/g, "/");
      actionFile = this.bridge.actionFilePath(targetConversationId).replace(/\\/g, "/");
    }

    const isReadOnlyCmd =
      input.command === "audit" || input.command === "critique" || input.command === "fix-slop";

    const lines: string[] = [
      `[Riquex Canvas — Impeccable /${input.command}${isNewFrame ? " · Nuevo frame" : ""}]`,
      `Skill opcional: ${skillMdPath}`,
      `Referencia del comando: ${refPath}`,
      ...(prototype && filePath
        ? [
            `Archivo${isNewFrame ? " (loader activo en el canvas)" : ""}: ${filePath} (frame "${prototype.title}", ${prototype.viewport} ${prototype.width}x${prototype.height} · ${
              prototype.interactive === false ? "Estático" : "Interactivo"
            })`
          ]
        : [
            `Directorio de frames: ${framesDir} (defaults: viewport=${defVp}, interactive=${defInteractive})`,
            ...(actionFile ? [`Archivo de acciones/loaders: ${actionFile}`] : []),
            ...(availablePrototypes.length > 0
              ? [
                  `Frames existentes (${availablePrototypes.length}):`,
                  ...availablePrototypes.map(
                    (ap, idx) =>
                      `${idx + 1}. "${ap.title}" (\`${ap.id}\`, ${ap.viewport} ${ap.width}x${ap.height})${
                        selectedHintId === ap.id ? " [SELECCIONADO]" : ""
                      } → ${
                        stagedAvailable.get(ap.id) ??
                        this.store.prototypeHtmlPath(ap.id).replace(/\\/g, "/")
                      }`
                  )
                ]
              : [])
          ]),
      ...(input.dom
        ? [
            `Elemento DOM objetivo: <${input.dom.tagName}> | selector: \`${input.dom.selector}\``,
            `HTML: \`${input.dom.outerHTML.slice(0, 420)}\``
          ]
        : []),
      ...(input.customPrompt?.trim() ? [``, `Nota del usuario: ${input.customPrompt.trim()}`] : []),
      ``,
      `1. Lee \`${skillMdPath}\` y \`${refPath}\`${input.command === "fix-slop" ? ` (y \`${craftFloorPath}\`)` : ""} en paralelo.`,
      isNewFrame && filePath
        ? `2. El loader del frame ya está activo en el canvas (NO escribas \`start_create\` en \`action.json\`). Escribe un único HTML autocontenido (Tailwind v4 + Lucide + Chart.js locales) directamente en \`${filePath}\` con \`write_file\` (Overwrite: true) siguiendo la dirección de \`/impeccable ${input.command}\` y la nota del usuario (el loader del canvas desaparecerá automáticamente al guardar).`
        : isReadOnlyCmd && filePath
          ? input.command === "fix-slop"
            ? `2. Inspecciona \`${filePath}\` específicamente para **detectar tendencias de AI Slop** (clichés visuales de IA, gradientes/glows genéricos, tarjetas repetitivas, tipografía sin carácter, copy de relleno o baja artesanía) y responde con un diagnóstico estructurado + veredicto sin modificar el código todavía.`
            : `2. Inspecciona \`${filePath}\` y responde con el reporte estructurado de Impeccable sin modificar el código todavía.`
          : input.command === "variants" && prototype
            ? `2. Primero escribe un array de 3 \`start_create\` en \`${actionFile ?? "action.json"}\` (slugs \`${prototype.id}-v1\`, \`-v2\`, \`-v3\`) y luego crea las 3 variantes en paralelo en \`${framesDir}/${prototype.id}-v1/index.html\`, \`-v2\` y \`-v3\`.`
            : filePath
              ? `2. Aplica \`/impeccable ${input.command}\` directamente sobre \`${filePath}\` con \`edit_file\` (el canvas recargará en vivo al guardar).`
              : isReadOnlyCmd
                ? `2. Identifica qué frame evaluar: escribe \`{"action":"start_edit","prototypeId":"<id>","label":"Auditando /${input.command}…"}\` en \`${actionFile ?? "action.json"}\` en paralelo con \`read_file\` del frame y devuelve el diagnóstico estructurado sin modificar el archivo (si es ambiguo, pregunta brevemente cuál evaluar).`
                : `2. Decide tú si el usuario quiere **crear** un frame nuevo o **modificar** uno existente:\n   - **Crear:** escribe \`{"action":"start_create","slug":"<slug-nuevo>","title":"<Título>","viewport":"${defVp}","interactive":${defInteractive},"label":"Impeccable /${input.command}…"}\` en \`${actionFile ?? "action.json"}\` y luego escribe el HTML en \`${framesDir}/<slug-nuevo>/index.html\`.\n   - **Modificar:** escribe \`{"action":"start_edit","prototypeId":"<id>","label":"Impeccable /${input.command}…"}\` en \`${actionFile ?? "action.json"}\` en paralelo con \`read_file\` del frame y aplica \`edit_file\`.`
    ];

    try {
      await this.runAgentApi([
        "send-message",
        `--title=Impeccable /${input.command}`,
        targetConversationId,
        lines.join("\n")
      ]);
      return { dispatched: true, conversationId: targetConversationId };
    } catch (err) {
      return {
        dispatched: false,
        reason: err instanceof Error ? err.message : String(err)
      };
    }
  }

  /**
   * Zero-MCP AI curation: Antigravity inspects the reference screenshots via read_file
   * and enriches meta.json with edit_file; the local watcher regenerates notes.md + index.json.
   */
  async dispatchCurateReferences(
    conversationId: string | null,
    entries: DesignReferenceEntry[]
  ): Promise<DispatchResult> {
    if (entries.length === 0) {
      return { dispatched: false, reason: "No hay referencias para curar." };
    }
    const startingNew = !conversationId;
    if (startingNew && !this.isAgentApiAvailable()) {
      return { dispatched: false, reason: "agentapi no está disponible para curar con IA." };
    }

    const useBridge = Boolean(
      this.bridge && conversationId && this.bridge.isValidConversationId(conversationId)
    );
    const useNewConvScratchHint = Boolean(this.bridge && startingNew);

    const entryBlocks = await Promise.all(
      entries.map(async (entry, idx) => {
        if (useBridge && this.bridge && conversationId) {
          const staged = await this.bridge.stageCurateReference(conversationId, entry);
          const secImgs = staged.sectionImagePaths.slice(0, 4);
          return [
            `${idx + 1}. **${entry.title}** (id: \`${entry.id}\`)`,
            `   - Captura principal (read_file): ${staged.desktopImagePath}`,
            ...(secImgs.length > 0 ? [`   - Bandas Retina (read_file): ${secImgs.join(" | ")}`] : []),
            ...(staged.designTokensPath ? [`   - Tokens: ${staged.designTokensPath}`] : []),
            `   - Archivo a editar (edit_file): ${staged.metaPath}`
          ];
        }

        const canonicalMetaPath = entry.notesFile.replace(/notes\.md$/i, "meta.json");
        const secImgs = (entry.sectionImagePaths ?? []).slice(0, 4);
        if (useNewConvScratchHint) {
          let currentMetaJson = "";
          try {
            currentMetaJson = fs.readFileSync(canonicalMetaPath, "utf-8").trim();
          } catch {
            // ignore
          }
          const desktopExt = path.extname(entry.desktopImagePath) || ".png";
          const stagedDesktopHint = `<Artifact Directory Path>/scratch/riquex-canvas/curate/${entry.id}/desktop${desktopExt}`;
          const stagedSecHints = secImgs.map(
            (s) =>
              `<Artifact Directory Path>/scratch/riquex-canvas/curate/${entry.id}/sections/${path.basename(s)}`
          );
          const stagedTokHint = entry.designTokensPath
            ? `<Artifact Directory Path>/scratch/riquex-canvas/curate/${entry.id}/${path.basename(entry.designTokensPath)}`
            : undefined;
          return [
            `${idx + 1}. **${entry.title}** (id: \`${entry.id}\`)`,
            `   - Captura principal (read_file): ${stagedDesktopHint}`,
            ...(stagedSecHints.length > 0
              ? [`   - Bandas Retina (read_file): ${stagedSecHints.join(" | ")}`]
              : []),
            ...(stagedTokHint ? [`   - Tokens: ${stagedTokHint}`] : []),
            `   - Archivo destino (write_file, Overwrite: true): <Artifact Directory Path>/scratch/riquex-canvas/curate/${entry.id}/meta.json`,
            ...(currentMetaJson ? [`   - \`meta.json\` actual:\n\`\`\`json\n${currentMetaJson}\n\`\`\``] : [])
          ];
        }

        return [
          `${idx + 1}. **${entry.title}** (id: \`${entry.id}\`)`,
          `   - Captura principal (read_file): ${entry.desktopImagePath}`,
          ...(secImgs.length > 0 ? [`   - Bandas Retina (read_file): ${secImgs.join(" | ")}`] : []),
          ...(entry.designTokensPath ? [`   - Tokens: ${entry.designTokensPath}`] : []),
          `   - Archivo a editar (edit_file): ${canonicalMetaPath}`
        ];
      })
    );

    const lines: string[] = [
      `[Riquex Canvas — Curar Referencias (${entries.length})]`,
      useNewConvScratchHint
        ? `Analiza visualmente cada captura con \`read_file\` en paralelo como director de arte y guarda el \`meta.json\` actualizado con \`write_file\` (Overwrite: true) en la ruta destino sustituyendo \`<Artifact Directory Path>\` por tu \`Artifact Directory Path\` de \`<user_information>\`.`
        : `Analiza visualmente cada captura con \`read_file\` en paralelo como director de arte y actualiza su \`meta.json\` con \`edit_file\`.`,
      `Al guardar \`meta.json\`, el Canvas sincroniza y regenera automáticamente \`notes.md\`, \`index.json\` y actualiza la UI.`,
      ``,
      ...entryBlocks.flat(),
      ``,
      `Campos a mejorar en cada \`meta.json\`: \`title\` (descriptivo y preciso), \`category\` (DEBE ser uno de: ${REFERENCE_CATEGORIES.map((c) => `\`${c}\``).join(" | ")}), \`register\` (\`brand\`|\`product\`), \`tone\` (\`dark\`|\`light\`|\`tinted\`), \`density\` (\`airy\`|\`balanced\`|\`dense\`), \`industries\` (3–5), \`tags\` (4–6 en inglés/kebab-case), \`layoutAnatomy\` (descripción estructural concreta), \`whyItWorks\` (2–4 puntos de dirección de arte reales), \`avoidCopying\` (1–3 advertencias concretas), \`metrics\` (opcional: completa paleta/tipografía detectada respetando strings y números) y \`"curatedBy": "ai"\`.`
    ];

    const title =
      entries.length === 1
        ? `Curar: ${entries[0].title.slice(0, 36)}`
        : `Curar ${entries.length} referencias`;

    try {
      if (startingNew) {
        const { stdout } = await this.runAgentApi([
          "new-conversation",
          `--title=${title}`,
          lines.join("\n")
        ]);
        const newConvId = extractConversationId(stdout);
        if (newConvId && this.bridge) {
          void (async () => {
            await Promise.all(
              entries.map((entry) => this.bridge!.stageCurateReference(newConvId, entry))
            );
          })().catch(() => {});
        }
        return {
          dispatched: true,
          conversationId: newConvId ?? undefined,
          startedNewConversation: true
        };
      }
      await this.runAgentApi(["send-message", `--title=${title}`, conversationId!, lines.join("\n")]);
      return { dispatched: true, conversationId: conversationId! };
    } catch (err) {
      return {
        dispatched: false,
        reason: err instanceof Error ? err.message : String(err)
      };
    }
  }

  /**
   * 1-to-1 Visual Fidelity Verification: compares the reference capture against a fresh
   * local Playwright screenshot of the generated Canvas frame and asks for a surgical edit_file pass.
   */
  async dispatchFidelityCheck(
    conversationId: string | null,
    prototype: PrototypeMeta,
    refEntry: DesignReferenceEntry,
    currentScreenshotPath: string
  ): Promise<DispatchResult> {
    const targetConv = conversationId ?? prototype.linkedConversationId ?? null;
    if (!targetConv) {
      return {
        dispatched: false,
        reason: "Vincula primero este frame a una conversación para verificar fidelidad."
      };
    }

    const useBridge = Boolean(this.bridge?.isValidConversationId(targetConv));
    const filePath =
      useBridge && this.bridge
        ? await this.bridge.stagePrototype(targetConv, prototype.id)
        : this.store.prototypeHtmlPath(prototype.id).replace(/\\/g, "/");
    const effectiveRef =
      useBridge && this.bridge
        ? await this.bridge.stageReferenceEntryReadOnly(targetConv, refEntry)
        : refEntry;
    const effectiveShotPath =
      useBridge && this.bridge
        ? await this.bridge.stageCaptureFile(targetConv, prototype.id, currentScreenshotPath)
        : currentScreenshotPath;
    const extraBands = (effectiveRef.sectionImagePaths ?? []).slice(0, 4);

    const lines: string[] = [
      `[Riquex Canvas — Verificar Fidelidad]`,
      `Archivo del frame: ${filePath} ("${prototype.title}", ${prototype.viewport} ${prototype.width}x${prototype.height})`,
      `Referencia original: **${effectiveRef.title}** (\`${effectiveRef.category}\` · ${effectiveRef.sourceHostname})`,
      ``,
      `Compara en paralelo con \`read_file\`:`,
      `1. Captura ORIGINAL de referencia: ${effectiveRef.desktopImagePath}`,
      `2. Captura ACTUAL renderizada del frame: ${effectiveShotPath}`,
      ...(extraBands.length > 0
        ? [
            `3. Bandas Retina de referencia:`,
            ...extraBands.map((b, i) => `   - Banda ${i + 1}: ${b}`)
          ]
        : []),
      ...(effectiveRef.designTokensPath ? [`- Design Tokens: ${effectiveRef.designTokensPath}`] : []),
      ...(effectiveRef.skeletonHtmlPath ? [`- Blueprint estructural: ${effectiveRef.skeletonHtmlPath}`] : []),
      ``,
      `Identifica desviaciones concretas entre la captura ACTUAL y la ORIGINAL (escala tipográfica, Google Fonts, proporciones, alineación, espaciados/padding, contraste de color, bordes/hairlines o elementos faltantes) y corrígelas directamente en \`${filePath}\` con \`edit_file\` en 1 turno. El canvas recargará en vivo al guardar.`
    ];

    try {
      await this.runAgentApi([
        "send-message",
        `--title=Fidelidad: ${prototype.title}`,
        targetConv,
        lines.join("\n")
      ]);
      return { dispatched: true, conversationId: targetConv };
    } catch (err) {
      return {
        dispatched: false,
        reason: err instanceof Error ? err.message : String(err)
      };
    }
  }

  /**
   * Manual Full-Page Visual + DOM Review (fast & low-token):
   * Sends 0-token local DOM audit findings + 1–3 lightweight 1x JPEGs for a single-turn surgical pass.
   */
  async dispatchVisualReview(
    conversationId: string | null,
    prototype: PrototypeMeta,
    report: VisualReviewReport,
    mode: VisualReviewMode = "fix"
  ): Promise<DispatchResult> {
    const targetConv = conversationId ?? prototype.linkedConversationId ?? null;
    if (!targetConv) {
      return {
        dispatched: false,
        reason: "Vincula primero este frame a una conversación para ejecutar la revisión visual."
      };
    }

    const useBridge = Boolean(this.bridge?.isValidConversationId(targetConv));
    const filePath =
      useBridge && this.bridge
        ? await this.bridge.stagePrototype(targetConv, prototype.id)
        : this.store.prototypeHtmlPath(prototype.id).replace(/\\/g, "/");
    const stagedScreenshots =
      useBridge && this.bridge
        ? await Promise.all(
            report.screenshots.map(async (s) => ({
              ...s,
              path: await this.bridge!.stageCaptureFile(targetConv, prototype.id, s.path)
            }))
          )
        : report.screenshots;
    const findingsBlock =
      report.findings.length > 0
        ? [
            `Hallazgos DOM automáticos (${report.findings.length}):`,
            ...report.findings.map(
              (f, idx) =>
                `${idx + 1}. [${f.severity.toUpperCase()}/${f.category}${
                  f.viewport ? ` · ${f.viewport}` : ""
                }]${f.selector ? ` \`${f.selector}\`:` : ""} ${f.message}`
            )
          ]
        : [
            `Auditoría DOM automática: 0 errores técnicos en todos los viewports (sin desborde, imágenes rotas ni errores JS).`
          ];

    const lines: string[] = [
      `[Riquex Canvas — Revisión Visual Multi-Dispositivo${mode === "report" ? " (Solo diagnóstico)" : ""}]`,
      `Archivo: ${filePath} (frame "${prototype.title}")`,
      `Viewports auditados: ${report.testedViewports.join(" · ")}`,
      ``,
      ...findingsBlock,
      ``,
      `Capturas ligeras renderizadas (${stagedScreenshots.length} — lee TODAS junto a \`${filePath}\` en paralelo con \`read_file\` en tu primer turno):`,
      ...stagedScreenshots.map(
        (s, idx) => `${idx + 1}. **${s.label}** (${s.yStart}–${s.yEnd}px): ${s.path}`
      ),
      ``,
      mode === "report"
        ? `Inspecciona visualmente TODAS las capturas junto a los hallazgos DOM y devuelve una lista breve y priorizada de problemas reales por resolución (palabras partidas, solapamientos, cortes de fold en 720p/Mobile, proporciones, huecos excesivos en 2K/4K, contraste o desalineaciones) SIN editar el archivo todavía.`
        : `En tu primer turno lee en paralelo las capturas Y \`${filePath}\` con \`read_file\`. Busca fallos reales: palabras partidas, solapamientos, elementos o CTA cortados en el fold (Mobile y HD 720p), contraste pobre, imágenes deformadas y en 2K/4K huecos excesivos o fondos cortos. Si hay fallos reales, corrígelos TODOS en el siguiente turno con \`edit_file\` quirúrgico sin romper ningún viewport y resume brevemente los ajustes. Si todos los viewports están limpios y no hay fallos reales, NO edites el archivo y confírmalo brevemente.`
    ];

    try {
      await this.runAgentApi([
        "send-message",
        `--title=Revisión visual: ${prototype.title}`,
        targetConv,
        lines.join("\n")
      ]);
      return { dispatched: true, conversationId: targetConv };
    } catch (err) {
      return {
        dispatched: false,
        reason: err instanceof Error ? err.message : String(err)
      };
    }
  }
}
