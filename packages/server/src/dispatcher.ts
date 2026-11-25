import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  CanvasComment,
  ClarificationSession,
  CuratedReferenceMatch,
  DesignSkillDescriptor,
  DesignSkillRef,
  DesignSystemDescriptor,
  DesignSystemOrigin,
  DesignSystemRef,
  ImpeccableRunInput,
  PrototypeMeta,
  PrototypeSnapshotResult,
  SampledImagePalette
} from "@riquex/shared";
import {
  formatImpeccableDispatchPrompt,
  scanPrototypeWithImpeccable
} from "./impeccable.js";
import { DesignSystemRegistry } from "./designSystems.js";
import { buildOfficialFastPathSkillBlock } from "./skills.js";
import { CanvasStore } from "./store.js";
import type { AgentPresenceManager, AssignedAgentSlot } from "./agents.js";

function formatMultiAgentRosterBlock(roster: AssignedAgentSlot[]): string[] {
  if (roster.length <= 1) return [];
  return [
    "",
    `## Modo Multi-Agente Paralelo (${roster.length} frames independientes)`,
    `Actúa como **Coordinador** y lanza en paralelo ${roster.length} subagentes con \`invoke_subagent(TypeName: "self", Role: ..., Prompt: ...)\` — **1 subagente exclusivo por cada frame**.`,
    ...roster.map(
      (slot, idx) =>
        `${idx + 1}. **${slot.name}** (\`agentId: "${slot.agentId}"\`, \`role: "${slot.role}"\`, \`colorHue: ${slot.colorHue}\`) → dueño exclusivo de \`${slot.prototypeId}\` ("${slot.prototypeTitle}").`
    ),
    `- Cada subagente actualiza su frame con \`canvas_update_prototype\`, reporta su cursor con \`canvas_agent_presence\` y pasa su Gate \`canvas_snapshot_prototype\` antes de reportarte.`
  ];
}

function formatCuratedReferencesBlock(refs: CuratedReferenceMatch[]): string[] {
  if (!refs || refs.length === 0) return [];
  return [
    "",
    `## Referencias Curadas de tu Biblioteca Global (${refs.length})`,
    `- **Regla de oro:** úsalas como inspiración estructural (proporciones, ritmo, jerarquía tipográfica y decisiones en *Por qué funciona*). Nunca copies la marca, copy ni paleta literal del sitio fuente.`,
    ...refs.flatMap((ref, idx) => [
      `${idx + 1}. **${ref.title}** (\`${ref.category}\` · ${ref.sourceHostname} · tono \`${ref.tone}\` · densidad \`${ref.density}\`)`,
      `   - Anatomía: ${ref.layoutAnatomy}`,
      ...(ref.whyItWorks.length > 0
        ? [`   - Por qué funciona: ${ref.whyItWorks.join(" | ")}`]
        : []),
      ...(ref.avoidCopying.length > 0
        ? [`   - NO copiar: ${ref.avoidCopying.join(" | ")}`]
        : []),
      `   - Captura visual (opcional \`read_file\`): ${ref.desktopImagePath}`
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
      if (typeof c === "string" && c.trim().length > 0) {
        return c.trim();
      }
    }
  } catch {
    // Fallback to UUID extraction from plain text stdout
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
  private agents?: AgentPresenceManager;

  constructor(
    store: CanvasStore,
    onCommentChanged: (comment: CanvasComment) => void,
    agents?: AgentPresenceManager
  ) {
    this.store = store;
    this.onCommentChanged = onCommentChanged;
    this.agents = agents;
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

  private buildCommentPrompt(comment: CanvasComment, prototype: PrototypeMeta | null): string {
    const lines: string[] = [
      `[Riquex Canvas Design — Comentario de Diseño]`,
      `commentId: ${comment.id}`,
      `anchorType: ${comment.anchorType}`,
      prototype ? `prototypeId: ${prototype.id} ("${prototype.title}")` : `prototypeId: (canvas general)`,
      prototype
        ? `prototypeFile: ${this.store.prototypeHtmlPath(prototype.id)}`
        : `workspacePrototypesDir: ${this.store.prototypesDir}`,
      `designTokensFile: ${path.join(this.store.designSystemDir, "tokens.css")}`,
      ...(prototype?.designSkill
        ? [
            `designSkillId: ${prototype.designSkill.id}`,
            `designSkillName: ${prototype.designSkill.name}`,
            `designSkillFile: ${prototype.designSkill.skillFile}`
          ]
        : []),
      ...(prototype?.designSystem
        ? [
            `designSystemId: ${prototype.designSystem.id}`,
            `designSystemName: ${prototype.designSystem.name}`,
            `designSystemTokensFile: ${prototype.designSystem.tokensFile}`,
            `designSystemTokensUrl: ${prototype.designSystem.tokensUrl}`,
            `designSystemDocFile: ${prototype.designSystem.docFile}`
          ]
        : []),
      ``,
      `## Instrucción del usuario`,
      comment.body
    ];

    if (comment.replies.length > 0) {
      lines.push(``, `## Historial del hilo`);
      for (const r of comment.replies) {
        lines.push(`- ${r.author}: ${r.body}`);
      }
    }

    if (comment.dom) {
      lines.push(
        ``,
        `## Elemento DOM seleccionado`,
        `- Selector CSS único (@medv/finder): \`${comment.dom.selector}\``,
        `- Etiqueta: \`<${comment.dom.tagName}>\`${comment.dom.id ? ` id="#${comment.dom.id}"` : ""}`,
        `- Ancestros: \`${comment.dom.ancestors.join(" > ")}\``,
        `- Clases: \`${comment.dom.classes.join(" ") || "(ninguna)"}\``,
        `- Texto: "${comment.dom.textSnippet}"`,
        `- BoundingBox: ${JSON.stringify(comment.dom.boundingBox)}`,
        `- Estilos computados clave: ${JSON.stringify(comment.dom.computedStyles)}`,
        `- outerHTML:`,
        "```html",
        comment.dom.outerHTML,
        "```"
      );
    }

    if (comment.capturePath) {
      lines.push(
        ``,
        `## Captura visual del elemento (SnapDOM)`,
        `Puedes inspeccionar esta imagen con read_file si necesitas contexto visual exacto: ${comment.capturePath}`
      );
    }

    lines.push(
      ``,
      `## Protocolo de respuesta`,
      `1. Llama a \`canvas_update_comment\` con commentId="${comment.id}" y status="in_progress".`,
      prototype
        ? `2. Aplica el cambio directamente en el frame "${prototype.id}" usando \`canvas_update_prototype\` (o editando \`prototypeFile\`). El canvas recargará en vivo automáticamente.`
        : `2. Aplica el cambio solicitado sobre el canvas.`,
      `3. Al terminar, llama a \`canvas_update_comment\` con commentId="${comment.id}", status="resolved" y un breve reply resumiendo el cambio.`
    );

    return lines.join("\n");
  }

  async dispatchComment(commentId: string): Promise<DispatchResult> {
    const comment = await this.store.getComment(commentId);
    if (!comment) {
      return { dispatched: false, reason: "Comentario no encontrado" };
    }

    const prototype = comment.prototypeId
      ? await this.store.getPrototype(comment.prototypeId)
      : null;

    const targetConversationId =
      prototype?.linkedConversationId ?? comment.linkedConversationId ?? null;

    if (!targetConversationId) {
      const updated = await this.store.updateComment(comment.id, {
        status: "unlinked",
        lastError: "Sin conversación vinculada a este artefacto."
      });
      if (updated) this.onCommentChanged(updated);
      return {
        dispatched: false,
        reason: "Sin artefacto vinculado a una conversación de Antigravity."
      };
    }

    const queued = await this.store.updateComment(comment.id, {
      status: "queued",
      linkedConversationId: targetConversationId,
      lastError: ""
    });
    if (queued) this.onCommentChanged(queued);

    const queueKey = comment.prototypeId || "canvas-global";
    const prev = this.queues.get(queueKey) ?? Promise.resolve();

    const task = prev
      .catch(() => {})
      .then(async () => {
        const latest = await this.store.getComment(comment.id);
        if (!latest) return;

        const inProgress = await this.store.updateComment(comment.id, {
          status: "in_progress"
        });
        if (inProgress) this.onCommentChanged(inProgress);

        if (this.agents && prototype) {
          void this.agents.upsertPresence({
            agentId: `agent-comment-${prototype.id.slice(0, 12)}`,
            name: "Antigravity",
            role: prototype.title,
            status: "editing",
            activity: "Atendiendo comentario…",
            prototypeId: prototype.id,
            x: Math.round(prototype.x + 8 + latest.x),
            y: Math.round(prototype.y + 38 + latest.y)
          });
        }

        const prompt = this.buildCommentPrompt(latest, prototype);
        const title = prototype
          ? `Canvas: ${prototype.title}`
          : `Canvas: Comentario libre`;

        try {
          await this.runAgentApi([
            "send-message",
            `--title=${title}`,
            targetConversationId,
            prompt
          ]);
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          const errored = await this.store.updateComment(comment.id, {
            status: "error",
            lastError: message
          });
          if (errored) this.onCommentChanged(errored);
        }
      });

    this.queues.set(queueKey, task);
    return { dispatched: true, conversationId: targetConversationId };
  }

  async dispatchBatch(commentIds: string[]): Promise<DispatchResult[]> {
    const results: DispatchResult[] = [];
    for (const id of commentIds) {
      results.push(await this.dispatchComment(id));
    }
    return results;
  }

  async dispatchCanvasPrompt(
    conversationId: string | null,
    promptText: string,
    options?: {
      skill?: DesignSkillRef | null;
      designSystem?: DesignSystemRef | null;
      selectedPrototypeId?: string | null;
      targetPrototype?: PrototypeMeta | null;
      attachments?: Array<{ name: string; filePath: string }>;
      curatedReferences?: CuratedReferenceMatch[];
    }
  ): Promise<DispatchResult> {
    const startingNewConversation = !conversationId;
    if (startingNewConversation && !this.isAgentApiAvailable()) {
      return {
        dispatched: false,
        reason: "Esta conversación no está vinculada y agentapi no está disponible en este entorno."
      };
    }

    const prototypes = await this.store.listPrototypes();
    const linkedPrototypes = conversationId
      ? prototypes.filter((p) => p.linkedConversationId === conversationId)
      : [];
    const skill = options?.skill ?? null;
    const designSystem = options?.designSystem ?? null;
    const attachments = options?.attachments ?? [];
    const curatedReferences = options?.curatedReferences ?? [];

    const dsRegistry = new DesignSystemRegistry(this.store);
    const dsTokensSummary = designSystem
      ? await dsRegistry.extractTokensSummary(designSystem.id, 900)
      : null;

    const targetProto = options?.targetPrototype ?? null;
    const selectedProto = options?.selectedPrototypeId
      ? prototypes.find((p) => p.id === options.selectedPrototypeId) ?? null
      : null;

    const fastPathSkillBlock = skill
      ? buildOfficialFastPathSkillBlock({
          primarySkill: skill,
          prompt: promptText,
          viewport: targetProto?.viewport ?? selectedProto?.viewport ?? "desktop"
        })
      : [];

    const lines = [
      `[Riquex Canvas Design — Prompt desde el Canvas]`,
      `conversationId: ${conversationId ?? "(nueva conversación — usa tu conversationId actual en linkedConversationId)"}`,
      `linkedPrototypes: ${
        linkedPrototypes.length > 0
          ? linkedPrototypes.map((p) => `${p.id} ("${p.title}")`).join(", ")
          : "(ninguno aún)"
      }`,
      ...(targetProto
        ? [
            `prototypeId: ${targetProto.id} ("${targetProto.title}")`,
            `prototypeFile: ${this.store.prototypeHtmlPath(targetProto.id)}`,
            `viewport: ${targetProto.viewport} (${targetProto.width}x${targetProto.height})`
          ]
        : []),
      ...(selectedProto
        ? [
            `selectedPrototypeId: ${selectedProto.id} ("${selectedProto.title}")`,
            `selectedPrototypeFile: ${this.store.prototypeHtmlPath(selectedProto.id)}`
          ]
        : []),
      `workspacePrototypesDir: ${this.store.prototypesDir}`,
      `designTokensFile: ${path.join(this.store.designSystemDir, "tokens.css")}`,
      ...(skill
        ? [
            `designSkillId: ${skill.id}`,
            `designSkillName: ${skill.name}`,
            `designSkillFile: ${skill.skillFile}`,
            `designSkillDir: ${skill.skillDir}`
          ]
        : [`designSkill: Libre (sin skill específica)`]),
      ...(designSystem
        ? [
            `designSystemId: ${designSystem.id}`,
            `designSystemName: ${designSystem.name}`,
            `designSystemTokensFile: ${designSystem.tokensFile}`,
            `designSystemTokensUrl: ${designSystem.tokensUrl}`,
            `designSystemDocFile: ${designSystem.docFile}`
          ]
        : []),
      ...(attachments.length > 0
        ? [
            ``,
            `## Imágenes de referencia adjuntas (${attachments.length})`,
            `Inspecciona estas imágenes con \`read_file\` en paralelo antes de diseñar:`,
            ...attachments.map((a, i) => `${i + 1}. ${a.filePath} (${a.name})`)
          ]
        : []),
      ``,
      `## Solicitud del usuario`,
      promptText,
      ...formatCuratedReferencesBlock(curatedReferences),
      ...(dsTokensSummary && designSystem
        ? [
            ``,
            `## Tokens Activos del Design System (${designSystem.name})`,
            "```css",
            dsTokensSummary,
            "```"
          ]
        : []),
      ...fastPathSkillBlock,
      ``,
      `## Ejecución`,
      skill
        ? `1. Aplica directamente las reglas oficiales pre-cargadas arriba (NO gastes turnos extra releyendo skills ya inyectadas inline; solo usa \`read_file\` si necesitas una skill condicional extra).`
        : `1. Diseña con criterio limpio y directo (modo Libre).`,
      ...(designSystem
        ? [
            `   - Respeta el Design System "${designSystem.name}": lee \`designSystemTokensFile\` y \`designSystemDocFile\`, y enlaza \`<link rel="stylesheet" href="${designSystem.tokensUrl}" />\` usando sus variables \`--ds-*\`.`
          ]
        : []),
      targetProto
        ? `2. El frame "${targetProto.id}" ya fue creado en el canvas con la pantalla de carga activa. Escribe el código completo (\`tsx\` + \`headHtml\`, o \`html\`) directamente sobre ESE mismo frame usando \`canvas_update_prototype\` (NUNCA crees un segundo frame duplicado).`
        : selectedProto
          ? `2. Si el usuario pide modificar el frame seleccionado ("${selectedProto.id}"), actualízalo in-place con \`canvas_update_prototype\` (NUNCA crees frames duplicados). Si pide un artefacto nuevo distinto, llama primero a \`canvas_begin_prototype\` y luego rellénalo con \`canvas_update_prototype\`.`
          : `2. Crea el artefacto con \`canvas_create_prototype\` pasando \`tsx\` + \`headHtml\` (o \`html\` completo) y \`linkedConversationId="${conversationId ?? "<tu conversationId actual>"}"\`${skill ? `, \`designSkillId="${skill.id}"\`` : ""}${designSystem ? `, \`designSystemId="${designSystem.id}"\`` : ""}. Para iteraciones posteriores, usa siempre \`canvas_update_prototype\`.`,
      `3. Tras actualizar, revisa los hallazgos estáticos devueltos y ejecuta 1 vez \`canvas_snapshot_prototype\` abriendo \`capturePaths\` + \`mobileCapturePaths\` en paralelo con \`read_file\` para verificar Desktop y Mobile antes de responder.`
    ];

    const title = skill ? `Canvas (${skill.name})` : "Canvas Prompt";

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
   * Dispatches a structured frame design (or multi-skill comparison / redesign) job.
   */
  async dispatchDesignFrames(params: {
    conversationId: string;
    prompt: string;
    mode: "create" | "redesign";
    designSystem?: DesignSystemRef | null;
    curatedReferences?: CuratedReferenceMatch[];
    targets: Array<{
      prototype: PrototypeMeta;
      skill: DesignSkillRef | null;
      designSystem?: DesignSystemRef | null;
      sourcePrototypeId?: string;
    }>;
  }): Promise<DispatchResult> {
    const {
      conversationId,
      prompt,
      mode,
      targets,
      designSystem: sharedDesignSystem,
      curatedReferences = []
    } = params;
    if (targets.length === 0) {
      return { dispatched: false, reason: "No hay frames objetivo para diseñar." };
    }

    const isMulti = targets.length > 1;
    const header = isMulti
      ? `[Riquex Canvas Design — Comparativa Multi-Skill]`
      : mode === "redesign"
        ? `[Riquex Canvas Design — Rediseñar Frame]`
        : `[Riquex Canvas Design — Diseñar Frame]`;

    const dsRegistry = new DesignSystemRegistry(this.store);
    const dsTokensSummary = sharedDesignSystem
      ? await dsRegistry.extractTokensSummary(sharedDesignSystem.id, 900)
      : null;

    const lines: string[] = [
      header,
      `conversationId: ${conversationId}`,
      `mode: ${mode}`,
      `designTokensFile: ${path.join(this.store.designSystemDir, "tokens.css")}`,
      ...(sharedDesignSystem
        ? [
            `designSystemId: ${sharedDesignSystem.id}`,
            `designSystemName: ${sharedDesignSystem.name}`,
            `designSystemTokensFile: ${sharedDesignSystem.tokensFile}`,
            `designSystemTokensUrl: ${sharedDesignSystem.tokensUrl}`,
            `designSystemDocFile: ${sharedDesignSystem.docFile}`
          ]
        : []),
      ``
    ];

    const roster = this.agents
      ? this.agents.buildRosterForTargets(
          targets.map((t) => ({
            id: t.prototype.id,
            title: t.prototype.title,
            roleHint: t.skill?.name || "Libre"
          }))
        )
      : [];
    if (roster.length > 0 && this.agents) {
      void this.agents.seedRosterPresence(
        roster,
        mode === "redesign" ? "Rediseñando frame…" : "Diseñando frame…"
      );
    }

    if (isMulti) {
      lines.push(`## Frames a diseñar lado a lado (${targets.length})`);
      targets.forEach((t, idx) => {
        const htmlFile = this.store.prototypeHtmlPath(t.prototype.id);
        lines.push(
          `${idx + 1}. prototypeId: ${t.prototype.id} ("${t.prototype.title}")`,
          `   - prototypeFile: ${htmlFile}`,
          `   - viewport: ${t.prototype.viewport} (${t.prototype.width}x${t.prototype.height})`,
          t.skill
            ? `   - designSkill: ${t.skill.name} (id: ${t.skill.id})\n   - designSkillFile: ${t.skill.skillFile}\n   - designSkillDir: ${t.skill.skillDir}`
            : `   - designSkill: Libre (sin skill específica)`
        );
      });
      lines.push(...formatMultiAgentRosterBlock(roster));
    } else {
      const t = targets[0];
      const ds = t.designSystem ?? sharedDesignSystem ?? null;
      lines.push(
        `prototypeId: ${t.prototype.id}`,
        `prototypeTitle: "${t.prototype.title}"`,
        `prototypeFile: ${this.store.prototypeHtmlPath(t.prototype.id)}`,
        `viewport: ${t.prototype.viewport} (${t.prototype.width}x${t.prototype.height})`,
        ...(t.sourcePrototypeId
          ? [
              `sourcePrototypeId: ${t.sourcePrototypeId}`,
              `sourcePrototypeFile: ${this.store.prototypeHtmlPath(t.sourcePrototypeId)}`
            ]
          : []),
        ...(t.skill
          ? [
              `designSkillId: ${t.skill.id}`,
              `designSkillName: ${t.skill.name}`,
              `designSkillFile: ${t.skill.skillFile}`,
              `designSkillDir: ${t.skill.skillDir}`
            ]
          : [`designSkill: Libre (sin skill específica)`]),
        ...(ds && !sharedDesignSystem
          ? [
              `designSystemId: ${ds.id}`,
              `designSystemName: ${ds.name}`,
              `designSystemTokensFile: ${ds.tokensFile}`,
              `designSystemTokensUrl: ${ds.tokensUrl}`,
              `designSystemDocFile: ${ds.docFile}`
            ]
          : [])
      );
    }

    const singleFastPathBlock =
      !isMulti && targets[0]?.skill
        ? buildOfficialFastPathSkillBlock({
            primarySkill: targets[0].skill,
            prompt,
            viewport: targets[0].prototype.viewport
          })
        : [];

    lines.push(
      ``,
      `## Brief del usuario`,
      prompt,
      ...formatCuratedReferencesBlock(curatedReferences),
      ...(dsTokensSummary && sharedDesignSystem
        ? [
            ``,
            `## Tokens Activos del Design System (${sharedDesignSystem.name})`,
            "```css",
            dsTokensSummary,
            "```"
          ]
        : []),
      ...singleFastPathBlock,
      ``,
      `## Instrucciones de ejecución`
    );

    if (isMulti) {
      lines.push(
        `1. Lee cada \`designSkillFile\` único listado arriba antes de diseñar su frame correspondiente.`,
        ...(sharedDesignSystem
          ? [
              `   - Respeta además el Design System "${sharedDesignSystem.name}": lee \`designSystemTokensFile\` y \`designSystemDocFile\`, y enlaza \`<link rel="stylesheet" href="${sharedDesignSystem.tokensUrl}" />\` en cada frame.`
            ]
          : []),
        `2. Actualiza cada frame con \`canvas_update_prototype\` siguiendo fielmente la filosofía y estética de SU skill asignada para que el usuario compare diferencias reales lado a lado.`,
        `3. Luego ejecuta \`canvas_snapshot_prototype\` en cada frame y abre las capturas con \`read_file\` para verificar Desktop y Mobile.`
      );
    } else {
      const t = targets[0];
      const ds = t.designSystem ?? sharedDesignSystem ?? null;
      lines.push(
        t.skill
          ? `1. Aplica directamente las reglas oficiales pre-cargadas arriba (NO gastes turnos extra releyendo archivos ya inyectados inline; solo lee condicionales si aplican).`
          : `1. Diseña directamente con criterio limpio y coherente (modo Libre, sin cargar skills extra).`,
        ...(ds
          ? [
              `   - Aplica obligatoriamente el Design System "${ds.name}": lee \`designSystemTokensFile\` (${ds.tokensFile}) y \`designSystemDocFile\` (${ds.docFile}), y enlaza \`<link rel="stylesheet" href="${ds.tokensUrl}" />\` usando sus variables CSS (\`--ds-*\`).`
            ]
          : []),
        mode === "redesign"
          ? `2. Reinterpreta y actualiza "${t.prototype.id}" in-place usando \`canvas_update_prototype\` (\`tsx\` + \`headHtml\`, o \`html\`; no crees frames extra).`
          : `2. Escribe el código completo (\`tsx\` + \`headHtml\`, o \`html\`) directamente sobre el frame "${t.prototype.id}" usando \`canvas_update_prototype\` (el frame ya está visible con su pantalla de carga y recargará en vivo).`,
        `3. Después de actualizar, revisa los hallazgos estáticos devueltos, llama 1 vez a \`canvas_snapshot_prototype("${t.prototype.id}")\` y verifica las capturas con \`read_file\` en paralelo (si \`mustFixBeforeFinish\` es true, corrige y re-verifica).`
      );
    }

    const title = isMulti
      ? `Comparativa (${targets.length} skills)`
      : `${mode === "redesign" ? "Rediseño" : "Diseño"}: ${targets[0].prototype.title}`;

    try {
      await this.runAgentApi([
        "send-message",
        `--title=${title}`,
        conversationId,
        lines.join("\n")
      ]);
      return { dispatched: true, conversationId };
    } catch (err) {
      return {
        dispatched: false,
        reason: err instanceof Error ? err.message : String(err)
      };
    }
  }

  /**
   * Dispatches creation/extraction of a custom Design Skill (`SKILL.md`) from a prompt or existing frame.
   */
  async dispatchCreateSkill(params: {
    conversationId: string;
    skill: DesignSkillDescriptor;
    origin: "prompt" | "frame";
    prompt?: string;
    sourcePrototype?: PrototypeMeta | null;
    exportGlobal?: boolean;
  }): Promise<DispatchResult> {
    const { conversationId, skill, origin, prompt, sourcePrototype, exportGlobal } = params;
    const home = process.env.USERPROFILE || process.env.HOME || "";
    const globalTarget =
      exportGlobal && home
        ? path.join(home, ".claude", "skills", skill.id, "SKILL.md").replace(/\\/g, "/")
        : null;

    const lines: string[] = [
      `[Riquex Canvas Design — Crear Skill]`,
      `conversationId: ${conversationId}`,
      `skillId: ${skill.id}`,
      `skillName: "${skill.name}"`,
      `skillFile: ${skill.skillFile}`,
      `origin: ${origin}`,
      ...(sourcePrototype
        ? [
            `sourcePrototypeId: ${sourcePrototype.id}`,
            `sourcePrototypeTitle: "${sourcePrototype.title}"`,
            `sourcePrototypeFile: ${this.store.prototypeHtmlPath(sourcePrototype.id)}`
          ]
        : []),
      ...(globalTarget ? [`exportGlobalSkillFile: ${globalTarget}`] : []),
      ``,
      `## Brief / Instrucciones del usuario`,
      prompt?.trim() ||
        (sourcePrototype
          ? `Analiza el frame "${sourcePrototype.title}" y extrae su lenguaje visual, tipografía, paleta, composición, ritmo, motion y reglas anti-slop en una skill de diseño reutilizable.`
          : `Diseña una skill de diseño clara, accionable y distintiva llamada "${skill.name}".`),
      ``,
      `## Instrucciones de ejecución`,
      origin === "frame" && sourcePrototype
        ? `1. Lee \`sourcePrototypeFile\` (${this.store.prototypeHtmlPath(sourcePrototype.id)}) para analizar su estructura, CSS, fuentes, paleta, ritmo y detalles de interacción. Si ayuda, llama 1 vez a \`canvas_snapshot_prototype("${sourcePrototype.id}")\` para inspeccionarlo visualmente.`
        : `1. Sintetiza la filosofía visual, reglas tipográficas, sistema de color, composición, microinteracciones y anti-patrones según el brief del usuario.`,
      `2. Escribe el archivo completo directamente en \`skillFile\` (${skill.skillFile}) con frontmatter YAML válido:`,
      "```yaml",
      "---",
      `name: ${JSON.stringify(skill.name)}`,
      `description: "Resumen conciso de 1 línea sobre esta skill de diseño"`,
      `origin: ${origin}`,
      ...(sourcePrototype ? [`sourcePrototypeId: ${JSON.stringify(sourcePrototype.id)}`] : []),
      `status: ready`,
      "---",
      "```",
      `3. Redacta reglas concretas, accionables y sin relleno genérico (estética, tipografía, color y contraste, layout/espaciado, componentes, motion y prohibiciones explícitas con valores medibles en px/rem/OKLCH/WCAG).`,
      ...(globalTarget
        ? [`4. Copia también exactamente el mismo \`SKILL.md\` en \`${globalTarget}\`.`]
        : []),
      `${globalTarget ? "5" : "4"}. **Gate obligatorio de validación:** al guardar \`SKILL.md\`, llama a \`canvas_validate_skill("${skill.id}")\`. Si \`mustFixBeforeFinish\` es \`true\`, corrige TODOS los bloqueantes reportados y vuelve a validar hasta obtener \`ok: true\` antes de responder.`
    ];

    try {
      await this.runAgentApi([
        "send-message",
        `--title=Crear Skill: ${skill.name}`,
        conversationId,
        lines.join("\n")
      ]);
      return { dispatched: true, conversationId };
    } catch (err) {
      return {
        dispatched: false,
        reason: err instanceof Error ? err.message : String(err)
      };
    }
  }

  /**
   * Dispatches creation/extraction of a custom Design System (`tokens.css` + `system.json` + `DESIGN.md` + optional Specimen frame)
   * from a prompt, a live URL (designlang), an existing frame, or 1–6 reference images with real pixel-sampled palette data.
   */
  async dispatchCreateDesignSystem(params: {
    conversationId: string;
    system: DesignSystemDescriptor;
    origin: DesignSystemOrigin;
    prompt?: string;
    sourceUrl?: string | null;
    designlangExtraction?: {
      ok: boolean;
      outputDir: string;
      designLanguageFile?: string;
      variablesCssFile?: string;
      tokensJsonFile?: string;
      note?: string;
    } | null;
    sourcePrototype?: PrototypeMeta | null;
    specimenPrototype?: PrototypeMeta | null;
    referenceImages?: Array<{ name: string; label?: string; filePath: string }>;
    sampledPalette?: SampledImagePalette | null;
  }): Promise<DispatchResult> {
    const {
      conversationId,
      system,
      origin,
      prompt,
      sourceUrl,
      designlangExtraction,
      sourcePrototype,
      specimenPrototype,
      referenceImages = [],
      sampledPalette
    } = params;
    const systemMetaFile = path
      .join(path.dirname(system.tokensFile), "system.json")
      .replace(/\\/g, "/");

    const lines: string[] = [
      `[Riquex Canvas Design — Crear Design System]`,
      `conversationId: ${conversationId}`,
      `designSystemId: ${system.id}`,
      `designSystemName: "${system.name}"`,
      `mode: ${system.mode}`,
      `origin: ${origin}`,
      ...(sourceUrl ? [`sourceUrl: ${sourceUrl}`] : []),
      `tokensFile: ${system.tokensFile}`,
      `tokensUrl: ${system.tokensUrl}`,
      `systemMetaFile: ${systemMetaFile}`,
      `docFile: ${system.docFile}`,
      ...(designlangExtraction?.ok
        ? [
            `designlangOutputDir: ${designlangExtraction.outputDir}`,
            ...(designlangExtraction.designLanguageFile
              ? [`designlangMarkdownFile: ${designlangExtraction.designLanguageFile}`]
              : []),
            ...(designlangExtraction.variablesCssFile
              ? [`designlangVariablesCssFile: ${designlangExtraction.variablesCssFile}`]
              : []),
            ...(designlangExtraction.tokensJsonFile
              ? [`designlangTokensJsonFile: ${designlangExtraction.tokensJsonFile}`]
              : [])
          ]
        : designlangExtraction && !designlangExtraction.ok
          ? [`designlangCliNote: ${designlangExtraction.note || "CLI no devolvió archivos; ejecuta npx --yes designlang o inspecciona la URL directamente."}`]
          : []),
      ...(sourcePrototype
        ? [
            `sourcePrototypeId: ${sourcePrototype.id}`,
            `sourcePrototypeTitle: "${sourcePrototype.title}"`,
            `sourcePrototypeFile: ${this.store.prototypeHtmlPath(sourcePrototype.id)}`
          ]
        : []),
      ...(specimenPrototype
        ? [
            `specimenPrototypeId: ${specimenPrototype.id}`,
            `specimenPrototypeFile: ${this.store.prototypeHtmlPath(specimenPrototype.id)}`
          ]
        : []),
      ...(referenceImages.length > 0
        ? [
            ``,
            `## Imágenes de referencia (${referenceImages.length}) — Ábrelas TODAS en paralelo con read_file`,
            ...referenceImages.map(
              (r, idx) =>
                `${idx + 1}. ${r.filePath}${r.label ? ` [etiqueta: ${r.label}]` : ` (${r.name})`}`
            )
          ]
        : []),
      ...(sampledPalette
        ? [
            ``,
            `## Paleta REAL muestreada de los píxeles (0 adivinanza — úsala como ancla exacta)`,
            `- Modo detectado: ${sampledPalette.detectedMode}`,
            `- Candidatos iniciales: bg=${sampledPalette.bg}, surface=${sampledPalette.surface}, surfaceHigh=${sampledPalette.surfaceHigh}, ink=${sampledPalette.ink}${sampledPalette.ink2 ? `, ink2=${sampledPalette.ink2}` : ""}, accent=${sampledPalette.accent}${sampledPalette.accent2 ? `, accent2=${sampledPalette.accent2}` : ""}`,
            ...(sampledPalette.clusters.length > 0
              ? [
                  `- Clústeres exactos muestreados (% área / luminancia / saturación):`,
                  ...sampledPalette.clusters
                    .slice(0, 12)
                    .map(
                      (c) =>
                        `  * ${c.hex} (${c.areaPct.toFixed(1)}% área, lum=${c.luminance.toFixed(2)}, sat=${c.saturation.toFixed(2)}${c.roleHint ? `, rol sugerido: ${c.roleHint}` : ""})`
                    )
                ]
              : [])
          ]
        : []),
      ``,
      `## Brief / Instrucciones del usuario`,
      prompt?.trim() ||
        (origin === "url" && sourceUrl
          ? `Extrae y sintetiza el Design System real de ${sourceUrl} (paleta exacta, tipografía, radios, sombras, elevación y anatomía de componentes).`
          : origin === "images"
            ? `Analiza fielmente las ${referenceImages.length} imágenes de referencia y extrae su Design System completo (colores exactos anclados en los píxeles muestreados, tipografía y Google Fonts equivalentes, radios, bordes, elevación, espaciado y anatomía de componentes).`
            : sourcePrototype
              ? `Extrae el Design System real del frame "${sourcePrototype.title}" (paleta de colores, superficies, tipografías, escala, radios, bordes y componentes clave) para reutilizarlo en futuros frames.`
              : `Crea un Design System completo, coherente y con contraste WCAG AA+ llamado "${system.name}" en modo ${system.mode}.`),
      ``,
      `## Instrucciones de ejecución`,
      origin === "url" && sourceUrl
        ? designlangExtraction?.ok
          ? `1. **Extracción real desde URL con \`designlang\` (${sourceUrl}):** lee \`designlangMarkdownFile\` y \`designlangVariablesCssFile\` / \`designlangTokensJsonFile\` ya extraídos por el servidor para mapear con exactitud la paleta, tipografía, radios, sombras y componentes reales del sitio a nuestros tokens \`--ds-*\`.`
          : `1. **Extracción desde URL con \`designlang\` (${sourceUrl}):** ejecuta \`npx --yes designlang "${sourceUrl}" --out "${designlangExtraction?.outputDir || path.join(path.dirname(system.tokensFile), "designlang").replace(/\\/g, "/")}"${system.mode === "dark" ? " --dark" : ""}\` para extraer los tokens reales del sitio (si el sitio bloquea automatización, inspecciona su identidad visual y sintetiza los tokens con rigor).`
        : origin === "images"
          ? [
              `1. **Inspección multimodal obligatoria:** abre TODAS las imágenes de referencia listadas arriba en paralelo con \`read_file\`. Ancla los colores en los hex reales muestreados (descartando colores que pertenezcan solo a fotografías dentro de la captura).`,
              referenceImages.length > 1
                ? `   - Separa lo invariante en todas las capturas (tokens globales) de detalles propios de una sola pantalla.`
                : `   - Extrae paleta semántica, tipografía equivalente en Google Fonts con \`@import\`, radios/sombras, densidad, anatomía de componentes y reglas Do / Don't.`
            ].join("\n")
          : origin === "frame" && sourcePrototype
            ? `1. Lee \`sourcePrototypeFile\` (${this.store.prototypeHtmlPath(sourcePrototype.id)}) para extraer sus colores, tipografías, radios, superficies y patrones reales.`
            : `1. Define una identidad visual distintiva y coherente según el brief (paleta con contraste WCAG AA+, tipografía con personalidad, escala, radios y elevación).`,
      `2. Actualiza el Design System usando \`canvas_update_design_system("${system.id}", { tokensCss, designMd, description, mode, status: "ready" })\` (o escribiendo los archivos directamente):`,
      `   - **tokensCss:** incluye \`@import\` de Google Fonts si usa fuentes custom y las variables bajo \`:root\`: \`--ds-bg\`, \`--ds-bg-subtle\`, \`--ds-surface\`, \`--ds-surface-high\`, \`--ds-ink\`, \`--ds-ink-2\`, \`--ds-ink-muted\`, \`--ds-accent\`, \`--ds-on-accent\`, \`--ds-accent-2\`, \`--ds-border\`, \`--ds-border-strong\`, \`--ds-success\`, \`--ds-warn\`, \`--ds-danger\`, \`--ds-radius-sm\`, \`--ds-radius\`, \`--ds-radius-lg\`, \`--ds-shadow-sm\`, \`--ds-shadow-md\`, \`--ds-font-display\`, \`--ds-font-sans\`, \`--ds-font-mono\`. Contraste **WCAG AA >= 4.5:1** en \`ink/bg\`, \`ink/surface\` y \`on-accent/accent\`. (Los swatches de \`preview\` se sincronizan automáticamente desde \`tokensCss\`.)`,
      `   - **designMd (>= 300 chars, 5 pilares semánticos):** (1) Atmósfera y Tema Visual, (2) Paleta y Roles con nombre descriptivo + código exacto \`#hex\`/\`oklch\` + uso funcional, (3) Reglas Tipográficas y escala, (4) Anatomía de Componentes (geometría, radios, elevación), (5) Principios de Layout, Espaciado y Do's & Don'ts.`,
      ...(specimenPrototype
        ? [
            `3. Construye el Style Guide vivo en "${specimenPrototype.id}" usando \`canvas_update_prototype("${specimenPrototype.id}", { html })\`, enlazando \`<link rel="stylesheet" href="${system.tokensUrl}" />\` y mostrando swatches reales con sus códigos, escala tipográfica, botones, inputs, cards, chips y navegación fieles al sistema. Luego llama 1 vez a \`canvas_snapshot_prototype("${specimenPrototype.id}")\` y abre las capturas con \`read_file\`${origin === "images" ? " comparando el Style Guide contra las imágenes originales" : ""}.`
          ]
        : []),
      `${specimenPrototype ? "4" : "3"}. **Gate obligatorio de validación:** llama a \`canvas_validate_design_system("${system.id}")\`. Si \`mustFixBeforeFinish\` es \`true\`, corrige TODOS los bloqueantes y vuelve a validar hasta obtener \`ok: true\` antes de responder.`
    ];

    try {
      await this.runAgentApi([
        "send-message",
        `--title=Design System: ${system.name}`,
        conversationId,
        lines.join("\n")
      ]);
      return { dispatched: true, conversationId };
    } catch (err) {
      return {
        dispatched: false,
        reason: err instanceof Error ? err.message : String(err)
      };
    }
  }

  async dispatchImpeccableCommand(input: ImpeccableRunInput): Promise<DispatchResult> {
    let prototype: PrototypeMeta | null = null;
    if (input.prototypeId) {
      prototype = await this.store.getPrototype(input.prototypeId);
      if (!prototype) {
        return { dispatched: false, reason: "Frame no encontrado." };
      }
    } else if (input.conversationId) {
      const all = await this.store.listPrototypes();
      prototype = all.find((p) => p.linkedConversationId === input.conversationId) ?? null;
    }

    const targetConversationId =
      prototype?.linkedConversationId ??
      (prototype ? null : input.conversationId ?? null);

    if (!targetConversationId) {
      return {
        dispatched: false,
        reason: "Vincula primero este frame al chat para ejecutar comandos de Impeccable."
      };
    }

    let savedCapturePath: string | undefined;
    if (input.captureDataUrl?.startsWith("data:image/png;base64,")) {
      try {
        const base64 = input.captureDataUrl.replace(/^data:image\/png;base64,/, "");
        const fileName = `imp_${Date.now().toString(36)}.png`;
        const absCapture = path.join(this.store.capturesDir, fileName);
        await fs.promises.writeFile(absCapture, Buffer.from(base64, "base64"));
        savedCapturePath = absCapture;
      } catch {
        // Ignore capture write failure
      }
    }

    let deterministicFindings = input.findings;
    if (
      !deterministicFindings &&
      prototype &&
      (input.command === "audit" ||
        input.command === "critique" ||
        input.command === "polish" ||
        input.command === "fix-slop")
    ) {
      const scan = await scanPrototypeWithImpeccable(this.store, prototype);
      deterministicFindings = scan.findings;
    }

    const prompt = formatImpeccableDispatchPrompt({
      input,
      prototype,
      store: this.store,
      savedCapturePath,
      deterministicFindings
    });

    const title = prototype
      ? `Impeccable /${input.command}: ${prototype.title}`
      : `Impeccable /${input.command}`;

    try {
      await this.runAgentApi([
        "send-message",
        `--title=${title}`,
        targetConversationId,
        prompt
      ]);
      return { dispatched: true, conversationId: targetConversationId };
    } catch (err) {
      return {
        dispatched: false,
        reason: err instanceof Error ? err.message : String(err)
      };
    }
  }

  async dispatchVisualReview(
    prototype: PrototypeMeta,
    conversationId: string,
    snapshot: PrototypeSnapshotResult
  ): Promise<DispatchResult> {
    const protoFile = this.store.prototypeHtmlPath(prototype.id);
    const h = snapshot.domHealth;
    const domLines = [
      `- viewport: ${h.viewportWidth}x${h.viewportHeight}, scroll: ${h.scrollWidth}x${h.scrollHeight}`,
      `- mustFixBeforeFinish: ${snapshot.mustFixBeforeFinish ? "SÍ (BLOQUEANTE)" : "no"}`,
      ...(snapshot.blockingReasons.length > 0
        ? [`- blockingReasons: ${snapshot.blockingReasons.join(" | ")}`]
        : []),
      `- horizontalOverflow: ${h.hasHorizontalOverflow ? `SÍ (+${h.overflowAmountPx}px)` : "no"}`,
      ...(h.overflowIssues.length > 0
        ? [
            `- overflowIssues (${h.overflowIssues.length}):`,
            ...h.overflowIssues.map(
              (i) =>
                `  * [${i.kind}] \`${i.selector}\` (+${i.overflowPx}px)${i.detail ? ` — ${i.detail}` : ""}${i.textSnippet ? ` ("${i.textSnippet}")` : ""}`
            )
          ]
        : []),
      ...(h.overlapIssues.length > 0
        ? [
            `- overlapIssues (${h.overlapIssues.length}):`,
            ...h.overlapIssues.map(
              (i) =>
                `  * [${i.kind}] \`${i.selector}\`${i.occluderSelector ? ` tapado por \`${i.occluderSelector}\`` : ""} — ${i.detail}`
            )
          ]
        : []),
      ...(h.contrastIssues.length > 0
        ? [
            `- contrastIssues (${h.contrastIssues.length}):`,
            ...h.contrastIssues.map(
              (i) =>
                `  * \`${i.selector}\`: ratio ${i.ratio}:1 < ${i.required}:1 (fg=${i.fg}, bg=${i.bg})${i.textSnippet ? ` "${i.textSnippet}"` : ""}`
            )
          ]
        : []),
      ...(h.typographyIssues.length > 0
        ? [
            `- typographyIssues (${h.typographyIssues.length}):`,
            ...h.typographyIssues.map(
              (i) => `  * [${i.kind}]${i.selector ? ` \`${i.selector}\`` : ""} — ${i.detail}`
            )
          ]
        : []),
      ...(h.mediaIssues.length > 0
        ? [
            `- mediaIssues (${h.mediaIssues.length}):`,
            ...h.mediaIssues.map((i) => `  * [${i.kind}] \`${i.selector}\` — ${i.detail}`)
          ]
        : []),
      ...(h.invisibleSections.length > 0
        ? [
            `- invisibleSections (${h.invisibleSections.length}):`,
            ...h.invisibleSections.map((i) => `  * \`${i.selector}\` — ${i.detail}`)
          ]
        : []),
      ...(h.scaleIssues.length > 0
        ? [
            `- scaleIssues (${h.scaleIssues.length}):`,
            ...h.scaleIssues.map(
              (i) => `  * [${i.kind}]${i.selector ? ` \`${i.selector}\`` : ""} — ${i.detail}`
            )
          ]
        : []),
      `- brokenImages: ${h.brokenImages.length ? h.brokenImages.join(", ") : "0"}`,
      `- consoleErrors: ${h.consoleErrors.length ? h.consoleErrors.join(" | ") : "0"}`,
      `- smallTouchTargets: ${h.smallTouchTargets}${h.smallTouchTargetSelectors.length ? ` (${h.smallTouchTargetSelectors.join(", ")})` : ""}, emptyLinks: ${h.emptyLinks}`,
      ...(snapshot.responsiveReports && snapshot.responsiveReports.length > 0
        ? [
            ``,
            `## Auditoría Multi-Resolución Automática`,
            ...snapshot.responsiveReports.flatMap((rep) => {
              const linesForRep = [
                `- **${rep.label}** (${rep.width}×${rep.height}): ${rep.ok ? "OK (0 bloqueantes)" : `FALLO (${rep.blockingReasons.join(" | ")})`}`
              ];
              for (const ov of rep.domHealth.overflowIssues) {
                linesForRep.push(
                  `  * [overflow/${ov.kind}] \`${ov.selector}\` (+${ov.overflowPx}px)${ov.detail ? ` — ${ov.detail}` : ""}`
                );
              }
              for (const ol of rep.domHealth.overlapIssues) {
                linesForRep.push(
                  `  * [overlap/${ol.kind}] \`${ol.selector}\`${ol.occluderSelector ? ` tapado por \`${ol.occluderSelector}\`` : ""} — ${ol.detail}`
                );
              }
              for (const sc of rep.domHealth.scaleIssues) {
                linesForRep.push(
                  `  * [scale/${sc.kind}]${sc.selector ? ` \`${sc.selector}\`` : ""} — ${sc.detail}`
                );
              }
              if (rep.key === "mobile" && rep.domHealth.smallTouchTargets > 0) {
                linesForRep.push(
                  `  * [touch] ${rep.domHealth.smallTouchTargets} botones < 44px (${rep.domHealth.smallTouchTargetSelectors.join(", ")})`
                );
              }
              return linesForRep;
            })
          ]
        : []),
      `- impeccableFindings: ${snapshot.impeccableFindingsCount}`,
      ...snapshot.impeccableFindings.map(
        (f) => `  * [${f.antipattern}] ${f.name}${f.line ? ` (L${f.line})` : ""}: ${f.description}`
      )
    ];

    const allCaptures =
      snapshot.capturePaths && snapshot.capturePaths.length > 0
        ? snapshot.capturePaths
        : snapshot.capturePath
          ? [snapshot.capturePath]
          : [];

    const captureSection = [
      ...(allCaptures.length > 1
        ? [
            `captureCount: ${allCaptures.length} (página completa dividida en bandas verticales de arriba a abajo)`,
            ...allCaptures.map((p, idx) => `capturePath_${idx + 1}: ${p}`)
          ]
        : [`capturePath: ${snapshot.capturePath}`]),
      ...(snapshot.mobileCapturePaths?.length
        ? snapshot.mobileCapturePaths.map((p, idx) => `mobileCapturePath_${idx + 1}: ${p}`)
        : []),
      ...(snapshot.compactCapturePaths?.length
        ? snapshot.compactCapturePaths.map((p, idx) => `compact720CapturePath_${idx + 1}: ${p}`)
        : []),
      ...(snapshot.wideCapturePaths?.length
        ? snapshot.wideCapturePaths.map((p, idx) => `wide2KCapturePath_${idx + 1}: ${p}`)
        : [])
    ];

    const prompt = [
      `[Riquex Canvas Design — Revisión Visual]`,
      `prototypeId: ${prototype.id}`,
      `prototypeTitle: ${prototype.title}`,
      `prototypeFile: ${protoFile}`,
      ...captureSection,
      ``,
      `## Auditoría en Vivo del Navegador + Impeccable`,
      ...domLines,
      ``,
      `Inspecciona visualmente TODAS las capturas listadas arriba con \`read_file\` (en paralelo).`,
      snapshot.mustFixBeforeFinish
        ? `**OBLIGATORIO (\`mustFixBeforeFinish: true\`):** Corrige TODOS los selectores y hallazgos bloqueantes reportados arriba usando \`canvas_update_prototype("${prototype.id}", { html })\`, y luego ejecuta \`canvas_snapshot_prototype("${prototype.id}")\` para confirmar que los defectos bajaron a 0 antes de responder.`
        : `Si ves fallos reales de diseño, alineación, contraste, corte/overflow o jerarquía, corrígelos con \`canvas_update_prototype("${prototype.id}", { html })\` y responde de forma concisa qué ajustaste. Si todo se ve impecable, confírmalo brevemente.`
    ].join("\n");

    try {
      await this.runAgentApi([
        "send-message",
        `--title=Revisión visual: ${prototype.title}`,
        conversationId,
        prompt
      ]);
      return { dispatched: true, conversationId };
    } catch (err) {
      return {
        dispatched: false,
        reason: err instanceof Error ? err.message : String(err)
      };
    }
  }

  async dispatchClarificationAnswers(
    session: ClarificationSession,
    skipped = false
  ): Promise<DispatchResult> {
    const conversationId = session.conversationId;
    if (!conversationId) {
      return {
        dispatched: false,
        reason: "Esta sesión de clarificación no tiene conversación vinculada."
      };
    }

    const answerLines = skipped
      ? [
          `- El usuario eligió **"Decide tú (saltar)"**: toma decisiones opinadas, coherentes y de alto criterio para cualquier detalle abierto y ejecuta el diseño de inmediato sin hacer más preguntas.`
        ]
      : session.answers.map((a, idx) => {
          const parts: string[] = [];
          if (a.selectedLabels.length > 0) parts.push(a.selectedLabels.join(", "));
          if (a.customText?.trim()) parts.push(a.customText.trim());
          return `${idx + 1}. **${a.question}** → ${parts.join(" · ") || "(sin respuesta)"}`;
        });

    const lines: string[] = [
      `[Riquex Canvas Design — Respuestas de Clarificación]`,
      `clarificationId: ${session.id}`,
      `conversationId: ${conversationId}`,
      `targetKind: ${session.targetKind}`,
      ...(session.targetId ? [`targetId: ${session.targetId}`] : []),
      ...(session.designSkillId ? [`designSkillId: ${session.designSkillId}`] : []),
      ...(session.designSystemId ? [`designSystemId: ${session.designSystemId}`] : []),
      ...(session.originalPrompt
        ? [``, `## Solicitud original`, session.originalPrompt]
        : []),
      ``,
      skipped ? `## Decisión del usuario` : `## Respuestas del usuario`,
      ...answerLines,
      ``,
      `## Siguiente paso`,
      `Con este brief completo, ejecuta ahora el diseño (${session.targetKind}) y pasa el Gate correspondiente (\`canvas_snapshot_prototype\` para frame, \`canvas_validate_design_system\` para Design System o \`canvas_validate_skill\` para skill). No vuelvas a pedir clarificación.`
    ];

    try {
      await this.runAgentApi([
        "send-message",
        `--title=Clarificación: ${session.title}`,
        conversationId,
        lines.join("\n")
      ]);
      return { dispatched: true, conversationId };
    } catch (err) {
      return {
        dispatched: false,
        reason: err instanceof Error ? err.message : String(err)
      };
    }
  }
}
