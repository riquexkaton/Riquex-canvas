import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Hono } from "hono";
import { serve, upgradeWebSocket } from "@hono/node-server";
import { WebSocketServer } from "ws";
import type { WSContext } from "hono/ws";
import {
  AgentPresenceInputSchema,
  ApplyDesignSystemInputSchema,
  ClarificationAnswerSchema,
  CreateClarificationInputSchema,
  CreateCommentInputSchema,
  CreateCustomSkillInputSchema,
  CreateDesignSystemInputSchema,
  CreatePrototypeInputSchema,
  ExtractUrlInputSchema,
  GeneratePrototypeInputSchema,
  ImpeccableRunInputSchema,
  RedesignPrototypeInputSchema,
  SaveReferenceInputSchema,
  SearchReferencesInputSchema,
  VIEWPORT_DIMENSIONS,
  ViewportPresetSchema,
  WsEvent
} from "@riquex/shared";
import { buildSkeletonHtml, CanvasStore } from "./store.js";
import { buildReactPrototypeHtml, bundleReactAppToIife } from "./reactShell.js";
import { AgentPresenceManager } from "./agents.js";
import { AntigravityDispatcher } from "./dispatcher.js";
import { scanPrototypeWithImpeccable } from "./impeccable.js";
import { DesignSkillRegistry } from "./skills.js";
import { DesignSystemRegistry } from "./designSystems.js";
import { ReferenceLibraryRegistry } from "./references.js";
import { SnapshotBroker } from "./snapshots.js";
import { registerPreviewRoutes } from "./preview.js";
import { startPrototypeWatcher } from "./watcher.js";
import { createMcpSubApp } from "./mcp.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..", "..", "..");
const workspaceDir = process.env.RIQUEX_WORKSPACE_DIR || repoRoot;
const bridgeDistPath = path.join(repoRoot, "packages", "bridge", "dist", "inspector-bridge.js");
const uiDistDir = path.join(repoRoot, "packages", "canvas-ui", "dist");

const port = Number(
  process.env.ANTIGRAVITY_SIDECAR_WEB_PORT || process.env.PORT || 4173
);
const serverConversationId = process.env.ANTIGRAVITY_CONVERSATION_ID || null;

const store = new CanvasStore(workspaceDir);
await store.init();
// Recover any stale "generating" frames left over from an interrupted previous server session
for (const existingProto of await store.listPrototypes()) {
  if (existingProto.generationStatus === "generating") {
    await store.updatePrototype(existingProto.id, {
      generationStatus: "ready",
      generationLabel: undefined
    });
  }
}

const wsClients = new Set<WSContext>();
const sseClients = new Set<(payload: string) => void>();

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

const agents = new AgentPresenceManager(store, broadcast);
const dispatcher = new AntigravityDispatcher(
  store,
  (comment) => {
    broadcast({ type: "comment:updated", comment });
  },
  agents
);

const snapshots = new SnapshotBroker(store, broadcast);
const skills = new DesignSkillRegistry(store);
const references = new ReferenceLibraryRegistry();
const designSystems = new DesignSystemRegistry(store);

function buildGeneratingPlaceholderHtml(
  title: string,
  _brief: string,
  skillName: string,
  viewport?: "desktop" | "tablet" | "mobile" | "custom"
): string {
  return buildSkeletonHtml(title, {
    subtitle: `Diseñando con ${skillName}…`,
    viewport
  });
}

const app = new Hono();

// Permissive loopback CORS + request diagnostics for Antigravity Aux Pane webview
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
  console.log(`[http] ${c.req.method} ${c.req.path} -> ${c.res.status}`);
});

// Serve Antigravity's native sidecar preload.js if available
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
    workspaceDir,
    port,
    serverConversationId,
    agentapiAvailable: dispatcher.isAgentApiAvailable()
  })
);

app.get("/api/state", async (c) => {
  const [prototypes, comments, clarifications] = await Promise.all([
    store.listPrototypes(),
    store.listComments(),
    store.listClarifications()
  ]);
  return c.json({
    prototypes,
    comments,
    clarifications,
    agents: agents.listAgents(),
    serverConversationId,
    agentapiAvailable: dispatcher.isAgentApiAvailable(),
    workspaceDir
  });
});

// Live Multi-Agent Presence & Cursors API
app.get("/api/agents", (c) => {
  return c.json({ agents: agents.listAgents() });
});

app.post("/api/agents/presence", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const parsed = AgentPresenceInputSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.flatten() }, 400);
  }
  const state = await agents.upsertPresence(parsed.data);
  return c.json({ ok: true, agent: state });
});

app.delete("/api/agents/:id", (c) => {
  const id = c.req.param("id");
  const ok = agents.removeAgent(id);
  return c.json({ ok });
});

// Interactive AI Design Clarifications
app.get("/api/clarifications", async (c) => {
  return c.json(await store.listClarifications());
});

app.post("/api/clarifications", async (c) => {
  const body = await c.req.json();
  const parsed = CreateClarificationInputSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.flatten() }, 400);
  }
  const session = await store.createClarification({
    ...parsed.data,
    conversationId: parsed.data.conversationId ?? serverConversationId
  });
  broadcast({ type: "clarification:created", clarification: session });
  return c.json(session, 201);
});

app.post("/api/clarifications/:id/answer", async (c) => {
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => ({}));
  const rawAnswers = Array.isArray(body?.answers) ? body.answers : [];
  const answers = rawAnswers
    .map((a: unknown) => ClarificationAnswerSchema.safeParse(a))
    .filter((r: { success: boolean }) => r.success)
    .map((r: { data: unknown }) => r.data);

  const updated = await store.updateClarification(id, {
    status: "answered",
    answers
  });
  if (!updated) return c.json({ error: "Clarificación no encontrada" }, 404);
  broadcast({ type: "clarification:updated", clarification: updated });

  const dispatchResult = await dispatcher.dispatchClarificationAnswers(updated, false);
  return c.json({ ok: true, clarification: updated, ...dispatchResult });
});

app.post("/api/clarifications/:id/skip", async (c) => {
  const id = c.req.param("id");
  const updated = await store.updateClarification(id, {
    status: "skipped",
    answers: []
  });
  if (!updated) return c.json({ error: "Clarificación no encontrada" }, 404);
  broadcast({ type: "clarification:updated", clarification: updated });

  const dispatchResult = await dispatcher.dispatchClarificationAnswers(updated, true);
  return c.json({ ok: true, clarification: updated, ...dispatchResult });
});

app.delete("/api/clarifications/:id", async (c) => {
  const id = c.req.param("id");
  const ok = await store.deleteClarification(id);
  if (!ok) return c.json({ error: "Clarificación no encontrada" }, 404);
  broadcast({ type: "clarification:deleted", clarificationId: id });
  return c.json({ ok: true });
});

// Prototypes CRUD + Artifacts HTML export/update/assets
app.get("/api/prototypes", async (c) => {
  return c.json(await store.listPrototypes());
});

app.post("/api/prototypes", async (c) => {
  const body = await c.req.json();
  const parsed = CreatePrototypeInputSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.flatten() }, 400);
  }
  const proto = await store.createPrototype(parsed.data);
  broadcast({ type: "prototype:updated", prototype: proto });
  if (proto.generationStatus === "generating") {
    broadcast({ type: "canvas:focus", prototypeId: proto.id });
  }
  return c.json(proto, 201);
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
  let html = typeof body?.html === "string" ? body.html : "";
  const tsx = typeof body?.tsx === "string" ? body.tsx : "";
  const headHtml = typeof body?.headHtml === "string" ? body.headHtml : undefined;

  if (tsx.trim()) {
    const existing = await store.getPrototype(id);
    if (!existing) return c.json({ error: "Not found" }, 404);
    const pDir = store.prototypeDir(id);
    await fs.promises.writeFile(path.join(pDir, "App.tsx"), tsx, "utf-8");
    if (!html.trim()) {
      const bundleJs = await bundleReactAppToIife(pDir, "App.tsx", store.workspaceDir);
      await fs.promises.writeFile(path.join(pDir, "bundle.js"), bundleJs, "utf-8");
      html = buildReactPrototypeHtml({
        title: (typeof body?.title === "string" && body.title.trim()) || existing.title,
        headHtml
      });
    }
  }
  if (!html.trim()) return c.json({ error: "HTML o TSX vacío" }, 400);

  const patch: Parameters<CanvasStore["updatePrototypeHtml"]>[2] = {
    generationStatus: "ready",
    generationLabel: undefined
  };
  if (typeof body?.title === "string" && body.title.trim()) patch.title = body.title.trim();
  if (typeof body?.description === "string") patch.description = body.description;
  const parsedVp = ViewportPresetSchema.safeParse(body?.viewport);
  if (parsedVp.success) patch.viewport = parsedVp.data;
  if (body?.designSkillId !== undefined) {
    patch.designSkill = body.designSkillId
      ? await skills.resolveSkillRef(String(body.designSkillId))
      : null;
  }
  if (body?.designSystemId !== undefined) {
    patch.designSystem = body.designSystemId
      ? await designSystems.resolveSystemRef(String(body.designSystemId))
      : null;
  }

  const updated = await store.updatePrototypeHtml(id, html, patch);
  if (!updated) return c.json({ error: "Not found" }, 404);
  snapshots.setReviewing(updated.id, false);
  const staticScan = await scanPrototypeWithImpeccable(store, updated, { includeTrend: false });
  broadcast({ type: "prototype:updated", prototype: updated });
  broadcast({
    type: "prototype:reload",
    prototypeId: updated.id,
    changedFile: "index.html",
    timestamp: Date.now()
  });
  return c.json({
    ok: true,
    prototype: updated,
    htmlFile: store.prototypeHtmlPath(updated.id),
    staticImpeccableFindingsCount: staticScan.findings.length,
    staticImpeccableFindings: staticScan.findings.slice(0, 8)
  });
});

app.post("/api/prototypes/:id/assets", async (c) => {
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => ({}));
  const fileName = typeof body?.fileName === "string" ? body.fileName.trim() : "";
  const sourcePath = typeof body?.sourcePath === "string" ? body.sourcePath.trim() : "";
  const base64Data = typeof body?.base64Data === "string" ? body.base64Data.trim() : "";
  if (!fileName || (!sourcePath && !base64Data)) {
    return c.json({ error: "Se requiere fileName y sourcePath o base64Data." }, 400);
  }
  try {
    const buf = sourcePath
      ? await fs.promises.readFile(sourcePath)
      : Buffer.from(base64Data.replace(/^data:[^;]+;base64,/, ""), "base64");
    const saved = await store.savePrototypeAsset(id, fileName, buf);
    if (!saved) return c.json({ error: "Prototipo no encontrado" }, 404);
    return c.json({ ok: true, ...saved }, 201);
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});

app.patch("/api/prototypes/:id", async (c) => {
  const id = c.req.param("id");
  const patch = await c.req.json();
  const updated = await store.updatePrototype(id, patch);
  if (!updated) return c.json({ error: "Not found" }, 404);
  broadcast({ type: "prototype:updated", prototype: updated });
  return c.json(updated);
});

app.post("/api/prototypes/:id/duplicate", async (c) => {
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => ({}));
  const copy = await store.duplicatePrototype(id, body?.title);
  if (!copy) return c.json({ error: "Not found" }, 404);
  broadcast({ type: "prototype:updated", prototype: copy });
  return c.json(copy, 201);
});

app.delete("/api/prototypes/:id", async (c) => {
  const id = c.req.param("id");
  const ok = await store.deletePrototype(id);
  if (!ok) return c.json({ error: "Not found" }, 404);
  broadcast({ type: "prototype:deleted", prototypeId: id });
  return c.json({ ok: true });
});

// Comments CRUD + Instant Antigravity Dispatch
app.get("/api/comments", async (c) => {
  return c.json(await store.listComments());
});

app.post("/api/comments", async (c) => {
  const body = await c.req.json();
  const parsed = CreateCommentInputSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.flatten() }, 400);
  }
  const comment = await store.createComment(parsed.data);
  broadcast({ type: "comment:created", comment });

  let dispatchResult = null;
  if (parsed.data.autoDispatch && comment.linkedConversationId) {
    dispatchResult = await dispatcher.dispatchComment(comment.id);
  }

  return c.json({ comment, dispatchResult }, 201);
});

app.post("/api/comments/:id/dispatch", async (c) => {
  const id = c.req.param("id");
  const result = await dispatcher.dispatchComment(id);
  return c.json(result, result.dispatched ? 200 : 409);
});

app.post("/api/comments/dispatch-batch", async (c) => {
  const body = await c.req.json();
  const ids = Array.isArray(body?.ids) ? body.ids.map(String) : [];
  const results = await dispatcher.dispatchBatch(ids);
  return c.json({ results });
});

app.patch("/api/comments/:id", async (c) => {
  const id = c.req.param("id");
  const body = await c.req.json();
  const updated = await store.updateComment(id, {
    status: body.status,
    reply: body.reply,
    linkedConversationId: body.linkedConversationId
  });
  if (!updated) return c.json({ error: "Not found" }, 404);
  broadcast({ type: "comment:updated", comment: updated });

  if (body.reply?.author === "user" && body.autoDispatch !== false && updated.linkedConversationId) {
    await dispatcher.dispatchComment(updated.id);
  }

  return c.json(updated);
});

app.delete("/api/comments/:id", async (c) => {
  const id = c.req.param("id");
  const ok = await store.deleteComment(id);
  if (!ok) return c.json({ error: "Not found" }, 404);
  broadcast({ type: "comment:deleted", commentId: id });
  return c.json({ ok: true });
});

// Design Skills Registry (Impeccable + Custom User Skills)
app.get("/api/skills", async (c) => {
  return c.json(await skills.listSkills());
});

app.patch("/api/skills/config", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  await skills.updateConfig({
    defaultSkillId: body?.defaultSkillId,
    pinnedSkillIds: Array.isArray(body?.pinnedSkillIds) ? body.pinnedSkillIds.map(String) : undefined,
    hiddenSkillIds: Array.isArray(body?.hiddenSkillIds) ? body.hiddenSkillIds.map(String) : undefined
  });
  broadcast({ type: "skills:updated", timestamp: Date.now() });
  return c.json(await skills.listSkills());
});

// Create a user custom Design Skill (from prompt, existing frame, or manual Markdown)
app.post("/api/skills/custom", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const parsed = CreateCustomSkillInputSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.flatten() }, 400);
  }
  const input = parsed.data;
  const sourcePrototype = input.sourcePrototypeId
    ? await store.getPrototype(input.sourcePrototypeId)
    : null;
  if (input.origin === "frame" && !sourcePrototype) {
    return c.json({ error: "Frame origen no encontrado." }, 404);
  }

  const conversationId =
    input.conversationId?.trim() ||
    sourcePrototype?.linkedConversationId ||
    serverConversationId;

  if (input.origin !== "manual" && !conversationId) {
    return c.json(
      {
        dispatched: false,
        reason: "Vincula primero una conversación de Antigravity para generar o extraer una skill."
      },
      409
    );
  }

  const skill = await skills.createCustomSkillStub({
    name: input.name,
    description: input.description,
    origin: input.origin,
    sourcePrototypeId: sourcePrototype?.id ?? null,
    markdown: input.origin === "manual" ? input.markdown : undefined,
    status: input.origin === "manual" ? "ready" : "generating",
    setAsDefault: input.setAsDefault,
    exportGlobal: input.exportGlobal
  });

  broadcast({ type: "skills:updated", timestamp: Date.now() });

  if (input.origin === "manual") {
    const state = await skills.listSkills();
    return c.json({ ok: true, dispatched: false, skill, state }, 201);
  }

  const dispatchResult = await dispatcher.dispatchCreateSkill({
    conversationId: conversationId!,
    skill,
    origin: input.origin,
    prompt: input.prompt,
    sourcePrototype,
    exportGlobal: input.exportGlobal
  });

  const state = await skills.listSkills();
  return c.json(
    { ...dispatchResult, ok: dispatchResult.dispatched, skill, state },
    dispatchResult.dispatched ? 201 : 409
  );
});

app.get("/api/skills/:id/content", async (c) => {
  const id = c.req.param("id");
  const data = await skills.readSkillMarkdown(id);
  if (!data) return c.json({ error: "Skill no encontrada" }, 404);
  const validation = data.skill.isCustom ? await skills.validateCustomSkill(id) : null;
  return c.json({ ...data, validation });
});

app.get("/api/skills/:id/validate", async (c) => {
  const id = c.req.param("id");
  const report = await skills.validateCustomSkill(id);
  if (!report) return c.json({ error: "Skill no encontrada" }, 404);
  return c.json(report);
});

app.put("/api/skills/:id/content", async (c) => {
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => ({}));
  const markdown = typeof body?.markdown === "string" ? body.markdown : "";
  if (!markdown.trim()) return c.json({ error: "Contenido vacío" }, 400);
  const updated = await skills.saveCustomSkillMarkdown(id, markdown);
  if (!updated) return c.json({ error: "Solo se pueden editar skills personalizadas." }, 404);
  broadcast({ type: "skills:updated", timestamp: Date.now() });
  const state = await skills.listSkills();
  return c.json({ ok: true, skill: updated, state });
});

app.post("/api/skills/:id/export-global", async (c) => {
  const id = c.req.param("id");
  const result = await skills.exportCustomSkillToGlobal(id);
  return c.json(result, result.ok ? 200 : 400);
});

app.delete("/api/skills/:id", async (c) => {
  const id = c.req.param("id");
  const ok = await skills.deleteCustomSkill(id);
  if (!ok) return c.json({ error: "Skill personalizada no encontrada." }, 404);
  broadcast({ type: "skills:updated", timestamp: Date.now() });
  const state = await skills.listSkills();
  return c.json({ ok: true, state });
});

// Design Systems Registry & Creation (prompt, url via designlang, frame, images)
app.get("/api/design-systems", async (c) => {
  return c.json(await designSystems.listSystems());
});

app.patch("/api/design-systems/config", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  await designSystems.updateConfig({
    activeSystemId:
      body?.activeSystemId === null || typeof body?.activeSystemId === "string"
        ? body.activeSystemId
        : undefined
  });
  broadcast({ type: "design-systems:updated", timestamp: Date.now() });
  return c.json(await designSystems.listSystems());
});

app.post("/api/design-systems", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const parsed = CreateDesignSystemInputSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.flatten() }, 400);
  }
  const input = parsed.data;
  const sourcePrototype = input.sourcePrototypeId
    ? await store.getPrototype(input.sourcePrototypeId)
    : null;
  if (input.origin === "frame" && !sourcePrototype) {
    return c.json({ error: "Frame origen no encontrado." }, 404);
  }
  if (input.origin === "images" && (!input.images || input.images.length === 0)) {
    return c.json({ error: "Adjunta al menos 1 imagen de referencia para extraer el Design System." }, 400);
  }
  const normalizedUrl = input.sourceUrl?.trim() || "";
  if (input.origin === "url") {
    try {
      const parsedUrl = new URL(
        /^https?:\/\//i.test(normalizedUrl) ? normalizedUrl : `https://${normalizedUrl}`
      );
      if (!parsedUrl.hostname) throw new Error("invalid");
    } catch {
      return c.json({ error: "Ingresa una URL válida (ej. https://linear.app)." }, 400);
    }
  }
  const cleanSourceUrl =
    input.origin === "url"
      ? /^https?:\/\//i.test(normalizedUrl)
        ? normalizedUrl
        : `https://${normalizedUrl}`
      : null;

  const conversationId =
    input.conversationId?.trim() ||
    sourcePrototype?.linkedConversationId ||
    serverConversationId;

  if (!conversationId) {
    return c.json(
      {
        dispatched: false,
        reason: "Vincula primero una conversación de Antigravity para crear o extraer un Design System."
      },
      409
    );
  }

  const { system, savedReferences } = await designSystems.createSystemStub({
    name: input.name,
    description: input.description,
    mode: input.mode,
    origin: input.origin,
    sourceUrl: cleanSourceUrl,
    sourcePrototypeId: sourcePrototype?.id ?? null,
    images: input.images,
    sampledPalette: input.sampledPalette ?? null,
    status: "generating",
    setAsActive: input.setAsActive
  });

  let specimenPrototype = null;
  if (input.createSpecimenFrame) {
    const existing = await store.listPrototypes();
    const maxRight = existing.reduce((acc, p) => Math.max(acc, p.x + p.width), 0);
    const startX = sourcePrototype
      ? sourcePrototype.x + sourcePrototype.width + 88
      : existing.length === 0
        ? 80
        : maxRight + 100;
    const startY = sourcePrototype ? sourcePrototype.y : 80;
    const sysRef = await designSystems.resolveSystemRef(system.id);
    specimenPrototype = await store.createPrototype({
      title: `DS — ${system.name}`,
      description: `Style Guide vivo del Design System ${system.name}`,
      html: buildGeneratingPlaceholderHtml(
        `Style Guide — ${system.name}`,
        input.prompt?.trim() ||
          (input.origin === "url" && cleanSourceUrl
            ? `Extrayendo el Design Language real de ${cleanSourceUrl} con designlang…`
            : input.origin === "images"
              ? `Extrayendo paleta real, tipografía y componentes de ${savedReferences.length} ${savedReferences.length === 1 ? "imagen" : "imágenes"}…`
              : `Extrayendo tokens y componentes de ${sourcePrototype?.title || system.name}…`),
        `Design System (${system.name})`
      ),
      viewport: "desktop",
      width: VIEWPORT_DIMENSIONS.desktop.width,
      height: VIEWPORT_DIMENSIONS.desktop.height,
      x: startX,
      y: startY,
      linkedConversationId: conversationId,
      designSystem: sysRef,
      generationStatus: "generating",
      generationLabel:
        input.origin === "url" ? `Extrayendo ${cleanSourceUrl}…` : `Creando DS "${system.name}"…`
    });
    await designSystems.saveSystemFiles(system.id, {
      specimenPrototypeId: specimenPrototype.id,
      status: "generating"
    });
    broadcast({ type: "prototype:updated", prototype: specimenPrototype });
    broadcast({ type: "canvas:focus", prototypeId: specimenPrototype.id });
    snapshots.setReviewing(
      specimenPrototype.id,
      true,
      input.origin === "url" ? `Extrayendo ${cleanSourceUrl}…` : `Creando DS "${system.name}"…`
    );
  }

  broadcast({ type: "design-systems:updated", timestamp: Date.now() });

  const designlangExtraction =
    input.origin === "url" && cleanSourceUrl
      ? await designSystems.extractWithDesignlang(system.id, cleanSourceUrl, input.mode)
      : null;

  const dispatchResult = await dispatcher.dispatchCreateDesignSystem({
    conversationId,
    system,
    origin: input.origin,
    sourceUrl: cleanSourceUrl,
    designlangExtraction,
    prompt: input.prompt,
    sourcePrototype,
    specimenPrototype,
    referenceImages: savedReferences,
    sampledPalette: input.sampledPalette ?? null
  });

  if (!dispatchResult.dispatched && specimenPrototype) {
    snapshots.setReviewing(specimenPrototype.id, false);
  }

  const state = await designSystems.listSystems();
  return c.json(
    { ...dispatchResult, ok: dispatchResult.dispatched, system, specimenPrototype, state },
    dispatchResult.dispatched ? 201 : 409
  );
});

app.get("/api/design-systems/:id/files", async (c) => {
  const id = c.req.param("id");
  const data = await designSystems.readSystemFiles(id);
  if (!data) return c.json({ error: "Design System no encontrado" }, 404);
  const validation = await designSystems.validateSystem(id);
  return c.json({ ...data, validation });
});

app.get("/api/design-systems/:id/validate", async (c) => {
  const id = c.req.param("id");
  const report = await designSystems.validateSystem(id);
  if (!report) return c.json({ error: "Design System no encontrado" }, 404);
  return c.json(report);
});

app.put("/api/design-systems/:id/files", async (c) => {
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => ({}));
  const updated = await designSystems.saveSystemFiles(id, {
    name: typeof body?.name === "string" ? body.name : undefined,
    description: typeof body?.description === "string" ? body.description : undefined,
    mode:
      body?.mode === "dark" || body?.mode === "light" || body?.mode === "auto"
        ? body.mode
        : undefined,
    tokensCss: typeof body?.tokensCss === "string" ? body.tokensCss : undefined,
    designMd: typeof body?.designMd === "string" ? body.designMd : undefined,
    preview: body?.preview && typeof body.preview === "object" ? body.preview : undefined,
    status: body?.status === "ready" || body?.status === "generating" ? body.status : undefined
  });
  if (!updated) return c.json({ error: "Design System no encontrado" }, 404);
  broadcast({ type: "design-systems:updated", timestamp: Date.now() });
  const [state, validation] = await Promise.all([
    designSystems.listSystems(),
    designSystems.validateSystem(id)
  ]);
  return c.json({ ok: true, system: updated, validation, state });
});

app.delete("/api/design-systems/:id", async (c) => {
  const id = c.req.param("id");
  const ok = await designSystems.deleteSystem(id);
  if (!ok) return c.json({ error: "Design System no encontrado" }, 404);
  broadcast({ type: "design-systems:updated", timestamp: Date.now() });
  const state = await designSystems.listSystems();
  return c.json({ ok: true, state });
});

// Apply a Design System to an existing frame (or side-by-side copy)
app.post("/api/prototypes/:id/apply-design-system", async (c) => {
  const id = c.req.param("id");
  const source = await store.getPrototype(id);
  if (!source) return c.json({ error: "Frame no encontrado" }, 404);

  const body = await c.req.json().catch(() => ({}));
  const parsed = ApplyDesignSystemInputSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.flatten() }, 400);
  }
  const input = parsed.data;
  const conversationId =
    input.conversationId?.trim() || source.linkedConversationId || serverConversationId;
  if (!conversationId) {
    return c.json(
      {
        dispatched: false,
        reason: "Vincula primero este frame a una conversación para aplicar un Design System."
      },
      409
    );
  }

  const dsRef = await designSystems.resolveSystemRef(input.designSystemId);
  if (!dsRef) {
    return c.json({ error: "Design System no encontrado." }, 404);
  }

  let target = source;
  if (input.duplicate) {
    const baseClean = source.title.replace(/\s+—\s+[^—]+$/, "").trim();
    const copy = await store.duplicatePrototype(source.id, `${baseClean} — ${dsRef.name}`, {
      designSystem: dsRef
    });
    if (!copy) return c.json({ error: "No se pudo duplicar el frame" }, 500);
    target = copy.linkedConversationId
      ? copy
      : (await store.updatePrototype(copy.id, { linkedConversationId: conversationId })) ?? copy;
    broadcast({ type: "prototype:updated", prototype: target });
    broadcast({ type: "canvas:focus", prototypeId: target.id });
  } else {
    target =
      (await store.updatePrototype(source.id, {
        designSystem: dsRef,
        linkedConversationId: conversationId
      })) ?? source;
    broadcast({ type: "prototype:updated", prototype: target });
  }

  snapshots.setReviewing(target.id, true, `Aplicando DS "${dsRef.name}"…`);

  const brief =
    input.prompt?.trim() ||
    `Re-estiliza este prototipo ("${source.title}") conservando su estructura y propósito, pero aplicando fielmente los tokens, paleta, tipografía y componentes del Design System "${dsRef.name}".`;

  const dispatchResult = await dispatcher.dispatchDesignFrames({
    conversationId,
    prompt: brief,
    mode: "redesign",
    designSystem: dsRef,
    targets: [
      {
        prototype: target,
        skill: target.designSkill ?? null,
        designSystem: dsRef,
        sourcePrototypeId: input.duplicate ? source.id : undefined
      }
    ]
  });

  if (!dispatchResult.dispatched) {
    snapshots.setReviewing(target.id, false);
    const reverted = await store.updatePrototype(target.id, {
      generationStatus: "ready",
      generationLabel: undefined
    });
    if (reverted) broadcast({ type: "prototype:updated", prototype: reverted });
  }

  return c.json(
    { ...dispatchResult, prototype: target },
    dispatchResult.dispatched ? 200 : 409
  );
});

// Generate 1 frame (or N side-by-side multi-skill frames) and dispatch to Antigravity
app.post("/api/prototypes/generate", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const parsed = GeneratePrototypeInputSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.flatten() }, 400);
  }
  const input = parsed.data;
  const conversationId = input.conversationId?.trim() || serverConversationId;
  if (!conversationId) {
    return c.json(
      {
        dispatched: false,
        reason: "Vincula primero una conversación de Antigravity para diseñar con IA."
      },
      409
    );
  }

  const resolvedDesignSystem = await designSystems.resolveSystemRef(input.designSystemId);
  const refsConfig = await references.readConfig();
  const pinnedIds = input.pinnedReferenceIds ?? [];
  const shouldMatchRefs = refsConfig.useCuratedReferences || pinnedIds.length > 0;
  const curatedReferences = shouldMatchRefs
    ? await references.matchForPrompt({
        prompt: input.prompt.trim(),
        pinnedReferenceIds: pinnedIds,
        onlyPinned: !refsConfig.useCuratedReferences && pinnedIds.length > 0,
        limit: 2
      })
    : [];
  if (curatedReferences.length > 0) {
    void references.markUsed(curatedReferences.map((r) => r.id));
  }

  const baseTitle =
    input.title?.trim() ||
    input.prompt
      .trim()
      .split(/\r?\n/)[0]
      .replace(/\s+/g, " ")
      .slice(0, 46)
      .trim() ||
    "Nuevo diseño";

  const dims =
    input.viewport !== "custom"
      ? VIEWPORT_DIMENSIONS[input.viewport]
      : { width: 1200, height: 780 };
  const existing = await store.listPrototypes();
  const maxRight = existing.reduce((acc, p) => Math.max(acc, p.x + p.width), 0);
  const startX = input.x ?? (existing.length === 0 ? 80 : maxRight + 100);
  const startY = input.y ?? 80;

  const requestedIds = input.skillIds.length > 0 ? input.skillIds.slice(0, 3) : ["impeccable"];
  const resolvedSkills = await Promise.all(
    requestedIds.map((sid) => skills.resolveSkillRef(sid))
  );

  const targets: Array<{
    prototype: Awaited<ReturnType<CanvasStore["createPrototype"]>>;
    skill: (typeof resolvedSkills)[number];
    designSystem?: typeof resolvedDesignSystem;
  }> = [];
  for (let i = 0; i < resolvedSkills.length; i++) {
    const skill = resolvedSkills[i];
    const skillLabel = skill ? skill.name : "Libre";
    const frameTitle =
      resolvedSkills.length > 1 ? `${baseTitle} — ${skillLabel}` : baseTitle;
    const proto = await store.createPrototype({
      title: frameTitle,
      description: input.prompt.trim().slice(0, 160),
      html: buildGeneratingPlaceholderHtml(
        frameTitle,
        input.prompt.trim(),
        resolvedDesignSystem ? `${skillLabel} · ${resolvedDesignSystem.name}` : skillLabel,
        input.viewport
      ),
      viewport: input.viewport,
      width: dims.width,
      height: dims.height,
      x: startX + i * (dims.width + 88),
      y: startY,
      linkedConversationId: conversationId,
      designSkill: skill,
      designSystem: resolvedDesignSystem,
      generationStatus: "generating",
      generationLabel: `Diseñando con ${skillLabel}…`
    });
    broadcast({ type: "prototype:updated", prototype: proto });
    targets.push({ prototype: proto, skill, designSystem: resolvedDesignSystem });
  }

  if (targets[0]) {
    broadcast({ type: "canvas:focus", prototypeId: targets[0].prototype.id });
  }

  const dispatchResult = await dispatcher.dispatchDesignFrames({
    conversationId,
    prompt: input.prompt.trim(),
    mode: "create",
    designSystem: resolvedDesignSystem,
    curatedReferences,
    targets
  });

  if (!dispatchResult.dispatched) {
    for (const t of targets) {
      const errProto = await store.updatePrototype(t.prototype.id, {
        generationStatus: "error",
        generationLabel: undefined
      });
      if (errProto) broadcast({ type: "prototype:updated", prototype: errProto });
    }
  }

  return c.json(
    {
      ...dispatchResult,
      prototypes: targets.map((t) => t.prototype)
    },
    dispatchResult.dispatched ? 201 : 409
  );
});

// Redesign an existing frame (or a side-by-side copy) with a Design Skill
app.post("/api/prototypes/:id/redesign", async (c) => {
  const id = c.req.param("id");
  const source = await store.getPrototype(id);
  if (!source) return c.json({ error: "Frame no encontrado" }, 404);

  const body = await c.req.json().catch(() => ({}));
  const parsed = RedesignPrototypeInputSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.flatten() }, 400);
  }
  const input = parsed.data;
  const conversationId =
    input.conversationId?.trim() || source.linkedConversationId || serverConversationId;
  if (!conversationId) {
    return c.json(
      {
        dispatched: false,
        reason: "Vincula primero este frame a una conversación para rediseñarlo."
      },
      409
    );
  }

  const skill = await skills.resolveSkillRef(input.skillId);
  const resolvedDs =
    input.designSystemId !== undefined
      ? await designSystems.resolveSystemRef(input.designSystemId)
      : source.designSystem ?? null;
  const skillLabel = skill ? skill.name : "Libre";

  let target = source;
  if (input.duplicate) {
    const baseClean = source.title.replace(/\s+—\s+[^—]+$/, "").trim();
    const copy = await store.duplicatePrototype(source.id, `${baseClean} — ${skillLabel}`, {
      designSkill: skill,
      designSystem: resolvedDs
    });
    if (!copy) return c.json({ error: "No se pudo duplicar el frame" }, 500);
    target =
      (await store.updatePrototype(copy.id, {
        linkedConversationId: copy.linkedConversationId || conversationId,
        generationStatus: "generating",
        generationLabel: `Rediseñando con ${skillLabel}…`
      })) ?? copy;
    broadcast({ type: "prototype:updated", prototype: target });
    broadcast({ type: "canvas:focus", prototypeId: target.id });
  } else {
    target =
      (await store.updatePrototype(source.id, {
        designSkill: skill,
        designSystem: resolvedDs,
        linkedConversationId: conversationId,
        generationStatus: "generating",
        generationLabel: `Rediseñando con ${skillLabel}…`
      })) ?? source;
    broadcast({ type: "prototype:updated", prototype: target });
  }

  snapshots.setReviewing(target.id, true, `Rediseñando con ${skillLabel}…`);

  const brief =
    input.prompt?.trim() ||
    `Rediseña este prototipo ("${source.title}") conservando su propósito y contenido principal, pero reinterpretando su dirección visual, tipografía, color y composición según ${skill ? `la skill ${skill.name}` : "un enfoque limpio y libre"}.`;

  const dispatchResult = await dispatcher.dispatchDesignFrames({
    conversationId,
    prompt: brief,
    mode: "redesign",
    designSystem: resolvedDs,
    targets: [
      {
        prototype: target,
        skill,
        designSystem: resolvedDs,
        sourcePrototypeId: input.duplicate ? source.id : undefined
      }
    ]
  });

  if (!dispatchResult.dispatched) {
    snapshots.setReviewing(target.id, false);
    const reverted = await store.updatePrototype(target.id, {
      generationStatus: "ready",
      generationLabel: undefined
    });
    if (reverted) broadcast({ type: "prototype:updated", prototype: reverted });
  }

  return c.json(
    { ...dispatchResult, prototype: target },
    dispatchResult.dispatched ? 200 : 409
  );
});

// Prompt bar dispatch (Antigravity + Impeccable / Custom Skill / Libre + Design System + Curated References)
app.post("/api/prompt", async (c) => {
  const body = await c.req.json();
  const conversationId =
    typeof body?.conversationId === "string" && body.conversationId.trim()
      ? body.conversationId.trim()
      : null;
  const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
  const rawImages = Array.isArray(body?.images) ? body.images.slice(0, 4) : [];
  if (!prompt && rawImages.length === 0) return c.json({ error: "Prompt vacío" }, 400);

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
      if (buf.length === 0 || buf.length > 12 * 1024 * 1024) continue;
      const fileName = `prompt-${stamp}-${i + 1}.${ext}`;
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

  const skillId = typeof body?.skillId === "string" ? body.skillId : null;
  const useCuratedReferences =
    typeof body?.useCuratedReferences === "boolean" ? body.useCuratedReferences : undefined;
  const pinnedReferenceIds = Array.isArray(body?.pinnedReferenceIds)
    ? body.pinnedReferenceIds.filter(
        (id: unknown): id is string => typeof id === "string" && id.trim().length > 0
      )
    : [];
  const designSystemId =
    typeof body?.designSystemId === "string" ? body.designSystemId : null;
  const selectedPrototypeId =
    typeof body?.selectedPrototypeId === "string" && body.selectedPrototypeId.trim()
      ? body.selectedPrototypeId.trim()
      : null;

  const refsConfig = await references.readConfig();
  const autoRefs = useCuratedReferences ?? refsConfig.useCuratedReferences;
  const curatedReferences =
    autoRefs || pinnedReferenceIds.length > 0
      ? await references.matchForPrompt({
          prompt: prompt || "Diseño visual desde el canvas",
          pinnedReferenceIds,
          onlyPinned: !autoRefs && pinnedReferenceIds.length > 0,
          limit: 2
        })
      : [];
  if (curatedReferences.length > 0) {
    void references.markUsed(curatedReferences.map((r) => r.id));
  }

  const skill = await skills.resolveSkillRef(skillId);
  const designSystem = await designSystems.resolveSystemRef(designSystemId);

  // Instant 0ms loader frame creation when creating a new frame from BottomPromptBar
  let targetPrototype: Awaited<ReturnType<CanvasStore["createPrototype"]>> | null = null;
  let editedSelectedPrototype: Awaited<ReturnType<CanvasStore["getPrototype"]>> | null = null;
  const skillLabel = skill ? skill.name : "Libre";

  if (!selectedPrototypeId) {
    const inferredViewport: "desktop" | "mobile" =
      /\b(m[oó]vil|mobile|iphone|ios|android|pantalla\s+de\s+app|app\s+m[oó]vil)\b/i.test(prompt)
        ? "mobile"
        : "desktop";
    const dims = VIEWPORT_DIMENSIONS[inferredViewport];
    const frameTitle =
      prompt
        .split(/\r?\n/)[0]
        .replace(/\s+/g, " ")
        .slice(0, 46)
        .trim() || "Nuevo diseño";

    targetPrototype = await store.createPrototype({
      title: frameTitle,
      description: prompt.slice(0, 160),
      html: buildGeneratingPlaceholderHtml(
        frameTitle,
        prompt,
        designSystem ? `${skillLabel} · ${designSystem.name}` : skillLabel,
        inferredViewport
      ),
      viewport: inferredViewport,
      width: dims.width,
      height: dims.height,
      linkedConversationId: conversationId,
      designSkill: skill,
      designSystem,
      generationStatus: "generating",
      generationLabel: `Diseñando con ${skillLabel}…`
    });
    broadcast({ type: "prototype:updated", prototype: targetPrototype });
    broadcast({ type: "canvas:focus", prototypeId: targetPrototype.id });
  } else {
    editedSelectedPrototype = await store.updatePrototype(selectedPrototypeId, {
      generationStatus: "generating",
      generationLabel: `Actualizando con ${skillLabel}…`
    });
    if (editedSelectedPrototype) {
      broadcast({ type: "prototype:updated", prototype: editedSelectedPrototype });
    }
  }

  const result = await dispatcher.dispatchCanvasPrompt(
    conversationId,
    prompt || "Usa las imágenes adjuntas como referencia visual.",
    {
      skill,
      designSystem,
      selectedPrototypeId,
      targetPrototype,
      attachments,
      curatedReferences
    }
  );

  if (targetPrototype) {
    if (!result.dispatched) {
      await store.deletePrototype(targetPrototype.id);
      broadcast({ type: "prototype:deleted", prototypeId: targetPrototype.id });
      targetPrototype = null;
    } else if (result.conversationId && result.conversationId !== targetPrototype.linkedConversationId) {
      const linked = await store.updatePrototype(targetPrototype.id, {
        linkedConversationId: result.conversationId
      });
      if (linked) {
        targetPrototype = linked;
        broadcast({ type: "prototype:updated", prototype: linked });
      }
    }
  } else if (editedSelectedPrototype && !result.dispatched) {
    const reverted = await store.updatePrototype(editedSelectedPrototype.id, {
      generationStatus: "ready",
      generationLabel: undefined
    });
    if (reverted) broadcast({ type: "prototype:updated", prototype: reverted });
  }

  return c.json({ ...result, prototype: targetPrototype }, result.dispatched ? 200 : 409);
});

// Deterministic zero-token Impeccable anti-slop scan (`detect.mjs --json`)
app.post("/api/prototypes/:id/impeccable-scan", async (c) => {
  const id = c.req.param("id");
  const prototype = await store.getPrototype(id);
  if (!prototype) return c.json({ error: "Frame no encontrado" }, 404);
  const scan = await scanPrototypeWithImpeccable(store, prototype);
  return c.json(scan);
});

// Receive live snapshot from the Canvas iframe bridge
app.post("/api/snapshots/:requestId", async (c) => {
  const requestId = c.req.param("requestId");
  const body = await c.req.json();
  const res = await snapshots.completeSnapshot({
    requestId,
    prototypeId: String(body?.prototypeId || ""),
    dataUrl: typeof body?.dataUrl === "string" ? body.dataUrl : null,
    slices: Array.isArray(body?.slices) ? body.slices : undefined,
    width: typeof body?.width === "number" ? body.width : undefined,
    height: typeof body?.height === "number" ? body.height : undefined,
    totalHeight: typeof body?.totalHeight === "number" ? body.totalHeight : undefined,
    domHealth: body?.domHealth,
    responsiveCaptures: Array.isArray(body?.responsiveCaptures)
      ? body.responsiveCaptures
      : undefined
  });
  return c.json(res, res.ok ? 200 : 404);
});

app.post("/api/prototypes/:id/snapshot", async (c) => {
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => ({}));
  try {
    const snap = await snapshots.requestSnapshot(id, {
      maxWidth: typeof body?.maxWidth === "number" ? body.maxWidth : 920,
      quality: typeof body?.quality === "number" ? body.quality : 0.74,
      label: typeof body?.label === "string" ? body.label : "Inspeccionando…",
      checkResponsive:
        typeof body?.checkResponsive === "boolean" ? body.checkResponsive : undefined
    });
    return c.json(snap);
  } catch (err) {
    snapshots.setReviewing(id, false);
    return c.json(
      { error: err instanceof Error ? err.message : String(err) },
      500
    );
  }
});

app.post("/api/prototypes/:id/visual-review", async (c) => {
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => ({}));
  const proto = await store.getPrototype(id);
  if (!proto) return c.json({ error: "Frame no encontrado" }, 404);

  const conversationId =
    (typeof body?.conversationId === "string" && body.conversationId.trim()) ||
    proto.linkedConversationId;
  if (!conversationId) {
    return c.json(
      {
        dispatched: false,
        reason: "Vincula este frame a una conversación primero para revisarlo visualmente."
      },
      409
    );
  }

  try {
    const snap = await snapshots.requestSnapshot(id, {
      maxWidth: 1024,
      quality: 0.78,
      label: "Revisando visualmente…"
    });
    const result = await dispatcher.dispatchVisualReview(proto, conversationId, snap);
    if (!result.dispatched) {
      snapshots.setReviewing(id, false);
    }
    return c.json({ ...result, snapshot: snap }, result.dispatched ? 200 : 409);
  } catch (err) {
    snapshots.setReviewing(id, false);
    return c.json(
      {
        dispatched: false,
        reason: err instanceof Error ? err.message : String(err)
      },
      500
    );
  }
});

app.post("/api/impeccable/run", async (c) => {
  const body = await c.req.json();
  const parsed = ImpeccableRunInputSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.flatten() }, 400);
  }
  const result = await dispatcher.dispatchImpeccableCommand(parsed.data);
  return c.json(result, result.dispatched ? 200 : 409);
});

// Server-Sent Events (SSE) realtime stream
app.get("/api/events", async () => {
  const encoder = new TextEncoder();
  let cleanup: (() => void) | null = null;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const writeChunk = (text: string) => {
        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          cleanup?.();
        }
      };

      const listener = (payload: string) => {
        writeChunk(`data: ${payload}\n\n`);
      };
      sseClients.add(listener);

      const heartbeat = setInterval(() => {
        writeChunk(`: ping\n\n`);
      }, 20000);

      cleanup = () => {
        clearInterval(heartbeat);
        sseClients.delete(listener);
      };

      const [prototypes, comments, clarifications] = await Promise.all([
        store.listPrototypes(),
        store.listComments(),
        store.listClarifications()
      ]);
      const syncEvent: WsEvent = {
        type: "state:sync",
        prototypes,
        comments,
        clarifications,
        agents: agents.listAgents(),
        serverConversationId,
        agentapiAvailable: dispatcher.isAgentApiAvailable(),
        workspaceDir
      };
      writeChunk(`data: ${JSON.stringify(syncEvent)}\n\n`);
    },
    cancel() {
      cleanup?.();
    }
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "Access-Control-Allow-Origin": "*"
    }
  });
});

// Native WebSocket endpoint
app.get(
  "/ws",
  upgradeWebSocket(() => ({
    async onOpen(_event, ws) {
      wsClients.add(ws);
      const [prototypes, comments, clarifications] = await Promise.all([
        store.listPrototypes(),
        store.listComments(),
        store.listClarifications()
      ]);
      const syncEvent: WsEvent = {
        type: "state:sync",
        prototypes,
        comments,
        clarifications,
        agents: agents.listAgents(),
        serverConversationId,
        agentapiAvailable: dispatcher.isAgentApiAvailable(),
        workspaceDir
      };
      ws.send(JSON.stringify(syncEvent));
    },
    onClose(_event, ws) {
      wsClients.delete(ws);
    }
  }))
);

// Curated Global Design Reference Library API (URL -> Section Vault)
app.get("/api/references", async (c) => {
  const [entries, config] = await Promise.all([
    references.listReferences(),
    references.readConfig()
  ]);
  return c.json({
    rootDir: references.rootDir.replace(/\\/g, "/"),
    total: entries.length,
    useCuratedReferences: config.useCuratedReferences,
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
  broadcast({ type: "references:updated", timestamp: Date.now() });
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
    broadcast({ type: "references:updated", timestamp: Date.now() });
    return c.json({ ok: true, reference: entry }, 201);
  } catch (err) {
    return c.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      400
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

app.get("/api/references/:id/image", async (c) => {
  const id = c.req.param("id");
  const variant = c.req.query("variant") === "mobile" ? "mobile" : "desktop";
  const entry = await references.getReference(id);
  if (!entry) return c.json({ error: "Referencia no encontrada" }, 404);
  const imgPath = variant === "mobile" && entry.mobileImagePath ? entry.mobileImagePath : entry.desktopImagePath;
  if (!fs.existsSync(imgPath)) return c.json({ error: "Imagen no encontrada" }, 404);
  const data = await fs.promises.readFile(imgPath);
  return c.body(data, 200, {
    "Content-Type": "image/jpeg",
    "Cache-Control": "public, max-age=3600"
  });
});

app.delete("/api/references/:id", async (c) => {
  const id = c.req.param("id");
  const ok = await references.deleteReference(id);
  if (!ok) return c.json({ error: "Referencia no encontrada" }, 404);
  broadcast({ type: "references:updated", timestamp: Date.now() });
  return c.json({ ok: true });
});

// Same-origin prototype preview & DOM bridge injection
registerPreviewRoutes(app, store, bridgeDistPath);

// Unified MCP Streamable HTTP endpoint (/mcp)
const mcpSubApp = createMcpSubApp(store, broadcast, snapshots, agents);
app.route("/mcp", mcpSubApp);

// Serve built Canvas UI static assets
const UI_MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".map": "application/json; charset=utf-8"
};

if (fs.existsSync(uiDistDir)) {
  const resolvedUiRoot = path.resolve(uiDistDir);

  app.get("*", async (c) => {
    const reqPath = c.req.path === "/" ? "/index.html" : c.req.path;
    const rel = reqPath.replace(/^\/+/, "");
    const candidate = path.resolve(resolvedUiRoot, rel);

    if (candidate.startsWith(resolvedUiRoot)) {
      try {
        const stat = await fs.promises.stat(candidate);
        if (stat.isFile()) {
          const data = await fs.promises.readFile(candidate);
          const ext = path.extname(candidate).toLowerCase();
          return c.body(data, 200, {
            "Content-Type": UI_MIME[ext] || "application/octet-stream",
            "Cache-Control": "no-store"
          });
        }
      } catch {
        // Fall through below
      }
    }

    if (reqPath.startsWith("/assets/") || path.extname(reqPath)) {
      return c.text(`Asset not found: ${reqPath}`, 404);
    }

    const html = await fs.promises.readFile(path.join(resolvedUiRoot, "index.html"), "utf-8");
    return c.body(html, 200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store"
    });
  });
}

startPrototypeWatcher(store, broadcast, uiDistDir, agents);

const wss = new WebSocketServer({ noServer: true });
serve(
  {
    fetch: app.fetch,
    port,
    hostname: "127.0.0.1",
    websocket: { server: wss }
  },
  (info) => {
    void fs.promises
      .writeFile(
        path.join(store.canvasDir, "runtime.json"),
        JSON.stringify({ port: info.port, pid: process.pid, updatedAt: new Date().toISOString() }, null, 2),
        "utf-8"
      )
      .catch(() => {});
    console.log(`[sidecar] listening on 127.0.0.1:${info.port}`);
    console.log(`[Riquex Canvas Design] Listening on http://127.0.0.1:${info.port}`);
    console.log(`[Riquex Canvas Design] MCP endpoint: http://127.0.0.1:${info.port}/mcp`);
    console.log(`[Riquex Canvas Design] Workspace: ${workspaceDir}`);
    console.log(`[Riquex Canvas Design] agentapi available: ${dispatcher.isAgentApiAvailable()}`);
  }
);
