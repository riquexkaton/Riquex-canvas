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
  ImpeccableRunInputSchema,
  ReferenceModeSchema,
  SaveFullPageReferenceInputSchema,
  SaveReferenceInputSchema,
  SearchReferencesInputSchema,
  UpdateReferenceInputSchema,
  UploadReferenceInputSchema,
  VIEWPORT_DIMENSIONS,
  ViewportPresetSchema,
  VisualReviewModeSchema,
  WsEvent
} from "@riquex/shared";
import { buildSkeletonHtml, CanvasStore } from "./store.js";
import { AntigravityDispatcher } from "./dispatcher.js";
import { BrainBridge } from "./brainBridge.js";
import { ReferenceLibraryRegistry } from "./references.js";
import { captureLocalPreviewScreenshot, detectInstalledBrowser, inspectLocalPreview } from "./urlExtractor.js";
import { registerPreviewRoutes } from "./preview.js";
import {
  clearPrototypeCancelled,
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
}

async function clearNonSkeletonGenerating(prototypeId: string): Promise<boolean> {
  clearOperationSafetyTimer(prototypeId);
  const current = await store.getPrototype(prototypeId);
  if (!current || current.generationStatus !== "generating") return false;
  const html = await fs.promises
    .readFile(store.prototypeHtmlPath(prototypeId), "utf-8")
    .catch(() => "");
  if (html.includes('data-rq-loader="true"')) return false;
  const restored = await store.updatePrototype(prototypeId, {
    generationStatus: "ready",
    generationLabel: undefined
  });
  if (restored) {
    suppressPrototypeWatcher(prototypeId, 400, "meta");
    broadcast({ type: "prototype:updated", prototype: restored });
    return true;
  }
  return false;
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
  ms = 110_000,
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
        await clearNonSkeletonGenerating(prototypeId);
      }
    }, 1200);
    poller.unref?.();
    operationPollIntervals.set(prototypeId, poller);
  }

  const timer = setTimeout(async () => {
    await clearNonSkeletonGenerating(prototypeId);
  }, ms);
  timer.unref?.();
  operationSafetyTimers.set(prototypeId, timer);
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

const brainBridge = new BrainBridge(store, references, {
  onFrameSynced: async ({ conversationId, prototypeId, relFile, stagedPath }) => {
    lastActiveConversationId = conversationId;
    const canonicalTarget = path.join(store.prototypeDir(prototypeId), ...relFile.split("/"));
    const isNewProto = !fs.existsSync(store.prototypeMetaPath(prototypeId));
    await fs.promises.mkdir(path.dirname(canonicalTarget), { recursive: true });
    await fs.promises.copyFile(stagedPath, canonicalTarget);

    if (isNewProto && relFile === "index.html") {
      const meta = await store.getPrototype(prototypeId, conversationId);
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
  }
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
  brainBridge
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
  if (proto.linkedConversationId) {
    void brainBridge.stagePrototype(proto.linkedConversationId, proto.id).catch(() => {});
  }
  clearPrototypeCancelled(proto.id);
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
  const ok = await store.deletePrototype(id);
  if (!ok) return c.json({ error: "Not found" }, 404);
  broadcast({ type: "prototype:deleted", prototypeId: id });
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
  clearOperationSafetyTimer(id);
  const proto = await store.getPrototype(id);
  if (!proto) return c.json({ ok: false, error: "Frame no encontrado" }, 404);

  const html = await fs.promises.readFile(store.prototypeHtmlPath(id), "utf-8").catch(() => "");
  const isNewSkeleton = html.includes('data-rq-loader="true"');

  if (isNewSkeleton) {
    markPrototypeCancelled(id, 120_000);
    await store.deletePrototype(id);
    broadcast({ type: "prototype:deleted", prototypeId: id });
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

  return c.json({
    ok: true,
    action: "stopped",
    abortedBeforeDispatch,
    prototype: reverted
  });
});

// Lifecycle Stop hook endpoint (called automatically by Antigravity Stop hook when a turn finishes)
app.post("/api/hooks/agent-stop", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const convId =
    typeof body?.conversationId === "string" && body.conversationId.trim()
      ? body.conversationId.trim()
      : null;
  const reason = typeof body?.terminationReason === "string" ? body.terminationReason : "NO_TOOL_CALL";
  const isAbortReason = reason === "USER_CANCELED" || reason === "ERROR";

  if (convId) {
    lastActiveConversationId = convId;
    await brainBridge.syncConversation(convId);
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
      if (isAbortReason) {
        clearOperationSafetyTimer(proto.id);
        await store.deletePrototype(proto.id);
        broadcast({ type: "prototype:deleted", prototypeId: proto.id });
        clearedCount++;
      }
      continue;
    }

    const cleared = await clearNonSkeletonGenerating(proto.id);
    if (cleared) clearedCount++;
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
  const requestedViewport = ViewportPresetSchema.safeParse(body?.viewport);
  const selectedPrototype = selectedPrototypeId
    ? await store.getPrototype(selectedPrototypeId)
    : null;

  const countMatch = prompt.match(
    /\b([2-4]|dos|tres|cuatro)\s+(?:frames?|vistas?|pantallas?|versiones?|variantes?|dise[nñ]os?|propuestas?|opciones?|p[aá]ginas?)\b/i
  );
  const requestedCount = (() => {
    if (!countMatch) return 1;
    const t = countMatch[1].toLowerCase();
    if (t === "dos" || t === "2") return 2;
    if (t === "tres" || t === "3") return 3;
    if (t === "cuatro" || t === "4") return 4;
    return 1;
  })();

  const wantsInteractiveDerived = Boolean(
    selectedPrototype &&
      selectedPrototype.interactive === false &&
      /\b(interactiv[oa]s?|din[aá]mic[oa]s?)\b/i.test(prompt) &&
      /\b(crea|genera|haz|versi[oó]n|vista|frame|prototipo|convierte|pasa)\b/i.test(prompt)
  );
  const wantsStaticDerived = Boolean(
    selectedPrototype &&
      selectedPrototype.interactive !== false &&
      /\b(est[aá]tic[oa]s?|no\s+interactiv[oa]s?)\b/i.test(prompt) &&
      /\b(crea|genera|haz|versi[oó]n|vista|frame)\b/i.test(prompt)
  );
  const wantsNewDerived =
    wantsInteractiveDerived ||
    wantsStaticDerived ||
    Boolean(
      selectedPrototype &&
        (requestedCount > 1 ||
          /\b(crea(me)?|genera(me)?|haz(me)?)\s+(un|una|otra|otro|nuev[oa])\s+(versi[oó]n|vista|variante|variaci[oó]n|frame|pantalla|propuesta|opci[oó]n)\b/i.test(
            prompt
          ))
    );

  const shouldCreateNew = !selectedPrototype || wantsNewDerived;

  const refsConfig = await references.readConfig();
  const autoRefs = shouldCreateNew && (useCuratedReferences ?? refsConfig.useCuratedReferences);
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
    const inferredViewport: "desktop" | "tablet" | "mobile" =
      requestedViewport.success && requestedViewport.data !== "custom"
        ? requestedViewport.data
        : selectedPrototype && selectedPrototype.viewport !== "custom"
          ? selectedPrototype.viewport
          : /\b(m[oó]vil|mobile|iphone|ios|android|pantalla\s+de\s+app|app\s+m[oó]vil)\b/i.test(prompt)
            ? "mobile"
            : "desktop";
    const dims = VIEWPORT_DIMENSIONS[inferredViewport];
    const isStaticPrompt =
      /\b(no\s+interactiv[oa]s?|est[aá]tic[oa]s?|sin\s+interacci[oó]n|sin\s+interactividad|non-?interactive|static\s+frame|p[aá]gina\s+completa\s+est[aá]tica)\b/i.test(
        prompt
      );
    const interactive = wantsInteractiveDerived
      ? true
      : wantsStaticDerived
        ? false
        : body?.interactive === false
          ? false
          : !isStaticPrompt;
    const baseTitle =
      (typeof body?.title === "string" && body.title.trim()) ||
      (wantsInteractiveDerived && selectedPrototype
        ? `${selectedPrototype.title} (Interactivo)`.slice(0, 46)
        : wantsStaticDerived && selectedPrototype
          ? `${selectedPrototype.title} (Estático)`.slice(0, 46)
          : prompt.split(/\r?\n/)[0].replace(/\s+/g, " ").slice(0, 42).trim() || "Nuevo diseño");

    for (let i = 0; i < requestedCount; i++) {
      const frameTitle = requestedCount > 1 ? `${baseTitle} (${i + 1}/${requestedCount})` : baseTitle;
      const baseX =
        typeof body?.x === "number"
          ? body.x + i * (dims.width + 80)
          : selectedPrototype && i === 0
            ? selectedPrototype.x + selectedPrototype.width + 80
            : undefined;
      const baseY =
        typeof body?.y === "number"
          ? body.y
          : selectedPrototype
            ? selectedPrototype.y
            : undefined;

      const currentSettings = await store.readSettings();
      const created = await store.createPrototype({
        title: frameTitle,
        description: prompt.slice(0, 160),
        html: buildSkeletonHtml(frameTitle, {
          subtitle: "Generando diseño…",
          viewport: inferredViewport,
          accentHue: currentSettings.accentHue,
          accentIntensity: currentSettings.accentIntensity
        }),
        viewport: inferredViewport,
        interactive,
        width: dims.width,
        height: dims.height,
        x: baseX,
        y: baseY,
        linkedConversationId: conversationId,
        generationStatus: "generating",
        generationLabel: "Enviando…"
      });
      clearPrototypeCancelled(created.id);
      suppressPrototypeWatcher(created.id, 400);
      broadcast({ type: "prototype:updated", prototype: created });
      targetPrototypes.push(created);
    }

    if (targetPrototypes.length > 0) {
      broadcast({ type: "canvas:focus", prototypeId: targetPrototypes[0].id });
      // Brief grace window so pressing "Detener" right after submit cancels with 0 tokens
      const cancelledDuringGrace = await waitPromptGraceWindow(
        targetPrototypes.map((tp) => tp.id),
        PROMPT_GRACE_MS
      );
      if (cancelledDuringGrace) {
        for (const tp of targetPrototypes) {
          markPrototypeCancelled(tp.id, 120_000);
          await store.deletePrototype(tp.id);
          broadcast({ type: "prototype:deleted", prototypeId: tp.id });
        }
        return c.json(
          {
            dispatched: false,
            cancelled: true,
            abortedBeforeDispatch: true,
            prototype: null,
            prototypes: []
          },
          200
        );
      }
      for (let i = 0; i < targetPrototypes.length; i++) {
        const gen = await store.updatePrototype(targetPrototypes[i].id, {
          generationLabel: "Generando…"
        });
        if (gen) {
          targetPrototypes[i] = gen;
          suppressPrototypeWatcher(gen.id, 400, "meta");
          broadcast({ type: "prototype:updated", prototype: gen });
        }
      }
    }
  } else if (selectedPrototype) {
    const editing = await store.updatePrototype(selectedPrototype.id, {
      generationStatus: "generating",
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
      selectedPrototype: shouldCreateNew ? null : selectedPrototype,
      sourcePrototype: wantsNewDerived ? selectedPrototype : null,
      targetPrototype: targetPrototypes[0] ?? null,
      targetPrototypes,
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

  if (targetPrototypes.length > 0) {
    if (!result.dispatched) {
      for (const tp of targetPrototypes) {
        await store.deletePrototype(tp.id);
        broadcast({ type: "prototype:deleted", prototypeId: tp.id });
      }
      targetPrototypes.length = 0;
    } else if (result.conversationId) {
      lastActiveConversationId = result.conversationId;
      for (let i = 0; i < targetPrototypes.length; i++) {
        const tp = targetPrototypes[i];
        if (result.conversationId !== tp.linkedConversationId) {
          const linked = await store.updatePrototype(tp.id, {
            linkedConversationId: result.conversationId
          });
          if (linked) {
            targetPrototypes[i] = linked;
            suppressPrototypeWatcher(linked.id, 400, "meta");
            broadcast({ type: "prototype:updated", prototype: linked });
          }
        }
      }
    }
  } else if (selectedPrototype && !result.dispatched) {
    clearOperationSafetyTimer(selectedPrototype.id);
    const reverted = await store.updatePrototype(selectedPrototype.id, {
      generationStatus: "ready",
      generationLabel: undefined
    });
    if (reverted) {
      suppressPrototypeWatcher(reverted.id, 400, "meta");
      broadcast({ type: "prototype:updated", prototype: reverted });
    }
  } else if (selectedPrototype && result.dispatched) {
    armOperationSafetyTimer(
      selectedPrototype.id,
      120_000,
      result.conversationId ?? conversationId ?? selectedPrototype.linkedConversationId
    );
  }

  return c.json(
    { ...result, prototype: targetPrototypes[0] ?? null, prototypes: targetPrototypes },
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
  const targetProtoId = parsed.data.prototypeId ?? null;
  const cmd = parsed.data.command;
  const isReadOnlyCmd = cmd === "audit" || cmd === "critique" || cmd === "fix-slop";
  if (targetProtoId) {
    const label = isReadOnlyCmd ? `Auditando /${cmd}…` : `Impeccable /${cmd}…`;
    const active = await store.updatePrototype(targetProtoId, {
      generationStatus: "generating",
      generationLabel: label
    });
    if (active) {
      suppressPrototypeWatcher(targetProtoId, 400, "meta");
      broadcast({ type: "prototype:updated", prototype: active });
    }
  }

  const result = await dispatcher.dispatchImpeccable(parsed.data);

  if (targetProtoId) {
    if (!result.dispatched) {
      clearOperationSafetyTimer(targetProtoId);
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
        isReadOnlyCmd ? 45_000 : 120_000,
        result.conversationId ?? parsed.data.conversationId ?? lastActiveConversationId
      );
    }
  }
  return c.json(result, result.dispatched ? 200 : 409);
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

  const checkingProto = await store.updatePrototype(proto.id, {
    generationStatus: "generating",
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
  const reviewingProto = await store.updatePrototype(proto.id, {
    generationStatus: "generating",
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
  getActiveConversationId: () => lastActiveConversationId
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
