import * as z from "zod";

export const ViewportPresetSchema = z.enum(["desktop", "tablet", "mobile", "custom"]);
export type ViewportPreset = z.infer<typeof ViewportPresetSchema>;

export const VIEWPORT_DIMENSIONS: Record<Exclude<ViewportPreset, "custom">, { width: number; height: number; label: string }> = {
  desktop: { width: 1200, height: 780, label: "Desktop 1200×780" },
  tablet: { width: 768, height: 900, label: "Tablet 768×900" },
  mobile: { width: 390, height: 820, label: "Mobile 390×820" }
};

export const DesignSkillSourceSchema = z.enum([
  "bundled",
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

export const SkillValidationCheckSchema = z.object({
  id: z.string(),
  label: z.string(),
  ok: z.boolean(),
  severity: z.enum(["blocking", "warning"]).default("blocking"),
  detail: z.string()
});
export type SkillValidationCheck = z.infer<typeof SkillValidationCheckSchema>;

export const SkillValidationReportSchema = z.object({
  ok: z.boolean(),
  mustFixBeforeFinish: z.boolean().default(false),
  score: z.number().min(0).max(100),
  blockingReasons: z.array(z.string()).default([]),
  checks: z.array(SkillValidationCheckSchema).default([])
});
export type SkillValidationReport = z.infer<typeof SkillValidationReportSchema>;

export const DesignSkillDescriptorSchema = DesignSkillRefSchema.extend({
  description: z.string().default(""),
  category: z.enum(["design", "other"]).default("design"),
  isCustom: z.boolean().default(false),
  origin: DesignSkillOriginSchema.default("curated"),
  sourcePrototypeId: z.string().nullable().optional(),
  status: z.enum(["ready", "generating"]).default("ready"),
  pinned: z.boolean().default(false),
  hidden: z.boolean().default(false),
  validation: SkillValidationReportSchema.nullable().optional(),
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

export const DesignSystemOriginSchema = z.enum(["prompt", "frame", "images", "url"]);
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
  severity: z.enum(["blocking", "warning"]).default("blocking"),
  detail: z.string()
});
export type DesignSystemValidationCheck = z.infer<typeof DesignSystemValidationCheckSchema>;

export const DesignSystemValidationReportSchema = z.object({
  ok: z.boolean(),
  mustFixBeforeFinish: z.boolean().default(false),
  score: z.number(),
  blockingReasons: z.array(z.string()).default([]),
  missingTokens: z.array(z.string()).default([]),
  checks: z.array(DesignSystemValidationCheckSchema).default([])
});
export type DesignSystemValidationReport = z.infer<typeof DesignSystemValidationReportSchema>;

export const DesignSystemDescriptorSchema = DesignSystemRefSchema.extend({
  description: z.string().default(""),
  mode: DesignSystemModeSchema.default("dark"),
  status: z.enum(["ready", "generating"]).default("ready"),
  origin: DesignSystemOriginSchema.default("prompt"),
  sourceUrl: z.string().nullable().optional(),
  sourcePrototypeId: z.string().nullable().optional(),
  specimenPrototypeId: z.string().nullable().optional(),
  referenceImages: z.array(z.string()).default([]),
  sampledPalette: SampledImagePaletteSchema.nullable().optional(),
  validation: DesignSystemValidationReportSchema.nullable().optional(),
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
  sourceUrl: z.string().nullable().optional(),
  sourcePrototypeId: z.string().nullable().optional(),
  images: z.array(CreateDesignSystemImageSchema).max(6).optional(),
  sampledPalette: SampledImagePaletteSchema.nullable().optional(),
  conversationId: z.string().nullable().optional(),
  createSpecimenFrame: z.boolean().default(true),
  setAsActive: z.boolean().default(true)
});
export type CreateDesignSystemInput = z.infer<typeof CreateDesignSystemInputSchema>;

// ── Responsive Audits & Prototype Health ──

export const ResponsiveViewportKeySchema = z.enum(["mobile", "compact720", "wide"]);
export type ResponsiveViewportKey = z.infer<typeof ResponsiveViewportKeySchema>;

export const ResponsiveViewportSummarySchema = z.object({
  mobileOk: z.boolean().default(true),
  mobileIssues: z.number().int().min(0).default(0),
  compactOk: z.boolean().default(true),
  compactIssues: z.number().int().min(0).default(0),
  wideOk: z.boolean().default(true),
  wideIssues: z.number().int().min(0).default(0)
});
export type ResponsiveViewportSummary = z.infer<typeof ResponsiveViewportSummarySchema>;

export const PrototypeAuditSummarySchema = z.object({
  score: z.number().min(0).max(100),
  p0Count: z.number().int().min(0),
  p1Count: z.number().int().min(0),
  domIssueCount: z.number().int().min(0),
  mustFix: z.boolean(),
  stale: z.boolean().optional(),
  blockingReasons: z.array(z.string()).default([]),
  responsive: ResponsiveViewportSummarySchema.optional(),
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
  hiddenSkillIds: z.array(z.string()).default([])
});
export type SkillsResponse = z.infer<typeof SkillsResponseSchema>;

export const ReferencesConfigSchema = z.object({
  useCuratedReferences: z.boolean().default(false)
});
export type ReferencesConfig = z.infer<typeof ReferencesConfigSchema>;

export const PrototypeGenerationStatusSchema = z.enum(["generating", "ready", "error"]);
export type PrototypeGenerationStatus = z.infer<typeof PrototypeGenerationStatusSchema>;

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
  designSkill: DesignSkillRefSchema.nullable().optional(),
  designSystem: DesignSystemRefSchema.nullable().optional(),
  lastAudit: PrototypeAuditSummarySchema.nullable().optional(),
  generationStatus: PrototypeGenerationStatusSchema.default("ready"),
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
  designSkill: DesignSkillRefSchema.nullable().optional(),
  designSystem: DesignSystemRefSchema.nullable().optional(),
  generationStatus: PrototypeGenerationStatusSchema.optional(),
  generationLabel: z.string().optional()
});
export type CreatePrototypeInput = z.infer<typeof CreatePrototypeInputSchema>;

export const GeneratePrototypeInputSchema = z.object({
  title: z.string().optional(),
  prompt: z.string().min(1),
  viewport: ViewportPresetSchema.default("desktop"),
  x: z.number().optional(),
  y: z.number().optional(),
  conversationId: z.string().nullable().optional(),
  skillIds: z.array(z.string().nullable()).default([]),
  designSystemId: z.string().nullable().optional(),
  pinnedReferenceIds: z.array(z.string()).optional()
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

// ── Live Multi-Agent Canvas Presence & Cursors ──

export const AgentCursorStatusSchema = z.enum([
  "thinking",
  "designing",
  "editing",
  "verifying",
  "done",
  "idle"
]);
export type AgentCursorStatus = z.infer<typeof AgentCursorStatusSchema>;

export const AgentCursorStateSchema = z.object({
  agentId: z.string().min(1),
  name: z.string().min(1),
  role: z.string().optional(),
  status: AgentCursorStatusSchema.default("designing"),
  activity: z.string().optional(),
  prototypeId: z.string().nullable().optional(),
  x: z.number(),
  y: z.number(),
  relX: z.number().min(0).max(1).optional(),
  relY: z.number().min(0).max(1).optional(),
  colorHue: z.number().min(0).max(360).default(24),
  updatedAt: z.string()
});
export type AgentCursorState = z.infer<typeof AgentCursorStateSchema>;

export const AgentPresenceInputSchema = z.object({
  agentId: z.string().min(1),
  name: z.string().min(1).optional(),
  role: z.string().optional(),
  status: AgentCursorStatusSchema.default("designing"),
  activity: z.string().optional(),
  prototypeId: z.string().nullable().optional(),
  x: z.number().optional(),
  y: z.number().optional(),
  relX: z.number().min(0).max(1).optional(),
  relY: z.number().min(0).max(1).optional(),
  colorHue: z.number().min(0).max(360).optional()
});
export type AgentPresenceInput = z.infer<typeof AgentPresenceInputSchema>;

// ── Interactive AI Design Clarification Sessions ──

export const ClarificationTargetKindSchema = z.enum(["frame", "design-system", "skill"]);
export type ClarificationTargetKind = z.infer<typeof ClarificationTargetKindSchema>;

export const ClarificationOptionSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  hint: z.string().optional(),
  swatch: z.string().optional()
});
export type ClarificationOption = z.infer<typeof ClarificationOptionSchema>;

export const ClarificationQuestionSchema = z.object({
  id: z.string().min(1),
  question: z.string().min(1),
  type: z.enum(["single", "multi", "text"]).default("single"),
  options: z.array(ClarificationOptionSchema).default([]),
  placeholder: z.string().optional(),
  allowCustom: z.boolean().default(true),
  required: z.boolean().default(true)
});
export type ClarificationQuestion = z.infer<typeof ClarificationQuestionSchema>;

export const ClarificationAnswerSchema = z.object({
  questionId: z.string().min(1),
  question: z.string().min(1),
  selectedOptionIds: z.array(z.string()).default([]),
  selectedLabels: z.array(z.string()).default([]),
  customText: z.string().optional()
});
export type ClarificationAnswer = z.infer<typeof ClarificationAnswerSchema>;

export const ClarificationStatusSchema = z.enum([
  "pending",
  "answered",
  "skipped",
  "dismissed"
]);
export type ClarificationStatus = z.infer<typeof ClarificationStatusSchema>;

export const ClarificationSessionSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  context: z.string().optional(),
  targetKind: ClarificationTargetKindSchema.default("frame"),
  targetId: z.string().nullable().optional(),
  conversationId: z.string().nullable().default(null),
  originalPrompt: z.string().optional(),
  designSkillId: z.string().nullable().optional(),
  designSystemId: z.string().nullable().optional(),
  questions: z.array(ClarificationQuestionSchema).min(1).max(6),
  status: ClarificationStatusSchema.default("pending"),
  answers: z.array(ClarificationAnswerSchema).default([]),
  createdAt: z.string(),
  updatedAt: z.string()
});
export type ClarificationSession = z.infer<typeof ClarificationSessionSchema>;

export const CreateClarificationInputSchema = z.object({
  title: z.string().min(1),
  context: z.string().optional(),
  targetKind: ClarificationTargetKindSchema.default("frame"),
  targetId: z.string().nullable().optional(),
  conversationId: z.string().nullable().optional(),
  originalPrompt: z.string().optional(),
  designSkillId: z.string().nullable().optional(),
  designSystemId: z.string().nullable().optional(),
  questions: z.array(ClarificationQuestionSchema).min(1).max(6)
});
export type CreateClarificationInput = z.infer<typeof CreateClarificationInputSchema>;

export interface VirtualViewportSpec {
  key: ResponsiveViewportKey;
  label: string;
  width: number;
  height: number;
  captureMode: "always" | "on-issue" | "never";
  maxWidth: number;
  maxBands: number;
}

export type WsEvent =
  | {
      type: "state:sync";
      prototypes: PrototypeMeta[];
      comments: CanvasComment[];
      clarifications?: ClarificationSession[];
      agents?: AgentCursorState[];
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
  | { type: "clarification:created"; clarification: ClarificationSession }
  | { type: "clarification:updated"; clarification: ClarificationSession }
  | { type: "clarification:deleted"; clarificationId: string }
  | { type: "agent:presence"; agent: AgentCursorState }
  | { type: "agent:removed"; agentId: string }
  | { type: "canvas:focus"; prototypeId: string }
  | {
      type: "prototype:snapshot-request";
      requestId: string;
      prototypeId: string;
      width?: number;
      height?: number;
      maxWidth?: number;
      quality?: number;
      extraViewports?: VirtualViewportSpec[];
    }
  | { type: "prototype:review-state"; prototypeId: string; reviewing: boolean; label?: string }
  | { type: "skills:updated"; timestamp: number }
  | { type: "references:updated"; timestamp: number }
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
  kind: z.enum(["blocked-cta", "header-cover", "text-collision", "text-occluded"]),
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

export const DomScaleIssueSchema = z.object({
  kind: z.enum([
    "underscaled-hero",
    "tiny-wide-text",
    "dead-void",
    "unconstrained-prose",
    "short-viewport-clip"
  ]),
  selector: z.string().optional(),
  detail: z.string()
});
export type DomScaleIssue = z.infer<typeof DomScaleIssueSchema>;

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
  invisibleSections: z.array(DomInvisibleSectionSchema).default([]),
  scaleIssues: z.array(DomScaleIssueSchema).default([])
});
export type DomHealthReport = z.infer<typeof DomHealthReportSchema>;

export const ResponsiveViewportAuditSchema = z.object({
  key: ResponsiveViewportKeySchema,
  label: z.string(),
  width: z.number(),
  height: z.number(),
  ok: z.boolean(),
  blockingReasons: z.array(z.string()).default([]),
  capturePaths: z.array(z.string()).default([]),
  captureUrls: z.array(z.string()).default([]),
  domHealth: DomHealthReportSchema
});
export type ResponsiveViewportAudit = z.infer<typeof ResponsiveViewportAuditSchema>;

export const PrototypeSnapshotResultSchema = z.object({
  prototypeId: z.string(),
  capturePath: z.string(),
  captureUrl: z.string(),
  capturePaths: z.array(z.string()).default([]),
  captureUrls: z.array(z.string()).default([]),
  mobileCapturePaths: z.array(z.string()).default([]),
  mobileCaptureUrls: z.array(z.string()).default([]),
  compactCapturePaths: z.array(z.string()).default([]),
  compactCaptureUrls: z.array(z.string()).default([]),
  wideCapturePaths: z.array(z.string()).default([]),
  wideCaptureUrls: z.array(z.string()).default([]),
  width: z.number(),
  height: z.number(),
  totalHeight: z.number().optional(),
  domHealth: DomHealthReportSchema,
  responsiveReports: z.array(ResponsiveViewportAuditSchema).default([]),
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
  mustFixBeforeFinish: z.boolean().default(false),
  blockingReasons: z.array(z.string()).default([]),
  capturedAt: z.string()
});
export type PrototypeSnapshotResult = z.infer<typeof PrototypeSnapshotResultSchema>;

export type CanvasMode = "move" | "interact" | "pick" | "free-pin";

// ── Impeccable Skill Integration ──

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

// ── Curated Design Reference Library (URL Extraction -> Global Pattern Vault) ──

export const ReferenceCategorySchema = z.enum([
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
]);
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
  maxWidth: z.string().default("auto"),
  layoutType: z.enum(["grid", "flex", "block"]).default("block"),
  gridColumns: z.string().default(""),
  gap: z.string().default(""),
  fontFamilies: z.array(z.string()).default([]),
  headingPx: z.number().nullable().default(null),
  bodyPx: z.number().nullable().default(null),
  borderRadius: z.string().default("0px"),
  backgroundColor: z.string().default(""),
  textColor: z.string().default(""),
  accentColor: z.string().default(""),
  hasMedia: z.boolean().default(false),
  hasInteractive: z.boolean().default(false)
});
export type ReferenceSectionMetrics = z.infer<typeof ReferenceSectionMetricsSchema>;

export const ExtractedSectionCandidateSchema = z.object({
  sectionId: z.string().min(1),
  index: z.number().int().min(0),
  tag: z.string(),
  selector: z.string(),
  suggestedCategory: ReferenceCategorySchema,
  suggestedTitle: z.string(),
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
  cleanHtmlPreview: z.string().default("")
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
  paletteSummary: z
    .object({
      bg: z.string().default(""),
      text: z.string().default(""),
      tone: ReferenceToneSchema.default("light")
    })
    .default({ bg: "", text: "", tone: "light" }),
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
  industries: z.array(z.string()).default([]),
  tags: z.array(z.string()).default([]),
  layoutAnatomy: z.string().min(1),
  whyItWorks: z.array(z.string()).default([]),
  avoidCopying: z.array(z.string()).default([]),
  userNotes: z.string().default(""),
  metrics: ReferenceSectionMetricsSchema.default({
    width: 0,
    height: 0,
    paddingY: 0,
    maxWidth: "auto",
    layoutType: "block",
    gridColumns: "",
    gap: "",
    fontFamilies: [],
    headingPx: null,
    bodyPx: null,
    borderRadius: "0px",
    backgroundColor: "",
    textColor: "",
    accentColor: "",
    hasMedia: false,
    hasInteractive: false
  }),
  desktopImagePath: z.string().min(1),
  mobileImagePath: z.string().nullable().default(null),
  notesFile: z.string().min(1),
  skeletonHtmlPath: z.string().nullable().default(null),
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
  industries: z.array(z.string()),
  tags: z.array(z.string()),
  layoutAnatomy: z.string(),
  whyItWorks: z.array(z.string()),
  avoidCopying: z.array(z.string()),
  desktopImagePath: z.string(),
  notesFile: z.string(),
  skeletonHtmlPath: z.string().nullable().optional(),
  matchScore: z.number(),
  matchReasons: z.array(z.string()).default([])
});
export type CuratedReferenceMatch = z.infer<typeof CuratedReferenceMatchSchema>;

export const ExtractUrlInputSchema = z.object({
  url: z.string().url(),
  includeMobile: z.boolean().default(false),
  maxSections: z.number().int().min(1).max(20).default(12),
  waitMs: z.number().int().min(0).max(10000).default(1200)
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
  industries: z.array(z.string()).default([]),
  tags: z.array(z.string()).default([]),
  layoutAnatomy: z.string().min(10),
  whyItWorks: z.array(z.string().min(3)).min(1).max(6),
  avoidCopying: z.array(z.string().min(3)).default([]),
  userNotes: z.string().default(""),
  skeletonHtml: z.string().optional()
});
export type SaveReferenceInput = z.infer<typeof SaveReferenceInputSchema>;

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
