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
  DesignWorkflowIdSchema,
  GeneratePrototypeInputSchema,
  ImpeccableRunInputSchema,
  RedesignPrototypeInputSchema,
  VIEWPORT_DIMENSIONS,
  ViewportPresetSchema,
  WsEvent
} from "@riquex/shared";
import { buildSkeletonHtml, CanvasStore } from "./store.js";
import { AgentPresenceManager } from "./agents.js";
import { AntigravityDispatcher } from "./dispatcher.js";
import { scanPrototypeWithImpeccable } from "./impeccable.js";
import { DesignSkillRegistry } from "./skills.js";
import { DesignWorkflowRegistry, classifyPromptToWorkflow } from "./workflows.js";
import { DesignSystemRegistry } from "./designSystems.js";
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
const workflows = new DesignWorkflowRegistry(store, skills);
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

// Serve Antigravity's native sidecar preload.js if available (exposes window.sidecar & forwards shortcuts)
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

// Keep sidecar_sdk preload.js calls quiet (0 console errors)
app.post("/_sidecar/get-conversation-metadata", (c) => c.json({ ok: true }));

// Health check
app.get("/api/health", (c) =>
  c.json({
    ok: true,
    workspaceDir,
    port,
    serverConversationId,
    agentapiAvailable: dispatcher.isAgentApiAvailable()
  })
);

// Initial full state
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
  const proto = await store.createPrototype(parsed.data);
  broadcast({ type: "prototype:updated", prototype: proto });
  return c.json(proto, 201);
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

// Comments CRUD + Instant Antigravity Dispatch (Strict Guardrail)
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

  // If user added a follow-up reply and autoDispatch is true, re-trigger linked conversation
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

// Design Workflows Registry & live Auto intent classifier
app.get("/api/workflows", async (c) => {
  return c.json(await workflows.listWorkflows());
});

app.patch("/api/workflows/config", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const parsedId =
    body?.defaultWorkflowId !== undefined
      ? DesignWorkflowIdSchema.safeParse(body.defaultWorkflowId)
      : null;
  await workflows.updateConfig({
    defaultWorkflowId: parsedId?.success ? parsedId.data : undefined,
    useMobbinPatterns:
      typeof body?.useMobbinPatterns === "boolean" ? body.useMobbinPatterns : undefined
  });
  broadcast({ type: "workflows:updated", timestamp: Date.now() });
  return c.json(await workflows.listWorkflows());
});

app.post("/api/workflows/preview", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const prompt = typeof body?.prompt === "string" ? body.prompt : "";
  const vpParsed = ViewportPresetSchema.safeParse(body?.viewport);
  const classification = classifyPromptToWorkflow(
    prompt,
    vpParsed.success ? vpParsed.data : undefined
  );
  return c.json(classification);
});

// Design Skills Registry & 1-click installer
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

app.post("/api/skills/install", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const result = await skills.installSkill({
    catalogId: typeof body?.catalogId === "string" ? body.catalogId : undefined,
    packageSpec: typeof body?.packageSpec === "string" ? body.packageSpec : undefined,
    skillFlag: typeof body?.skillFlag === "string" ? body.skillFlag : undefined
  });
  if (result.ok) {
    broadcast({ type: "skills:updated", timestamp: Date.now() });
  }
  const state = await skills.listSkills();
  return c.json({ ...result, state }, result.ok ? 200 : 400);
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

// Design Systems Registry & Creation (from prompt or existing frame)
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
      designSystem: sysRef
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
    preview: body?.preview && typeof body.preview === "object" ? body.preview : undefined
  });
  if (!updated) return c.json({ error: "Design System no encontrado" }, 404);
  broadcast({ type: "design-systems:updated", timestamp: Date.now() });
  const state = await designSystems.listSystems();
  return c.json({ ok: true, system: updated, state });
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

  // Workflow pipeline mode (role-separated single primary director + Anti-Slop & Live Browser Gate)
  if (input.workflowId && input.skillIds.length <= 1) {
    const plan = await workflows.resolveWorkflowPlan({
      workflowId: input.workflowId,
      prompt: input.prompt.trim(),
      viewport: input.viewport,
      useMobbinPatterns: input.useMobbinPatterns
    });

    const exploreLabels = [
      "Dirección 1 (Editorial)",
      "Dirección 2 (Funcional)",
      "Dirección 3 (Atmosférica)"
    ];
    const createdPrototypes: Awaited<ReturnType<CanvasStore["createPrototype"]>>[] = [];
    for (let i = 0; i < plan.frameCount; i++) {
      const frameTitle =
        plan.frameCount > 1 ? `${baseTitle} — ${exploreLabels[i] || `Opción ${i + 1}`}` : baseTitle;
      const badgeLabel = resolvedDesignSystem
        ? `${plan.shortLabel} · ${resolvedDesignSystem.name}`
        : plan.shortLabel;
      const proto = await store.createPrototype({
        title: frameTitle,
        description: input.prompt.trim().slice(0, 160),
        html: buildGeneratingPlaceholderHtml(
          frameTitle,
          input.prompt.trim(),
          badgeLabel,
          input.viewport
        ),
        viewport: input.viewport,
        width: dims.width,
        height: dims.height,
        x: startX + i * (dims.width + 88),
        y: startY,
        linkedConversationId: conversationId,
        workflowId: plan.workflowId,
        designSkill: plan.primarySkill,
        designSystem: resolvedDesignSystem
      });
      broadcast({ type: "prototype:updated", prototype: proto });
      snapshots.setReviewing(proto.id, true, `Flujo ${plan.shortLabel}…`);
      createdPrototypes.push(proto);
    }

    if (createdPrototypes[0]) {
      broadcast({ type: "canvas:focus", prototypeId: createdPrototypes[0].id });
    }

    const dispatchResult = await dispatcher.dispatchWorkflowFrames({
      conversationId,
      prompt: input.prompt.trim(),
      plan,
      designSystem: resolvedDesignSystem,
      targets: createdPrototypes
    });

    if (!dispatchResult.dispatched) {
      for (const p of createdPrototypes) {
        snapshots.setReviewing(p.id, false);
      }
    }

    return c.json(
      {
        ...dispatchResult,
        workflow: {
          workflowId: plan.workflowId,
          workflowName: plan.workflowName,
          shortLabel: plan.shortLabel
        },
        prototypes: createdPrototypes
      },
      dispatchResult.dispatched ? 201 : 409
    );
  }

  const requestedIds = input.skillIds.length > 0 ? input.skillIds.slice(0, 3) : [null];
  const resolvedSkills = await Promise.all(
    requestedIds.map((sid) => skills.resolveSkillRef(sid))
  );

  const targets: Array<{
    prototype: Awaited<ReturnType<CanvasStore["createPrototype"]>>;
    skill: typeof resolvedSkills[number];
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
      designSystem: resolvedDesignSystem
    });
    broadcast({ type: "prototype:updated", prototype: proto });
    snapshots.setReviewing(proto.id, true, `Diseñando con ${skillLabel}…`);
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
    targets
  });

  if (!dispatchResult.dispatched) {
    for (const t of targets) {
      snapshots.setReviewing(t.prototype.id, false);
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

// Redesign an existing frame (or a side-by-side copy) with a different Design Skill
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
    if (!copy.linkedConversationId) {
      target = (await store.updatePrototype(copy.id, { linkedConversationId: conversationId })) ?? copy;
    } else {
      target = copy;
    }
    broadcast({ type: "prototype:updated", prototype: target });
    broadcast({ type: "canvas:focus", prototypeId: target.id });
  } else {
    target =
      (await store.updatePrototype(source.id, {
        designSkill: skill,
        designSystem: resolvedDs,
        linkedConversationId: conversationId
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
  }

  return c.json(
    { ...dispatchResult, prototype: target },
    dispatchResult.dispatched ? 200 : 409
  );
});

// Prompt bar dispatch (supports creating the first frame or editing existing ones with optional skill, DS & image references)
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
  const parsedWorkflow =
    typeof body?.workflowId === "string"
      ? DesignWorkflowIdSchema.safeParse(body.workflowId)
      : null;
  const useMobbinPatterns =
    typeof body?.useMobbinPatterns === "boolean" ? body.useMobbinPatterns : undefined;
  const designSystemId =
    typeof body?.designSystemId === "string" ? body.designSystemId : null;
  const selectedPrototypeId =
    typeof body?.selectedPrototypeId === "string" && body.selectedPrototypeId.trim()
      ? body.selectedPrototypeId.trim()
      : null;
  const selectedProto = selectedPrototypeId
    ? await store.getPrototype(selectedPrototypeId)
    : null;
  const workflowPlan = parsedWorkflow?.success
    ? await workflows.resolveWorkflowPlan({
        workflowId: parsedWorkflow.data,
        prompt: prompt || "Diseño visual desde el canvas",
        viewport: selectedProto?.viewport,
        useMobbinPatterns
      })
    : null;
  const skill = workflowPlan ? workflowPlan.primarySkill : await skills.resolveSkillRef(skillId);
  const designSystem = await designSystems.resolveSystemRef(designSystemId);
  const result = await dispatcher.dispatchCanvasPrompt(
    conversationId,
    prompt || "Usa las imágenes adjuntas como referencia visual.",
    {
      skill,
      workflowPlan,
      designSystem,
      selectedPrototypeId,
      attachments
    }
  );
  return c.json(
    {
      ...result,
      workflow: workflowPlan
        ? {
            workflowId: workflowPlan.workflowId,
            workflowName: workflowPlan.workflowName,
            shortLabel: workflowPlan.shortLabel
          }
        : null
    },
    result.dispatched ? 200 : 409
  );
});

// Deterministic zero-token Impeccable anti-slop scan (`detect.mjs --json`)
app.post("/api/prototypes/:id/impeccable-scan", async (c) => {
  const id = c.req.param("id");
  const prototype = await store.getPrototype(id);
  if (!prototype) return c.json({ error: "Frame no encontrado" }, 404);
  const scan = await scanPrototypeWithImpeccable(store, prototype);
  return c.json(scan);
});

// Receive live snapshot from the Canvas iframe bridge (called by canvas-ui in response to SSE prototype:snapshot-request)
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

// Synchronous/direct snapshot capture endpoint (used by MCP stdio or UI inspection)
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

// Trigger a visual review of a frame by Antigravity (captures live JPEG + DOM health + dispatches)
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

// Dispatch an Impeccable skill command (`/audit`, `/critique`, `/polish`, `/variants`, etc.)
app.post("/api/impeccable/run", async (c) => {
  const body = await c.req.json();
  const parsed = ImpeccableRunInputSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.flatten() }, 400);
  }
  const result = await dispatcher.dispatchImpeccableCommand(parsed.data);
  return c.json(result, result.dispatched ? 200 : 409);
});

// Server-Sent Events (SSE) realtime stream — works seamlessly over Antigravity's plugin:// protocol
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

// Native WebSocket endpoint (@hono/node-server built-in WS support)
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

// Same-origin prototype preview & DOM bridge injection
registerPreviewRoutes(app, store, bridgeDistPath);

// Unified MCP Streamable HTTP endpoint (/mcp) via @modelcontextprotocol/hono
const mcpSubApp = createMcpSubApp(store, broadcast, snapshots, agents);
app.route("/mcp", mcpSubApp);

// Serve built Canvas UI static assets independent of process.cwd() (critical when launched as an Antigravity Sidecar)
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

    // Never return index.html for missing JS/CSS/asset files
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

// Start Chokidar v6 hot-reload watcher (prototypes + canvas-ui bundle)
startPrototypeWatcher(store, broadcast, uiDistDir, agents);

// Start Hono Node server with native WebSocket server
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
