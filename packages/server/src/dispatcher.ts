import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  CanvasComment,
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
import { CanvasStore } from "./store.js";
import type { ResolvedWorkflowPlan } from "./workflows.js";

export interface DispatchResult {
  dispatched: boolean;
  reason?: string;
  conversationId?: string;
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
      `1. Si tienes las herramientas MCP de \`riquex-canvas\`, llama a \`canvas_update_comment\` con commentId="${comment.id}" y status="in_progress".`,
      `2. Edita directamente el archivo del prototipo indicado arriba (el canvas se recargará en vivo automáticamente al guardar).`,
      `3. Al terminar, llama a \`canvas_update_comment\` con commentId="${comment.id}", status="resolved" y un breve reply resumiendo el cambio.`
    );

    return lines.join("\n");
  }

  /**
   * Strict Guardrail:
   * Only dispatches to Antigravity when the prototype/comment has an explicit linkedConversationId.
   * If no artifact/prototype is linked to a conversation, NOTHING happens.
   */
  async dispatchComment(commentId: string): Promise<DispatchResult> {
    const comment = await this.store.getComment(commentId);
    if (!comment) {
      return { dispatched: false, reason: "Comentario no encontrado" };
    }

    const prototype = comment.prototypeId
      ? await this.store.getPrototype(comment.prototypeId)
      : null;

    // Resolve linked conversation strictly from prototype or comment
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

    // Serialize execution per prototypeId to prevent conflicting concurrent file edits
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
      workflowPlan?: ResolvedWorkflowPlan | null;
      designSystem?: DesignSystemRef | null;
      selectedPrototypeId?: string | null;
      attachments?: Array<{ name: string; filePath: string }>;
    }
  ): Promise<DispatchResult> {
    if (!conversationId) {
      return {
        dispatched: false,
        reason: "Esta conversación no está vinculada. Vincula una conversación para generar o editar artefactos."
      };
    }

    const prototypes = await this.store.listPrototypes();
    const linkedPrototypes = prototypes.filter((p) => p.linkedConversationId === conversationId);
    const skill = options?.skill ?? null;
    const wf = options?.workflowPlan ?? null;
    const designSystem = options?.designSystem ?? null;
    const attachments = options?.attachments ?? [];

    const lines = [
      wf
        ? `[Riquex Canvas Design — Flujo de Diseño]`
        : `[Riquex Canvas Design — Prompt desde el Canvas]`,
      `conversationId: ${conversationId}`,
      `linkedPrototypes: ${
        linkedPrototypes.length > 0
          ? linkedPrototypes.map((p) => `${p.id} ("${p.title}")`).join(", ")
          : "(ninguno aún — puedes crear el primero con canvas_create_prototype)"
      }`,
      ...(options?.selectedPrototypeId
        ? [`selectedPrototypeId: ${options.selectedPrototypeId}`]
        : []),
      `workspacePrototypesDir: ${this.store.prototypesDir}`,
      `designTokensFile: ${path.join(this.store.designSystemDir, "tokens.css")}`,
      ...(wf
        ? [
            `workflowId: ${wf.workflowId} ("${wf.workflowName}")`,
            `register: ${wf.register}`,
            `recommendedViewport: ${wf.recommendedViewport}`,
            ...(wf.classification
              ? [`autoRoutingReason: ${wf.classification.reason}`]
              : []),
            ...(wf.primarySkill
              ? [
                  `primarySkillId: ${wf.primarySkill.id}`,
                  `primarySkillName: ${wf.primarySkill.name}`,
                  `primarySkillFile: ${wf.primarySkill.skillFile}`,
                  ...(wf.primaryReferenceFile
                    ? [`primaryReferenceFile: ${wf.primaryReferenceFile}`]
                    : [])
                ]
              : []),
            ...(wf.secondarySkill
              ? [
                  `secondarySkillId: ${wf.secondarySkill.id}`,
                  `secondarySkillFile: ${wf.secondarySkill.skillFile}`,
                  ...(wf.secondaryReferenceFile
                    ? [`secondaryReferenceFile: ${wf.secondaryReferenceFile}`]
                    : [])
                ]
              : []),
            ...(wf.qaReferenceFile ? [`qaReferenceFile: ${wf.qaReferenceFile}`] : []),
            `useMobbinPatterns: ${wf.useMobbinPatterns ? "true" : "false"}`
          ]
        : skill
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
            `Inspecciona estas imágenes con \`read_file\` en paralelo antes de diseñar o responder:`,
            ...attachments.map((a, i) => `${i + 1}. ${a.filePath} (${a.name})`)
          ]
        : []),
      ``,
      `## Solicitud del usuario`,
      promptText,
      ...(wf
        ? [
            ``,
            `## Reglas del Flujo (${wf.workflowName})`,
            ...wf.platformRules.map((r) => `- ${r}`),
            ``,
            `## Clichés IA estrictamente prohibidos`,
            ...wf.forbiddenCliches.map((c) => `- NO: ${c}`),
            ...(wf.useMobbinPatterns
              ? [
                  ``,
                  `## Referencias de apps reales (Mobbin)`,
                  `- Consulta brevemente patrones de UX/layout en producción con Mobbin (\`search_screens\` / \`search_flows\`) para la ergonomía y jerarquía de la pantalla, manteniendo tu propia identidad visual.`
                ]
              : [])
          ]
        : []),
      ``,
      [
        attachments.length > 0
          ? `Abre primero todas las imágenes adjuntas con \`read_file\` para tomar su referencia visual exacta.`
          : "",
        wf
          ? `Ejecuta el flujo en orden: (0) define un Contrato Visual interno de 6 líneas (registro ${wf.register}, referencia real del sector, paleta OKLCH, par tipográfico, copy realista y 3 clichés prohibidos); (1) lee ${wf.primaryReferenceFile ? `\`primaryReferenceFile\` (${wf.primaryReferenceFile}) y \`primarySkillFile\`` : wf.primarySkill ? `\`primarySkillFile\` (${wf.primarySkill.skillFile})` : "tu criterio limpio"}; (2) ${designSystem ? `prioriza al 100% los colores, superficies, fuentes y radios del Design System "${designSystem.name}" enlazando \`${designSystem.tokensUrl}\`` : "construye el diseño sin patrones genéricos de IA"}; (3) tras guardar, ejecuta \`canvas_snapshot_prototype\` y revisa las capturas + \`domHealth\` + \`antiSlopReport\`. Si \`mustFixBeforeFinish\` es true, corrige TODOS los selectores reportados y confirma con un re-snapshot en 0 defectos antes de responder.`
          : skill
            ? `Lee \`designSkillFile\` (${skill.skillFile}) antes de diseñar y sigue sus directrices.`
            : `Diseña con criterio limpio y directo (sin cargar skills adicionales).`,
        !wf && designSystem
          ? `Usa el Design System "${designSystem.name}": lee \`designSystemTokensFile\` (${designSystem.tokensFile}) y \`designSystemDocFile\` (${designSystem.docFile}), y enlaza \`<link rel="stylesheet" href="${designSystem.tokensUrl}" />\` en el HTML.`
          : "",
        `Usa \`canvas_create_prototype\` (pasando linkedConversationId="${conversationId}"${wf ? `, workflowId="${wf.workflowId}"` : ""}${wf?.primarySkill ? `, designSkillId="${wf.primarySkill.id}"` : skill ? `, designSkillId="${skill.id}"` : ""}${designSystem ? `, designSystemId="${designSystem.id}"` : ""}) si vas a crear un frame nuevo, o edita el archivo HTML del prototipo seleccionado.`
      ]
        .filter(Boolean)
        .join(" ")
    ];

    try {
      await this.runAgentApi([
        "send-message",
        `--title=${wf ? `Flujo: ${wf.shortLabel}` : skill ? `Canvas (${skill.name})` : "Canvas Prompt"}`,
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
   * Dispatches a structured role-separated Design Workflow (1 frame or 3 exploratory frames)
   * with Phase 0 Visual Contract, single primary Art Director skill, platform constraints,
   * and mandatory Live Browser + Anti-Slop verification gate.
   */
  async dispatchWorkflowFrames(params: {
    conversationId: string;
    prompt: string;
    plan: ResolvedWorkflowPlan;
    designSystem?: DesignSystemRef | null;
    targets: PrototypeMeta[];
  }): Promise<DispatchResult> {
    const { conversationId, prompt, plan, designSystem, targets } = params;
    if (targets.length === 0) {
      return { dispatched: false, reason: "No hay frames objetivo para diseñar." };
    }

    const isExplore = targets.length > 1;
    const lines: string[] = [
      `[Riquex Canvas Design — Flujo de Diseño]`,
      `conversationId: ${conversationId}`,
      `workflowId: ${plan.workflowId} ("${plan.workflowName}")`,
      `register: ${plan.register}`,
      ...(plan.classification
        ? [`autoRoutingReason: ${plan.classification.reason}`]
        : []),
      `designTokensFile: ${path.join(this.store.designSystemDir, "tokens.css")}`,
      ...(plan.primarySkill
        ? [
            `primarySkillId: ${plan.primarySkill.id}`,
            `primarySkillName: ${plan.primarySkill.name}`,
            `primarySkillFile: ${plan.primarySkill.skillFile}`,
            ...(plan.primaryReferenceFile
              ? [`primaryReferenceFile: ${plan.primaryReferenceFile}`]
              : [])
          ]
        : []),
      ...(plan.secondarySkill
        ? [
            `secondarySkillId: ${plan.secondarySkill.id}`,
            `secondarySkillName: ${plan.secondarySkill.name}`,
            `secondarySkillFile: ${plan.secondarySkill.skillFile}`,
            ...(plan.secondaryReferenceFile
              ? [`secondaryReferenceFile: ${plan.secondaryReferenceFile}`]
              : [])
          ]
        : []),
      ...(plan.qaReferenceFile ? [`qaReferenceFile: ${plan.qaReferenceFile}`] : []),
      `useMobbinPatterns: ${plan.useMobbinPatterns ? "true" : "false"}`,
      ...(designSystem
        ? [
            `designSystemId: ${designSystem.id}`,
            `designSystemName: ${designSystem.name}`,
            `designSystemTokensFile: ${designSystem.tokensFile}`,
            `designSystemTokensUrl: ${designSystem.tokensUrl}`,
            `designSystemDocFile: ${designSystem.docFile}`
          ]
        : []),
      ``
    ];

    if (isExplore) {
      lines.push(`## Frames de Exploración (${targets.length} direcciones ortogonales)`);
      targets.forEach((p, idx) => {
        lines.push(
          `${idx + 1}. prototypeId: ${p.id} ("${p.title}")`,
          `   - prototypeFile: ${this.store.prototypeHtmlPath(p.id)}`,
          `   - viewport: ${p.viewport} (${p.width}x${p.height})`
        );
      });
    } else {
      const p = targets[0];
      lines.push(
        `prototypeId: ${p.id}`,
        `prototypeTitle: "${p.title}"`,
        `prototypeFile: ${this.store.prototypeHtmlPath(p.id)}`,
        `viewport: ${p.viewport} (${p.width}x${p.height})`
      );
    }

    lines.push(
      ``,
      `## Brief del usuario`,
      prompt,
      ``,
      `## Reglas específicas del flujo (${plan.workflowName})`,
      ...plan.platformRules.map((r) => `- ${r}`),
      ``,
      `## Clichés de IA estrictamente prohibidos`,
      ...plan.forbiddenCliches.map((c) => `- NO: ${c}`),
      ...(plan.useMobbinPatterns
        ? [
            ``,
            `## Patrones de apps reales (Mobbin activado)`,
            `- Antes de maquetar, consulta 2–3 patrones reales en Mobbin (\`search_screens\` / \`search_flows\`) para inspirarte en la ergonomía e interacción real del producto (manteniendo tu propia identidad visual).`
          ]
        : []),
      ``,
      `## Protocolo obligatorio de ejecución`,
      `0. **Fase 0 (Contrato Visual, 6 líneas mentales antes de escribir HTML):** fija registro (${plan.register}), referencia real del sector, paleta OKLCH anclada, par tipográfico con intención, copy 100% realista y 3 clichés prohibidos.`,
      plan.primarySkill
        ? `1. **Director de Arte único:** lee \`primarySkillFile\` (${plan.primarySkill.skillFile})${plan.primaryReferenceFile ? ` y \`primaryReferenceFile\` (${plan.primaryReferenceFile})` : ""}.${plan.secondarySkill ? ` Si aporta a la estructura del dominio, consulta puntualmente ${plan.secondaryReferenceFile || plan.secondarySkill.skillFile} sin contradecir la estética del director primario.` : ""}`
        : `1. Diseña con dirección visual propia y limpia.`,
      ...(designSystem
        ? [
            `   - **Prioridad absoluta al Design System "${designSystem.name}":** lee \`designSystemTokensFile\` (${designSystem.tokensFile}) y \`designSystemDocFile\` (${designSystem.docFile}), enlaza \`<link rel="stylesheet" href="${designSystem.tokensUrl}" />\` en \`<head>\` y construye toda la UI con sus variables \`--ds-*\`.`
          ]
        : []),
      isExplore
        ? `2. Escribe cada uno de los ${targets.length} archivos \`prototypeFile\` con direcciones visuales y estructurales realmente distintas (NO clones recoloreados).`
        : `2. Escribe el HTML completo, autocontenido y funcional directamente en \`prototypeFile\`.`,
      `3. **Gate obligatorio (Navegador Real + Anti-Slop):** tras guardar ${isExplore ? "cada frame" : "el frame"}, llama a \`canvas_snapshot_prototype\` y abre TODAS las capturas en \`capturePaths\` con \`read_file\` en paralelo.`,
      `4. **Candado \`mustFixBeforeFinish\`:** si el resultado devuelve \`mustFixBeforeFinish: true\` (desbordamientos/recortes, solapamientos, contraste WCAG < 4.5:1, fuentes caídas, imágenes rotas/deformadas, secciones en opacity:0, targets pequeños en mobile o hallazgos Anti-Slop P0), **NO des el trabajo por terminado** — corrige cada selector reportado en \`prototypeFile\` y ejecuta 1 re-snapshot de confirmación hasta que queden 0 defectos bloqueantes.`
    );

    const title = isExplore
      ? `Explorar ×${targets.length}: ${targets[0].title.replace(/\s+—.*$/, "")}`
      : `${plan.shortLabel}: ${targets[0].title}`;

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
   * Dispatches a structured frame design (or multi-skill comparison / redesign) job
   * referencing only the chosen skillFile path(s) to minimize token usage.
   */
  async dispatchDesignFrames(params: {
    conversationId: string;
    prompt: string;
    mode: "create" | "redesign";
    designSystem?: DesignSystemRef | null;
    targets: Array<{
      prototype: PrototypeMeta;
      skill: DesignSkillRef | null;
      designSystem?: DesignSystemRef | null;
      sourcePrototypeId?: string;
    }>;
  }): Promise<DispatchResult> {
    const { conversationId, prompt, mode, targets, designSystem: sharedDesignSystem } = params;
    if (targets.length === 0) {
      return { dispatched: false, reason: "No hay frames objetivo para diseñar." };
    }

    const isMulti = targets.length > 1;
    const header = isMulti
      ? `[Riquex Canvas Design — Comparativa Multi-Skill]`
      : mode === "redesign"
        ? `[Riquex Canvas Design — Rediseñar Frame]`
        : `[Riquex Canvas Design — Diseñar Frame]`;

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

    lines.push(``, `## Brief del usuario`, prompt, ``, `## Instrucciones de ejecución`);
    if (isMulti) {
      lines.push(
        `1. Lee cada \`designSkillFile\` único listado arriba antes de diseñar su frame correspondiente.`,
        ...(sharedDesignSystem
          ? [
              `   - Respeta además el Design System "${sharedDesignSystem.name}": lee \`designSystemTokensFile\` y \`designSystemDocFile\`, y enlaza \`<link rel="stylesheet" href="${sharedDesignSystem.tokensUrl}" />\` en cada frame.`
            ]
          : []),
        `2. Diseña cada \`prototypeFile\` siguiendo estrictamente la filosofía y estética de SU skill asignada para que el usuario pueda comparar las diferencias reales lado a lado en el canvas.`,
        `3. Al guardar cada HTML, el canvas recargará automáticamente el frame en vivo. Luego ejecuta \`canvas_snapshot_prototype\` para verificar visualmente cada frame.`
      );
    } else {
      const t = targets[0];
      const ds = t.designSystem ?? sharedDesignSystem ?? null;
      lines.push(
        t.skill
          ? `1. Lee obligatoriamente \`designSkillFile\` (${t.skill.skillFile}) y sigue estrictamente su metodología y dirección estética.`
          : `1. Diseña directamente con criterio limpio y coherente (modo Libre, sin cargar skills extra).`,
        ...(ds
          ? [
              `   - Aplica obligatoriamente el Design System "${ds.name}": lee \`designSystemTokensFile\` (${ds.tokensFile}) y \`designSystemDocFile\` (${ds.docFile}), y enlaza \`<link rel="stylesheet" href="${ds.tokensUrl}" />\` en el \`<head>\` usando sus variables CSS (\`--ds-*\`).`
            ]
          : []),
        mode === "redesign"
          ? `2. Lee el contenido actual de \`prototypeFile\` y rediséñalo por completo aplicando la dirección indicada y el brief del usuario, guardando el resultado directamente en \`prototypeFile\`.`
          : `2. Escribe el HTML completo y funcional directamente sobre \`prototypeFile\` (el frame ya fue creado y vinculado en el canvas; al guardar recargará en vivo).`,
        `3. Después de guardar, llama 1 vez a \`canvas_snapshot_prototype("${t.prototype.id}")\` y verifica las capturas con \`read_file\` antes de responder.`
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
      `3. Redacta reglas concretas, accionables y sin relleno genérico (estética, tipografía, color y contraste, layout/espaciado, componentes, motion y prohibiciones).`,
      ...(globalTarget
        ? [`4. Copia también exactamente el mismo \`SKILL.md\` en \`${globalTarget}\`.`]
        : [])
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
   * from a prompt, an existing frame, or 1–6 reference images with real pixel-sampled palette data.
   */
  async dispatchCreateDesignSystem(params: {
    conversationId: string;
    system: DesignSystemDescriptor;
    origin: DesignSystemOrigin;
    prompt?: string;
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
      `tokensFile: ${system.tokensFile}`,
      `tokensUrl: ${system.tokensUrl}`,
      `systemMetaFile: ${systemMetaFile}`,
      `docFile: ${system.docFile}`,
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
        (origin === "images"
          ? `Analiza fielmente las ${referenceImages.length} imágenes de referencia y extrae su Design System completo (colores exactos anclados en los píxeles muestreados, tipografía y Google Fonts equivalentes, radios, bordes, elevación, espaciado y anatomía de componentes).`
          : sourcePrototype
            ? `Extrae el Design System real del frame "${sourcePrototype.title}" (paleta de colores, superficies, tipografías, escala, radios, bordes y componentes clave) para reutilizarlo en futuros frames.`
            : `Crea un Design System completo, coherente y con contraste WCAG AA+ llamado "${system.name}" en modo ${system.mode}.`),
      ``,
      `## Instrucciones de ejecución`,
      origin === "images"
        ? [
            `1. **Inspección multimodal obligatoria:** abre TODAS las imágenes de referencia listadas arriba en paralelo con \`read_file\`.`,
            `   - Ancla tus colores en los **hex reales muestreados** arriba (descarta colores que pertenezcan únicamente a fotografías o ilustraciones dentro de la captura).`,
            referenceImages.length > 1
              ? `   - **Síntesis multi-imagen:** separa lo invariante que define al sistema en todas las capturas (tokens globales) de detalles propios de una sola pantalla.`
              : `   - Extrae las 6 dimensiones completas: (a) paleta semántica + bordes + estados, (b) tipografía y Google Font real equivalente con \`@import\`, (c) radios y elevación/sombras, (d) ritmo espacial y densidad, (e) anatomía de componentes vistos (botones, inputs, cards, chips, navegación), (f) reglas Do / Don't.`
          ].join("\n")
        : origin === "frame" && sourcePrototype
          ? `1. Lee \`sourcePrototypeFile\` (${this.store.prototypeHtmlPath(sourcePrototype.id)}) para extraer sus colores, tipografías, radios, superficies y patrones reales.`
          : `1. Define una identidad visual distintiva y coherente según el brief (paleta con contraste WCAG AA+, tipografía con personalidad, escala, radios y elevación).`,
      `2. Escribe \`tokensFile\` (${system.tokensFile}) incluyendo \`@import\` de las Google Fonts necesarias y variables CSS limpias bajo \`:root\`: \`--ds-bg\`, \`--ds-bg-subtle\`, \`--ds-surface\`, \`--ds-surface-high\`, \`--ds-ink\`, \`--ds-ink-2\`, \`--ds-ink-muted\`, \`--ds-accent\`, \`--ds-on-accent\`, \`--ds-accent-2\`, \`--ds-border\`, \`--ds-border-strong\`, \`--ds-success\`, \`--ds-warn\`, \`--ds-danger\`, \`--ds-radius-sm\`, \`--ds-radius\`, \`--ds-radius-lg\`, \`--ds-shadow-sm\`, \`--ds-shadow-md\`, \`--ds-font-display\`, \`--ds-font-sans\`, \`--ds-font-mono\`. Garantiza contraste **WCAG AA >= 4.5:1** en \`ink/bg\`, \`ink/surface\` y \`on-accent/accent\`.`,
      `3. Actualiza \`systemMetaFile\` (${systemMetaFile}) conservando \`referenceImages\` y \`sampledPalette\`, poniendo \`"status": "ready"\`, una \`"description"\` clara de 1 frase y los valores reales exactos en \`"preview"\` (\`bg\`, \`surface\`, \`ink\`, \`accent\`, \`accent2\`, \`fontDisplay\`, \`fontSans\`, \`fontMono\`, \`radius\` en hex/CSS válidos).`,
      `4. Escribe \`docFile\` (${system.docFile}) con la especificación completa: paleta con roles, escala tipográfica, geometría/sombras, densidad, anatomía de componentes y Do's & Don'ts.`,
      ...(specimenPrototype
        ? [
            `5. Construye el frame Style Guide vivo en \`specimenPrototypeFile\` (${this.store.prototypeHtmlPath(specimenPrototype.id)}), enlazando \`<link rel="stylesheet" href="${system.tokensUrl}" />\` y mostrando swatches reales con sus códigos, escala tipográfica, botones, inputs, cards, chips y navegación fieles al sistema. Al guardar, llama 1 vez a \`canvas_snapshot_prototype("${specimenPrototype.id}")\` y abre las capturas con \`read_file\`${origin === "images" ? " comparando visualmente el Style Guide contra las imágenes de referencia; si notas desviación de tono, radios o atmósfera, ajusta `tokens.css` y el Style Guide antes de cerrar" : " para verificarlo visualmente"}.`
          ]
        : [])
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

  /**
   * Dispatches an Impeccable skill command (`/audit`, `/critique`, `/polish`, `/variants`, etc.)
   * strictly gated to a linked conversation.
   */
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

  /**
   * Dispatches a compact, low-token visual review with pre-captured JPEG slices
   * + 7-dimension live browser DOM health report + Anti-Slop report.
   */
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
      `- brokenImages: ${h.brokenImages.length ? h.brokenImages.join(", ") : "0"}`,
      `- consoleErrors: ${h.consoleErrors.length ? h.consoleErrors.join(" | ") : "0"}`,
      `- smallTouchTargets: ${h.smallTouchTargets}${h.smallTouchTargetSelectors.length ? ` (${h.smallTouchTargetSelectors.join(", ")})` : ""}, emptyLinks: ${h.emptyLinks}`,
      `- impeccableFindings: ${snapshot.impeccableFindingsCount}`,
      ...(snapshot.antiSlopReport
        ? [
            `- antiSlopScore: ${snapshot.antiSlopReport.score}/100 (P0=${snapshot.antiSlopReport.p0Count}, P1=${snapshot.antiSlopReport.p1Count})`,
            ...snapshot.antiSlopReport.findings.map(
              (f) =>
                `  * [${f.severity}/${f.category}] ${f.name}${f.line ? ` (L${f.line})` : ""}: ${f.description}`
            )
          ]
        : [])
    ];

    const allCaptures =
      snapshot.capturePaths && snapshot.capturePaths.length > 0
        ? snapshot.capturePaths
        : snapshot.capturePath
          ? [snapshot.capturePath]
          : [];

    const captureSection =
      allCaptures.length > 1
        ? [
            `captureCount: ${allCaptures.length} (página completa dividida en bandas verticales de arriba a abajo)`,
            ...allCaptures.map((p, idx) => `capturePath_${idx + 1}: ${p}`)
          ]
        : [`capturePath: ${snapshot.capturePath}`];

    const prompt = [
      `[Riquex Canvas Design — Revisión Visual]`,
      `prototypeId: ${prototype.id}`,
      `prototypeTitle: ${prototype.title}`,
      `prototypeFile: ${protoFile}`,
      ...captureSection,
      ``,
      `## Auditoría en Vivo del Navegador + Anti-Slop (0 tokens)`,
      ...domLines,
      ``,
      `Inspecciona visualmente TODAS las capturas listadas arriba con \`read_file\` (en paralelo) para ver la página completa de arriba a abajo.`,
      snapshot.mustFixBeforeFinish
        ? `**OBLIGATORIO (\`mustFixBeforeFinish: true\`):** Corrige TODOS los selectores y hallazgos bloqueantes reportados arriba directamente en \`prototypeFile\`, y luego ejecuta \`canvas_snapshot_prototype("${prototype.id}")\` para confirmar que los defectos bajaron a 0 antes de responder.`
        : `Si ves fallos reales de diseño, alineación, contraste, corte/overflow o jerarquía, corrígelos directamente en \`prototypeFile\` y responde de forma concisa qué ajustaste. Si todo se ve impecable, confírmalo brevemente.`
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
}
