import * as z from "zod";

export const ViewportPresetSchema = z.enum(["desktop", "tablet", "mobile", "custom"]);
export type ViewportPreset = z.infer<typeof ViewportPresetSchema>;

export const VIEWPORT_DIMENSIONS: Record<
  Exclude<ViewportPreset, "custom">,
  { width: number; height: number; label: string }
> = {
  desktop: { width: 1200, height: 780, label: "Desktop 1200×780" },
  tablet: { width: 768, height: 900, label: "Tablet 768×900" },
  mobile: { width: 390, height: 820, label: "Mobile 390×820" }
};

export const PrototypeGenerationStatusSchema = z.enum(["generating", "ready", "error"]);
export type PrototypeGenerationStatus = z.infer<typeof PrototypeGenerationStatusSchema>;

export const PrototypeGenerationKindSchema = z.enum(["create", "edit", "scan"]);
export type PrototypeGenerationKind = z.infer<typeof PrototypeGenerationKindSchema>;

export const PrototypeMetaSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  description: z.string().optional(),
  x: z.number(),
  y: z.number(),
  width: z.number().min(200),
  height: z.number().min(200),
  viewport: ViewportPresetSchema.default("desktop"),
  interactive: z.boolean().default(true),
  linkedConversationId: z.string().nullable().default(null),
  generationStatus: PrototypeGenerationStatusSchema.default("ready"),
  generationKind: PrototypeGenerationKindSchema.optional(),
  generationLabel: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string()
});
export type PrototypeMeta = z.infer<typeof PrototypeMetaSchema>;

export const DomBoundingBoxSchema = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number()
});

export const DomSnapshotSchema = z.object({
  selector: z.string(),
  tagName: z.string(),
  id: z.string().optional(),
  classes: z.array(z.string()).default([]),
  textSnippet: z.string().default(""),
  outerHTML: z.string().default(""),
  boundingBox: DomBoundingBoxSchema.optional(),
  scrollOffset: z.object({ x: z.number(), y: z.number() }).default({ x: 0, y: 0 })
});
export type DomSnapshot = z.infer<typeof DomSnapshotSchema>;

export const CommentStatusSchema = z.enum([
  "unlinked",
  "pending",
  "queued",
  "in_progress",
  "resolved",
  "error"
]);
export type CommentStatus = z.infer<typeof CommentStatusSchema>;

export const CommentAnchorTypeSchema = z.enum(["canvas", "artboard", "dom"]);
export type CommentAnchorType = z.infer<typeof CommentAnchorTypeSchema>;

export const CommentReplySchema = z.object({
  id: z.string(),
  author: z.enum(["user", "antigravity"]),
  body: z.string(),
  createdAt: z.string()
});
export type CommentReply = z.infer<typeof CommentReplySchema>;

export const CanvasCommentSchema = z.object({
  id: z.string(),
  anchorType: CommentAnchorTypeSchema,
  prototypeId: z.string().nullable(),
  linkedConversationId: z.string().nullable(),
  x: z.number(),
  y: z.number(),
  body: z.string().min(1),
  status: CommentStatusSchema,
  dom: DomSnapshotSchema.optional(),
  replies: z.array(CommentReplySchema).default([]),
  lastError: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string()
});
export type CanvasComment = z.infer<typeof CanvasCommentSchema>;

export const CreateCommentInputSchema = z.object({
  anchorType: CommentAnchorTypeSchema,
  prototypeId: z.string().nullable().default(null),
  x: z.number(),
  y: z.number(),
  body: z.string().min(1),
  dom: DomSnapshotSchema.optional(),
  autoDispatch: z.boolean().default(true),
  activeConversationId: z.string().nullable().optional()
});
export type CreateCommentInput = z.infer<typeof CreateCommentInputSchema>;

export const CreatePrototypeInputSchema = z.object({
  id: z.string().min(1).regex(/^[a-z0-9-]+$/).optional(),
  title: z.string().min(1),
  description: z.string().optional(),
  html: z.string().optional(),
  viewport: ViewportPresetSchema.default("desktop"),
  interactive: z.boolean().optional(),
  width: z.number().min(200).optional(),
  height: z.number().min(200).optional(),
  x: z.number().optional(),
  y: z.number().optional(),
  linkedConversationId: z.string().nullable().optional(),
  generationStatus: PrototypeGenerationStatusSchema.optional(),
  generationKind: PrototypeGenerationKindSchema.optional(),
  generationLabel: z.string().optional()
});
export type CreatePrototypeInput = z.infer<typeof CreatePrototypeInputSchema>;

export type CanvasMode = "move" | "interact" | "pick" | "free-pin";

// ── Persisted Canvas User Settings ──

export const CanvasSettingsSchema = z.object({
  accentHue: z.number().min(0).max(360).default(290),
  accentIntensity: z.number().min(0).max(100).default(72),
  autoRun: z.boolean().default(true),
  showPins: z.boolean().default(true)
});
export type CanvasSettings = z.infer<typeof CanvasSettingsSchema>;
export const DEFAULT_CANVAS_SETTINGS: CanvasSettings = CanvasSettingsSchema.parse({});

// ── Manual Full-Page Visual Review ──

export const VisualReviewModeSchema = z.enum(["fix", "report"]);
export type VisualReviewMode = z.infer<typeof VisualReviewModeSchema>;

export interface VisualReviewFinding {
  severity: "error" | "warn";
  category:
    | "overflow"
    | "clipping"
    | "overlap"
    | "broken-media"
    | "hidden-section"
    | "contrast"
    | "ultrawide"
    | "console"
    | "network";
  viewport?: string;
  selector?: string;
  message: string;
}

export interface VisualReviewReport {
  url: string;
  viewportWidth: number;
  viewportHeight: number;
  scrollWidth: number;
  scrollHeight: number;
  durationMs: number;
  testedViewports: string[];
  screenshots: Array<{
    label: string;
    viewport?: string;
    path: string;
    yStart: number;
    yEnd: number;
  }>;
  findings: VisualReviewFinding[];
}

// ── On-Demand Impeccable Help & Commands (Optional, Outside Core) ──

export const ImpeccableCommandSchema = z.enum([
  "audit",
  "critique",
  "polish",
  "distill",
  "bolder",
  "quieter",
  "colorize",
  "typeset",
  "layout",
  "animate",
  "delight",
  "overdrive",
  "clarify",
  "adapt",
  "optimize",
  "harden",
  "onboard",
  "craft",
  "shape",
  "extract",
  "document",
  "variants",
  "fix-slop"
]);
export type ImpeccableCommand = z.infer<typeof ImpeccableCommandSchema>;

export interface ImpeccableCommandInfo {
  id: ImpeccableCommand;
  label: string;
  shortDesc: string;
  category: "evaluate" | "refine" | "enhance" | "fix" | "build";
  referenceFile: string;
}

export const IMPECCABLE_COMMANDS: ImpeccableCommandInfo[] = [
  {
    id: "audit",
    label: "Auditar (Audit)",
    shortDesc: "Calidad técnica: accesibilidad WCAG, rendimiento, responsive y anti-slop (0–20)",
    category: "evaluate",
    referenceFile: "audit.md"
  },
  {
    id: "critique",
    label: "Criticar UX (Critique)",
    shortDesc: "Revisión de dirección de diseño: 10 heurísticas de Nielsen y carga cognitiva (0–40)",
    category: "evaluate",
    referenceFile: "critique.md"
  },
  {
    id: "fix-slop",
    label: "Detectar AI Slop",
    shortDesc: "Detecta clichés de IA (gradientes genéricos, cards repetidas, jerarquía débil y baja artesanía)",
    category: "evaluate",
    referenceFile: "audit.md"
  },
  {
    id: "polish",
    label: "Polish",
    shortDesc: "Pulido final: alineación óptica, ritmo, estados interactivos y micro-detalles",
    category: "refine",
    referenceFile: "polish.md"
  },
  {
    id: "distill",
    label: "Distill",
    shortDesc: "Simplificar a la esencia eliminando ruido visual y complejidad innecesaria",
    category: "refine",
    referenceFile: "distill.md"
  },
  {
    id: "bolder",
    label: "Bolder",
    shortDesc: "Más carácter e impacto visual para diseños tímidos o genéricos",
    category: "refine",
    referenceFile: "bolder.md"
  },
  {
    id: "quieter",
    label: "Quieter",
    shortDesc: "Bajar la intensidad visual para lograr una estética más sobria y calmada",
    category: "refine",
    referenceFile: "quieter.md"
  },
  {
    id: "typeset",
    label: "Typeset",
    shortDesc: "Mejorar jerarquía tipográfica, escala, pesos y legibilidad",
    category: "enhance",
    referenceFile: "typeset.md"
  },
  {
    id: "colorize",
    label: "Colorize",
    shortDesc: "Añadir color estratégico en OKLCH y mejorar contraste tonal",
    category: "enhance",
    referenceFile: "colorize.md"
  },
  {
    id: "layout",
    label: "Layout",
    shortDesc: "Corregir composición, espaciado, ritmo visual y jerarquía",
    category: "enhance",
    referenceFile: "layout.md"
  },
  {
    id: "animate",
    label: "Animate",
    shortDesc: "Añadir micro-interacciones y transiciones con intención",
    category: "enhance",
    referenceFile: "animate.md"
  },
  {
    id: "clarify",
    label: "Clarify",
    shortDesc: "Mejorar microcopy, botones, etiquetas y claridad de mensajes",
    category: "fix",
    referenceFile: "clarify.md"
  },
  {
    id: "adapt",
    label: "Adapt",
    shortDesc: "Adaptar diseño responsive para móvil, tablet y desktop",
    category: "fix",
    referenceFile: "adapt.md"
  },
  {
    id: "harden",
    label: "Harden",
    shortDesc: "Preparar para producción: desbordes de texto, estados de error y casos borde",
    category: "refine",
    referenceFile: "harden.md"
  },
  {
    id: "delight",
    label: "Delight",
    shortDesc: "Añadir personalidad y toques memorables a la interfaz",
    category: "enhance",
    referenceFile: "delight.md"
  },
  {
    id: "overdrive",
    label: "Overdrive",
    shortDesc: "Llevar la interfaz al límite con efectos y física extraordinarios",
    category: "enhance",
    referenceFile: "overdrive.md"
  },
  {
    id: "optimize",
    label: "Optimize",
    shortDesc: "Optimizar rendimiento de renderizado, animaciones y carga",
    category: "fix",
    referenceFile: "optimize.md"
  },
  {
    id: "onboard",
    label: "Onboard",
    shortDesc: "Diseñar empty states, bienvenida y flujos de primer uso",
    category: "refine",
    referenceFile: "onboard.md"
  },
  {
    id: "craft",
    label: "Craft",
    shortDesc: "Diseñar y construir una nueva vista de principio a fin con Impeccable",
    category: "build",
    referenceFile: "craft.md"
  },
  {
    id: "shape",
    label: "Shape",
    shortDesc: "Planificar UX/UI antes de escribir código",
    category: "build",
    referenceFile: "shape.md"
  },
  {
    id: "variants",
    label: "×3 Variantes",
    shortDesc: "Generar 3 variantes en el canvas explorando ejes ortogonales",
    category: "build",
    referenceFile: "live.md"
  }
];

export const IMPECCABLE_ELEMENT_CHIPS: Array<{ id: ImpeccableCommand; label: string }> = [
  { id: "polish", label: "Polish" },
  { id: "distill", label: "Distill" },
  { id: "bolder", label: "Bolder" },
  { id: "quieter", label: "Quieter" },
  { id: "typeset", label: "Typeset" },
  { id: "colorize", label: "Colorize" },
  { id: "layout", label: "Layout" },
  { id: "animate", label: "Animate" },
  { id: "clarify", label: "Clarify" }
];

export const ImpeccableRunInputSchema = z.object({
  command: ImpeccableCommandSchema,
  prototypeId: z.string().nullable().default(null),
  conversationId: z.string().nullable().optional(),
  customPrompt: z.string().optional(),
  viewport: ViewportPresetSchema.optional(),
  interactive: z.boolean().optional(),
  intentMode: z.enum(["auto", "edit", "create"]).optional(),
  dom: DomSnapshotSchema.optional()
});
export type ImpeccableRunInput = z.infer<typeof ImpeccableRunInputSchema>;

// ── Curated Design Reference Library (Biblioteca de Buen Gusto) ──

export const ReferencesConfigSchema = z.object({
  useCuratedReferences: z.boolean().default(false)
});
export type ReferencesConfig = z.infer<typeof ReferencesConfigSchema>;

export const ReferenceModeSchema = z.enum(["inspire", "faithful"]);
export type ReferenceMode = z.infer<typeof ReferenceModeSchema>;

export const ReferenceCuratedBySchema = z.enum(["auto", "user", "ai"]);
export type ReferenceCuratedBy = z.infer<typeof ReferenceCuratedBySchema>;

export const ReferenceSourceTypeSchema = z.enum(["url", "upload", "canvas-frame"]);
export type ReferenceSourceType = z.infer<typeof ReferenceSourceTypeSchema>;

export const REFERENCE_CATEGORIES = [
  "hero",
  "navbar",
  "feature-band",
  "bento",
  "editorial-index",
  "pricing",
  "social-proof",
  "cta",
  "footer",
  "dashboard-shell",
  "data-table",
  "card-system",
  "interactive-widget",
  "full-page",
  "other"
] as const;

export const ReferenceCategorySchema = z.enum(REFERENCE_CATEGORIES);
export type ReferenceCategory = z.infer<typeof ReferenceCategorySchema>;

export const ReferenceRegisterSchema = z.enum(["brand", "product"]);
export type ReferenceRegister = z.infer<typeof ReferenceRegisterSchema>;

export const ReferenceToneSchema = z.enum(["light", "dark", "tinted"]);
export type ReferenceTone = z.infer<typeof ReferenceToneSchema>;

export const ReferenceDensitySchema = z.enum(["airy", "balanced", "dense"]);
export type ReferenceDensity = z.infer<typeof ReferenceDensitySchema>;

export const ReferenceSectionMetricsSchema = z.object({
  width: z.number().default(0),
  height: z.number().default(0),
  paddingY: z.number().default(0),
  paddingTop: z.number().default(0),
  paddingBottom: z.number().default(0),
  paddingX: z.number().default(0),
  maxWidth: z.string().default("auto"),
  layoutType: z.enum(["grid", "flex", "block"]).default("block"),
  gridColumns: z.string().default(""),
  gap: z.string().default(""),
  fontFamilies: z.array(z.string()).default([]),
  googleFontsUrls: z.array(z.string()).default([]),
  headingPx: z.number().nullable().default(null),
  headingWeight: z.string().default(""),
  headingLineHeight: z.string().default(""),
  headingLetterSpacing: z.string().default(""),
  bodyPx: z.number().nullable().default(null),
  eyebrowFont: z.string().default(""),
  eyebrowPx: z.number().nullable().default(null),
  buttonFont: z.string().default(""),
  buttonPx: z.number().nullable().default(null),
  borderRadius: z.string().default("0px"),
  backgroundColor: z.string().default(""),
  backgroundGradient: z.string().default(""),
  textColor: z.string().default(""),
  mutedTextColor: z.string().default(""),
  accentColor: z.string().default(""),
  borderColor: z.string().default(""),
  boxShadow: z.string().default(""),
  sectionTone: ReferenceToneSchema.default("light"),
  hasMedia: z.boolean().default(false),
  hasInteractive: z.boolean().default(false),
  truncated: z.boolean().default(false)
});
export type ReferenceSectionMetrics = z.infer<typeof ReferenceSectionMetricsSchema>;

export const DEFAULT_REFERENCE_METRICS: ReferenceSectionMetrics =
  ReferenceSectionMetricsSchema.parse({});

export const PageSectionOutlineItemSchema = z.object({
  sectionId: z.string(),
  index: z.number().int().min(0),
  category: ReferenceCategorySchema,
  title: z.string(),
  tone: ReferenceToneSchema.default("light"),
  height: z.number().default(0),
  layoutType: z.enum(["grid", "flex", "block"]).default("block"),
  headingText: z.string().default(""),
  imageFileName: z.string().default("")
});
export type PageSectionOutlineItem = z.infer<typeof PageSectionOutlineItemSchema>;

export const PageDesignTokensSchema = z.object({
  googleFontsUrls: z.array(z.string()).default([]),
  fontFamilies: z.array(z.string()).default([]),
  typeScale: z
    .object({
      display: z.string().default(""),
      h1: z.string().default(""),
      h2: z.string().default(""),
      h3: z.string().default(""),
      body: z.string().default(""),
      mono: z.string().default("")
    })
    .default({ display: "", h1: "", h2: "", h3: "", body: "", mono: "" }),
  palette: z
    .object({
      bg: z.string().default(""),
      surface: z.string().default(""),
      text: z.string().default(""),
      muted: z.string().default(""),
      accent: z.string().default(""),
      border: z.string().default("")
    })
    .default({ bg: "", surface: "", text: "", muted: "", accent: "", border: "" }),
  radii: z
    .object({
      button: z.string().default("0px"),
      card: z.string().default("0px")
    })
    .default({ button: "0px", card: "0px" }),
  maxWidth: z.string().default("1440px"),
  sectionCount: z.number().int().min(0).default(0),
  sectionsOutline: z.array(PageSectionOutlineItemSchema).default([])
});
export type PageDesignTokens = z.infer<typeof PageDesignTokensSchema>;

export const ExtractedSectionCandidateSchema = z.object({
  sectionId: z.string().min(1),
  index: z.number().int().min(0),
  tag: z.string(),
  selector: z.string(),
  suggestedCategory: ReferenceCategorySchema,
  suggestedTitle: z.string(),
  sectionTone: ReferenceToneSchema.default("light"),
  bbox: z.object({
    x: z.number(),
    y: z.number(),
    width: z.number(),
    height: z.number()
  }),
  desktopImagePath: z.string(),
  mobileImagePath: z.string().nullable().default(null),
  metrics: ReferenceSectionMetricsSchema,
  headingText: z.string().default(""),
  textSnippet: z.string().default(""),
  cleanHtmlPreview: z.string().default(""),
  skeletonHtml: z.string().default("")
});
export type ExtractedSectionCandidate = z.infer<typeof ExtractedSectionCandidateSchema>;

export const UrlExtractionResultSchema = z.object({
  extractionId: z.string().min(1),
  url: z.string().url(),
  hostname: z.string(),
  pageTitle: z.string().default(""),
  pageDescription: z.string().default(""),
  extractedAt: z.string(),
  stagingDir: z.string(),
  fullPageImagePath: z.string().nullable().default(null),
  fontFamilies: z.array(z.string()).default([]),
  googleFontsUrls: z.array(z.string()).default([]),
  paletteSummary: z
    .object({
      bg: z.string().default(""),
      text: z.string().default(""),
      tone: ReferenceToneSchema.default("light")
    })
    .default({ bg: "", text: "", tone: "light" }),
  designTokens: PageDesignTokensSchema.optional(),
  sections: z.array(ExtractedSectionCandidateSchema).default([])
});
export type UrlExtractionResult = z.infer<typeof UrlExtractionResultSchema>;

export const DesignReferenceEntrySchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  sourceUrl: z.string(),
  sourceHostname: z.string(),
  category: ReferenceCategorySchema,
  register: ReferenceRegisterSchema.default("brand"),
  tone: ReferenceToneSchema.default("light"),
  density: ReferenceDensitySchema.default("balanced"),
  curatedBy: ReferenceCuratedBySchema.default("user"),
  sourceType: ReferenceSourceTypeSchema.default("url"),
  industries: z.array(z.string()).default([]),
  tags: z.array(z.string()).default([]),
  layoutAnatomy: z.string().min(1),
  whyItWorks: z.array(z.string()).default([]),
  avoidCopying: z.array(z.string()).default([]),
  userNotes: z.string().default(""),
  metrics: ReferenceSectionMetricsSchema.default(DEFAULT_REFERENCE_METRICS),
  desktopImagePath: z.string().min(1),
  mobileImagePath: z.string().nullable().default(null),
  notesFile: z.string().min(1),
  skeletonHtmlPath: z.string().nullable().default(null),
  designTokensPath: z.string().nullable().default(null),
  sectionImagePaths: z.array(z.string()).default([]),
  createdAt: z.string(),
  updatedAt: z.string(),
  usageCount: z.number().int().min(0).default(0),
  lastUsedAt: z.string().nullable().default(null)
});
export type DesignReferenceEntry = z.infer<typeof DesignReferenceEntrySchema>;

export const CuratedReferenceMatchSchema = z.object({
  id: z.string(),
  title: z.string(),
  sourceHostname: z.string(),
  sourceUrl: z.string(),
  category: ReferenceCategorySchema,
  register: ReferenceRegisterSchema,
  tone: ReferenceToneSchema,
  density: ReferenceDensitySchema,
  curatedBy: ReferenceCuratedBySchema.optional(),
  industries: z.array(z.string()),
  tags: z.array(z.string()),
  layoutAnatomy: z.string(),
  whyItWorks: z.array(z.string()),
  avoidCopying: z.array(z.string()),
  metrics: ReferenceSectionMetricsSchema.optional(),
  desktopImagePath: z.string(),
  notesFile: z.string(),
  skeletonHtmlPath: z.string().nullable().optional(),
  designTokensPath: z.string().nullable().optional(),
  sectionImagePaths: z.array(z.string()).optional(),
  matchScore: z.number(),
  matchReasons: z.array(z.string()).default([])
});
export type CuratedReferenceMatch = z.infer<typeof CuratedReferenceMatchSchema>;

export const ExtractUrlInputSchema = z.object({
  url: z.string().url(),
  includeMobile: z.boolean().default(false),
  maxSections: z.number().int().min(1).max(20).default(12),
  waitMs: z.number().int().min(0).max(10000).default(1200),
  selector: z.string().trim().optional(),
  viewportMode: z.enum(["auto", "viewport-bands"]).default("auto")
});
export type ExtractUrlInput = z.infer<typeof ExtractUrlInputSchema>;

export const SaveReferenceInputSchema = z.object({
  extractionId: z.string().min(1),
  sectionId: z.string().min(1),
  title: z.string().min(1),
  category: ReferenceCategorySchema,
  register: ReferenceRegisterSchema.default("brand"),
  tone: ReferenceToneSchema.optional(),
  density: ReferenceDensitySchema.default("balanced"),
  curatedBy: ReferenceCuratedBySchema.optional(),
  industries: z.array(z.string()).default([]),
  tags: z.array(z.string()).default([]),
  layoutAnatomy: z.string().min(10),
  whyItWorks: z.array(z.string().min(3)).min(1).max(6),
  avoidCopying: z.array(z.string().min(3)).default([]),
  userNotes: z.string().default(""),
  skeletonHtml: z.string().optional()
});
export type SaveReferenceInput = z.infer<typeof SaveReferenceInputSchema>;

export const SaveFullPageReferenceInputSchema = z.object({
  extractionId: z.string().min(1),
  title: z.string().min(1),
  register: ReferenceRegisterSchema.default("brand"),
  tone: ReferenceToneSchema.optional(),
  density: ReferenceDensitySchema.default("balanced"),
  curatedBy: ReferenceCuratedBySchema.optional(),
  industries: z.array(z.string()).default([]),
  tags: z.array(z.string()).default([]),
  layoutAnatomy: z.string().optional(),
  whyItWorks: z.array(z.string().min(3)).max(6).optional(),
  avoidCopying: z.array(z.string().min(3)).optional(),
  userNotes: z.string().default(""),
  sectionIds: z.array(z.string()).optional()
});
export type SaveFullPageReferenceInput = z.infer<typeof SaveFullPageReferenceInputSchema>;

export const UpdateReferenceInputSchema = z.object({
  title: z.string().min(1).optional(),
  category: ReferenceCategorySchema.optional(),
  register: ReferenceRegisterSchema.optional(),
  tone: ReferenceToneSchema.optional(),
  density: ReferenceDensitySchema.optional(),
  curatedBy: ReferenceCuratedBySchema.optional(),
  industries: z.array(z.string()).optional(),
  tags: z.array(z.string()).optional(),
  layoutAnatomy: z.string().min(1).optional(),
  whyItWorks: z.array(z.string()).optional(),
  avoidCopying: z.array(z.string()).optional(),
  userNotes: z.string().optional()
});
export type UpdateReferenceInput = z.infer<typeof UpdateReferenceInputSchema>;

export const UploadReferenceInputSchema = z.object({
  imageDataUrl: z.string().min(20),
  title: z.string().min(1),
  sourceUrl: z.string().default(""),
  sourceHostname: z.string().default("captura-local"),
  category: ReferenceCategorySchema.default("other"),
  register: ReferenceRegisterSchema.default("brand"),
  tone: ReferenceToneSchema.default("dark"),
  density: ReferenceDensitySchema.default("balanced"),
  curatedBy: ReferenceCuratedBySchema.default("user"),
  industries: z.array(z.string()).default([]),
  tags: z.array(z.string()).default([]),
  layoutAnatomy: z.string().default(""),
  whyItWorks: z.array(z.string()).default([]),
  avoidCopying: z.array(z.string()).default([]),
  userNotes: z.string().default("")
});
export type UploadReferenceInput = z.infer<typeof UploadReferenceInputSchema>;

export const SearchReferencesInputSchema = z.object({
  query: z.string().optional(),
  category: ReferenceCategorySchema.optional(),
  register: ReferenceRegisterSchema.optional(),
  tone: ReferenceToneSchema.optional(),
  industry: z.string().optional(),
  tag: z.string().optional(),
  limit: z.number().int().min(1).max(20).default(6)
});
export type SearchReferencesInput = z.infer<typeof SearchReferencesInputSchema>;

export const PromptIntentModeSchema = z.enum(["auto", "edit", "create"]);

export const UiContextPayloadSchema = z.object({
  conversationId: z.string().min(1),
  selectedPrototypeIds: z.array(z.string()).default([]),
  pinnedReferenceIds: z.array(z.string()).default([]),
  referenceMode: ReferenceModeSchema.default("faithful"),
  promptViewport: z.enum(["desktop", "tablet", "mobile"]).default("desktop"),
  promptInteractive: z.boolean().default(true)
});
export type UiContextPayload = z.infer<typeof UiContextPayloadSchema>;

export * from "./intent.js";

export type WsEvent =
  | {
      type: "state:sync";
      prototypes: PrototypeMeta[];
      comments: CanvasComment[];
      settings?: CanvasSettings;
      references?: DesignReferenceEntry[];
      useCuratedReferences?: boolean;
      curatingReferenceIds?: string[];
      serverConversationId: string | null;
      agentapiAvailable: boolean;
      workspaceDir: string;
    }
  | {
      type: "settings:updated";
      settings: CanvasSettings;
    }
  | {
      type: "prototype:updated";
      prototype: PrototypeMeta;
    }
  | {
      type: "prototype:reload";
      prototypeId: string;
      changedFile: string;
      timestamp: number;
    }
  | {
      type: "prototype:deleted";
      prototypeId: string;
    }
  | {
      type: "comment:created";
      comment: CanvasComment;
    }
  | {
      type: "comment:updated";
      comment: CanvasComment;
    }
  | {
      type: "comment:deleted";
      commentId: string;
    }
  | {
      type: "comments:sync";
      comments: CanvasComment[];
    }
  | {
      type: "canvas:focus";
      prototypeId: string;
    }
  | {
      type: "references:updated";
      timestamp: number;
      references?: DesignReferenceEntry[];
      useCuratedReferences?: boolean;
      curatingReferenceIds?: string[];
      updatedIds?: string[];
      deletedIds?: string[];
    }
  | {
      type: "ui:reload";
      timestamp: number;
    };
