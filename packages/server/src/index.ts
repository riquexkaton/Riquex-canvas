import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Hono } from "hono";
import { serve, upgradeWebSocket } from "@hono/node-server";
import { WebSocketServer } from "ws";
import type { WSContext } from "hono/ws";
import {
  CreateCommentInputSchema,
  CreatePrototypeInputSchema,
  ExtractUrlInputSchema,
  IMPECCABLE_COMMANDS,
  ImpeccableRunInputSchema,
  PromptIntentModeSchema,
  ReferenceModeSchema,
  SaveFullPageReferenceInputSchema,
  SaveReferenceInputSchema,
  SearchReferencesInputSchema,
  UiContextPayload,
  UiContextPayloadSchema,
  UpdateReferenceInputSchema,
  UploadReferenceInputSchema,
  VIEWPORT_DIMENSIONS,
  ViewportPresetSchema,
  VisualReviewModeSchema,
  WsEvent,
  detectImpeccableSlashCommand,
  isReadOnlyImpeccableCommand
} from "@riquex/shared";
import { buildSkeletonHtml, CanvasStore, detectPrototypeMetaFromHtml } from "./store.js";
import {
  AntigravityDispatcher,
  formatCuratedReferencesBlock,
  resolveImpeccableRoot
} from "./dispatcher.js";
import { BrainBridge, type ScratchActionRequest } from "./brainBridge.js";
import { ReferenceLibraryRegistry } from "./references.js";
import { captureLocalPreviewScreenshot, detectInstalledBrowser, inspectLocalPreview } from "./urlExtractor.js";
import { registerPreviewRoutes } from "./preview.js";
import {
  clearPendingWatcherEvents,
  clearPrototypeCancelled,
  isPrototypeCancelled,
  markPrototypeCancelled,
  startPrototypeWatcher,
  suppressCommentsWatcher,
  suppressPrototypeWatcher,
  suppressSettingsWatcher
} from "./watcher.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..", "..", "..");
const isMonorepo = fs.existsSync(path.join(repoRoot, "pnpm-workspace.yaml"));
const defaultUserWorkspace = path.join(os.homedir(), ".riquex-canvas");
const workspaceDir =
  process.env.RIQUEX_WORKSPACE_DIR ||
  (isMonorepo ? repoRoot : defaultUserWorkspace);

function resolveAssetPath(envKey: string, packagedRel: string[], monorepoRel: string[]): string {
  const envVal = process.env[envKey];
  if (envVal && fs.existsSync(envVal)) return envVal;
  const packagedPath = path.join(__dirname, ...packagedRel);
  if (fs.existsSync(packagedPath)) return packagedPath;
  return path.join(repoRoot, ...monorepoRel);
}

const bridgeDistPath = resolveAssetPath(
  "RIQUEX_BRIDGE_DIST",
  ["bridge", "inspector-bridge.js"],
  ["packages", "bridge", "dist", "inspector-bridge.js"]
);
const uiDistDir = resolveAssetPath(
  "RIQUEX_UI_DIST",
  ["ui"],
  ["packages", "canvas-ui", "dist"]
);
const kitDistDir = resolveAssetPath(
  "RIQUEX_KIT_DIST",
  ["kit"],
  ["packages", "prototype-kit", "dist"]
);

const port = Number(process.env.ANTIGRAVITY_SIDECAR_WEB_PORT || process.env.PORT || 4173);
const serverConversationId = process.env.ANTIGRAVITY_CONVERSATION_ID || null;
let lastActiveConversationId: string | null = serverConversationId;

const store = new CanvasStore(workspaceDir);
await store.init();
const references = new ReferenceLibraryRegistry();

for (const existingProto of await store.listPrototypes()) {
  if (existingProto.generationStatus === "generating") {
    await store.updatePrototype(existingProto.id, {
      generationStatus: "ready",
      generationLabel: undefined
    });
  }
}
for (const existingComment of await store.listComments()) {
  if (existingComment.status === "in_progress" || existingComment.status === "queued") {
    await store.updateComment(existingComment.id, {
      status: existingComment.anchorType === "canvas" ? "pending" : "resolved"
    });
  }
}

const wsClients = new Set<WSContext>();
const sseClients = new Set<(payload: string) => void>();
const cancelledReviews = new Set<string>();
const pendingPromptCancels = new Map<string, () => void>();
const operationSafetyTimers = new Map<string, NodeJS.Timeout>();
const operationPollIntervals = new Map<string, NodeJS.Timeout>();
const uiContextByConversation = new Map<string, UiContextPayload>();
const lastPreInvocationByConv = new Map<
  string,
  { input: string; initialNumSteps: number; timestamp: number }
>();
const nativePreCreatedSkeletonIds = new Set<string>();
const scratchSlugAliases = new Map<string, string>();
const dirtyWhileGenerating = new Set<string>();
const standaloneQuietTimers = new Map<string, NodeJS.Timeout>();
const activeCommentPrototypes = new Set<string>();
const dirtyCommentPrototypes = new Set<string>();
const commentSafetyTimers = new Map<string, NodeJS.Timeout>();
const commentPollIntervals = new Map<string, NodeJS.Timeout>();
const commentQuietTimers = new Map<string, NodeJS.Timeout>();
let hasReceivedAntigravityHook = false;
const STANDALONE_QUIET_SETTLE_MS = 1200;

function isAntigravityManaged(): boolean {
  return Boolean(
    process.env.ANTIGRAVITY_SIDECAR_WEB_PORT ||
      process.env.ANTIGRAVITY_LS_ADDRESS ||
      hasReceivedAntigravityHook
  );
}
const curatingReferences = new Map<
  string,
  {
    conversationId: string | null;
    startedAt: number;
    safetyTimer: NodeJS.Timeout;
    pollInterval?: NodeJS.Timeout;
  }
>();
const PROMPT_GRACE_MS = 1500;

function getCuratingReferenceIds(): string[] {
  return Array.from(curatingReferences.keys());
}

function clearReferenceCurating(referenceId: string): boolean {
  const active = curatingReferences.get(referenceId);
  if (!active) return false;
  clearTimeout(active.safetyTimer);
  if (active.pollInterval) clearInterval(active.pollInterval);
  curatingReferences.delete(referenceId);
  return true;
}

async function broadcastReferencesUpdate(opts?: {
  updatedIds?: string[];
  deletedIds?: string[];
}) {
  const [entries, config] = await Promise.all([
    references.listReferences(),
    references.readConfig()
  ]);
  broadcast({
    type: "references:updated",
    timestamp: Date.now(),
    references: entries,
    useCuratedReferences: config.useCuratedReferences,
    curatingReferenceIds: getCuratingReferenceIds(),
    ...(opts?.updatedIds && opts.updatedIds.length > 0 ? { updatedIds: opts.updatedIds } : {}),
    ...(opts?.deletedIds && opts.deletedIds.length > 0 ? { deletedIds: opts.deletedIds } : {})
  });
  void brainBridge.refreshWatchedContexts().catch(() => {});
}

function armReferenceCurating(
  referenceId: string,
  conversationId: string | null,
  ms = 120_000
) {
  clearReferenceCurating(referenceId);
  const startedAt = Date.now();
  let pollInterval: NodeJS.Timeout | undefined;

  if (conversationId && process.env.ANTIGRAVITY_LS_ADDRESS && process.env.ANTIGRAVITY_CSRF_TOKEN) {
    let sawRunning = false;
    pollInterval = setInterval(async () => {
      if (!curatingReferences.has(referenceId)) return;
      const elapsed = Date.now() - startedAt;
      if (elapsed < 2200) return;
      const runState = await queryConversationRunState(conversationId);
      if (!runState) return;
      if (runState === "RUN_STATE_RUNNING") {
        sawRunning = true;
        return;
      }
      if (runState === "RUN_STATE_IDLE" && (sawRunning || elapsed >= 6500)) {
        if (clearReferenceCurating(referenceId)) {
          await brainBridge.syncConversation(conversationId);
          await references.syncFromDisk([referenceId]);
          await broadcastReferencesUpdate({ updatedIds: [referenceId] });
        }
      }
    }, 1300);
    pollInterval.unref?.();
  }

  const safetyTimer = setTimeout(async () => {
    if (clearReferenceCurating(referenceId)) {
      if (conversationId) {
        await brainBridge.syncConversation(conversationId);
      }
      await references.syncFromDisk([referenceId]);
      await broadcastReferencesUpdate({ updatedIds: [referenceId] });
    }
  }, ms);
  safetyTimer.unref?.();

  curatingReferences.set(referenceId, {
    conversationId,
    startedAt,
    safetyTimer,
    pollInterval
  });
}

async function buildFullStatePayload() {
  const [prototypes, comments, settings, refEntries, refConfig] = await Promise.all([
    store.listPrototypes(),
    store.listComments(),
    store.readSettings(),
    references.listReferences(),
    references.readConfig()
  ]);
  return {
    prototypes,
    comments,
    settings,
    references: refEntries,
    useCuratedReferences: refConfig.useCuratedReferences,
    curatingReferenceIds: getCuratingReferenceIds(),
    serverConversationId,
    agentapiAvailable: dispatcher.isAgentApiAvailable(),
    workspaceDir
  };
}

function clearStandaloneQuietTimer(prototypeId: string) {
  const existing = standaloneQuietTimers.get(prototypeId);
  if (existing) {
    clearTimeout(existing);
    standaloneQuietTimers.delete(prototypeId);
  }
}

function clearOperationSafetyTimer(prototypeId: string) {
  const existing = operationSafetyTimers.get(prototypeId);
  if (existing) {
    clearTimeout(existing);
    operationSafetyTimers.delete(prototypeId);
  }
  const poller = operationPollIntervals.get(prototypeId);
  if (poller) {
    clearInterval(poller);
    operationPollIntervals.delete(prototypeId);
  }
  clearStandaloneQuietTimer(prototypeId);
}

function markDirtyWhileGenerating(prototypeId: string) {
  dirtyWhileGenerating.add(prototypeId);
  if (!isAntigravityManaged()) {
    clearStandaloneQuietTimer(prototypeId);
    const timer = setTimeout(() => {
      standaloneQuietTimers.delete(prototypeId);
      void finalizeGeneratingPrototype(prototypeId);
    }, STANDALONE_QUIET_SETTLE_MS);
    timer.unref?.();
    standaloneQuietTimers.set(prototypeId, timer);
  }
}

async function finalizeGeneratingPrototype(
  prototypeId: string,
  opts?: { forceReload?: boolean }
): Promise<boolean> {
  clearOperationSafetyTimer(prototypeId);
  clearPendingWatcherEvents(prototypeId);
  const current = await store.getPrototype(prototypeId);
  if (!current || current.generationStatus !== "generating") {
    dirtyWhileGenerating.delete(prototypeId);
    return false;
  }
  const html = await fs.promises
    .readFile(store.prototypeHtmlPath(prototypeId), "utf-8")
    .catch(() => "");
  if (html.includes('data-rq-loader="true"')) return false;

  nativePreCreatedSkeletonIds.delete(prototypeId);

  const patch: Partial<
    Pick<
      typeof current,
      | "generationStatus"
      | "generationLabel"
      | "interactive"
      | "viewport"
      | "width"
      | "height"
      | "title"
    >
  > = {
    generationStatus: "ready",
    generationLabel: undefined
  };

  const detected = detectPrototypeMetaFromHtml(html);
  if (detected.interactive !== undefined && detected.interactive !== current.interactive) {
    patch.interactive = detected.interactive;
  }
  if (detected.viewport && detected.viewport !== current.viewport) {
    patch.viewport = detected.viewport;
    if (detected.viewport !== "custom") {
      const dims = VIEWPORT_DIMENSIONS[detected.viewport];
      patch.width = detected.width ?? dims.width;
      patch.height = detected.height ?? dims.height;
    }
  }
  if (detected.width !== undefined && detected.width !== current.width) {
    patch.width = detected.width;
  }
  if (detected.height !== undefined && detected.height !== current.height) {
    patch.height = detected.height;
  }
  if (detected.explicitTitle && detected.explicitTitle !== current.title) {
    patch.title = detected.explicitTitle;
  } else if (detected.htmlTitle && detected.htmlTitle !== current.title) {
    patch.title = detected.htmlTitle;
  }

  // Suppress any trailing chokidar file event from syncConversation copyFile so we never double-reload
  suppressPrototypeWatcher(prototypeId, 500, "all");
  const restored = await store.updatePrototype(prototypeId, patch);
  if (!restored) {
    dirtyWhileGenerating.delete(prototypeId);
    return false;
  }

  suppressCommentsWatcher();
  const resolvedComments = await store.resolveActiveCommentsForPrototype(prototypeId);
  for (const cm of resolvedComments) {
    broadcast({ type: "comment:updated", comment: cm });
  }

  const shouldReload = dirtyWhileGenerating.delete(prototypeId) || Boolean(opts?.forceReload);
  if (shouldReload) {
    // Emit reload BEFORE marking ready so the client holds the morph loader across the single iframe load
    broadcast({
      type: "prototype:reload",
      prototypeId,
      changedFile: "index.html",
      timestamp: Date.now()
    });
  }
  broadcast({ type: "prototype:updated", prototype: restored });
  void brainBridge.refreshWatchedContexts(restored.linkedConversationId).catch(() => {});
  return true;
}

async function queryConversationRunState(conversationId: string): Promise<string | null> {
  const lsAddr = process.env.ANTIGRAVITY_LS_ADDRESS;
  const csrf = process.env.ANTIGRAVITY_CSRF_TOKEN;
  if (!lsAddr || !csrf || !conversationId) return null;
  try {
    const res = await fetch(
      `http://${lsAddr}/product.v1.ConversationService/GetConversation`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Connect-Protocol-Version": "1",
          "x-antigravity-csrf-token": csrf
        },
        body: JSON.stringify({ conversationId }),
        signal: AbortSignal.timeout(1500)
      }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      conversation?: { state?: { runState?: string } };
      state?: { runState?: string };
    };
    return data?.conversation?.state?.runState ?? data?.state?.runState ?? null;
  } catch {
    return null;
  }
}

function armOperationSafetyTimer(
  prototypeId: string,
  ms = 180_000,
  conversationId?: string | null
) {
  clearOperationSafetyTimer(prototypeId);
  const startedAt = Date.now();

  if (conversationId && process.env.ANTIGRAVITY_LS_ADDRESS && process.env.ANTIGRAVITY_CSRF_TOKEN) {
    let sawRunning = false;
    const poller = setInterval(async () => {
      const elapsed = Date.now() - startedAt;
      if (elapsed < 2200) return;
      const runState = await queryConversationRunState(conversationId);
      if (!runState) return;
      if (runState === "RUN_STATE_RUNNING") {
        sawRunning = true;
        return;
      }
      if (runState === "RUN_STATE_IDLE" && (sawRunning || elapsed >= 5500)) {
        await brainBridge.syncConversation(conversationId);
        await finalizeGeneratingPrototype(prototypeId);
      }
    }, 1200);
    poller.unref?.();
    operationPollIntervals.set(prototypeId, poller);
  }

  const timer = setTimeout(async () => {
    if (conversationId) {
      await brainBridge.syncConversation(conversationId);
    }
    await finalizeGeneratingPrototype(prototypeId);
  }, ms);
  timer.unref?.();
  operationSafetyTimers.set(prototypeId, timer);
}

function clearCommentSafetyTimer(prototypeId: string) {
  const timer = commentSafetyTimers.get(prototypeId);
  if (timer) {
    clearTimeout(timer);
    commentSafetyTimers.delete(prototypeId);
  }
  const poller = commentPollIntervals.get(prototypeId);
  if (poller) {
    clearInterval(poller);
    commentPollIntervals.delete(prototypeId);
  }
  const quiet = commentQuietTimers.get(prototypeId);
  if (quiet) {
    clearTimeout(quiet);
    commentQuietTimers.delete(prototypeId);
  }
}

function markDirtyCommentPrototype(prototypeId: string) {
  dirtyCommentPrototypes.add(prototypeId);
  if (!isAntigravityManaged()) {
    const prev = commentQuietTimers.get(prototypeId);
    if (prev) clearTimeout(prev);
    const timer = setTimeout(() => {
      commentQuietTimers.delete(prototypeId);
      void finalizeCommentEditsForPrototype(prototypeId);
    }, STANDALONE_QUIET_SETTLE_MS);
    timer.unref?.();
    commentQuietTimers.set(prototypeId, timer);
  }
}

async function finalizeCommentEditsForPrototype(
  prototypeId: string,
  opts?: { revertIfUnchanged?: boolean }
): Promise<boolean> {
  clearCommentSafetyTimer(prototypeId);
  activeCommentPrototypes.delete(prototypeId);
  const wasDirty = dirtyCommentPrototypes.delete(prototypeId);

  if (wasDirty) {
    clearPendingWatcherEvents(prototypeId);
    suppressPrototypeWatcher(prototypeId, 500, "all");
    suppressCommentsWatcher();
    const resolved = await store.resolveActiveCommentsForPrototype(prototypeId);
    for (const cm of resolved) {
      broadcast({ type: "comment:updated", comment: cm });
    }
    broadcast({
      type: "prototype:reload",
      prototypeId,
      changedFile: "index.html",
      timestamp: Date.now()
    });
    const proto = await store.getPrototype(prototypeId);
    void brainBridge.refreshWatchedContexts(proto?.linkedConversationId).catch(() => {});
    return true;
  }

  if (opts?.revertIfUnchanged) {
    const allComments = await store.listComments();
    let revertedAny = false;
    for (const cm of allComments) {
      if (
        cm.prototypeId === prototypeId &&
        (cm.status === "in_progress" || cm.status === "queued")
      ) {
        suppressCommentsWatcher();
        const reverted = await store.updateComment(cm.id, { status: "pending" });
        if (reverted) {
          broadcast({ type: "comment:updated", comment: reverted });
          revertedAny = true;
        }
      }
    }
    return revertedAny;
  }

  return false;
}

function armCommentSafetyTimer(
  prototypeId: string,
  conversationId?: string | null,
  ms = 180_000
) {
  clearCommentSafetyTimer(prototypeId);
  const startedAt = Date.now();

  if (conversationId && process.env.ANTIGRAVITY_LS_ADDRESS && process.env.ANTIGRAVITY_CSRF_TOKEN) {
    let sawRunning = false;
    const poller = setInterval(async () => {
      const elapsed = Date.now() - startedAt;
      if (elapsed < 2200) return;
      const runState = await queryConversationRunState(conversationId);
      if (!runState) return;
      if (runState === "RUN_STATE_RUNNING") {
        sawRunning = true;
        return;
      }
      if (runState === "RUN_STATE_IDLE" && (sawRunning || elapsed >= 5500)) {
        await brainBridge.syncConversation(conversationId);
        await finalizeCommentEditsForPrototype(prototypeId, { revertIfUnchanged: true });
      }
    }, 1200);
    poller.unref?.();
    commentPollIntervals.set(prototypeId, poller);
  }

  const timer = setTimeout(async () => {
    if (conversationId) {
      await brainBridge.syncConversation(conversationId);
    }
    await finalizeCommentEditsForPrototype(prototypeId, { revertIfUnchanged: true });
  }, ms);
  timer.unref?.();
  commentSafetyTimers.set(prototypeId, timer);
}

function waitPromptGraceWindow(ids: string[], ms: number): Promise<boolean> {
  if (ids.length === 0 || ms <= 0) return Promise.resolve(false);
  return new Promise((resolve) => {
    let settled = false;
    const cleanup = () => {
      for (const id of ids) pendingPromptCancels.delete(id);
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(false);
    }, ms);
    const abort = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanup();
      resolve(true);
    };
    for (const id of ids) pendingPromptCancels.set(id, abort);
  });
}

function broadcast(event: WsEvent) {
  const payload = JSON.stringify(event);
  for (const client of wsClients) {
    try {
      client.send(payload);
    } catch {
      wsClients.delete(client);
    }
  }
  for (const send of sseClients) {
    try {
      send(payload);
    } catch {
      sseClients.delete(send);
    }
  }
}

async function deletePrototypeCompletely(
  id: string,
  opts?: { markCancelledMs?: number; preferredConvId?: string | null }
): Promise<boolean> {
  const pendingAbort = pendingPromptCancels.get(id);
  if (pendingAbort) pendingAbort();
  cancelledReviews.add(id);
  nativePreCreatedSkeletonIds.delete(id);
  for (const [aliasKey, mappedId] of Array.from(scratchSlugAliases.entries())) {
    if (mappedId === id) {
      scratchSlugAliases.delete(aliasKey);
    }
  }
  dirtyWhileGenerating.delete(id);
  activeCommentPrototypes.delete(id);
  dirtyCommentPrototypes.delete(id);
  clearOperationSafetyTimer(id);
  clearCommentSafetyTimer(id);
  clearPendingWatcherEvents(id);

  const existing = await store.getPrototype(id);
  if (opts?.markCancelledMs || existing?.generationStatus === "generating") {
    markPrototypeCancelled(id, opts?.markCancelledMs ?? 120_000);
  }

  const ok = await store.deletePrototype(id);
  await brainBridge.removeStagedPrototype(id, [
    opts?.preferredConvId,
    existing?.linkedConversationId,
    lastActiveConversationId,
    serverConversationId
  ]);

  for (const [convId, ctx] of uiContextByConversation.entries()) {
    if (ctx.selectedPrototypeIds.includes(id)) {
      uiContextByConversation.set(convId, {
        ...ctx,
        selectedPrototypeIds: ctx.selectedPrototypeIds.filter((sid) => sid !== id)
      });
    }
  }

  broadcast({ type: "prototype:deleted", prototypeId: id });
  return Boolean(existing || ok);
}

async function executeScratchActions(
  conversationId: string,
  actions: ScratchActionRequest[]
): Promise<Record<string, unknown>> {
  const results: Array<Record<string, unknown>> = [];

  for (const act of actions) {
    const type = act.action;
    try {
      if (type === "start_create") {
        const uiCtx = uiContextByConversation.get(conversationId) ?? null;
        const parsedVp = act.viewport ? ViewportPresetSchema.safeParse(act.viewport) : null;
        const vp: "desktop" | "tablet" | "mobile" =
          parsedVp?.success && parsedVp.data !== "custom"
            ? parsedVp.data
            : uiCtx?.promptViewport ?? "desktop";
        const presetDims = VIEWPORT_DIMENSIONS[vp];
        const width =
          typeof act.width === "number" && act.width >= 200 ? Math.round(act.width) : presetDims.width;
        const height =
          typeof act.height === "number" && act.height >= 200 ? Math.round(act.height) : presetDims.height;
        const interactive =
          typeof act.interactive === "boolean" ? act.interactive : uiCtx?.promptInteractive ?? true;
        const title = act.title?.trim() || "Nuevo diseño";
        const label = act.label?.trim() || "Generando…";
        const cleanSlug = (act.slug?.trim() || title)
          .toLowerCase()
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "")
          .slice(0, 40);
        const aliasedId = cleanSlug
          ? scratchSlugAliases.get(`${conversationId}:${cleanSlug}`) ?? cleanSlug
          : "";
        const existingGenerating = aliasedId
          ? await store.getPrototype(aliasedId)
          : null;
        const canReuseExisting = Boolean(
          existingGenerating &&
            !isPrototypeCancelled(existingGenerating.id) &&
            existingGenerating.generationStatus === "generating" &&
            (!existingGenerating.linkedConversationId ||
              existingGenerating.linkedConversationId === conversationId)
        );
        if (canReuseExisting && existingGenerating) {
          const updated =
            (await store.updatePrototype(existingGenerating.id, {
              title,
              viewport: vp,
              interactive,
              width,
              height,
              linkedConversationId: existingGenerating.linkedConversationId ?? conversationId,
              generationStatus: "generating",
              generationKind: "create",
              generationLabel: label
            })) ?? existingGenerating;
          const stagedPath = brainBridge.stagedFrameHtmlPath(conversationId, updated.id);
          const stagedHtml = await fs.promises.readFile(stagedPath, "utf-8").catch(() => "");
          const stagedHasRealHtml =
            Boolean(stagedHtml.trim()) && !stagedHtml.includes('data-rq-loader="true"');
          if (!stagedHasRealHtml) {
            const currentSettings = await store.readSettings();
            const canonicalHtml = await fs.promises
              .readFile(store.prototypeHtmlPath(updated.id), "utf-8")
              .catch(() => "");
            if (!canonicalHtml.trim() || canonicalHtml.includes('data-rq-loader="true"')) {
              suppressPrototypeWatcher(updated.id, 400);
              await fs.promises.writeFile(
                store.prototypeHtmlPath(updated.id),
                buildSkeletonHtml(title, {
                  subtitle: label,
                  viewport: vp,
                  accentHue: currentSettings.accentHue,
                  accentIntensity: currentSettings.accentIntensity
                }),
                "utf-8"
              );
              await brainBridge.stagePrototype(conversationId, updated.id);
            }
          }
          suppressPrototypeWatcher(updated.id, 400, "meta");
          broadcast({ type: "prototype:updated", prototype: updated });
          broadcast({ type: "canvas:focus", prototypeId: updated.id });
          armOperationSafetyTimer(updated.id, 180_000, conversationId);
          results.push({
            action: type,
            createdId: updated.id,
            reused: true,
            filePath: stagedPath.replace(/\\/g, "/"),
            ok: true
          });
          continue;
        }
        const currentSettings = await store.readSettings();
        const created = await store.createPrototype({
          id: cleanSlug || undefined,
          title,
          html: buildSkeletonHtml(title, {
            subtitle: label,
            viewport: vp,
            accentHue: currentSettings.accentHue,
            accentIntensity: currentSettings.accentIntensity
          }),
          viewport: vp,
          interactive,
          width,
          height,
          linkedConversationId: conversationId,
          generationStatus: "generating",
          generationKind: "create",
          generationLabel: label
        });
        clearPrototypeCancelled(created.id);
        nativePreCreatedSkeletonIds.add(created.id);
        if (cleanSlug && created.id !== cleanSlug) {
          scratchSlugAliases.set(`${conversationId}:${cleanSlug}`, created.id);
        }
        const rawActSlug = act.slug?.trim();
        if (rawActSlug && rawActSlug !== created.id && rawActSlug !== cleanSlug) {
          scratchSlugAliases.set(`${conversationId}:${rawActSlug}`, created.id);
        }
        dirtyWhileGenerating.delete(created.id);
        suppressPrototypeWatcher(created.id, 400);
        const stagedPath = await brainBridge.stagePrototype(conversationId, created.id);
        broadcast({ type: "prototype:updated", prototype: created });
        broadcast({ type: "canvas:focus", prototypeId: created.id });
        armOperationSafetyTimer(created.id, 180_000, conversationId);
        results.push({
          action: type,
          createdId: created.id,
          filePath: stagedPath,
          ok: true
        });
      } else if (type === "start_edit" && act.prototypeId) {
        const label = act.label?.trim() || "Editando…";
        dirtyWhileGenerating.delete(act.prototypeId);
        const editing = await store.updatePrototype(act.prototypeId, {
          generationStatus: "generating",
          generationKind: "edit",
          generationLabel: label
        });
        if (editing) {
          suppressPrototypeWatcher(editing.id, 400, "meta");
          broadcast({ type: "prototype:updated", prototype: editing });
          broadcast({ type: "canvas:focus", prototypeId: editing.id });
          armOperationSafetyTimer(editing.id, 180_000, conversationId);
        }
        results.push({ action: type, prototypeId: act.prototypeId, ok: Boolean(editing) });
      } else if (type === "delete_frame" && act.prototypeId) {
        const deleted = await deletePrototypeCompletely(act.prototypeId, {
          preferredConvId: conversationId
        });
        results.push({ action: type, prototypeId: act.prototypeId, ok: deleted });
      } else if (type === "rename_frame" && act.prototypeId && act.title?.trim()) {
        const updated = await store.updatePrototype(act.prototypeId, { title: act.title.trim() });
        if (updated) {
          suppressPrototypeWatcher(act.prototypeId, 400, "meta");
          broadcast({ type: "prototype:updated", prototype: updated });
        }
        results.push({ action: type, prototypeId: act.prototypeId, ok: Boolean(updated) });
      } else if (type === "set_viewport" && act.prototypeId && act.viewport) {
        const vp = ViewportPresetSchema.safeParse(act.viewport);
        if (vp.success) {
          const presetDims =
            vp.data !== "custom" ? VIEWPORT_DIMENSIONS[vp.data] : { width: 1200, height: 780 };
          const updated = await store.updatePrototype(act.prototypeId, {
            viewport: vp.data,
            width: typeof act.width === "number" && act.width >= 200 ? act.width : presetDims.width,
            height:
              typeof act.height === "number" && act.height >= 200 ? act.height : presetDims.height
          });
          if (updated) {
            suppressPrototypeWatcher(act.prototypeId, 400, "meta");
            broadcast({ type: "prototype:updated", prototype: updated });
          }
          results.push({ action: type, prototypeId: act.prototypeId, ok: Boolean(updated) });
        } else {
          results.push({ action: type, ok: false, error: "viewport inválido" });
        }
      } else if (
        type === "set_interactive" &&
        act.prototypeId &&
        typeof act.interactive === "boolean"
      ) {
        const updated = await store.updatePrototype(act.prototypeId, {
          interactive: act.interactive
        });
        if (updated) {
          suppressPrototypeWatcher(act.prototypeId, 400, "meta");
          broadcast({ type: "prototype:updated", prototype: updated });
        }
        results.push({ action: type, prototypeId: act.prototypeId, ok: Boolean(updated) });
      } else if (type === "duplicate_frame" && act.prototypeId) {
        const created = await store.duplicatePrototype(act.prototypeId, act.title?.trim() || undefined);
        if (created) {
          await brainBridge.stagePrototype(conversationId, created.id);
          suppressPrototypeWatcher(created.id, 400);
          broadcast({ type: "prototype:updated", prototype: created });
          broadcast({ type: "canvas:focus", prototypeId: created.id });
        }
        results.push({
          action: type,
          prototypeId: act.prototypeId,
          createdId: created?.id ?? null,
          filePath: created
            ? brainBridge.stagedFrameHtmlPath(conversationId, created.id).replace(/\\/g, "/")
            : null,
          ok: Boolean(created)
        });
      } else if (type === "resolve_comments") {
        suppressCommentsWatcher();
        const resolved = await store.resolveCommentsByFilter({
          prototypeId: act.prototypeId,
          commentIds: act.commentIds
        });
        for (const cm of resolved) {
          broadcast({ type: "comment:updated", comment: cm });
        }
        results.push({ action: type, resolvedCount: resolved.length, ok: true });
      } else if (type === "stage_reference" && act.referenceId) {
        const refEntry = await references.getReference(act.referenceId);
        if (!refEntry) {
          results.push({ action: type, referenceId: act.referenceId, ok: false, error: "Referencia no encontrada" });
        } else {
          const staged = await brainBridge.stageReferenceEntryReadOnly(conversationId, refEntry);
          results.push({
            action: type,
            referenceId: staged.id,
            ok: true,
            title: staged.title,
            category: staged.category,
            desktopImagePath: staged.desktopImagePath,
            sectionImagePaths: staged.sectionImagePaths.slice(0, 6),
            designTokensPath: staged.designTokensPath ?? null,
            skeletonHtmlPath: staged.skeletonHtmlPath ?? null
          });
        }
      } else if (type === "visual_review" && act.prototypeId) {
        const proto = await store.getPrototype(act.prototypeId);
        if (!proto) {
          results.push({ action: type, prototypeId: act.prototypeId, ok: false, error: "Frame no encontrado" });
        } else {
          const report = await inspectLocalPreview({
            url: `http://127.0.0.1:${port}/preview/${encodeURIComponent(proto.id)}/`,
            outDir: store.capturesDir,
            filePrefix: proto.id,
            width: proto.width,
            height: proto.height,
            multiDevice: true,
            viewportPreset: proto.viewport
          });
          const stagedShots = await Promise.all(
            report.screenshots.map(async (s) => ({
              label: s.label,
              yStart: s.yStart,
              yEnd: s.yEnd,
              path: await brainBridge.stageCaptureFile(conversationId, proto.id, s.path)
            }))
          );
          results.push({
            action: type,
            prototypeId: proto.id,
            ok: true,
            testedViewports: report.testedViewports,
            findings: report.findings,
            screenshots: stagedShots
          });
        }
      } else {
        results.push({ action: type, ok: false, error: "Acción desconocida o parámetros incompletos" });
      }
    } catch (err) {
      results.push({
        action: type,
        ok: false,
        error: err instanceof Error ? err.message : String(err)
      });
    }
  }

  return { results };
}

const brainBridge = new BrainBridge(store, references, {
  isPrototypeCancelled: (prototypeId) => isPrototypeCancelled(prototypeId),
  getUiContext: (conversationId) => uiContextByConversation.get(conversationId) ?? null,
  getServerPort: () => port,
  resolvePrototypeId: async (conversationId, rawPrototypeId) => {
    const aliasKey = `${conversationId}:${rawPrototypeId}`;
    const mapped = scratchSlugAliases.get(aliasKey);
    if (mapped) return mapped;

    // Never allow a chat to overwrite a canonical frame that belongs to another conversation
    const existing = await store.getPrototype(rawPrototypeId);
    if (
      existing &&
      existing.linkedConversationId &&
      existing.linkedConversationId !== conversationId
    ) {
      const all = await store.listPrototypes();
      const ids = new Set(all.map((p) => p.id));
      let suffix = 2;
      while (ids.has(`${rawPrototypeId}-v${suffix}`)) suffix++;
      const isolatedId = `${rawPrototypeId}-v${suffix}`;
      scratchSlugAliases.set(aliasKey, isolatedId);
      return isolatedId;
    }

    return rawPrototypeId;
  },
  onFrameSynced: async ({ conversationId, prototypeId, relFile, stagedPath }) => {
    if (isPrototypeCancelled(prototypeId)) {
      await brainBridge.removeStagedPrototype(prototypeId, [conversationId]);
      return;
    }
    nativePreCreatedSkeletonIds.delete(prototypeId);
    lastActiveConversationId = conversationId;
    const canonicalTarget = path.join(store.prototypeDir(prototypeId), ...relFile.split("/"));
    const isNewProto = !fs.existsSync(store.prototypeMetaPath(prototypeId));
    await fs.promises.mkdir(path.dirname(canonicalTarget), { recursive: true });
    await fs.promises.copyFile(stagedPath, canonicalTarget);

    if (!isNewProto) {
      const existing = await store.getPrototype(prototypeId);
      if (existing?.generationStatus === "generating") {
        markDirtyWhileGenerating(prototypeId);
      } else if (activeCommentPrototypes.has(prototypeId)) {
        markDirtyCommentPrototype(prototypeId);
      }
    }

    if (isNewProto && relFile === "index.html") {
      const uiCtx = uiContextByConversation.get(conversationId);
      const meta = await store.getPrototype(
        prototypeId,
        conversationId,
        uiCtx
          ? { viewport: uiCtx.promptViewport, interactive: uiCtx.promptInteractive }
          : undefined
      );
      if (meta) {
        broadcast({ type: "prototype:updated", prototype: meta });
        broadcast({ type: "canvas:focus", prototypeId });
      }
    }
  },
  onCurateMetaSynced: async ({ referenceId, stagedMetaPath }) => {
    const canonicalMetaPath = path.join(references.itemsDir, referenceId, "meta.json");
    if (!fs.existsSync(canonicalMetaPath)) return;
    await fs.promises.copyFile(stagedMetaPath, canonicalMetaPath);
    clearReferenceCurating(referenceId);
    await references.syncFromDisk([referenceId]);
    await broadcastReferencesUpdate({ updatedIds: [referenceId] });
  },
  onActionRequested: async ({ conversationId, actions }) =>
    executeScratchActions(conversationId, actions)
});

if (serverConversationId) {
  void brainBridge.watchConversation(serverConversationId);
}

const dispatcher = new AntigravityDispatcher(
  store,
  (comment) => {
    suppressCommentsWatcher();
    broadcast({ type: "comment:updated", comment });
  },
  brainBridge,
  {
    onPrototypeCommentDispatched: (prototypeId, conversationId) => {
      activeCommentPrototypes.add(prototypeId);
      dirtyCommentPrototypes.delete(prototypeId);
      armCommentSafetyTimer(prototypeId, conversationId, 180_000);
    }
  }
);

const app = new Hono();

app.use("*", async (c, next) => {
  if (c.req.method === "OPTIONS") {
    return c.body(null, 204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, PATCH, PUT, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "*"
    });
  }
  await next();
  c.header("Access-Control-Allow-Origin", "*");
  c.header("Access-Control-Allow-Headers", "*");
  if (
    c.req.path.startsWith("/api/") &&
    c.req.path !== "/api/events" &&
    !c.res.headers.has("Cache-Control")
  ) {
    c.header("Cache-Control", "no-store");
  }
});

app.get("/preload.js", async (c) => {
  const home = process.env.USERPROFILE || process.env.HOME || "";
  const candidates = [
    path.join(home, ".gemini", "antigravity", "lib", "node_modules", "sidecar_sdk", "preload.js"),
    path.join(home, ".gemini", "antigravity-ide", "lib", "node_modules", "sidecar_sdk", "preload.js")
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      const code = await fs.promises.readFile(candidate, "utf-8");
      return c.body(code, 200, {
        "Content-Type": "application/javascript; charset=utf-8",
        "Cache-Control": "no-store"
      });
    }
  }
  return c.body("// preload.js not present outside Antigravity sidecar host\n", 200, {
    "Content-Type": "application/javascript; charset=utf-8"
  });
});

app.post("/_sidecar/get-conversation-metadata", (c) => c.json({ ok: true }));

app.get("/api/health", (c) =>
  c.json({
    ok: true,
    version: "0.2.0-beta.2",
    workspaceDir,
    port,
    serverConversationId,
    agentapiAvailable: dispatcher.isAgentApiAvailable()
  })
);

app.get("/api/diagnostics", async (c) => {
  const browser = detectInstalledBrowser();
  const logCandidates = [
    path.join(store.canvasDir, "sidecar.log"),
    path.join(os.homedir(), ".riquex-canvas", "sidecar.log")
  ];
  let recentLogs: string[] = [];
  for (const logPath of logCandidates) {
    if (fs.existsSync(logPath)) {
      const raw = await fs.promises.readFile(logPath, "utf-8").catch(() => "");
      if (raw.trim()) {
        recentLogs = raw.trim().split(/\r?\n/).slice(-30);
        break;
      }
    }
  }
  return c.json({
    ok: true,
    version: "0.2.0-beta.2",
    platform: process.platform,
    arch: process.arch,
    nodeVersion: process.version,
    port,
    agentapiAvailable: dispatcher.isAgentApiAvailable(),
    browserDetected: Boolean(browser.executablePath),
    browserName: browser.executablePath ? path.basename(browser.executablePath) : browser.channel ?? null,
    assetsReady: {
      ui: fs.existsSync(path.join(uiDistDir, "index.html")),
      bridge: fs.existsSync(bridgeDistPath),
      kit: fs.existsSync(path.join(kitDistDir, "tailwind-browser.js"))
    },
    recentLogs
  });
});

app.get("/api/state", async (c) => {
  const convId = c.req.query("conversationId")?.trim() || null;
  if (convId) {
    lastActiveConversationId = convId;
    await brainBridge.watchConversation(convId);
  }
  return c.json(await buildFullStatePayload());
});

// Live UI context sync so native Antigravity chat knows selected frame, pinned refs & prompt bar defaults
app.post("/api/ui-context", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const parsed = UiContextPayloadSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.flatten() }, 400);
  }
  const convId = parsed.data.conversationId.trim();
  lastActiveConversationId = convId;
  uiContextByConversation.set(convId, parsed.data);
  if (brainBridge.isValidConversationId(convId)) {
    await brainBridge.watchConversation(convId);
    await brainBridge.writeContextFile(convId);
  }
  return c.json({ ok: true });
});

app.get("/api/settings", async (c) => {
  return c.json(await store.readSettings());
});

app.patch("/api/settings", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  suppressSettingsWatcher();
  const updated = await store.updateSettings({
    accentHue: typeof body?.accentHue === "number" ? body.accentHue : undefined,
    accentIntensity: typeof body?.accentIntensity === "number" ? body.accentIntensity : undefined,
    autoRun: typeof body?.autoRun === "boolean" ? body.autoRun : undefined,
    showPins: typeof body?.showPins === "boolean" ? body.showPins : undefined
  });
  broadcast({ type: "settings:updated", settings: updated });
  return c.json(updated);
});

// Prototypes CRUD
app.get("/api/prototypes", async (c) => {
  return c.json(await store.listPrototypes());
});

app.post("/api/prototypes", async (c) => {
  const body = await c.req.json();
  const parsed = CreatePrototypeInputSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.flatten() }, 400);
  }
  if (parsed.data.linkedConversationId) {
    lastActiveConversationId = parsed.data.linkedConversationId;
  }
  const proto = await store.createPrototype(parsed.data);
  clearPrototypeCancelled(proto.id);
  if (proto.linkedConversationId) {
    void brainBridge
      .stagePrototype(proto.linkedConversationId, proto.id)
      .then(() => brainBridge.writeContextFile(proto.linkedConversationId))
      .catch(() => {});
  }
  suppressPrototypeWatcher(proto.id, 400);
  broadcast({ type: "prototype:updated", prototype: proto });
  broadcast({ type: "canvas:focus", prototypeId: proto.id });
  return c.json(proto, 201);
});

app.patch("/api/prototypes/:id", async (c) => {
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => ({}));
  const patch: Record<string, unknown> = {};
  if (typeof body.title === "string" && body.title.trim()) patch.title = body.title.trim();
  if (typeof body.description === "string") patch.description = body.description;
  if (typeof body.x === "number") patch.x = body.x;
  if (typeof body.y === "number") patch.y = body.y;
  if (typeof body.width === "number" && body.width >= 200) patch.width = body.width;
  if (typeof body.height === "number" && body.height >= 200) patch.height = body.height;
  if (body.viewport !== undefined) {
    const vp = ViewportPresetSchema.safeParse(body.viewport);
    if (vp.success) patch.viewport = vp.data;
  }
  const updated = await store.updatePrototype(id, patch);
  if (!updated) return c.json({ error: "Not found" }, 404);
  suppressPrototypeWatcher(id, 400, "meta");
  broadcast({ type: "prototype:updated", prototype: updated });
  if (patch.title || patch.viewport || patch.width || patch.height) {
    void brainBridge.refreshWatchedContexts(updated.linkedConversationId).catch(() => {});
  }
  return c.json(updated);
});

app.get("/api/prototypes/:id/html", async (c) => {
  const id = c.req.param("id");
  const proto = await store.getPrototype(id);
  if (!proto) return c.json({ error: "Not found" }, 404);
  const html = await fs.promises.readFile(store.prototypeHtmlPath(id), "utf-8").catch(() => "");
  const headers: Record<string, string> = {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store"
  };
  if (c.req.query("download") === "1") {
    headers["Content-Disposition"] = `attachment; filename="${proto.id}.html"`;
  }
  return c.body(html, 200, headers);
});

function buildStandaloneExportHtml(rawHtml: string): string {
  let out = rawHtml;
  const headScripts: string[] = [];
  const needsTailwind = !/tailwind-browser\.js|cdn\.tailwindcss\.com|@tailwindcss\/browser/i.test(out);
  const usesLucide = /data-lucide=|lucide\.createIcons/i.test(out);
  const needsLucide = usesLucide && !/lucide(\.min)?\.js|unpkg\.com\/lucide|jsdelivr\.net\/npm\/lucide/i.test(out);
  const needsChart =
    /\bnew\s+Chart\s*\(|\bChart\./.test(out) &&
    !/chart(\.umd)?(\.min)?\.js|jsdelivr\.net\/npm\/chart\.js/i.test(out);

  if (needsTailwind) {
    headScripts.push('<script src="https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4"></script>');
  }
  if (needsLucide) {
    headScripts.push('<script src="https://unpkg.com/lucide@latest"></script>');
  }
  if (needsChart) {
    headScripts.push('<script src="https://cdn.jsdelivr.net/npm/chart.js"></script>');
  }

  if (headScripts.length > 0) {
    const block = `\n    ${headScripts.join("\n    ")}\n`;
    if (/<\/head>/i.test(out)) {
      out = out.replace(/<\/head>/i, `${block}  </head>`);
    } else {
      out = `${block}${out}`;
    }
  }

  if (needsLucide && !/lucide\.createIcons\s*\(/i.test(out)) {
    const initScript =
      '\n    <script>document.addEventListener("DOMContentLoaded",function(){if(window.lucide)window.lucide.createIcons();});</script>\n';
    if (/<\/body>/i.test(out)) {
      out = out.replace(/<\/body>/i, `${initScript}  </body>`);
    } else {
      out += initScript;
    }
  }

  return out;
}

function resolveDownloadsDir(): string {
  const home = os.homedir();
  const candidates = [
    path.join(home, "Downloads"),
    path.join(home, "Descargas")
  ];
  for (const dir of candidates) {
    if (fs.existsSync(dir)) return dir;
  }
  return candidates[0];
}

function slugifyExportName(title: string | undefined, fallbackId: string): string {
  const base = (title || fallbackId)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return base || fallbackId.replace(/[^a-zA-Z0-9_-]+/g, "-") || "riquex-frame";
}

app.post("/api/prototypes/:id/export", async (c) => {
  const id = c.req.param("id");
  const proto = await store.getPrototype(id);
  if (!proto) return c.json({ ok: false, error: "Frame no encontrado" }, 404);
  const rawHtml = await fs.promises.readFile(store.prototypeHtmlPath(id), "utf-8").catch(() => "");
  if (!rawHtml.trim()) {
    return c.json({ ok: false, error: "El frame no tiene HTML todavía" }, 400);
  }

  const standaloneHtml = buildStandaloneExportHtml(rawHtml);
  const downloadsDir = resolveDownloadsDir();
  await fs.promises.mkdir(downloadsDir, { recursive: true });

  const baseName = slugifyExportName(proto.title, proto.id);
  let fileName = `${baseName}.html`;
  let targetPath = path.join(downloadsDir, fileName);
  let counter = 2;
  while (fs.existsSync(targetPath) && counter < 200) {
    fileName = `${baseName}-${counter}.html`;
    targetPath = path.join(downloadsDir, fileName);
    counter++;
  }

  await fs.promises.writeFile(targetPath, standaloneHtml, "utf-8");
  return c.json({
    ok: true,
    fileName,
    filePath: targetPath.replace(/\\/g, "/"),
    folderName: path.basename(downloadsDir)
  });
});

app.put("/api/prototypes/:id/html", async (c) => {
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => ({}));
  const html = typeof body?.html === "string" ? body.html : "";
  if (!html.trim()) return c.json({ error: "html requerido" }, 400);
  const updated = await store.updatePrototypeHtml(id, html);
  if (!updated) return c.json({ error: "Not found" }, 404);
  if (updated.linkedConversationId) {
    void brainBridge.stagePrototype(updated.linkedConversationId, updated.id).catch(() => {});
  }
  suppressPrototypeWatcher(id, 500);
  broadcast({ type: "prototype:updated", prototype: updated });
  broadcast({
    type: "prototype:reload",
    prototypeId: id,
    changedFile: "index.html",
    timestamp: Date.now()
  });
  return c.json({ prototype: updated });
});

app.post("/api/prototypes/:id/duplicate", async (c) => {
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => ({}));
  const title = typeof body?.title === "string" ? body.title.trim() : undefined;
  const created = await store.duplicatePrototype(id, title || undefined);
  if (!created) return c.json({ error: "Not found" }, 404);
  if (created.linkedConversationId) {
    void brainBridge.stagePrototype(created.linkedConversationId, created.id).catch(() => {});
  }
  suppressPrototypeWatcher(created.id, 400);
  broadcast({ type: "prototype:updated", prototype: created });
  broadcast({ type: "canvas:focus", prototypeId: created.id });
  return c.json(created, 201);
});

app.delete("/api/prototypes/:id", async (c) => {
  const id = c.req.param("id");
  const ok = await deletePrototypeCompletely(id);
  if (!ok) return c.json({ error: "Not found" }, 404);
  return c.json({ ok: true });
});

app.post("/api/prototypes/:id/cancel", async (c) => {
  const id = c.req.param("id");
  const pendingAbort = pendingPromptCancels.get(id);
  const abortedBeforeDispatch = Boolean(pendingAbort);
  if (pendingAbort) {
    pendingAbort();
  }
  cancelledReviews.add(id);
  nativePreCreatedSkeletonIds.delete(id);
  const wasDirtyBeforeCancel = dirtyWhileGenerating.delete(id);
  clearOperationSafetyTimer(id);
  const proto = await store.getPrototype(id);
  if (!proto) {
    // Still ensure any leftover staged files are purged if already removed from canonical
    markPrototypeCancelled(id, 120_000);
    await brainBridge.removeStagedPrototype(id, [lastActiveConversationId, serverConversationId]);
    return c.json({ ok: true, action: "deleted", abortedBeforeDispatch, prototypeId: id });
  }

  const html = await fs.promises.readFile(store.prototypeHtmlPath(id), "utf-8").catch(() => "");
  const isNewSkeleton = html.includes('data-rq-loader="true"');

  if (isNewSkeleton) {
    await deletePrototypeCompletely(id, {
      markCancelledMs: 120_000,
      preferredConvId: proto.linkedConversationId
    });
    return c.json({
      ok: true,
      action: "deleted",
      abortedBeforeDispatch,
      prototypeId: id
    });
  }

  const reverted = await store.updatePrototype(id, {
    generationStatus: "ready",
    generationLabel: undefined
  });
  if (reverted) {
    suppressPrototypeWatcher(id, 400, "meta");
    if (wasDirtyBeforeCancel) {
      broadcast({
        type: "prototype:reload",
        prototypeId: id,
        changedFile: "index.html",
        timestamp: Date.now()
      });
    }
    broadcast({ type: "prototype:updated", prototype: reverted });
  }

  // Reset any in_progress/queued comments on this prototype back to pending
  const comments = await store.listComments();
  for (const cm of comments) {
    if (cm.prototypeId === id && (cm.status === "in_progress" || cm.status === "queued")) {
      suppressCommentsWatcher();
      const updatedComment = await store.updateComment(cm.id, { status: "pending" });
      if (updatedComment) broadcast({ type: "comment:updated", comment: updatedComment });
    }
  }

  void brainBridge.refreshWatchedContexts(proto.linkedConversationId).catch(() => {});

  return c.json({
    ok: true,
    action: "stopped",
    abortedBeforeDispatch,
    prototype: reverted
  });
});

// Lifecycle PreInvocation hook (read-only live Canvas context for native chat; the AI decides create vs edit via action.json)
app.post("/api/hooks/pre-invocation", async (c) => {
  hasReceivedAntigravityHook = true;
  const body = await c.req.json().catch(() => ({}));
  const convId =
    typeof body?.conversationId === "string" && body.conversationId.trim()
      ? body.conversationId.trim()
      : null;
  const artifactDir =
    typeof body?.artifactDirectoryPath === "string" && body.artifactDirectoryPath.trim()
      ? body.artifactDirectoryPath.trim()
      : null;
  const lastUserInput = typeof body?.lastUserInput === "string" ? body.lastUserInput.trim() : "";
  const invocationNum = typeof body?.invocationNum === "number" ? body.invocationNum : 1;
  const initialNumSteps = typeof body?.initialNumSteps === "number" ? body.initialNumSteps : 0;

  if (!convId || !brainBridge.isValidConversationId(convId)) {
    return c.json({});
  }

  if (artifactDir) {
    brainBridge.registerArtifactDir(convId, artifactDir);
  }

  // Skip injection if message was already structured by the extension's BottomPromptBar / dispatcher
  if (lastUserInput.startsWith("[Riquex Canvas —")) {
    lastActiveConversationId = convId;
    void brainBridge.watchConversation(convId).catch(() => {});
    return c.json({});
  }

  const normalizedInputKey = lastUserInput.slice(0, 220);
  const prevInjection = lastPreInvocationByConv.get(convId);
  if (
    prevInjection &&
    prevInjection.input === normalizedInputKey &&
    (invocationNum > 1 || Date.now() - prevInjection.timestamp < 180_000)
  ) {
    return c.json({});
  }

  const allProtos = await store.listPrototypes();
  const convProtos = allProtos.filter(
    (p) => p.linkedConversationId === convId && !isPrototypeCancelled(p.id)
  );
  const uiCtx = uiContextByConversation.get(convId) ?? null;
  const slashCmd = detectImpeccableSlashCommand(lastUserInput);
  const hasCanvasContext =
    convProtos.length > 0 ||
    uiCtx !== null ||
    Boolean(slashCmd) ||
    /\b(riquex|canvas)\b/i.test(lastUserInput);

  if (!hasCanvasContext) {
    return c.json({});
  }

  lastActiveConversationId = convId;
  await brainBridge.watchConversation(convId);
  void brainBridge.writeContextFile(convId).catch(() => {});

  const selectedIds = uiCtx?.selectedPrototypeIds ?? [];
  const pinnedIds = uiCtx?.pinnedReferenceIds ?? [];
  const defVp = uiCtx?.promptViewport ?? "desktop";
  const defInteractive = uiCtx?.promptInteractive ?? true;
  const framesDir = brainBridge.framesDir(convId).replace(/\\/g, "/");
  const actionFile = brainBridge.actionFilePath(convId).replace(/\\/g, "/");

  const [allComments, refsConfig] = await Promise.all([
    store.listComments(),
    references.readConfig()
  ]);

  const rawRefs =
    pinnedIds.length > 0
      ? await references.matchForPrompt({
          prompt: lastUserInput,
          pinnedReferenceIds: pinnedIds,
          onlyPinned: true,
          limit: Math.max(2, pinnedIds.length)
        })
      : refsConfig.useCuratedReferences
        ? await references.matchForPrompt({
            prompt: lastUserInput,
            pinnedReferenceIds: [],
            onlyPinned: false,
            limit: 2
          })
        : [];

  const [stagedRefs, frameLines] = await Promise.all([
    Promise.all(rawRefs.map((r) => brainBridge.stageCuratedReferenceMatch(convId, r))),
    Promise.all(
      convProtos.map(async (p, idx) => {
        const stagedPath = await brainBridge.stagePrototype(convId, p.id);
        const openComments = allComments.filter(
          (cm) => cm.prototypeId === p.id && cm.status !== "resolved"
        );
        const selTag = selectedIds.includes(p.id) ? " [SELECCIONADO]" : "";
        const cmtTag =
          openComments.length > 0 ? ` · ${openComments.length} comentario(s) abierto(s)` : "";
        return `${idx + 1}. "${p.title}" (\`${p.id}\`, ${p.viewport} ${p.width}x${p.height}, ${
          p.interactive === false ? "Estático" : "Interactivo"
        })${selTag}${cmtTag} → ${stagedPath}`;
      })
    )
  ]);

  let slashBlock: string[] = [];
  if (slashCmd) {
    const cmdInfo =
      IMPECCABLE_COMMANDS.find((cmd) => cmd.id === slashCmd.command) ?? IMPECCABLE_COMMANDS[0];
    const rawSkillRoot = resolveImpeccableRoot();
    const filesToStage = ["SKILL.md", `reference/${cmdInfo.referenceFile}`];
    if (slashCmd.command === "fix-slop") filesToStage.push("reference/craft-floor.md");
    const stagedSkill = await brainBridge.stageImpeccableFiles(convId, rawSkillRoot, filesToStage);
    const skillMdPath = stagedSkill.files["SKILL.md"] ?? `${rawSkillRoot}/SKILL.md`;
    const refPath =
      stagedSkill.files[`reference/${cmdInfo.referenceFile}`] ??
      `${rawSkillRoot}/reference/${cmdInfo.referenceFile}`;
    const craftFloorPath =
      stagedSkill.files["reference/craft-floor.md"] ?? `${rawSkillRoot}/reference/craft-floor.md`;
    const readOnlyNote = isReadOnlyImpeccableCommand(slashCmd.command)
      ? " (solo evaluación: NO crees un frame nuevo ni modifiques el HTML; usa start_edit con label 'Auditando…')"
      : "";
    slashBlock = [
      `Comando Impeccable detectado: /${slashCmd.command}${readOnlyNote}`,
      `Skill: ${skillMdPath} | Referencia: ${refPath}${
        slashCmd.command === "fix-slop" ? ` | Craft floor: ${craftFloorPath}` : ""
      }`
    ];
  }

  const referenceMode = uiCtx?.referenceMode ?? (pinnedIds.length > 0 ? "faithful" : "inspire");
  const contextLines: string[] = [
    `[Riquex Canvas — Contexto en vivo]`,
    convProtos.length > 0
      ? `Frames activos en este chat (${convProtos.length}):\n${frameLines.join("\n")}`
      : `Frames activos en este chat: ninguno todavía (directorio: ${framesDir})`,
    ...slashBlock,
    `Flujo Canvas (tú decides qué quiere el usuario; si el mensaje NO es de diseño/canvas, ignora este bloque y NO toques \`action.json\`):`,
    `- **CREAR frame nuevo:** primero escribe \`{"action":"start_create","slug":"<slug-nuevo>","title":"<Título>","viewport":"${defVp}","interactive":${defInteractive}}\` en \`${actionFile}\` (Overwrite: true) para mostrar el loader al instante, y luego escribe el HTML autocontenido en \`${framesDir}/<slug-nuevo>/index.html\`.`,
    `- **MODIFICAR o EVALUAR frame existente:** escribe \`{"action":"start_edit","prototypeId":"<id>","label":"Editando…"}\` en \`${actionFile}\` en paralelo con \`read_file\` del frame, y luego aplica \`edit_file\` (o devuelve diagnóstico si es evaluación).`,
    `- **Otras acciones (\`${actionFile}\`):** delete_frame, rename_frame, set_viewport, set_interactive, duplicate_frame, resolve_comments, stage_reference, visual_review.`,
    ...formatCuratedReferencesBlock(stagedRefs, referenceMode)
  ];

  lastPreInvocationByConv.set(convId, {
    input: normalizedInputKey,
    initialNumSteps,
    timestamp: Date.now()
  });

  return c.json({
    injectSteps: [{ systemMessage: { systemMessage: contextLines.join("\n") } }]
  });
});

// Lifecycle Stop hook endpoint (called automatically by Antigravity Stop hook when a turn finishes)
app.post("/api/hooks/agent-stop", async (c) => {
  hasReceivedAntigravityHook = true;
  const body = await c.req.json().catch(() => ({}));
  const convId =
    typeof body?.conversationId === "string" && body.conversationId.trim()
      ? body.conversationId.trim()
      : null;
  const artifactDir =
    typeof body?.artifactDirectoryPath === "string" && body.artifactDirectoryPath.trim()
      ? body.artifactDirectoryPath.trim()
      : null;
  const reason = typeof body?.terminationReason === "string" ? body.terminationReason : "NO_TOOL_CALL";
  const isAbortReason = reason === "USER_CANCELED" || reason === "ERROR";

  if (convId) {
    lastActiveConversationId = convId;
    lastPreInvocationByConv.delete(convId);
    if (artifactDir) {
      brainBridge.registerArtifactDir(convId, artifactDir);
    }
    await brainBridge.watchConversation(convId);
    if (!isAbortReason) {
      await brainBridge.syncConversation(convId);
    }
  }

  const protos = await store.listPrototypes();
  let clearedCount = 0;

  for (const proto of protos) {
    if (proto.generationStatus !== "generating") continue;
    if (convId && proto.linkedConversationId && proto.linkedConversationId !== convId) continue;

    const html = await fs.promises
      .readFile(store.prototypeHtmlPath(proto.id), "utf-8")
      .catch(() => "");
    const isSkeleton = html.includes('data-rq-loader="true"');

    if (isSkeleton) {
      if (isAbortReason || nativePreCreatedSkeletonIds.has(proto.id)) {
        await deletePrototypeCompletely(proto.id, {
          markCancelledMs: isAbortReason ? 120_000 : undefined,
          preferredConvId: convId ?? proto.linkedConversationId
        });
        clearedCount++;
      }
      continue;
    }

    nativePreCreatedSkeletonIds.delete(proto.id);
    const cleared = await finalizeGeneratingPrototype(proto.id);
    if (cleared) clearedCount++;
  }

  if (convId) {
    const aliasPrefix = `${convId}:`;
    for (const [key, mappedId] of Array.from(scratchSlugAliases.entries())) {
      if (!key.startsWith(aliasPrefix)) continue;
      const rawSlug = key.slice(aliasPrefix.length);
      scratchSlugAliases.delete(key);
      if (rawSlug && rawSlug !== mappedId) {
        await brainBridge.cleanupStagedAliasDir(convId, rawSlug);
      }
    }
    await brainBridge.writeContextFile(convId);
  }

  for (const protoId of Array.from(activeCommentPrototypes)) {
    const proto = protos.find((p) => p.id === protoId);
    if (convId && proto?.linkedConversationId && proto.linkedConversationId !== convId) continue;
    if (isAbortReason) {
      clearCommentSafetyTimer(protoId);
      activeCommentPrototypes.delete(protoId);
      dirtyCommentPrototypes.delete(protoId);
    } else {
      const done = await finalizeCommentEditsForPrototype(protoId, { revertIfUnchanged: true });
      if (done) clearedCount++;
    }
  }

  if (isAbortReason) {
    const comments = await store.listComments();
    for (const cm of comments) {
      if (convId && cm.linkedConversationId && cm.linkedConversationId !== convId) continue;
      if (cm.status === "in_progress" || cm.status === "queued") {
        suppressCommentsWatcher();
        const updated = await store.updateComment(cm.id, { status: "pending" });
        if (updated) broadcast({ type: "comment:updated", comment: updated });
      }
    }
  }

  // Finalize any active AI reference curations tied to this turn and force disk sync
  const finishedCuratingIds: string[] = [];
  for (const [refId, info] of curatingReferences.entries()) {
    if (convId && info.conversationId && info.conversationId !== convId) continue;
    finishedCuratingIds.push(refId);
  }
  if (finishedCuratingIds.length > 0) {
    for (const refId of finishedCuratingIds) {
      clearReferenceCurating(refId);
    }
    await references.syncFromDisk(finishedCuratingIds);
    await broadcastReferencesUpdate({ updatedIds: finishedCuratingIds });
    clearedCount += finishedCuratingIds.length;
  }

  return c.json({ ok: true, clearedCount });
});

// Comments CRUD & dispatch
app.get("/api/comments", async (c) => {
  return c.json(await store.listComments());
});

app.post("/api/comments", async (c) => {
  const body = await c.req.json();
  const parsed = CreateCommentInputSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.flatten() }, 400);
  }
  if (parsed.data.activeConversationId) {
    lastActiveConversationId = parsed.data.activeConversationId;
  }
  suppressCommentsWatcher();
  const comment = await store.createComment({
    ...parsed.data,
    autoDispatch: parsed.data.anchorType === "canvas" ? false : parsed.data.autoDispatch
  });
  broadcast({ type: "comment:created", comment });
  void brainBridge.refreshWatchedContexts(comment.linkedConversationId).catch(() => {});

  let dispatchResult = null;
  if (
    parsed.data.autoDispatch &&
    comment.anchorType !== "canvas" &&
    comment.linkedConversationId
  ) {
    dispatchResult = await dispatcher.dispatchComment(comment.id);
  }
  return c.json({ comment, dispatch: dispatchResult }, 201);
});

app.patch("/api/comments/:id", async (c) => {
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => ({}));
  suppressCommentsWatcher();
  const updated = await store.updateComment(id, {
    status: body.status,
    reply: body.reply,
    lastError: body.lastError,
    linkedConversationId: body.linkedConversationId,
    x: typeof body.x === "number" ? body.x : undefined,
    y: typeof body.y === "number" ? body.y : undefined,
    anchorType:
      body.anchorType === "canvas" || body.anchorType === "artboard" || body.anchorType === "dom"
        ? body.anchorType
        : undefined,
    clearDom: body.clearDom === true
  });
  if (!updated) return c.json({ error: "Not found" }, 404);
  broadcast({ type: "comment:updated", comment: updated });
  void brainBridge.refreshWatchedContexts(updated.linkedConversationId).catch(() => {});

  if (body.reply?.author === "user" && body.autoDispatch && updated.linkedConversationId) {
    void dispatcher.dispatchComment(updated.id);
  }
  return c.json(updated);
});

app.post("/api/comments/:id/dispatch", async (c) => {
  const id = c.req.param("id");
  const res = await dispatcher.dispatchComment(id);
  return c.json(res, res.dispatched ? 200 : 409);
});

app.post("/api/comments/dispatch-batch", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const ids = Array.isArray(body?.commentIds)
    ? body.commentIds.filter((x: unknown): x is string => typeof x === "string")
    : [];
  if (ids.length === 0) return c.json({ error: "commentIds vacío" }, 400);
  const results = await dispatcher.dispatchBatch(ids);
  return c.json({ results });
});

app.delete("/api/comments/:id", async (c) => {
  const id = c.req.param("id");
  suppressCommentsWatcher();
  const ok = await store.deleteComment(id);
  if (!ok) return c.json({ error: "Not found" }, 404);
  broadcast({ type: "comment:deleted", commentId: id });
  void brainBridge.refreshWatchedContexts().catch(() => {});
  return c.json({ ok: true });
});

// Prompt bar dispatch (HTML + Tailwind + Reference Images + Optional Pinned/Curated References)
app.post("/api/prompt", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const conversationId =
    typeof body?.conversationId === "string" && body.conversationId.trim()
      ? body.conversationId.trim()
      : null;
  if (conversationId) lastActiveConversationId = conversationId;

  const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
  const rawImages = Array.isArray(body?.images) ? body.images.slice(0, 4) : [];
  if (!prompt && rawImages.length === 0) {
    return c.json({ error: "Prompt vacío" }, 400);
  }

  const attachments: Array<{ name: string; filePath: string }> = [];
  if (rawImages.length > 0) {
    await fs.promises.mkdir(store.capturesDir, { recursive: true });
    const stamp = Date.now();
    for (let i = 0; i < rawImages.length; i++) {
      const item = rawImages[i];
      if (!item || typeof item.dataUrl !== "string") continue;
      const match = item.dataUrl.match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,(.+)$/i);
      if (!match) continue;
      const ext = match[1].toLowerCase() === "jpeg" ? "jpg" : match[1].toLowerCase();
      const buf = Buffer.from(match[2], "base64");
      if (buf.length === 0 || buf.length > 10 * 1024 * 1024) continue;
      const fileName = `ref-${stamp}-${i + 1}.${ext}`;
      const fullPath = path.join(store.capturesDir, fileName);
      await fs.promises.writeFile(fullPath, buf);
      attachments.push({
        name:
          typeof item.name === "string" && item.name.trim()
            ? item.name.trim().slice(0, 80)
            : fileName,
        filePath: fullPath.replace(/\\/g, "/")
      });
    }
  }

  const useCuratedReferences =
    typeof body?.useCuratedReferences === "boolean" ? body.useCuratedReferences : undefined;
  const pinnedReferenceIds = Array.isArray(body?.pinnedReferenceIds)
    ? body.pinnedReferenceIds
        .filter((id: unknown): id is string => typeof id === "string" && id.trim().length > 0)
        .slice(0, 3)
    : [];
  const parsedRefMode = ReferenceModeSchema.safeParse(body?.referenceMode);
  const referenceMode = parsedRefMode.success
    ? parsedRefMode.data
    : pinnedReferenceIds.length > 0
      ? "faithful"
      : "inspire";

  const selectedPrototypeId =
    typeof body?.selectedPrototypeId === "string" && body.selectedPrototypeId.trim()
      ? body.selectedPrototypeId.trim()
      : null;
  const parsedIntentMode = PromptIntentModeSchema.safeParse(body?.intentMode);
  const intentMode = parsedIntentMode.success ? parsedIntentMode.data : "auto";
  const requestedViewport = ViewportPresetSchema.safeParse(body?.viewport);

  const [selectedPrototype, allPrototypes] = await Promise.all([
    selectedPrototypeId ? store.getPrototype(selectedPrototypeId) : Promise.resolve(null),
    store.listPrototypes()
  ]);
  const conversationPrototypes = conversationId
    ? allPrototypes.filter(
        (p) => p.linkedConversationId === conversationId && !isPrototypeCancelled(p.id)
      )
    : [];

  // Only pre-create or pre-lock when the intent is EXPLICIT (empty canvas or manual user selection).
  // In "auto" mode with existing frames, the AI decides create vs edit via action.json (start_create / start_edit).
  const isEmptyCanvas = conversationPrototypes.length === 0 && !selectedPrototype;
  const shouldCreateNew = intentMode === "create" || isEmptyCanvas;
  const effectiveEditPrototype =
    intentMode === "edit" && selectedPrototype ? selectedPrototype : null;
  const isAiDecides = !shouldCreateNew && !effectiveEditPrototype;

  const defaultViewport: "desktop" | "tablet" | "mobile" =
    requestedViewport.success && requestedViewport.data !== "custom"
      ? requestedViewport.data
      : "desktop";
  const defaultInteractive = body?.interactive !== false;

  const refsConfig = await references.readConfig();
  const autoRefs =
    (shouldCreateNew || isAiDecides) && (useCuratedReferences ?? refsConfig.useCuratedReferences);
  const curatedReferences =
    autoRefs || pinnedReferenceIds.length > 0
      ? await references.matchForPrompt({
          prompt: prompt || "Diseño visual desde el canvas",
          pinnedReferenceIds,
          onlyPinned: !autoRefs && pinnedReferenceIds.length > 0,
          limit: Math.max(2, pinnedReferenceIds.length)
        })
      : [];

  const targetPrototypes = [];

  if (shouldCreateNew) {
    const dims = VIEWPORT_DIMENSIONS[defaultViewport];
    const frameTitle =
      (typeof body?.title === "string" && body.title.trim()) ||
      prompt.split(/\r?\n/)[0].replace(/\s+/g, " ").slice(0, 42).trim() ||
      "Nuevo diseño";

    const currentSettings = await store.readSettings();
    const created = await store.createPrototype({
      title: frameTitle,
      description: prompt.slice(0, 160),
      html: buildSkeletonHtml(frameTitle, {
        subtitle: "Generando diseño…",
        viewport: defaultViewport,
        accentHue: currentSettings.accentHue,
        accentIntensity: currentSettings.accentIntensity
      }),
      viewport: defaultViewport,
      interactive: defaultInteractive,
      width: dims.width,
      height: dims.height,
      x: typeof body?.x === "number" ? body.x : undefined,
      y: typeof body?.y === "number" ? body.y : undefined,
      linkedConversationId: conversationId,
      generationStatus: "generating",
      generationKind: "create",
      generationLabel: "Enviando…"
    });
    clearPrototypeCancelled(created.id);
    suppressPrototypeWatcher(created.id, 400);
    broadcast({ type: "prototype:updated", prototype: created });
    targetPrototypes.push(created);

    broadcast({ type: "canvas:focus", prototypeId: created.id });
    // Brief grace window so pressing "Detener" right after submit cancels with 0 tokens
    const cancelledDuringGrace = await waitPromptGraceWindow([created.id], PROMPT_GRACE_MS);
    if (cancelledDuringGrace) {
      await deletePrototypeCompletely(created.id, {
        markCancelledMs: 120_000,
        preferredConvId: conversationId
      });
      return c.json(
        {
          dispatched: false,
          cancelled: true,
          abortedBeforeDispatch: true,
          action: "create",
          prototype: null,
          prototypes: []
        },
        200
      );
    }
    if (!isPrototypeCancelled(created.id)) {
      const gen = await store.updatePrototype(created.id, {
        generationLabel: "Generando…"
      });
      if (gen) {
        targetPrototypes[0] = gen;
        suppressPrototypeWatcher(gen.id, 400, "meta");
        broadcast({ type: "prototype:updated", prototype: gen });
      }
    }
  } else if (effectiveEditPrototype) {
    dirtyWhileGenerating.delete(effectiveEditPrototype.id);
    const editing = await store.updatePrototype(effectiveEditPrototype.id, {
      generationStatus: "generating",
      generationKind: "edit",
      generationLabel: "Editando…"
    });
    if (editing) {
      suppressPrototypeWatcher(editing.id, 400, "meta");
      broadcast({ type: "prototype:updated", prototype: editing });
    }
  }

  const result = await dispatcher.dispatchCanvasPrompt(
    conversationId,
    prompt || "Usa las imágenes adjuntas como referencia visual.",
    {
      selectedPrototype: effectiveEditPrototype,
      targetPrototype: targetPrototypes[0] ?? null,
      targetPrototypes,
      availablePrototypes: isAiDecides ? conversationPrototypes : [],
      selectedHintId: isAiDecides ? selectedPrototypeId : null,
      defaultViewport,
      defaultInteractive,
      attachments,
      curatedReferences,
      referenceMode
    }
  );

  if (result.dispatched && curatedReferences.length > 0) {
    void references.markUsed(curatedReferences.map((r) => r.id)).then((usedIds) => {
      if (usedIds.length > 0) {
        void broadcastReferencesUpdate({ updatedIds: usedIds });
      }
    });
  }

  const survivingTargetPrototypes = [];
  if (targetPrototypes.length > 0) {
    if (!result.dispatched) {
      for (const tp of targetPrototypes) {
        await deletePrototypeCompletely(tp.id, { preferredConvId: conversationId });
      }
    } else {
      if (result.conversationId) {
        lastActiveConversationId = result.conversationId;
      }
      for (const tp of targetPrototypes) {
        if (isPrototypeCancelled(tp.id)) {
          await deletePrototypeCompletely(tp.id, {
            markCancelledMs: 120_000,
            preferredConvId: result.conversationId ?? conversationId
          });
          continue;
        }
        const stillExists = await store.getPrototype(tp.id);
        if (!stillExists) continue;
        if (result.conversationId && result.conversationId !== stillExists.linkedConversationId) {
          const linked = await store.updatePrototype(tp.id, {
            linkedConversationId: result.conversationId
          });
          if (linked) {
            suppressPrototypeWatcher(linked.id, 400, "meta");
            broadcast({ type: "prototype:updated", prototype: linked });
            armOperationSafetyTimer(linked.id, 180_000, result.conversationId ?? conversationId);
            survivingTargetPrototypes.push(linked);
            continue;
          }
        }
        armOperationSafetyTimer(
          stillExists.id,
          180_000,
          result.conversationId ?? conversationId ?? stillExists.linkedConversationId
        );
        survivingTargetPrototypes.push(stillExists);
      }
      if (survivingTargetPrototypes.length === 0) {
        return c.json(
          {
            dispatched: false,
            cancelled: true,
            action: "create",
            prototype: null,
            prototypes: []
          },
          200
        );
      }
    }
  } else if (effectiveEditPrototype && !result.dispatched) {
    clearOperationSafetyTimer(effectiveEditPrototype.id);
    const reverted = await store.updatePrototype(effectiveEditPrototype.id, {
      generationStatus: "ready",
      generationLabel: undefined
    });
    if (reverted) {
      suppressPrototypeWatcher(reverted.id, 400, "meta");
      broadcast({ type: "prototype:updated", prototype: reverted });
    }
  } else if (effectiveEditPrototype && result.dispatched) {
    armOperationSafetyTimer(
      effectiveEditPrototype.id,
      120_000,
      result.conversationId ?? conversationId ?? effectiveEditPrototype.linkedConversationId
    );
  }

  void brainBridge.refreshWatchedContexts(result.conversationId ?? conversationId).catch(() => {});

  return c.json(
    {
      ...result,
      action: shouldCreateNew ? "create" : effectiveEditPrototype ? "edit" : "auto",
      targetPrototype: effectiveEditPrototype,
      prototype: survivingTargetPrototypes[0] ?? null,
      prototypes: survivingTargetPrototypes
    },
    result.dispatched ? 200 : 409
  );
});

// On-demand Impeccable skill runner (invoked ONLY from Help drawer / slash command / element action)
app.post("/api/impeccable/run", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const parsed = ImpeccableRunInputSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.flatten() }, 400);
  }
  const cmd = parsed.data.command;
  const customPrompt = parsed.data.customPrompt?.trim() ?? "";
  const convId = parsed.data.conversationId ?? lastActiveConversationId ?? null;
  if (convId) lastActiveConversationId = convId;

  const [explicitProto, allProtos] = await Promise.all([
    parsed.data.prototypeId ? store.getPrototype(parsed.data.prototypeId) : Promise.resolve(null),
    store.listPrototypes()
  ]);
  const convProtos = convId
    ? allProtos.filter((p) => p.linkedConversationId === convId && !isPrototypeCancelled(p.id))
    : [];

  const isReadOnlyCmd = isReadOnlyImpeccableCommand(cmd);
  const intentMode = parsed.data.intentMode ?? "auto";
  const defaultViewport: "desktop" | "tablet" | "mobile" =
    parsed.data.viewport && parsed.data.viewport !== "custom" ? parsed.data.viewport : "desktop";
  const defaultInteractive = parsed.data.interactive !== false;

  if (isReadOnlyCmd && !explicitProto && convProtos.length === 0) {
    return c.json(
      {
        dispatched: false,
        reason: `Crea primero un frame en el canvas para ejecutar /${cmd}.`
      },
      409
    );
  }

  // Only pre-create when explicit (/craft, manual "create", or empty canvas for non-readonly).
  // Otherwise, let the AI decide via action.json (start_create / start_edit) unless target is explicit/sole.
  const shouldCreateNewFrame =
    !parsed.data.dom &&
    !isReadOnlyCmd &&
    (cmd === "craft" ||
      intentMode === "create" ||
      (convProtos.length === 0 && !explicitProto));

  let createdNewProto: (typeof convProtos)[number] | null = null;
  let targetProtoId: string | null = null;

  if (shouldCreateNewFrame) {
    const dims = VIEWPORT_DIMENSIONS[defaultViewport];
    const frameTitle =
      customPrompt.split(/\r?\n/)[0].replace(/\s+/g, " ").slice(0, 42).trim() ||
      `Impeccable /${cmd}`;
    const currentSettings = await store.readSettings();
    createdNewProto = await store.createPrototype({
      title: frameTitle,
      description: customPrompt.slice(0, 160),
      html: buildSkeletonHtml(frameTitle, {
        subtitle: `Impeccable /${cmd}…`,
        viewport: defaultViewport,
        accentHue: currentSettings.accentHue,
        accentIntensity: currentSettings.accentIntensity
      }),
      viewport: defaultViewport,
      interactive: defaultInteractive,
      width: dims.width,
      height: dims.height,
      linkedConversationId: convId,
      generationStatus: "generating",
      generationKind: "create",
      generationLabel: `Impeccable /${cmd}…`
    });
    clearPrototypeCancelled(createdNewProto.id);
    suppressPrototypeWatcher(createdNewProto.id, 400);
    broadcast({ type: "prototype:updated", prototype: createdNewProto });
    broadcast({ type: "canvas:focus", prototypeId: createdNewProto.id });
    targetProtoId = createdNewProto.id;
  } else {
    const isExplicitEditTarget =
      Boolean(parsed.data.dom && explicitProto) ||
      Boolean(intentMode === "edit" && explicitProto) ||
      Boolean(isReadOnlyCmd && (explicitProto || convProtos.length === 1)) ||
      Boolean(!customPrompt && (explicitProto || convProtos.length === 1));

    const resolvedTarget = isExplicitEditTarget
      ? explicitProto ?? (convProtos.length === 1 ? convProtos[0] : null)
      : null;
    targetProtoId = resolvedTarget?.id ?? null;

    if (targetProtoId) {
      dirtyWhileGenerating.delete(targetProtoId);
      const label = isReadOnlyCmd ? `Auditando /${cmd}…` : `Impeccable /${cmd}…`;
      const active = await store.updatePrototype(targetProtoId, {
        generationStatus: "generating",
        generationKind: "edit",
        generationLabel: label
      });
      if (active) {
        suppressPrototypeWatcher(targetProtoId, 400, "meta");
        broadcast({ type: "prototype:updated", prototype: active });
      }
    }
  }

  const result = await dispatcher.dispatchImpeccable(
    {
      ...parsed.data,
      prototypeId: targetProtoId,
      conversationId: convId
    },
    {
      isNewFrame: Boolean(createdNewProto),
      availablePrototypes: !targetProtoId ? convProtos : [],
      selectedHintId: !targetProtoId ? explicitProto?.id ?? null : null,
      defaultViewport,
      defaultInteractive
    }
  );

  if (createdNewProto) {
    if (!result.dispatched || isPrototypeCancelled(createdNewProto.id)) {
      await deletePrototypeCompletely(createdNewProto.id, { preferredConvId: convId });
      createdNewProto = null;
    } else {
      armOperationSafetyTimer(createdNewProto.id, 180_000, result.conversationId ?? convId);
    }
  } else if (targetProtoId) {
    if (!result.dispatched) {
      clearOperationSafetyTimer(targetProtoId);
      dirtyWhileGenerating.delete(targetProtoId);
      const reverted = await store.updatePrototype(targetProtoId, {
        generationStatus: "ready",
        generationLabel: undefined
      });
      if (reverted) {
        suppressPrototypeWatcher(targetProtoId, 400, "meta");
        broadcast({ type: "prototype:updated", prototype: reverted });
      }
    } else {
      armOperationSafetyTimer(
        targetProtoId,
        isReadOnlyCmd ? 45_000 : 180_000,
        result.conversationId ?? convId
      );
    }
  }

  void brainBridge.refreshWatchedContexts(result.conversationId ?? convId).catch(() => {});
  return c.json(
    {
      ...result,
      prototype: createdNewProto,
      isNewFrame: Boolean(createdNewProto)
    },
    result.dispatched ? 200 : 409
  );
});

// Curated Global Design Reference Library API (Biblioteca de Buen Gusto)
app.get("/api/references", async (c) => {
  const [entries, config] = await Promise.all([
    references.listReferences(),
    references.readConfig()
  ]);
  return c.json({
    rootDir: references.rootDir.replace(/\\/g, "/"),
    total: entries.length,
    useCuratedReferences: config.useCuratedReferences,
    curatingReferenceIds: getCuratingReferenceIds(),
    references: entries
  });
});

app.get("/api/references/config", async (c) => {
  return c.json(await references.readConfig());
});

app.patch("/api/references/config", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const next = await references.updateConfig({
    useCuratedReferences:
      typeof body?.useCuratedReferences === "boolean" ? body.useCuratedReferences : undefined
  });
  await broadcastReferencesUpdate();
  return c.json(next);
});

app.post("/api/references/extract", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const parsed = ExtractUrlInputSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.flatten() }, 400);
  }
  try {
    const extraction = await references.extractFromUrl(parsed.data);
    return c.json({ ok: true, extraction });
  } catch (err) {
    return c.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      500
    );
  }
});

app.post("/api/references/save", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const parsed = SaveReferenceInputSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.flatten() }, 400);
  }
  try {
    const entry = await references.saveFromExtraction(parsed.data);
    await broadcastReferencesUpdate({ updatedIds: [entry.id] });
    return c.json({ ok: true, reference: entry }, 201);
  } catch (err) {
    return c.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      400
    );
  }
});

app.post("/api/references/save-full-page", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const parsed = SaveFullPageReferenceInputSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.flatten() }, 400);
  }
  try {
    const entry = await references.saveFullPageFromExtraction(parsed.data);
    await broadcastReferencesUpdate({ updatedIds: [entry.id] });
    return c.json({ ok: true, reference: entry }, 201);
  } catch (err) {
    return c.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      400
    );
  }
});

app.post("/api/references/upload", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const parsed = UploadReferenceInputSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.flatten() }, 400);
  }
  try {
    const entry = await references.saveFromUpload(parsed.data);
    await broadcastReferencesUpdate({ updatedIds: [entry.id] });
    return c.json({ ok: true, reference: entry }, 201);
  } catch (err) {
    return c.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      400
    );
  }
});

app.post("/api/references/from-prototype/:id", async (c) => {
  const protoId = c.req.param("id");
  const proto = await store.getPrototype(protoId);
  if (!proto) return c.json({ error: "Frame no encontrado" }, 404);
  const body = await c.req.json().catch(() => ({}));
  const html = await fs.promises.readFile(store.prototypeHtmlPath(proto.id), "utf-8").catch(() => "");
  if (!html.trim()) return c.json({ error: "El frame no tiene HTML todavía" }, 400);
  try {
    const entry = await references.saveFromPrototype({
      proto,
      previewUrl: `http://127.0.0.1:${port}/preview/${encodeURIComponent(proto.id)}/`,
      html,
      title: typeof body?.title === "string" ? body.title : undefined,
      category: body?.category,
      tone: body?.tone
    });
    await broadcastReferencesUpdate({ updatedIds: [entry.id] });
    return c.json({ ok: true, reference: entry }, 201);
  } catch (err) {
    return c.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      500
    );
  }
});

app.patch("/api/references/:id", async (c) => {
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => ({}));
  const parsed = UpdateReferenceInputSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.flatten() }, 400);
  }
  const updated = await references.updateReference(id, parsed.data);
  if (!updated) return c.json({ error: "Referencia no encontrada" }, 404);
  clearReferenceCurating(id);
  await broadcastReferencesUpdate({ updatedIds: [id] });
  return c.json({ ok: true, reference: updated });
});

app.post("/api/references/curate", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const ids = Array.isArray(body?.referenceIds)
    ? body.referenceIds.filter((x: unknown): x is string => typeof x === "string" && x.trim().length > 0)
    : typeof body?.referenceId === "string"
      ? [body.referenceId]
      : [];
  if (ids.length === 0) {
    return c.json({ error: "referenceIds requerido" }, 400);
  }
  const entries = (await Promise.all(ids.map((id: string) => references.getReference(id)))).filter(
    (e): e is NonNullable<typeof e> => Boolean(e)
  );
  if (entries.length === 0) {
    return c.json({ error: "Referencias no encontradas" }, 404);
  }
  const convId =
    typeof body?.conversationId === "string" && body.conversationId.trim()
      ? body.conversationId.trim()
      : lastActiveConversationId;

  for (const entry of entries) {
    armReferenceCurating(entry.id, convId);
  }
  await broadcastReferencesUpdate();

  const result = await dispatcher.dispatchCurateReferences(convId, entries);
  if (!result.dispatched) {
    for (const entry of entries) {
      clearReferenceCurating(entry.id);
    }
    await broadcastReferencesUpdate();
  } else {
    const resolvedConvId = result.conversationId ?? convId;
    if (resolvedConvId) {
      lastActiveConversationId = resolvedConvId;
      for (const entry of entries) {
        if (curatingReferences.has(entry.id)) {
          armReferenceCurating(entry.id, resolvedConvId);
        }
      }
    }
  }
  return c.json(
    { ...result, curatingReferenceIds: getCuratingReferenceIds() },
    result.dispatched ? 200 : 409
  );
});

app.post("/api/prototypes/:id/verify-fidelity", async (c) => {
  const protoId = c.req.param("id");
  const body = await c.req.json().catch(() => ({}));
  const referenceId = typeof body?.referenceId === "string" ? body.referenceId.trim() : "";
  if (!referenceId) return c.json({ error: "referenceId requerido" }, 400);

  const [proto, refEntry] = await Promise.all([
    store.getPrototype(protoId),
    references.getReference(referenceId)
  ]);
  if (!proto) return c.json({ error: "Frame no encontrado" }, 404);
  if (!refEntry) return c.json({ error: "Referencia no encontrada" }, 404);

  const convId =
    typeof body?.conversationId === "string" && body.conversationId.trim()
      ? body.conversationId.trim()
      : proto.linkedConversationId ?? lastActiveConversationId;

  dirtyWhileGenerating.delete(proto.id);
  const checkingProto = await store.updatePrototype(proto.id, {
    generationStatus: "generating",
    generationKind: "scan",
    generationLabel: "Verificando fidelidad…"
  });
  if (checkingProto) {
    suppressPrototypeWatcher(proto.id, 400, "meta");
    broadcast({ type: "prototype:updated", prototype: checkingProto });
  }

  const clearFidelityState = async () => {
    clearOperationSafetyTimer(proto.id);
    const restored = await store.updatePrototype(proto.id, {
      generationStatus: "ready",
      generationLabel: undefined
    });
    if (restored) {
      suppressPrototypeWatcher(proto.id, 400, "meta");
      broadcast({ type: "prototype:updated", prototype: restored });
    }
  };

  try {
    await fs.promises.mkdir(store.capturesDir, { recursive: true });
    const shotPath = path.join(store.capturesDir, `fidelity-${proto.id}-${Date.now()}.jpg`);
    const targetWidth = refEntry.metrics.width >= 320 && refEntry.metrics.width <= 1920
      ? refEntry.metrics.width
      : proto.width;
    const shot = await captureLocalPreviewScreenshot({
      url: `http://127.0.0.1:${port}/preview/${encodeURIComponent(proto.id)}/`,
      outPath: shotPath,
      width: targetWidth,
      height: proto.height,
      fullPage: proto.interactive === false || refEntry.category === "full-page"
    });
    const result = await dispatcher.dispatchFidelityCheck(convId, proto, refEntry, shot.imagePath);
    if (!result.dispatched) {
      await clearFidelityState();
    } else {
      armOperationSafetyTimer(proto.id, 110_000, result.conversationId ?? convId);
    }
    return c.json({ ...result, capturePath: shot.imagePath }, result.dispatched ? 200 : 409);
  } catch (err) {
    await clearFidelityState();
    return c.json(
      { dispatched: false, reason: err instanceof Error ? err.message : String(err) },
      500
    );
  }
});

app.post("/api/prototypes/:id/visual-review", async (c) => {
  const protoId = c.req.param("id");
  const body = await c.req.json().catch(() => ({}));
  const proto = await store.getPrototype(protoId);
  if (!proto) return c.json({ dispatched: false, reason: "Frame no encontrado" }, 404);

  const parsedMode = VisualReviewModeSchema.safeParse(body?.mode);
  const mode = parsedMode.success ? parsedMode.data : "fix";
  const convId =
    typeof body?.conversationId === "string" && body.conversationId.trim()
      ? body.conversationId.trim()
      : proto.linkedConversationId ?? lastActiveConversationId;

  cancelledReviews.delete(proto.id);
  dirtyWhileGenerating.delete(proto.id);
  const reviewingProto = await store.updatePrototype(proto.id, {
    generationStatus: "generating",
    generationKind: "scan",
    generationLabel: "Revisando…"
  });
  if (reviewingProto) {
    suppressPrototypeWatcher(proto.id, 400, "meta");
    broadcast({ type: "prototype:updated", prototype: reviewingProto });
  }

  const clearReviewState = async () => {
    clearOperationSafetyTimer(proto.id);
    const restored = await store.updatePrototype(proto.id, {
      generationStatus: "ready",
      generationLabel: undefined
    });
    if (restored) {
      suppressPrototypeWatcher(proto.id, 400, "meta");
      broadcast({ type: "prototype:updated", prototype: restored });
    }
  };

  try {
    const multiDevice = body?.multiDevice !== false;
    const report = await inspectLocalPreview({
      url: `http://127.0.0.1:${port}/preview/${encodeURIComponent(proto.id)}/`,
      outDir: store.capturesDir,
      filePrefix: proto.id,
      width: proto.width,
      height: proto.height,
      multiDevice,
      viewportPreset: proto.viewport,
      isCancelled: () => cancelledReviews.has(proto.id)
    });

    if (cancelledReviews.has(proto.id)) {
      cancelledReviews.delete(proto.id);
      await clearReviewState();
      return c.json({ dispatched: false, cancelled: true, reason: "Revisión cancelada." }, 200);
    }

    const result = await dispatcher.dispatchVisualReview(convId, proto, report, mode);
    if (!result.dispatched || mode === "report") {
      await clearReviewState();
    } else {
      armOperationSafetyTimer(proto.id, 110_000, result.conversationId ?? convId);
    }
    return c.json(
      {
        ...result,
        durationMs: report.durationMs,
        testedViewports: report.testedViewports,
        screenshotsCount: report.screenshots.length,
        findingsCount: report.findings.length,
        findings: report.findings
      },
      result.dispatched ? 200 : 409
    );
  } catch (err) {
    await clearReviewState();
    return c.json(
      { dispatched: false, reason: err instanceof Error ? err.message : String(err) },
      500
    );
  }
});

app.post("/api/references/search", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const parsed = SearchReferencesInputSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.flatten() }, 400);
  }
  const matches = await references.searchReferences(parsed.data);
  return c.json({ ok: true, references: matches });
});

app.get("/api/references/staging/:extractionId/:fileName", async (c) => {
  const extractionId = path.basename(c.req.param("extractionId"));
  const fileName = path.basename(c.req.param("fileName"));
  const imgPath = path.join(references.stagingDir, extractionId, fileName);
  if (!fs.existsSync(imgPath)) return c.json({ error: "Captura temporal no encontrada" }, 404);
  const data = await fs.promises.readFile(imgPath);
  return c.body(data, 200, {
    "Content-Type": "image/jpeg",
    "Cache-Control": "no-store"
  });
});

app.get("/api/references/:id/tokens", async (c) => {
  const id = c.req.param("id");
  const tokens = await references.getDesignTokens(id);
  if (!tokens) return c.json({ error: "Sin design tokens para esta referencia" }, 404);
  return c.json({ ok: true, designTokens: tokens });
});

app.get("/api/references/:id/section-image/:fileName", async (c) => {
  const id = path.basename(c.req.param("id"));
  const fileName = path.basename(c.req.param("fileName"));
  const imgPath = path.join(references.itemsDir, id, "sections", fileName);
  if (!fs.existsSync(imgPath)) return c.json({ error: "Recorte de sección no encontrado" }, 404);
  const data = await fs.promises.readFile(imgPath);
  return c.body(data, 200, {
    "Content-Type": "image/jpeg",
    "Cache-Control": "public, max-age=3600"
  });
});

app.get("/api/references/:id/image", async (c) => {
  const id = c.req.param("id");
  const variant = c.req.query("variant") === "mobile" ? "mobile" : "desktop";
  const entry = await references.getReference(id);
  if (!entry) return c.json({ error: "Referencia no encontrada" }, 404);
  const imgPath =
    variant === "mobile" && entry.mobileImagePath ? entry.mobileImagePath : entry.desktopImagePath;
  if (!fs.existsSync(imgPath)) return c.json({ error: "Imagen no encontrada" }, 404);
  const ext = path.extname(imgPath).toLowerCase();
  const contentType =
    ext === ".png"
      ? "image/png"
      : ext === ".webp"
        ? "image/webp"
        : ext === ".gif"
          ? "image/gif"
          : "image/jpeg";
  const data = await fs.promises.readFile(imgPath);
  const hasVersion = Boolean(c.req.query("v"));
  return c.body(data, 200, {
    "Content-Type": contentType,
    "Cache-Control": hasVersion ? "public, max-age=3600" : "no-cache"
  });
});

app.post("/api/references/:id/stage", async (c) => {
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => ({}));
  const convId =
    (typeof body?.conversationId === "string" && body.conversationId.trim()) ||
    c.req.query("conversationId")?.trim() ||
    lastActiveConversationId;
  if (!convId || !brainBridge.isValidConversationId(convId)) {
    return c.json({ error: "conversationId inválido" }, 400);
  }
  const entry = await references.getReference(id);
  if (!entry) return c.json({ error: "Referencia no encontrada" }, 404);
  const staged = await brainBridge.stageReferenceEntryReadOnly(convId, entry);
  return c.json({ ok: true, reference: staged });
});

app.delete("/api/references/:id", async (c) => {
  const id = c.req.param("id");
  const ok = await references.deleteReference(id);
  if (!ok) return c.json({ error: "Referencia no encontrada" }, 404);
  clearReferenceCurating(id);
  await broadcastReferencesUpdate({ deletedIds: [id] });
  return c.json({ ok: true });
});

// Realtime SSE stream
app.get("/api/events", async (c) => {
  const convId = c.req.query("conversationId")?.trim() || null;
  if (convId) {
    lastActiveConversationId = convId;
    void brainBridge.watchConversation(convId);
  }
  const encoder = new TextEncoder();
  let sendFn: ((payload: string) => void) | null = null;
  let heartbeat: NodeJS.Timeout | null = null;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      sendFn = (payload: string) => {
        controller.enqueue(encoder.encode(`data: ${payload}\n\n`));
      };
      sseClients.add(sendFn);

      const fullState = await buildFullStatePayload();
      const sync: WsEvent = {
        type: "state:sync",
        ...fullState
      };
      sendFn(JSON.stringify(sync));

      heartbeat = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": ping\n\n"));
        } catch {
          if (heartbeat) clearInterval(heartbeat);
          if (sendFn) sseClients.delete(sendFn);
        }
      }, 20000);
    },
    cancel() {
      if (heartbeat) clearInterval(heartbeat);
      if (sendFn) sseClients.delete(sendFn);
    }
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
      Connection: "keep-alive",
      "Access-Control-Allow-Origin": "*"
    }
  });
});

// Preview & local kit routes
registerPreviewRoutes(app, store, bridgeDistPath, kitDistDir);

// WebSocket fallback
const wss = new WebSocketServer({ noServer: true });
app.get(
  "/ws",
  upgradeWebSocket(() => ({
    async onOpen(_evt, ws) {
      wsClients.add(ws);
      const fullState = await buildFullStatePayload();
      const sync: WsEvent = {
        type: "state:sync",
        ...fullState
      };
      ws.send(JSON.stringify(sync));
    },
    onClose(_evt, ws) {
      wsClients.delete(ws);
    }
  }))
);

// Serve built Canvas UI
if (fs.existsSync(uiDistDir)) {
  const mimeByExt: Record<string, string> = {
    ".html": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2"
  };

  app.get("*", async (c) => {
    const reqPath = c.req.path === "/" ? "index.html" : c.req.path.replace(/^\/+/, "");
    const candidate = path.resolve(uiDistDir, reqPath);
    const target =
      candidate.startsWith(uiDistDir) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()
        ? candidate
        : path.join(uiDistDir, "index.html");
    const ext = path.extname(target).toLowerCase();
    const content = await fs.promises.readFile(target);
    const noCache = ext === ".html" || ext === ".js" || ext === ".css";
    return c.body(content, 200, {
      "Content-Type": mimeByExt[ext] || "application/octet-stream",
      "Cache-Control": noCache ? "no-store" : "public, max-age=3600"
    });
  });
}

startPrototypeWatcher(store, broadcast, {
  uiDistDir: fs.existsSync(uiDistDir) ? uiDistDir : undefined,
  getActiveConversationId: () => lastActiveConversationId,
  onPrototypeDirDeleted: (prototypeId) => {
    void brainBridge
      .removeStagedPrototype(prototypeId, [lastActiveConversationId, serverConversationId])
      .catch(() => {});
  },
  onPrototypeChanged: (_prototypeId, linkedConversationId) => {
    void brainBridge.refreshWatchedContexts(linkedConversationId).catch(() => {});
  },
  shouldDeferCompletion: (prototypeId, meta) =>
    meta.generationStatus === "generating" || activeCommentPrototypes.has(prototypeId),
  onDeferredFileChange: (prototypeId, meta) => {
    if (meta.generationStatus === "generating") {
      markDirtyWhileGenerating(prototypeId);
    } else if (activeCommentPrototypes.has(prototypeId)) {
      markDirtyCommentPrototype(prototypeId);
    }
  }
});

references.startWatcher((change) => {
  for (const id of [...change.updatedIds, ...change.deletedIds]) {
    clearReferenceCurating(id);
  }
  void broadcastReferencesUpdate({
    updatedIds: change.updatedIds,
    deletedIds: change.deletedIds
  });
});

const server = serve(
  {
    fetch: app.fetch,
    port,
    hostname: "127.0.0.1"
  },
  (info) => {
    const runtimePayload = JSON.stringify(
      { port: info.port, pid: process.pid, startedAt: new Date().toISOString() },
      null,
      2
    );
    const runtimeFile = path.join(store.canvasDir, "runtime.json");
    fs.mkdirSync(store.canvasDir, { recursive: true });
    fs.writeFileSync(runtimeFile, runtimePayload);
    try {
      const globalDir = path.join(os.homedir(), ".riquex-canvas");
      fs.mkdirSync(globalDir, { recursive: true });
      fs.writeFileSync(path.join(globalDir, "runtime.json"), runtimePayload);
    } catch {
      // ignore global runtime mirror failures
    }
    console.log(`[riquex-canvas] Ready on http://127.0.0.1:${info.port}`);
  }
);

server.on("upgrade", (req, socket, head) => {
  if (req.url?.startsWith("/ws")) {
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, req);
    });
  }
});
