import {
  IMPECCABLE_COMMANDS,
  type ImpeccableCommand,
  type PrototypeMeta
} from "./index.js";

export type PromptIntentMode = "auto" | "edit" | "create";

export interface ResolvePromptIntentInput {
  prompt: string;
  selectedPrototype?: PrototypeMeta | null;
  conversationPrototypes: PrototypeMeta[];
  intentOverride?: PromptIntentMode;
  explicitTargetPrototypeId?: string | null;
  hasAttachments?: boolean;
  hasPinnedReferences?: boolean;
}

export interface ResolvedPromptIntent {
  action: "create" | "edit" | "ambiguous";
  targetPrototype: PrototypeMeta | null;
  sourcePrototype: PrototypeMeta | null;
  requestedCount: number;
  wantsInteractiveDerived: boolean;
  wantsStaticDerived: boolean;
  wantsNewDerived: boolean;
  autoDetected: boolean;
  reason: string;
  candidatePrototypes: PrototypeMeta[];
}

const MATCH_STOPWORDS = new Set([
  "el",
  "la",
  "los",
  "las",
  "un",
  "una",
  "unos",
  "unas",
  "de",
  "del",
  "al",
  "en",
  "con",
  "sin",
  "por",
  "para",
  "sobre",
  "desde",
  "hasta",
  "entre",
  "este",
  "esta",
  "estos",
  "estas",
  "ese",
  "esa",
  "mi",
  "mis",
  "tu",
  "tus",
  "su",
  "sus",
  "que",
  "como",
  "mas",
  "muy",
  "pero",
  "solo",
  "tambien",
  "frame",
  "pagina",
  "pantalla",
  "vista",
  "diseno",
  "prototipo",
  "nuevo",
  "nueva",
  "otro",
  "otra",
  "version",
  "variante",
  "crea",
  "creame",
  "genera",
  "haz",
  "hazme",
  "modifica",
  "edita",
  "cambia",
  "agrega",
  "quita",
  "elimina",
  "mejora",
  "arregla",
  "corrige",
  "the",
  "and",
  "for",
  "with",
  "from",
  "this",
  "that",
  "new",
  "page",
  "screen",
  "design",
  "edit",
  "change",
  "update",
  "make",
  "create"
]);

function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function tokenizeDistinctive(input: string): string[] {
  return normalizeText(input)
    .split(/[^a-z0-9]+/)
    .filter((tok) => tok.length >= 3 && !MATCH_STOPWORDS.has(tok));
}

export function detectRequestedFrameCount(prompt: string): number {
  const match = prompt.match(
    /\b([2-4]|dos|tres|cuatro|two|three|four)\s+(?:frames?|vistas?|pantallas?|screens?|versiones?|versions?|variantes?|variants?|dise[nñ]os?|designs?|propuestas?|opciones?|p[aá]ginas?|pages?)\b/i
  );
  if (!match) return 1;
  const t = match[1].toLowerCase();
  if (t === "dos" || t === "two" || t === "2") return 2;
  if (t === "tres" || t === "three" || t === "3") return 3;
  if (t === "cuatro" || t === "four" || t === "4") return 4;
  return 1;
}

export function detectImpeccableSlashCommand(
  text: string
): { command: ImpeccableCommand; rest: string } | null {
  const trimmed = text.trimStart();
  if (!trimmed.startsWith("/")) return null;
  const firstToken = trimmed.slice(1).split(/\s+/)[0]?.toLowerCase() ?? "";
  if (!firstToken) return null;
  const exact = IMPECCABLE_COMMANDS.find((c) => c.id === firstToken);
  if (!exact) return null;
  const rest = trimmed.slice(1 + firstToken.length).trim();
  return { command: exact.id, rest };
}

export function findReferencedPrototype(
  prompt: string,
  prototypes: PrototypeMeta[]
): PrototypeMeta | null {
  if (prototypes.length === 0 || !prompt.trim()) return null;
  const normPrompt = normalizeText(prompt);
  const promptTokens = new Set(tokenizeDistinctive(prompt));

  const mobileCount = prototypes.filter((p) => p.viewport === "mobile").length;
  const tabletCount = prototypes.filter((p) => p.viewport === "tablet").length;
  const desktopCount = prototypes.filter((p) => p.viewport === "desktop").length;
  const asksToCreateMobile =
    /\b(crea|genera|haz|disena|pasa|convierte|version|variante|frame)\b[^.!?\n]{0,28}\b(movil|mobile|iphone|android)\b/.test(
      normPrompt
    );
  const asksToCreateDesktop =
    /\b(crea|genera|haz|disena|pasa|convierte|version|variante|frame)\b[^.!?\n]{0,28}\b(desktop|escritorio|web)\b/.test(
      normPrompt
    );

  let best: { proto: PrototypeMeta; score: number } | null = null;
  let secondScore = 0;

  for (const proto of prototypes) {
    let score = 0;
    const normTitle = normalizeText(proto.title).trim();
    const normId = normalizeText(proto.id).trim();

    if (normId.length >= 4 && normPrompt.includes(normId)) {
      score += 12;
    }
    if (normTitle.length >= 4 && normPrompt.includes(normTitle)) {
      score += 12;
    }

    const titleTokens = tokenizeDistinctive(proto.title);
    if (titleTokens.length > 0) {
      let matchedTokens = 0;
      for (const tok of titleTokens) {
        if (promptTokens.has(tok)) matchedTokens++;
      }
      if (matchedTokens > 0) {
        score += matchedTokens * 4;
        if (matchedTokens === titleTokens.length) score += 3;
      }
    }

    // Viewport disambiguation when referencing an existing viewport uniquely
    if (
      proto.viewport === "mobile" &&
      mobileCount === 1 &&
      !asksToCreateMobile &&
      /\b(el|la|al|del|en\s+el|en\s+la)\s+(frame\s+|version\s+|vista\s+|diseno\s+)?(movil|mobile)\b/.test(
        normPrompt
      )
    ) {
      score += 5;
    }
    if (
      proto.viewport === "tablet" &&
      tabletCount === 1 &&
      /\b(el|la|al|del|en\s+el|en\s+la)\s+(frame\s+|version\s+|vista\s+|diseno\s+)?tablet\b/.test(
        normPrompt
      )
    ) {
      score += 5;
    }
    if (
      proto.viewport === "desktop" &&
      desktopCount === 1 &&
      !asksToCreateDesktop &&
      /\b(el|la|al|del|en\s+el|en\s+la)\s+(frame\s+|version\s+|vista\s+|diseno\s+)?(desktop|escritorio)\b/.test(
        normPrompt
      )
    ) {
      score += 5;
    }

    if (!best || score > best.score) {
      if (best) secondScore = best.score;
      best = { proto, score };
    } else if (score > secondScore) {
      secondScore = score;
    }
  }

  if (!best || best.score < 4) return null;
  if (secondScore > 0 && best.score - secondScore < 3) return null;
  return best.proto;
}

const EXPLICIT_SEPARATE_FRAME_RE =
  /\b(?:(?:un[oa]?\s+)?(?:ot[ro]a?|nuev[oa]|aparte|separad[oa]|adicional|distint[oa]|diferente|alternativ[oa]|new|another|separate)\s+(?:frame|pantalla|screen|p[aá]gina|pagina|page|vista|view|versi[oó]n|version|variante|variant|variaci[oó]n|propuesta|opci[oó]n|prototipo|prototype|dise[nñ]o|design|landing|dashboard|panel|app)|(?:frame|pantalla|screen|p[aá]gina|pagina|page|vista|view|versi[oó]n|version|variante|variant|propuesta|opci[oó]n|prototipo)\s+(?:nuev[oa]|aparte|separad[oa]|alternativ[oa]|distint[oa]|diferente|oscuro|oscura|claro|clara|dark|light|m[oó]vil|mobile|desktop|tablet|interactiv[oa]|est[aá]tic[oa]|desde\s+cero)|desde\s+cero|from\s+scratch|en\s+(?:un|otro)\s+(?:nuevo\s+)?frame|in\s+a\s+new\s+frame)\b/i;

const CREATION_VERB_RE =
  /\b(crea(?:me)?|genera(?:me)?|dise[nñ]a(?:me)?|construye(?:me)?|haz(?:me)?|arma(?:me)?|maqueta(?:me)?|create|generate|design|build|make)\b/i;

const STANDALONE_ARTIFACT_RE =
  /\b(?:crea(?:me)?|genera(?:me)?|dise[nñ]a(?:me)?|construye(?:me)?|haz(?:me)?|arma(?:me)?|maqueta(?:me)?|create|generate|design|build|make)\s+(?:un[oa]?\s+|el\s+|la\s+|a\s+|an\s+)?(?:nuev[oa]\s+|otr[oa]\s+|new\s+|another\s+)?(?:frame|pantalla|screen|p[aá]gina|pagina|page|landing(?:\s+page)?|dashboard|panel(?:\s+de\s+control)?|web\s*app|app(?:\s+m[oó]vil)?|aplicaci[oó]n|sitio(?:\s+web)?|website|portafolio|portfolio|tienda(?:\s+online)?|e-?commerce|checkout|login|sign-?in|sign-?up|registro|onboarding|home(?:\s*page)?|blog|cat[aá]logo|perfil\s+de\s+usuario|vista|versi[oó]n|variante|propuesta|prototipo)\b/i;

const COMPONENT_AFTER_CREATION_VERB_RE =
  /\b(?:crea(?:me)?|genera(?:me)?|dise[nñ]a(?:me)?|construye(?:me)?|haz(?:me)?|arma(?:me)?|create|generate|design|build|make)\s+(?:un[oa]?\s+|el\s+|la\s+|unos?\s+|unas?\s+|a\s+|an\s+)?(?:nuev[oa]\s+|otr[oa]\s+)?(?:secci[oó]n|section|bloque|block|bot[oó]n|botones|button|cta|hero|header|encabezado|navbar|nav|barra|footer|pie|sidebar|card|tarjeta|tarjetas|modal|di[aá]logo|dialog|popup|popover|drawer|tabla|table|gr[aá]fic[oa]|chart|formulario|form|input|campo|lista|list|badge|pill|chip|banner|carrusel|carousel|slider|tabs?|pesta[nñ]as?|acorde[oó]n|faq|testimonios?|men[uú]|menu|icono|icon|animaci[oó]n|efecto|filtro|buscador|search|tooltip|avatar|notificaci[oó]n|alerta|toast)\b/i;

const ANCHORED_TO_EXISTING_RE =
  /\b(en\s+est[ea]|a\s+est[ea]|sobre\s+est[ea]|dentro\s+de\s+est[ea]|en\s+el\s+frame|al\s+frame|en\s+la\s+p[aá]gina|a\s+la\s+p[aá]gina|en\s+el\s+dise[nñ]o|al\s+dise[nñ]o|aqu[ií]|ah[ií]|arriba|abajo|debajo|al\s+final|al\s+inicio|en\s+la\s+parte\s+(?:superior|inferior)|in\s+this|to\s+this|on\s+this|inside\s+this|in\s+the\s+(?:frame|page|design))\b/i;

const REFERENCE_BASED_NEW_RE =
  /\b(similar\s+a\s+la\s+referencia|como\s+la\s+referencia|igual\s+a\s+la\s+referencia|fiel\s+a\s+la\s+referencia|seg[uú]n\s+la\s+referencia|como\s+la\s+imagen|como\s+la\s+captura|based\s+on\s+the\s+reference|like\s+the\s+reference|match\s+the\s+screenshot)\b/i;

const EDIT_VERB_RE =
  /\b(modifica(?:r|l[oa]|le)?|edita(?:r|l[oa]|le)?|cambia(?:r|l[oa]|le)?|actualiza(?:r|l[oa]|le)?|ajusta(?:r|l[oa]|le)?|corrige|corregir|arregla(?:r|l[oa]|le)?|mejora(?:r|l[oa]|le)?|pule|pulir|refina(?:r|l[oa]|le)?|quita(?:r|l[oa]|le)?|elimina(?:r|l[oa]|le)?|borra(?:r|l[oa]|le)?|remueve|remover|saca(?:r|le)?|agrega(?:r|l[oa]|le)?|a[nñ]ade(?:l[oa]|le)?|a[nñ]adir|pon(?:er|le|me|lo|la)?|p[oó]nle|coloca(?:r|le)?|mete(?:r|le)?|incluye|incluir|inserta(?:r|le)?|reemplaza(?:r|l[oa])?|sustituye|sustituir|mueve|mover|sube|baja|agranda(?:r)?|achica(?:r)?|reduce|reducir|aumenta(?:r)?|centra(?:r)?|alinea(?:r)?|redise[nñ]a(?:r|l[oa])?|rehaz|retoca(?:r)?|hazl[oa]s?|haz\s+que|haz\s+(?:el|la|los|las)\b|vu[eé]lvel[oa]s?|d[eé]jal[oa]s?|c[aá]mbial[oa]s?|c[aá]mbiale|agr[eé]gal[oa]s?|agr[eé]gale|a[nñ][aá]dele|qu[ií]tal[oa]s?|qu[ií]tale|modif[ií]cal[oa]|ed[ií]tal[oa]|oculta(?:r)?|muestra|edit|modify|change|update|adjust|tweak|fix|improve|polish|refine|remove|delete|add|insert|replace|move|resize|align|center|redesign|make\s+(?:it|the)|turn\s+it|swap|hide|show)\b/i;

const EXISTING_DESIGN_NOUN_RE =
  /\b(?:(?:el|la|los|las|al|del|est[ea]|est[oa]s|es[ea])\s+(?:frame|p[aá]gina|dise[nñ]o|prototipo|vista|hero|header|encabezado|navbar|nav|footer|pie|bot[oó]n|botones|t[ií]tulo|t[ií]tulos|subt[ií]tulo|texto|textos|p[aá]rrafo|copy|fuente|tipograf[ií]a|color|colores|fondo|padding|margen|espaciado|tarjeta|tarjetas|card|cards|tabla|gr[aá]fic[oa]|men[uú]|sidebar|contraste|icono|iconos|imagen|im[aá]genes|logo|borde|bordes|secci[oó]n|bloque|formulario|input|campo)|this\s+frame|the\s+frame|this\s+page|the\s+hero|the\s+header|the\s+button|the\s+footer|the\s+background|the\s+text|the\s+title)\b/i;

const DERIVED_FROM_EXISTING_RE =
  /\b(?:de\s+est[ea]\s+(?:frame|p[aá]gina|dise[nñ]o|prototipo|vista|landing|dashboard)|del\s+(?:frame|dise[nñ]o|prototipo|dashboard)|de\s+la\s+(?:landing|p[aá]gina|vista)|from\s+this|of\s+this|based\s+on\s+this)\b/i;

const CANVAS_RELEVANCE_RE =
  /\b(canvas|lienzo|frame|frames|artboard|prototipo|prototype|landing|dashboard|mockup|wireframe|pantalla|screen|p[aá]gina|pagina|web\s*app|hero|navbar|header|footer|sidebar|bento|pricing|precios|checkout|login|onboarding|secci[oó]n|tarjeta|card|bot[oó]n|botones|modal|gr[aá]fica|chart|tabla|tipograf[ií]a|fuente|paleta|color|colores|fondo|contraste|espaciado|padding|margen|layout|responsive|m[oó]vil|mobile|tablet|desktop|est[aá]tic[oa]|interactiv[oa]|variante|variantes|referencia|referencias|biblioteca|modo\s+fiel|fidelidad|comentario|comentarios|revisi[oó]n\s+visual|revisa\s+visualmente|dise[nñ]a|dise[nñ]o|maqueta|ui|ux|tailwind|impeccable)\b/i;

const META_OR_DEV_DISCUSSION_RE =
  /\b(detalles\s+(?:a\s+implementar|que\s+observ|por\s+corregir|que\s+quisiera)|me\s+ha\s+pasado\s+que|cuando\s+escribo\s+en\s+el\s+chat|chat\s+nativo|input\s+prompt|de\s+la\s+extensi[oó]n|en\s+la\s+extensi[oó]n|vista\s+extendida|el\s+loader|apareci[oó]\s+en\s+el\s+frame|sidecar|preinvocation|agent-?stop|typescript|pnpm|npm\s+run|git\s+(?:status|commit|push|diff)|stack\s*trace|deprecationwarning|ps\s+[a-z]:\\|node\s+dist\/)\b/i;

const PURE_QUESTION_RE =
  /^\s*(?:¿\s*)?(?:c[oó]mo\s+(?:funciona|hago|puedo|se\s+usa)|qu[eé]\s+(?:hago|pasa|significa|es)|por\s+qu[eé]|d[oó]nde\s+est[aá]|cu[aá]l\s+es|explica(?:me)?|mu[eé]strame\s+el\s+c[oó]digo|quiero\s+probarlo)\b/i;

const NATIVE_CREATE_IMPERATIVE_RE =
  /\b(?:crea(?:me)?|genera(?:me)?|dise[nñ]a(?:me)?|construye(?:me)?|haz(?:me)?|arma(?:me)?|maqueta(?:me)?|dibuja(?:me)?|create|generate|design|build|make)\b/i;

const NATIVE_UI_ARTIFACT_RE =
  /\b(?:frame|pantalla|screen|p[aá]gina|pagina|page|landing(?:\s+page)?|hero|dashboard|panel|web\s*app|app(?:\s+m[oó]vil)?|aplicaci[oó]n|sitio(?:\s+web)?|website|portafolio|portfolio|tienda|e-?commerce|checkout|login|sign-?in|sign-?up|registro|onboarding|home|blog|cat[aá]logo|perfil|vista|versi[oó]n|variante|propuesta|prototipo|interfaz|ui|dise[nñ]o|formulario|pricing|precios|bento|card|tarjeta|modal|sidebar|navbar)\b/i;

function stripQuotedExamples(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`]*`/g, " ")
    .replace(/"[^"\n]{1,120}"/g, " ")
    .replace(/'[^'\n]{1,120}'/g, " ")
    .replace(/«[^»\n]{1,120}»/g, " ");
}

export function isMetaOrCodeDiscussion(prompt: string): boolean {
  const trimmed = prompt.trim();
  if (!trimmed) return false;
  if (META_OR_DEV_DISCUSSION_RE.test(trimmed)) return true;
  if (PURE_QUESTION_RE.test(trimmed)) return true;
  return false;
}

export function shouldTriggerNativeCanvasLoader(
  prompt: string,
  intent: ResolvedPromptIntent
): "create" | "edit" | null {
  const trimmed = prompt.trim();
  if (!trimmed || isMetaOrCodeDiscussion(trimmed)) return null;

  const unquoted = stripQuotedExamples(trimmed).trim();
  if (!unquoted) return null;

  if (intent.action === "edit" && intent.targetPrototype) {
    if (
      EDIT_VERB_RE.test(unquoted) ||
      EXISTING_DESIGN_NOUN_RE.test(unquoted) ||
      COMPONENT_AFTER_CREATION_VERB_RE.test(unquoted) ||
      /\b(aplica|resuelve)\b[^.!?\n]{0,30}\bcomentarios?\b/i.test(unquoted)
    ) {
      return "edit";
    }
    return null;
  }

  if (intent.action === "create") {
    if (
      (NATIVE_CREATE_IMPERATIVE_RE.test(unquoted) && NATIVE_UI_ARTIFACT_RE.test(unquoted)) ||
      EXPLICIT_SEPARATE_FRAME_RE.test(unquoted) ||
      intent.requestedCount > 1
    ) {
      return "create";
    }
    return null;
  }

  return null;
}

export function isCanvasPromptRelevant(
  prompt: string,
  options: { hasFrames: boolean; hasPinnedReferences: boolean }
): boolean {
  const trimmed = prompt.trim();
  if (!trimmed) return false;
  if (detectImpeccableSlashCommand(trimmed)) return true;
  if (isMetaOrCodeDiscussion(trimmed)) return false;
  if (CANVAS_RELEVANCE_RE.test(trimmed)) return true;
  if (options.hasPinnedReferences) return true;
  if (options.hasFrames && (EDIT_VERB_RE.test(trimmed) || EXISTING_DESIGN_NOUN_RE.test(trimmed))) {
    return true;
  }
  return false;
}

export function resolvePromptIntent(input: ResolvePromptIntentInput): ResolvedPromptIntent {
  const prompt = input.prompt.trim();
  const protos = input.conversationPrototypes;
  const selected = input.selectedPrototype ?? null;
  const requestedCount = detectRequestedFrameCount(prompt);

  const explicitTarget =
    input.explicitTargetPrototypeId
      ? protos.find((p) => p.id === input.explicitTargetPrototypeId) ??
        (selected?.id === input.explicitTargetPrototypeId ? selected : null)
      : null;

  const matchedProto = findReferencedPrototype(prompt, protos);
  const referenceAnchor = explicitTarget ?? selected ?? matchedProto ?? (protos.length === 1 ? protos[0] : null);

  const wantsInteractiveDerived = Boolean(
    referenceAnchor &&
      referenceAnchor.interactive === false &&
      /\b(interactiv[oa]s?|din[aá]mic[oa]s?)\b/i.test(prompt) &&
      /\b(crea|genera|haz|versi[oó]n|vista|frame|prototipo|convierte|pasa)\b/i.test(prompt) &&
      !/\b(en\s+este\s+mismo|sin\s+crear\s+otro|en\s+el\s+mismo)\b/i.test(prompt)
  );
  const wantsStaticDerived = Boolean(
    referenceAnchor &&
      referenceAnchor.interactive !== false &&
      /\b(est[aá]tic[oa]s?|no\s+interactiv[oa]s?)\b/i.test(prompt) &&
      /\b(crea|genera|haz|versi[oó]n|vista|frame)\b/i.test(prompt) &&
      !/\b(en\s+este\s+mismo|sin\s+crear\s+otro|en\s+el\s+mismo)\b/i.test(prompt)
  );
  const hasExplicitSeparateFrame = EXPLICIT_SEPARATE_FRAME_RE.test(prompt);
  const wantsNewDerived =
    wantsInteractiveDerived ||
    wantsStaticDerived ||
    requestedCount > 1 ||
    Boolean(
      referenceAnchor &&
        hasExplicitSeparateFrame &&
        (DERIVED_FROM_EXISTING_RE.test(prompt) ||
          /\b(versi[oó]n|variante|variaci[oó]n|propuesta|opci[oó]n|copia|oscuro|oscura|claro|clara|dark|light|m[oó]vil|mobile|desktop|tablet)\b/i.test(
            prompt
          ))
    );

  // Branch 1: Empty canvas -> always create
  if (protos.length === 0 && !selected) {
    return {
      action: "create",
      targetPrototype: null,
      sourcePrototype: null,
      requestedCount,
      wantsInteractiveDerived: false,
      wantsStaticDerived: false,
      wantsNewDerived: false,
      autoDetected: false,
      reason: "No hay frames en esta conversación",
      candidatePrototypes: []
    };
  }

  // Branch 2: Explicit user override to CREATE
  if (input.intentOverride === "create") {
    return {
      action: "create",
      targetPrototype: null,
      sourcePrototype: wantsNewDerived ? referenceAnchor : null,
      requestedCount,
      wantsInteractiveDerived,
      wantsStaticDerived,
      wantsNewDerived,
      autoDetected: false,
      reason: "Modo crear nuevo frame seleccionado manualmente",
      candidatePrototypes: []
    };
  }

  // Branch 3: Explicit user override to EDIT a specific frame
  if (input.intentOverride === "edit" && (explicitTarget || selected)) {
    const target = explicitTarget ?? selected!;
    return {
      action: "edit",
      targetPrototype: target,
      sourcePrototype: null,
      requestedCount: 1,
      wantsInteractiveDerived: false,
      wantsStaticDerived: false,
      wantsNewDerived: false,
      autoDetected: false,
      reason: `Editando "${target.title}" manualmente`,
      candidatePrototypes: []
    };
  }

  // Branch 4: Multi-frame creation requested (2–4 frames/variants)
  if (requestedCount > 1) {
    return {
      action: "create",
      targetPrototype: null,
      sourcePrototype: selected ?? matchedProto ?? (protos.length === 1 ? protos[0] : null),
      requestedCount,
      wantsInteractiveDerived,
      wantsStaticDerived,
      wantsNewDerived: true,
      autoDetected: Boolean(selected),
      reason: `Creando ${requestedCount} frames en paralelo`,
      candidatePrototypes: []
    };
  }

  const hasAnchoredEdit = ANCHORED_TO_EXISTING_RE.test(prompt);
  const isAddingComponent = COMPONENT_AFTER_CREATION_VERB_RE.test(prompt);
  const isRefBasedNew =
    REFERENCE_BASED_NEW_RE.test(prompt) ||
    Boolean((input.hasPinnedReferences || input.hasAttachments) && CREATION_VERB_RE.test(prompt) && !hasAnchoredEdit);

  const hasExplicitNewFrameIntent =
    wantsNewDerived ||
    (hasExplicitSeparateFrame && !hasAnchoredEdit) ||
    (STANDALONE_ARTIFACT_RE.test(prompt) && !hasAnchoredEdit) ||
    (isRefBasedNew && !selected);

  const hasEditIntent =
    (!hasExplicitSeparateFrame && EDIT_VERB_RE.test(prompt)) ||
    (!hasExplicitSeparateFrame && EXISTING_DESIGN_NOUN_RE.test(prompt) && !STANDALONE_ARTIFACT_RE.test(prompt)) ||
    (isAddingComponent && !isRefBasedNew) ||
    hasAnchoredEdit;

  // Branch 5: A frame IS selected in the Canvas UI (or explicitly chosen)
  const chosenProto = explicitTarget ?? selected;
  if (chosenProto) {
    if (hasExplicitNewFrameIntent && !hasAnchoredEdit) {
      return {
        action: "create",
        targetPrototype: null,
        sourcePrototype: wantsNewDerived ? chosenProto : null,
        requestedCount: 1,
        wantsInteractiveDerived,
        wantsStaticDerived,
        wantsNewDerived,
        autoDetected: true,
        reason: wantsNewDerived
          ? `Nueva variante basada en "${chosenProto.title}"`
          : "Petición detectada como nuevo frame",
        candidatePrototypes: []
      };
    }

    if (matchedProto && matchedProto.id !== chosenProto.id && hasEditIntent) {
      return {
        action: "edit",
        targetPrototype: matchedProto,
        sourcePrototype: null,
        requestedCount: 1,
        wantsInteractiveDerived: false,
        wantsStaticDerived: false,
        wantsNewDerived: false,
        autoDetected: true,
        reason: `Frame "${matchedProto.title}" mencionado en el prompt`,
        candidatePrototypes: []
      };
    }

    return {
      action: "edit",
      targetPrototype: chosenProto,
      sourcePrototype: null,
      requestedCount: 1,
      wantsInteractiveDerived: false,
      wantsStaticDerived: false,
      wantsNewDerived: false,
      autoDetected: false,
      reason: `Frame seleccionado: "${chosenProto.title}"`,
      candidatePrototypes: []
    };
  }

  // Branch 6: NO frame selected in Canvas UI, but frames exist in this conversation!
  if (hasExplicitNewFrameIntent) {
    return {
      action: "create",
      targetPrototype: null,
      sourcePrototype: wantsNewDerived ? matchedProto ?? (protos.length === 1 ? protos[0] : null) : null,
      requestedCount: 1,
      wantsInteractiveDerived,
      wantsStaticDerived,
      wantsNewDerived,
      autoDetected: false,
      reason: wantsNewDerived ? "Creando nueva versión/variante" : "Creando nuevo frame",
      candidatePrototypes: []
    };
  }

  // User explicitly named an existing frame (e.g. "en el dashboard cambia..." or "modifica la landing")
  if (matchedProto) {
    return {
      action: "edit",
      targetPrototype: matchedProto,
      sourcePrototype: null,
      requestedCount: 1,
      wantsInteractiveDerived: false,
      wantsStaticDerived: false,
      wantsNewDerived: false,
      autoDetected: true,
      reason: `Frame "${matchedProto.title}" detectado automáticamente`,
      candidatePrototypes: []
    };
  }

  // User clearly wants to modify/edit/fix/add-a-section without naming which frame
  if (hasEditIntent) {
    if (protos.length === 1) {
      return {
        action: "edit",
        targetPrototype: protos[0],
        sourcePrototype: null,
        requestedCount: 1,
        wantsInteractiveDerived: false,
        wantsStaticDerived: false,
        wantsNewDerived: false,
        autoDetected: true,
        reason: `Modificación detectada sobre el único frame ("${protos[0].title}")`,
        candidatePrototypes: []
      };
    }
    return {
      action: "ambiguous",
      targetPrototype: null,
      sourcePrototype: null,
      requestedCount: 1,
      wantsInteractiveDerived: false,
      wantsStaticDerived: false,
      wantsNewDerived: false,
      autoDetected: true,
      reason: "Parece una edición, pero hay varios frames y ninguno está seleccionado",
      candidatePrototypes: protos
    };
  }

  // Default fallback when nothing is selected and prompt looks like a fresh design brief or image-only
  return {
    action: "create",
    targetPrototype: null,
    sourcePrototype: null,
    requestedCount: 1,
    wantsInteractiveDerived: false,
    wantsStaticDerived: false,
    wantsNewDerived: false,
    autoDetected: false,
    reason: "Nuevo diseño en el canvas",
    candidatePrototypes: []
  };
}
