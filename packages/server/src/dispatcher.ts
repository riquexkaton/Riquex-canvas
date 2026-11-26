import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  CanvasComment,
  CuratedReferenceMatch,
  IMPECCABLE_COMMANDS,
  ImpeccableRunInput,
  PrototypeMeta
} from "@riquex/shared";
import { CanvasStore } from "./store.js";

const __dispDirname = path.dirname(fileURLToPath(import.meta.url));

function resolveImpeccableRoot(): string {
  const home = process.env.USERPROFILE || process.env.HOME || "";
  const candidates = [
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

function formatCuratedReferencesBlock(refs: CuratedReferenceMatch[]): string[] {
  if (!refs || refs.length === 0) return [];
  return [
    ``,
    `## Referencias de tu Biblioteca (${refs.length})`,
    `Usa estas referencias como inspiración estructural (ritmo, proporciones y jerarquía; sin copiar marca ni copy literal):`,
    ...refs.flatMap((ref, idx) => [
      `${idx + 1}. **${ref.title}** (\`${ref.category}\` · ${ref.sourceHostname} · ${ref.tone}/${ref.density})`,
      `   - Anatomía: ${ref.layoutAnatomy}`,
      ...(ref.whyItWorks.length > 0 ? [`   - Por qué funciona: ${ref.whyItWorks.join(" | ")}`] : []),
      ...(ref.avoidCopying.length > 0 ? [`   - Evitar copiar: ${ref.avoidCopying.join(" | ")}`] : []),
      `   - Captura (opcional read_file): ${ref.desktopImagePath}`
    ])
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

  constructor(store: CanvasStore, onCommentChanged: (comment: CanvasComment) => void) {
    this.store = store;
    this.onCommentChanged = onCommentChanged;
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

  private buildCommentsPrompt(comments: CanvasComment[], prototype: PrototypeMeta | null): string {
    const filePath = prototype
      ? this.store.prototypeHtmlPath(prototype.id).replace(/\\/g, "/")
      : null;

    const lines: string[] = [
      `[Riquex Canvas — ${comments.length > 1 ? `Lote de ${comments.length} comentarios` : "Comentario"}]`,
      filePath
        ? `Archivo: ${filePath} (frame "${prototype!.title}", ${prototype!.viewport} ${prototype!.width}x${prototype!.height})`
        : `Directorio de frames: ${this.store.prototypesDir.replace(/\\/g, "/")}`,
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

        const prompt = this.buildCommentsPrompt(latestList, prototype);
        const title = prototype ? `Canvas: ${prototype.title}` : `Canvas: Comentario`;

        try {
          await this.runAgentApi([
            "send-message",
            `--title=${title}`,
            targetConversationId,
            prompt
          ]);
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
      attachments?: Array<{ name: string; filePath: string }>;
      curatedReferences?: CuratedReferenceMatch[];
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
    const activeProto = targetProto ?? selectedProto;
    const attachments = options?.attachments ?? [];
    const curatedReferences = options?.curatedReferences ?? [];
    const filePath = activeProto
      ? this.store.prototypeHtmlPath(activeProto.id).replace(/\\/g, "/")
      : null;
    const sourceFilePath = sourceProto
      ? this.store.prototypeHtmlPath(sourceProto.id).replace(/\\/g, "/")
      : null;

    const isMulti = targets.length > 1;
    const headerLabel = isMulti
      ? `${targets.length} nuevos frames en paralelo`
      : targetProto
        ? "Nuevo frame"
        : "Editar frame";

    const lines: string[] = [
      `[Riquex Canvas — ${headerLabel}]`,
      ...(isMulti
        ? [
            `Frames con loader activo en el canvas (${targets.length}):`,
            ...targets.map(
              (tp, idx) =>
                `${idx + 1}. ${this.store.prototypeHtmlPath(tp.id).replace(/\\/g, "/")} (${tp.viewport} ${tp.width}x${tp.height} · ${
                  tp.interactive === false ? "Estático" : "Interactivo"
                })`
            )
          ]
        : activeProto && filePath
          ? [
              `Archivo: ${filePath}`,
              `Viewport: ${activeProto.viewport} (${activeProto.width}x${activeProto.height}) · Modo: ${
                activeProto.interactive === false ? "Estático (página completa visible)" : "Interactivo"
              }`
            ]
          : [`Directorio: ${this.store.prototypesDir.replace(/\\/g, "/")}`]),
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
      ...formatCuratedReferencesBlock(curatedReferences),
      ``,
      isMulti
        ? `Genera los ${targets.length} frames en paralelo (lanza un subagente \`self\` por cada frame en paralelo con \`invoke_subagent\`, o escribe todos los HTML en paralelo con \`write_file\`, Overwrite: true). Cada archivo es un HTML autocontenido (Tailwind v4 + Lucide + Chart.js locales inyectados automáticamente); cada loader del canvas desaparecerá al guardarse su archivo.`
        : targetProto && filePath
          ? `Escribe un único HTML autocontenido (Tailwind v4, \`<i data-lucide="...">\` para iconos y \`Chart.js\` si lleva gráficas; el canvas inyecta esos scripts locales automáticamente) en \`${filePath}\` usando \`write_file\` (Overwrite: true).${
              targetProto.interactive === false
                ? " Frame no interactivo: no hace falta JS interactivo, enfócate en el diseño visual completo de la página."
                : ""
            } Mantén la v1 limpia y concisa (~120–240 líneas, sin SVGs inline largos ni datasets gigantes).`
          : filePath
            ? `Aplica los cambios solicitados en \`${filePath}\` usando \`edit_file\` (o \`write_file\` solo si es un rediseño completo). El canvas recarga automáticamente al guardar.`
            : `Guarda el diseño en \`${this.store.prototypesDir.replace(/\\/g, "/")}/<slug>/index.html\` con \`write_file\`.`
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
  async dispatchImpeccable(input: ImpeccableRunInput): Promise<DispatchResult> {
    const prototype = input.prototypeId ? await this.store.getPrototype(input.prototypeId) : null;
    const targetConversationId =
      input.conversationId ?? prototype?.linkedConversationId ?? null;

    if (!targetConversationId) {
      return {
        dispatched: false,
        reason: "Vincula primero un frame al chat para ejecutar comandos de Impeccable."
      };
    }

    const skillRoot = resolveImpeccableRoot();
    const cmdInfo =
      IMPECCABLE_COMMANDS.find((c) => c.id === input.command) || IMPECCABLE_COMMANDS[0];
    const refPath = `${skillRoot}/reference/${cmdInfo.referenceFile}`;
    const skillMdPath = `${skillRoot}/SKILL.md`;
    const filePath = prototype
      ? this.store.prototypeHtmlPath(prototype.id).replace(/\\/g, "/")
      : null;

    const lines: string[] = [
      `[Riquex Canvas — Impeccable /${input.command}]`,
      `Skill opcional: ${skillMdPath}`,
      `Referencia del comando: ${refPath}`,
      ...(prototype && filePath
        ? [
            `Archivo: ${filePath} (frame "${prototype.title}", ${prototype.viewport} ${prototype.width}x${prototype.height})`
          ]
        : [`Directorio de frames: ${this.store.prototypesDir.replace(/\\/g, "/")}`]),
      ...(input.dom
        ? [
            `Elemento DOM objetivo: <${input.dom.tagName}> | selector: \`${input.dom.selector}\``,
            `HTML: \`${input.dom.outerHTML.slice(0, 420)}\``
          ]
        : []),
      ...(input.customPrompt?.trim() ? [``, `Nota del usuario: ${input.customPrompt.trim()}`] : []),
      ``,
      `1. Lee \`${skillMdPath}\` y \`${refPath}\` en paralelo.`,
      input.command === "audit" || input.command === "critique"
        ? `2. Inspecciona \`${filePath ?? "el frame"}\` y responde con el reporte estructurado de Impeccable sin modificar el código todavía.`
        : input.command === "variants" && prototype
          ? `2. Crea 3 variantes distintas en \`${this.store.prototypesDir.replace(/\\/g, "/")}/${prototype.id}-v1/index.html\`, \`-v2/index.html\` y \`-v3/index.html\` con \`write_file\` (el canvas las detectará automáticamente).`
          : `2. Aplica \`/impeccable ${input.command}\` directamente sobre \`${filePath ?? "el frame"}\` con \`edit_file\` (el canvas recargará en vivo al guardar).`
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
}
