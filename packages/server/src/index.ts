import fs from "node:fs";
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
  WsEvent
} from "@riquex/shared";
import { buildSkeletonHtml, CanvasStore } from "./store.js";
import { AntigravityDispatcher } from "./dispatcher.js";
import { ReferenceLibraryRegistry } from "./references.js";
import { captureLocalPreviewScreenshot } from "./urlExtractor.js";
import { registerPreviewRoutes } from "./preview.js";
import { startPrototypeWatcher, suppressPrototypeWatcher } from "./watcher.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..", "..", "..");
const workspaceDir = process.env.RIQUEX_WORKSPACE_DIR || repoRoot;
const bridgeDistPath = path.join(repoRoot, "packages", "bridge", "dist", "inspector-bridge.js");
const uiDistDir = path.join(repoRoot, "packages", "canvas-ui", "dist");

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

const dispatcher = new AntigravityDispatcher(store, (comment) => {
  broadcast({ type: "comment:updated", comment });
});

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
    workspaceDir,
    port,
    serverConversationId,
    agentapiAvailable: dispatcher.isAgentApiAvailable()
  })
);

app.get("/api/state", async (c) => {
  const [prototypes, comments] = await Promise.all([
    store.listPrototypes(),
    store.listComments()
  ]);
  return c.json({
    prototypes,
    comments,
    serverConversationId,
    agentapiAvailable: dispatcher.isAgentApiAvailable(),
    workspaceDir
  });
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
  suppressPrototypeWatcher(id, 400);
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
  const comment = await store.createComment(parsed.data);
  broadcast({ type: "comment:created", comment });

  let dispatchResult = null;
  if (parsed.data.autoDispatch && comment.linkedConversationId) {
    dispatchResult = await dispatcher.dispatchComment(comment.id);
  }
  return c.json({ comment, dispatch: dispatchResult }, 201);
});

app.patch("/api/comments/:id", async (c) => {
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => ({}));
  const updated = await store.updateComment(id, {
    status: body.status,
    reply: body.reply,
    lastError: body.lastError,
    linkedConversationId: body.linkedConversationId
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

      const created = await store.createPrototype({
        title: frameTitle,
        description: prompt.slice(0, 160),
        html: buildSkeletonHtml(frameTitle, {
          subtitle: "Generando diseño…",
          viewport: inferredViewport
        }),
        viewport: inferredViewport,
        interactive,
        width: dims.width,
        height: dims.height,
        x: baseX,
        y: baseY,
        linkedConversationId: conversationId,
        generationStatus: "generating",
        generationLabel: "Generando…"
      });
      suppressPrototypeWatcher(created.id, 400);
      broadcast({ type: "prototype:updated", prototype: created });
      targetPrototypes.push(created);
    }

    if (targetPrototypes.length > 0) {
      broadcast({ type: "canvas:focus", prototypeId: targetPrototypes[0].id });
    }
  } else if (selectedPrototype) {
    const editing = await store.updatePrototype(selectedPrototype.id, {
      generationStatus: "generating",
      generationLabel: "Editando…"
    });
    if (editing) {
      suppressPrototypeWatcher(editing.id, 400);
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
    void references.markUsed(curatedReferences.map((r) => r.id));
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
            suppressPrototypeWatcher(linked.id, 400);
            broadcast({ type: "prototype:updated", prototype: linked });
          }
        }
      }
    }
  } else if (selectedPrototype && !result.dispatched) {
    const reverted = await store.updatePrototype(selectedPrototype.id, {
      generationStatus: "ready",
      generationLabel: undefined
    });
    if (reverted) broadcast({ type: "prototype:updated", prototype: reverted });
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
  const result = await dispatcher.dispatchImpeccable(parsed.data);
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

app.post("/api/references/save-full-page", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const parsed = SaveFullPageReferenceInputSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.flatten() }, 400);
  }
  try {
    const entry = await references.saveFullPageFromExtraction(parsed.data);
    broadcast({ type: "references:updated", timestamp: Date.now() });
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
    broadcast({ type: "references:updated", timestamp: Date.now() });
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
    broadcast({ type: "references:updated", timestamp: Date.now() });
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
  broadcast({ type: "references:updated", timestamp: Date.now() });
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
  const result = await dispatcher.dispatchCurateReferences(convId, entries);
  return c.json(result, result.dispatched ? 200 : 409);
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
    return c.json({ ...result, capturePath: shot.imagePath }, result.dispatched ? 200 : 409);
  } catch (err) {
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
  return c.body(data, 200, {
    "Content-Type": contentType,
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

// Realtime SSE stream
app.get("/api/events", async () => {
  const encoder = new TextEncoder();
  let sendFn: ((payload: string) => void) | null = null;
  let heartbeat: NodeJS.Timeout | null = null;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      sendFn = (payload: string) => {
        controller.enqueue(encoder.encode(`data: ${payload}\n\n`));
      };
      sseClients.add(sendFn);

      const [prototypes, comments] = await Promise.all([
        store.listPrototypes(),
        store.listComments()
      ]);
      const sync: WsEvent = {
        type: "state:sync",
        prototypes,
        comments,
        serverConversationId,
        agentapiAvailable: dispatcher.isAgentApiAvailable(),
        workspaceDir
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
      Connection: "keep-alive",
      "Access-Control-Allow-Origin": "*"
    }
  });
});

// Preview & local kit routes
registerPreviewRoutes(app, store, bridgeDistPath);

// WebSocket fallback
const wss = new WebSocketServer({ noServer: true });
app.get(
  "/ws",
  upgradeWebSocket(() => ({
    async onOpen(_evt, ws) {
      wsClients.add(ws);
      const [prototypes, comments] = await Promise.all([
        store.listPrototypes(),
        store.listComments()
      ]);
      const sync: WsEvent = {
        type: "state:sync",
        prototypes,
        comments,
        serverConversationId,
        agentapiAvailable: dispatcher.isAgentApiAvailable(),
        workspaceDir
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
    return c.body(content, 200, {
      "Content-Type": mimeByExt[ext] || "application/octet-stream",
      "Cache-Control": ext === ".html" ? "no-store" : "public, max-age=3600"
    });
  });
}

startPrototypeWatcher(store, broadcast, {
  uiDistDir: fs.existsSync(uiDistDir) ? uiDistDir : undefined,
  getActiveConversationId: () => lastActiveConversationId
});

references.startWatcher(() => {
  broadcast({ type: "references:updated", timestamp: Date.now() });
});

const server = serve(
  {
    fetch: app.fetch,
    port,
    hostname: "127.0.0.1"
  },
  (info) => {
    const runtimeFile = path.join(store.canvasDir, "runtime.json");
    fs.mkdirSync(store.canvasDir, { recursive: true });
    fs.writeFileSync(
      runtimeFile,
      JSON.stringify({ port: info.port, pid: process.pid, startedAt: new Date().toISOString() }, null, 2)
    );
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
