import type {
  ComplexityClassification,
  ConcreteWorkflowId,
  DesignSystemOrigin,
  ImpeccableCommand
} from "@riquex/shared";

export interface ComplexityTaskInput {
  kind:
    | "comment"
    | "canvas-prompt"
    | "workflow"
    | "design-frame"
    | "redesign-frame"
    | "impeccable"
    | "create-design-system"
    | "create-skill"
    | "clarification-resume";
  prompt?: string;
  hasDomAnchor?: boolean;
  hasSelectedPrototype?: boolean;
  workflowId?: ConcreteWorkflowId | null;
  frameCount?: number;
  attachmentCount?: number;
  designSystemOrigin?: DesignSystemOrigin;
  impeccableCommand?: ImpeccableCommand;
}

const TRIVIAL_EDIT_RE =
  /\b(cambia(r)? el texto|cambiar texto|typo|errata|ortograf|color|fondo|padding|margin|margen|tama[nñ]o|fuente|font|negrita|bold|borde|border|radius|redonde|oculta|quita|elimina este|borra este|renombra|traduce|ajusta el|sube el|baja el|mueve|centra|alinea|change text|rename|fix typo|make it (bigger|smaller|bolder|lighter|darker|green|blue|red|white|black))\b/i;

const MAJOR_REDESIGN_RE =
  /\b(redise[nñ]a|desde cero|reconstruye|nueva pantalla|nuevo frame|crea(r)? (un|una)|landing|dashboard|aplicaci[oó]n|app completa|sistema completo|awwwards|3 direcciones|3 propuestas|arquitectura|from scratch|redesign|full page|entire page|build a)\b/i;

const MULTI_FRAME_PROMPT_RE =
  /\b([2-9]\s+(pantallas|frames|vistas|variantes|propuestas|direcciones|screens|pages|views|variants)|varias pantallas|multiples (pantallas|frames|vistas)|flujo completo|landing y (dashboard|login|pricing)|login y (dashboard|registro)|3x|x3|comparativa)\b/i;

const LIGHT_IMPECCABLE_COMMANDS = new Set<ImpeccableCommand>([
  "clarify",
  "quieter",
  "bolder",
  "polish",
  "typeset",
  "colorize"
]);

const HEAVY_IMPECCABLE_COMMANDS = new Set<ImpeccableCommand>([
  "audit",
  "critique",
  "variants",
  "craft",
  "overdrive"
]);

/**
 * 0-token, deterministic task complexity classifier.
 * Routes routine / targeted edits to Gemini 4 Hydrogen (flash / flash_lite)
 * with Zero-Bloat prompts, balanced work to the active model (inherit),
 * and high-judgment creative / multi-image / multi-frame work to Gemini 4 Neon (pro).
 */
export function classifyTaskComplexity(
  input: ComplexityTaskInput
): ComplexityClassification {
  const text = (input.prompt ?? "").trim();
  const normalized = text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  const attachments = input.attachmentCount ?? 0;
  const frameCount = input.frameCount ?? 1;
  const useMultiAgent =
    frameCount > 1 ||
    input.workflowId === "explore-3x" ||
    input.impeccableCommand === "variants" ||
    ((input.kind === "canvas-prompt" || input.kind === "workflow" || input.kind === "design-frame") &&
      MULTI_FRAME_PROMPT_RE.test(normalized));

  const out = (
    base: Omit<ComplexityClassification, "useMultiAgent">,
    multiOverride?: boolean
  ): ComplexityClassification => ({
    ...base,
    useMultiAgent: multiOverride ?? useMultiAgent
  });

  // 1. Targeted DOM / canvas comments
  if (input.kind === "comment") {
    const looksMajor = MAJOR_REDESIGN_RE.test(normalized) || text.length > 260;
    if (!looksMajor) {
      const isTrivial = TRIVIAL_EDIT_RE.test(normalized) && text.length < 140;
      return out(
        {
          tier: "light",
          recommendedModel: isTrivial ? "flash_lite" : "flash",
          modelLabel: isTrivial
            ? "Gemini 4 Hydrogen (flash_lite)"
            : "Gemini 4 Hydrogen (flash)",
          skipSnapshot: isTrivial,
          includeSkillDigest: false,
          reason: isTrivial
            ? "Edición puntual trivial (texto/estilo) sobre un elemento existente."
            : "Edición localizada vía comentario en frame existente."
        },
        false
      );
    }
    return out(
      {
        tier: "standard",
        recommendedModel: "inherit",
        modelLabel: "Modelo activo (inherit)",
        skipSnapshot: false,
        includeSkillDigest: true,
        reason: "Comentario extenso o cambio estructural amplio."
      },
      false
    );
  }

  // 2. Impeccable commands
  if (input.kind === "impeccable" && input.impeccableCommand) {
    if (
      input.hasDomAnchor &&
      LIGHT_IMPECCABLE_COMMANDS.has(input.impeccableCommand)
    ) {
      return out(
        {
          tier: "light",
          recommendedModel: "flash",
          modelLabel: "Gemini 4 Hydrogen (flash)",
          skipSnapshot: input.impeccableCommand === "clarify",
          includeSkillDigest: false,
          reason: `Comando /${input.impeccableCommand} localizado en un elemento DOM.`
        },
        false
      );
    }
    if (HEAVY_IMPECCABLE_COMMANDS.has(input.impeccableCommand)) {
      return out({
        tier: "heavy",
        recommendedModel: "pro",
        modelLabel: "Gemini 4 Neon (pro)",
        skipSnapshot: false,
        includeSkillDigest: true,
        reason: `Comando profundo /${input.impeccableCommand} requiere criterio completo.`
      });
    }
    return out(
      {
        tier: "standard",
        recommendedModel: "inherit",
        modelLabel: "Modelo activo (inherit)",
        skipSnapshot: false,
        includeSkillDigest: true,
        reason: `Comando Impeccable /${input.impeccableCommand} sobre el frame completo.`
      },
      false
    );
  }

  // 3. Design System creation
  if (input.kind === "create-design-system") {
    if (input.designSystemOrigin === "images" || attachments >= 2) {
      return out(
        {
          tier: "heavy",
          recommendedModel: "pro",
          modelLabel: "Gemini 4 Neon (pro)",
          skipSnapshot: false,
          includeSkillDigest: true,
          reason: "Extracción multimodal de Design System desde imágenes de referencia."
        },
        false
      );
    }
    return out(
      {
        tier: "standard",
        recommendedModel: "inherit",
        modelLabel: "Modelo activo (inherit)",
        skipSnapshot: false,
        includeSkillDigest: true,
        reason: "Creación de Design System con validación de tokens y contraste."
      },
      false
    );
  }

  // 4. Custom Skill creation
  if (input.kind === "create-skill") {
    return out(
      {
        tier: "standard",
        recommendedModel: "inherit",
        modelLabel: "Modelo activo (inherit)",
        skipSnapshot: false,
        includeSkillDigest: true,
        reason: "Síntesis de skill de diseño con reglas accionables y gate de validación."
      },
      false
    );
  }

  // 5. Structured workflows & multi-frame generation
  if (input.kind === "workflow" || input.kind === "design-frame") {
    if (
      frameCount > 1 ||
      useMultiAgent ||
      input.workflowId === "editorial" ||
      input.workflowId === "explore-3x" ||
      attachments >= 2 ||
      text.length > 420
    ) {
      return out({
        tier: "heavy",
        recommendedModel: "pro",
        modelLabel: "Gemini 4 Neon (pro)",
        skipSnapshot: false,
        includeSkillDigest: true,
        reason:
          frameCount > 1
            ? `Generación multi-frame paralela (×${frameCount} frames con multi-agente).`
            : useMultiAgent
              ? "Solicitud multi-pantalla ideal para ejecución paralela con multi-agente."
              : input.workflowId === "editorial"
                ? "Flujo Editorial / Awwwards de alta dirección de arte."
                : "Brief complejo o con múltiples referencias visuales."
      });
    }
    return out({
      tier: "standard",
      recommendedModel: "inherit",
      modelLabel: "Modelo activo (inherit)",
      skipSnapshot: false,
      includeSkillDigest: true,
      reason: "Generación de 1 frame completo con flujo guiado y gate visual."
    });
  }

  // 6. Redesign frame
  if (input.kind === "redesign-frame") {
    return out(
      {
        tier: "standard",
        recommendedModel: "inherit",
        modelLabel: "Modelo activo (inherit)",
        skipSnapshot: false,
        includeSkillDigest: true,
        reason: "Rediseño completo de un frame existente."
      },
      frameCount > 1
    );
  }

  // 7. General canvas prompt (could be a tiny edit on selected frame OR a new complex screen)
  if (input.kind === "canvas-prompt") {
    if (
      input.hasSelectedPrototype &&
      attachments === 0 &&
      text.length < 160 &&
      TRIVIAL_EDIT_RE.test(normalized) &&
      !MAJOR_REDESIGN_RE.test(normalized) &&
      !useMultiAgent
    ) {
      return out(
        {
          tier: "light",
          recommendedModel: "flash",
          modelLabel: "Gemini 4 Hydrogen (flash)",
          skipSnapshot: text.length < 80,
          includeSkillDigest: false,
          reason: "Ajuste rápido sobre el frame seleccionado sin rediseño estructural."
        },
        false
      );
    }
    if (
      useMultiAgent ||
      input.workflowId === "editorial" ||
      input.workflowId === "explore-3x" ||
      attachments >= 2 ||
      text.length > 420
    ) {
      return out({
        tier: "heavy",
        recommendedModel: "pro",
        modelLabel: "Gemini 4 Neon (pro)",
        skipSnapshot: false,
        includeSkillDigest: true,
        reason: useMultiAgent
          ? "Múltiples frames/pantallas detectados: activa ejecución paralela multi-agente."
          : "Solicitud compleja, multi-referencia o flujo editorial/exploración."
      });
    }
    return out({
      tier: "standard",
      recommendedModel: "inherit",
      modelLabel: "Modelo activo (inherit)",
      skipSnapshot: false,
      includeSkillDigest: true,
      reason: "Diseño o edición completa desde el canvas."
    });
  }

  // 8. Clarification resume
  return out({
    tier:
      useMultiAgent || input.workflowId === "editorial" || input.workflowId === "explore-3x"
        ? "heavy"
        : "standard",
    recommendedModel:
      useMultiAgent || input.workflowId === "editorial" || input.workflowId === "explore-3x"
        ? "pro"
        : "inherit",
    modelLabel:
      useMultiAgent || input.workflowId === "editorial" || input.workflowId === "explore-3x"
        ? "Gemini 4 Neon (pro)"
        : "Modelo activo (inherit)",
    skipSnapshot: false,
    includeSkillDigest: true,
    reason: "Reanudación de diseño tras recibir respuestas de clarificación."
  });
}
