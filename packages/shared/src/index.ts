import * as z from "zod";

export const ViewportPresetSchema = z.enum(["desktop", "tablet", "mobile", "custom"]);
export type ViewportPreset = z.infer<typeof ViewportPresetSchema>;

export const VIEWPORT_DIMENSIONS: Record<Exclude<ViewportPreset, "custom">, { width: number; height: number; label: string }> = {
  desktop: { width: 1200, height: 780, label: "Desktop 1200×780" },
  tablet: { width: 768, height: 900, label: "Tablet 768×900" },
  mobile: { width: 390, height: 820, label: "Mobile 390×820" }
};

export const DesignSkillSourceSchema = z.enum([
  "custom",
  "workspace",
  "claude",
  "antigravity",
  "agents"
]);
export type DesignSkillSource = z.infer<typeof DesignSkillSourceSchema>;

export const DesignSkillRefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  skillFile: z.string().min(1),
  skillDir: z.string().min(1),
  source: DesignSkillSourceSchema.default("claude")
});
export type DesignSkillRef = z.infer<typeof DesignSkillRefSchema>;

export const DesignSkillOriginSchema = z.enum(["curated", "prompt", "frame", "manual"]);
export type DesignSkillOrigin = z.infer<typeof DesignSkillOriginSchema>;

export const DesignSkillDescriptorSchema = DesignSkillRefSchema.extend({
  description: z.string().default(""),
  category: z.enum(["design", "other"]).default("design"),
  isCustom: z.boolean().default(false),
  origin: DesignSkillOriginSchema.default("curated"),
  sourcePrototypeId: z.string().nullable().optional(),
  status: z.enum(["ready", "generating"]).default("ready"),
  pinned: z.boolean().default(false),
  hidden: z.boolean().default(false),
  capabilities: z
    .object({
      isImpeccable: z.boolean().default(false),
      hasReferences: z.boolean().default(false),
      hasScripts: z.boolean().default(false)
    })
    .default({ isImpeccable: false, hasReferences: false, hasScripts: false })
});
export type DesignSkillDescriptor = z.infer<typeof DesignSkillDescriptorSchema>;

export const DesignSystemModeSchema = z.enum(["dark", "light", "auto"]);
export type DesignSystemMode = z.infer<typeof DesignSystemModeSchema>;

export const DesignSystemPreviewSchema = z.object({
  bg: z.string().default("#0d0c0e"),
  surface: z.string().default("#171519"),
  ink: z.string().default("#f3eff5"),
  accent: z.string().default("#e8502c"),
  accent2: z.string().optional(),
  fontDisplay: z.string().default("System UI"),
  fontSans: z.string().default("System UI"),
  fontMono: z.string().default("Monospace"),
  radius: z.string().default("14px")
});
export type DesignSystemPreview = z.infer<typeof DesignSystemPreviewSchema>;

export const DesignSystemRefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  tokensFile: z.string().min(1),
  docFile: z.string().min(1),
  tokensUrl: z.string().min(1),
  accentPreview: z.string().optional()
});
export type DesignSystemRef = z.infer<typeof DesignSystemRefSchema>;

export const DesignSystemOriginSchema = z.enum(["prompt", "frame", "images"]);
export type DesignSystemOrigin = z.infer<typeof DesignSystemOriginSchema>;

export const SampledColorClusterSchema = z.object({
  hex: z.string(),
  areaPct: z.number(),
  luminance: z.number(),
  saturation: z.number(),
  roleHint: z.enum(["bg", "surface", "ink", "accent", "other"]).optional()
});
export type SampledColorCluster = z.infer<typeof SampledColorClusterSchema>;

export const SampledImagePaletteSchema = z.object({
  detectedMode: z.enum(["dark", "light"]),
  bg: z.string(),
  surface: z.string(),
  surfaceHigh: z.string(),
  ink: z.string(),
  ink2: z.string().optional(),
  accent: z.string(),
  accent2: z.string().optional(),
  clusters: z.array(SampledColorClusterSchema).default([])
});
export type SampledImagePalette = z.infer<typeof SampledImagePaletteSchema>;

export const DesignSystemValidationCheckSchema = z.object({
  id: z.string(),
  label: z.string(),
  ok: z.boolean(),
  detail: z.string()
});
export type DesignSystemValidationCheck = z.infer<typeof DesignSystemValidationCheckSchema>;

export const DesignSystemValidationReportSchema = z.object({
  ok: z.boolean(),
  score: z.number(),
  missingTokens: z.array(z.string()).default([]),
  checks: z.array(DesignSystemValidationCheckSchema).default([])
});
export type DesignSystemValidationReport = z.infer<typeof DesignSystemValidationReportSchema>;

export const DesignSystemDescriptorSchema = DesignSystemRefSchema.extend({
  description: z.string().default(""),
  mode: DesignSystemModeSchema.default("dark"),
  status: z.enum(["ready", "generating"]).default("ready"),
  origin: DesignSystemOriginSchema.default("prompt"),
  sourcePrototypeId: z.string().nullable().optional(),
  specimenPrototypeId: z.string().nullable().optional(),
  referenceImages: z.array(z.string()).default([]),
  sampledPalette: SampledImagePaletteSchema.nullable().optional(),
  preview: DesignSystemPreviewSchema.default({
    bg: "#0d0c0e",
    surface: "#171519",
    ink: "#f3eff5",
    accent: "#e8502c",
    fontDisplay: "System UI",
    fontSans: "System UI",
    fontMono: "Monospace",
    radius: "14px"
  }),
  createdAt: z.string(),
  updatedAt: z.string()
});
export type DesignSystemDescriptor = z.infer<typeof DesignSystemDescriptorSchema>;

export const DesignSystemsConfigSchema = z.object({
  activeSystemId: z.string().nullable().default(null)
});
export type DesignSystemsConfig = z.infer<typeof DesignSystemsConfigSchema>;

export const DesignSystemsResponseSchema = z.object({
  systems: z.array(DesignSystemDescriptorSchema),
  activeSystemId: z.string().nullable()
});
export type DesignSystemsResponse = z.infer<typeof DesignSystemsResponseSchema>;

export const CreateCustomSkillInputSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  origin: z.enum(["prompt", "frame", "manual"]).default("prompt"),
  prompt: z.string().optional(),
  markdown: z.string().optional(),
  sourcePrototypeId: z.string().nullable().optional(),
  conversationId: z.string().nullable().optional(),
  setAsDefault: z.boolean().default(false),
  exportGlobal: z.boolean().default(false)
});
export type CreateCustomSkillInput = z.infer<typeof CreateCustomSkillInputSchema>;

export const CreateDesignSystemImageSchema = z.object({
  name: z.string().min(1),
  label: z.string().optional(),
  dataUrl: z.string().min(1)
});
export type CreateDesignSystemImage = z.infer<typeof CreateDesignSystemImageSchema>;

export const CreateDesignSystemInputSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  origin: DesignSystemOriginSchema.default("prompt"),
  mode: DesignSystemModeSchema.default("dark"),
  prompt: z.string().optional(),
  sourcePrototypeId: z.string().nullable().optional(),
  images: z.array(CreateDesignSystemImageSchema).max(6).optional(),
  sampledPalette: SampledImagePaletteSchema.nullable().optional(),
  conversationId: z.string().nullable().optional(),
  createSpecimenFrame: z.boolean().default(true),
  setAsActive: z.boolean().default(true)
});
export type CreateDesignSystemInput = z.infer<typeof CreateDesignSystemInputSchema>;

// ── Design Workflows & Anti-Slop ──

export const ConcreteWorkflowIdSchema = z.enum([
  "web-app",
  "mobile-app",
  "landing",
  "editorial",
  "explore-3x"
]);
export type ConcreteWorkflowId = z.infer<typeof ConcreteWorkflowIdSchema>;

export const DesignWorkflowIdSchema = z.enum([
  "auto",
  "web-app",
  "mobile-app",
  "landing",
  "editorial",
  "explore-3x"
]);
export type DesignWorkflowId = z.infer<typeof DesignWorkflowIdSchema>;

export const DesignWorkflowDescriptorSchema = z.object({
  id: DesignWorkflowIdSchema,
  name: z.string(),
  shortLabel: z.string(),
  description: z.string(),
  recipeSummary: z.string(),
  recommendedViewport: z.enum(["desktop", "tablet", "mobile"]).nullable().default(null),
  primarySkillId: z.string().nullable().default(null),
  primarySkillName: z.string().nullable().default(null),
  primarySkillInstalled: z.boolean().default(true),
  primaryReferenceRelPath: z.string().nullable().default(null),
  secondarySkillId: z.string().nullable().default(null),
  secondarySkillName: z.string().nullable().default(null),
  secondarySkillInstalled: z.boolean().default(true),
  supportsMobbin: z.boolean().default(false),
  frameCount: z.number().int().min(1).max(3).default(1),
  missingSkillIds: z.array(z.string()).default([])
});
export type DesignWorkflowDescriptor = z.infer<typeof DesignWorkflowDescriptorSchema>;

export const WorkflowsConfigSchema = z.object({
  defaultWorkflowId: DesignWorkflowIdSchema.default("auto"),
  useMobbinPatterns: z.boolean().default(false)
});
export type WorkflowsConfig = z.infer<typeof WorkflowsConfigSchema>;

export const WorkflowsResponseSchema = z.object({
  workflows: z.array(DesignWorkflowDescriptorSchema),
  defaultWorkflowId: DesignWorkflowIdSchema,
  useMobbinPatterns: z.boolean().default(false)
});
export type WorkflowsResponse = z.infer<typeof WorkflowsResponseSchema>;

export const WorkflowClassificationSchema = z.object({
  workflowId: ConcreteWorkflowIdSchema,
  workflowName: z.string(),
  shortLabel: z.string(),
  confidence: z.enum(["high", "medium", "low"]),
  reason: z.string(),
  recommendedViewport: z.enum(["desktop", "tablet", "mobile"])
});
export type WorkflowClassification = z.infer<typeof WorkflowClassificationSchema>;

export const AntiSlopSeveritySchema = z.enum(["P0", "P1", "P2"]);
export type AntiSlopSeverity = z.infer<typeof AntiSlopSeveritySchema>;

export const AntiSlopFindingSchema = z.object({
  id: z.string(),
  severity: AntiSlopSeveritySchema,
  category: z.enum(["visual", "copy", "layout", "platform"]),
  name: z.string(),
  description: z.string(),
  line: z.number().optional(),
  snippet: z.string().optional()
});
export type AntiSlopFinding = z.infer<typeof AntiSlopFindingSchema>;

export const AntiSlopReportSchema = z.object({
  score: z.number().min(0).max(100),
  p0Count: z.number().int().min(0),
  p1Count: z.number().int().min(0),
  findings: z.array(AntiSlopFindingSchema).default([])
});
export type AntiSlopReport = z.infer<typeof AntiSlopReportSchema>;

export const PrototypeAuditSummarySchema = z.object({
  score: z.number().min(0).max(100),
  p0Count: z.number().int().min(0),
  p1Count: z.number().int().min(0),
  domIssueCount: z.number().int().min(0),
  mustFix: z.boolean(),
  updatedAt: z.string()
});
export type PrototypeAuditSummary = z.infer<typeof PrototypeAuditSummarySchema>;

export const ApplyDesignSystemInputSchema = z.object({
  designSystemId: z.string().nullable(),
  prompt: z.string().optional(),
  conversationId: z.string().nullable().optional(),
  duplicate: z.boolean().default(true)
});
export type ApplyDesignSystemInput = z.infer<typeof ApplyDesignSystemInputSchema>;

export const SkillCatalogItemSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  tagline: z.string(),
  packageSpec: z.string().min(1),
  skillFlag: z.string().optional(),
  repoUrl: z.string().optional(),
  installed: z.boolean().default(false)
});
export type SkillCatalogItem = z.infer<typeof SkillCatalogItemSchema>;

export const SkillsConfigSchema = z.object({
  defaultSkillId: z.string().nullable().default("impeccable"),
  pinnedSkillIds: z.array(z.string()).default([]),
  hiddenSkillIds: z.array(z.string()).default([])
});
export type SkillsConfig = z.infer<typeof SkillsConfigSchema>;

export const SkillsResponseSchema = z.object({
  skills: z.array(DesignSkillDescriptorSchema),
  defaultSkillId: z.string().nullable(),
  pinnedSkillIds: z.array(z.string()).default([]),
  hiddenSkillIds: z.array(z.string()).default([]),
  catalog: z.array(SkillCatalogItemSchema)
});
export type SkillsResponse = z.infer<typeof SkillsResponseSchema>;

export const PrototypeMetaSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  description: z.string().optional(),
  x: z.number(),
  y: z.number(),
  width: z.number().min(200),
  height: z.number().min(200),
  viewport: ViewportPresetSchema.default("desktop"),
  linkedConversationId: z.string().nullable().default(null),
  workflowId: ConcreteWorkflowIdSchema.nullable().optional(),
  designSkill: DesignSkillRefSchema.nullable().optional(),
  designSystem: DesignSystemRefSchema.nullable().optional(),
  lastAudit: PrototypeAuditSummarySchema.nullable().optional(),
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
  classes: z.array(z.string()),
  textSnippet: z.string(),
  outerHTML: z.string(),
  ancestors: z.array(z.string()),
  computedStyles: z.record(z.string(), z.string()),
  boundingBox: DomBoundingBoxSchema,
  scrollOffset: z.object({ x: z.number(), y: z.number() }).default({ x: 0, y: 0 })
});
export type DomSnapshot = z.infer<typeof DomSnapshotSchema>;

export const CommentStatusSchema = z.enum([
  "unlinked",
  "pending",
  "queued",
  "in_progress",
  "resolved",
  "needs_clarification",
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
  captureUrl: z.string().optional(),
  capturePath: z.string().optional(),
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
  captureDataUrl: z.string().optional(),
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
  width: z.number().min(200).optional(),
  height: z.number().min(200).optional(),
  x: z.number().optional(),
  y: z.number().optional(),
  linkedConversationId: z.string().nullable().optional(),
  workflowId: ConcreteWorkflowIdSchema.nullable().optional(),
  designSkill: DesignSkillRefSchema.nullable().optional(),
  designSystem: DesignSystemRefSchema.nullable().optional()
});
export type CreatePrototypeInput = z.infer<typeof CreatePrototypeInputSchema>;

export const GeneratePrototypeInputSchema = z.object({
  title: z.string().optional(),
  prompt: z.string().min(1),
  viewport: ViewportPresetSchema.default("desktop"),
  x: z.number().optional(),
  y: z.number().optional(),
  conversationId: z.string().nullable().optional(),
  workflowId: DesignWorkflowIdSchema.nullable().optional(),
  useMobbinPatterns: z.boolean().optional(),
  skillIds: z.array(z.string().nullable()).default([]),
  designSystemId: z.string().nullable().optional()
});
export type GeneratePrototypeInput = z.infer<typeof GeneratePrototypeInputSchema>;

export const RedesignPrototypeInputSchema = z.object({
  skillId: z.string().nullable(),
  designSystemId: z.string().nullable().optional(),
  prompt: z.string().optional(),
  conversationId: z.string().nullable().optional(),
  duplicate: z.boolean().default(true)
});
export type RedesignPrototypeInput = z.infer<typeof RedesignPrototypeInputSchema>;

export type WsEvent =
  | {
      type: "state:sync";
      prototypes: PrototypeMeta[];
      comments: CanvasComment[];
      serverConversationId: string | null;
      agentapiAvailable: boolean;
      workspaceDir: string;
    }
  | { type: "prototype:updated"; prototype: PrototypeMeta }
  | { type: "prototype:reload"; prototypeId: string; changedFile: string; timestamp: number }
  | { type: "prototype:deleted"; prototypeId: string }
  | { type: "comment:created"; comment: CanvasComment }
  | { type: "comment:updated"; comment: CanvasComment }
  | { type: "comment:deleted"; commentId: string }
  | { type: "canvas:focus"; prototypeId: string }
  | { type: "prototype:snapshot-request"; requestId: string; prototypeId: string; maxWidth?: number; quality?: number }
  | { type: "prototype:review-state"; prototypeId: string; reviewing: boolean; label?: string }
  | { type: "skills:updated"; timestamp: number }
  | { type: "workflows:updated"; timestamp: number }
  | { type: "design-systems:updated"; timestamp: number }
  | { type: "ui:reload"; timestamp: number };

export const DomOverflowIssueSchema = z.object({
  kind: z.enum(["viewport-overflow", "horizontal-clip", "vertical-clip", "child-escape"]),
  selector: z.string(),
  overflowPx: z.number(),
  textSnippet: z.string().optional(),
  detail: z.string().optional()
});
export type DomOverflowIssue = z.infer<typeof DomOverflowIssueSchema>;

export const DomOverlapIssueSchema = z.object({
  kind: z.enum(["blocked-cta", "header-cover", "text-collision"]),
  selector: z.string(),
  occluderSelector: z.string().optional(),
  detail: z.string()
});
export type DomOverlapIssue = z.infer<typeof DomOverlapIssueSchema>;

export const DomContrastIssueSchema = z.object({
  selector: z.string(),
  ratio: z.number(),
  required: z.number(),
  fg: z.string(),
  bg: z.string(),
  textSnippet: z.string().optional()
});
export type DomContrastIssue = z.infer<typeof DomContrastIssueSchema>;

export const DomTypographyIssueSchema = z.object({
  kind: z.enum(["font-not-loaded", "tiny-text", "broken-hierarchy"]),
  selector: z.string().optional(),
  detail: z.string()
});
export type DomTypographyIssue = z.infer<typeof DomTypographyIssueSchema>;

export const DomMediaIssueSchema = z.object({
  kind: z.enum(["broken-image", "distorted-aspect", "collapsed-svg"]),
  selector: z.string(),
  detail: z.string()
});
export type DomMediaIssue = z.infer<typeof DomMediaIssueSchema>;

export const DomInvisibleSectionSchema = z.object({
  selector: z.string(),
  detail: z.string()
});
export type DomInvisibleSection = z.infer<typeof DomInvisibleSectionSchema>;

export const DomHealthReportSchema = z.object({
  viewportWidth: z.number(),
  viewportHeight: z.number(),
  scrollWidth: z.number(),
  scrollHeight: z.number(),
  hasHorizontalOverflow: z.boolean(),
  overflowAmountPx: z.number(),
  brokenImages: z.array(z.string()).default([]),
  consoleErrors: z.array(z.string()).default([]),
  smallTouchTargets: z.number().default(0),
  smallTouchTargetSelectors: z.array(z.string()).default([]),
  emptyLinks: z.number().default(0),
  overflowIssues: z.array(DomOverflowIssueSchema).default([]),
  overlapIssues: z.array(DomOverlapIssueSchema).default([]),
  contrastIssues: z.array(DomContrastIssueSchema).default([]),
  typographyIssues: z.array(DomTypographyIssueSchema).default([]),
  mediaIssues: z.array(DomMediaIssueSchema).default([]),
  invisibleSections: z.array(DomInvisibleSectionSchema).default([])
});
export type DomHealthReport = z.infer<typeof DomHealthReportSchema>;

export const PrototypeSnapshotResultSchema = z.object({
  prototypeId: z.string(),
  capturePath: z.string(),
  captureUrl: z.string(),
  capturePaths: z.array(z.string()).default([]),
  captureUrls: z.array(z.string()).default([]),
  width: z.number(),
  height: z.number(),
  totalHeight: z.number().optional(),
  domHealth: DomHealthReportSchema,
  impeccableFindingsCount: z.number().default(0),
  impeccableFindings: z
    .array(
      z.object({
        antipattern: z.string(),
        name: z.string(),
        description: z.string(),
        line: z.number().optional()
      })
    )
    .default([]),
  antiSlopReport: AntiSlopReportSchema.optional(),
  mustFixBeforeFinish: z.boolean().default(false),
  blockingReasons: z.array(z.string()).default([]),
  capturedAt: z.string()
});
export type PrototypeSnapshotResult = z.infer<typeof PrototypeSnapshotResultSchema>;

export type CanvasMode = "move" | "interact" | "pick" | "free-pin";

// ── Impeccable Skill Integration (v3.6.0) ──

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
    shortDesc: "Calidad técnica: accesibilidad WCAG, rendimiento, tokens, responsive y anti-slop (0–20)",
    category: "evaluate",
    referenceFile: "audit.md"
  },
  {
    id: "critique",
    label: "Criticar UX (Critique)",
    shortDesc: "Revisión de dirección de diseño: 10 heurísticas de Nielsen, carga cognitiva y personas (0–40)",
    category: "evaluate",
    referenceFile: "critique.md"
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
    shortDesc: "Mejorar UX copy, etiquetas, titulares y mensajes",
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
    id: "extract",
    label: "Extract",
    shortDesc: "Extraer tokens y patrones reutilizables hacia design-system/tokens.css",
    category: "build",
    referenceFile: "extract.md"
  },
  {
    id: "document",
    label: "Document",
    shortDesc: "Generar DESIGN.md documentando el sistema visual actual",
    category: "build",
    referenceFile: "document.md"
  },
  {
    id: "craft",
    label: "Craft",
    shortDesc: "Diseñar y construir una nueva vista o funcionalidad de principio a fin",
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
    shortDesc: "Generar 3 variantes en el canvas explorando ejes ortogonales con Identity Lock",
    category: "build",
    referenceFile: "live.md"
  },
  {
    id: "fix-slop",
    label: "Corregir Anti-Slop",
    shortDesc: "Resolver todos los anti-patrones detectados por el escáner determinista",
    category: "fix",
    referenceFile: "polish.md"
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

export const ImpeccableFindingSchema = z.object({
  antipattern: z.string(),
  name: z.string(),
  description: z.string(),
  severity: z.string().default("warning"),
  file: z.string().optional(),
  line: z.number().optional(),
  snippet: z.string().optional()
});
export type ImpeccableFinding = z.infer<typeof ImpeccableFindingSchema>;

export const ImpeccableScanResultSchema = z.object({
  prototypeId: z.string(),
  prototypeTitle: z.string(),
  findings: z.array(ImpeccableFindingSchema),
  scannedAt: z.string(),
  trendScores: z.array(z.number()).default([])
});
export type ImpeccableScanResult = z.infer<typeof ImpeccableScanResultSchema>;

export const ImpeccableRunInputSchema = z.object({
  command: ImpeccableCommandSchema,
  prototypeId: z.string().nullable().default(null),
  conversationId: z.string().nullable().optional(),
  customPrompt: z.string().optional(),
  dom: DomSnapshotSchema.optional(),
  captureDataUrl: z.string().optional(),
  findings: z.array(ImpeccableFindingSchema).optional()
});
export type ImpeccableRunInput = z.infer<typeof ImpeccableRunInputSchema>;
