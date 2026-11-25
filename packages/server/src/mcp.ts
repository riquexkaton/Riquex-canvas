import fs from "node:fs/promises";
import path from "node:path";
import * as z from "zod";
import { McpServer, WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/server";
import { createMcpHonoApp } from "@modelcontextprotocol/hono";
import {
  AgentCursorStatusSchema,
  ClarificationQuestionSchema,
  ClarificationTargetKindSchema,
  CommentStatusSchema,
  DesignSystemModeSchema,
  DesignSystemPreviewSchema,
  ReferenceCategorySchema,
  ReferenceDensitySchema,
  ReferenceRegisterSchema,
  ReferenceToneSchema,
  ViewportPresetSchema,
  WsEvent
} from "@riquex/shared";
import { CanvasStore } from "./store.js";
import { buildReactPrototypeHtml, bundleReactAppToIife } from "./reactShell.js";
import { scanPrototypeWithImpeccable } from "./impeccable.js";
import { DesignSkillRegistry } from "./skills.js";
import { DesignSystemRegistry } from "./designSystems.js";
import { ReferenceLibraryRegistry } from "./references.js";
import type { SnapshotBroker } from "./snapshots.js";
import type { AgentPresenceManager } from "./agents.js";

async function resolveSidecarPort(store: CanvasStore): Promise<number> {
  let port = Number(process.env.ANTIGRAVITY_SIDECAR_WEB_PORT || process.env.PORT || 0);
  if (!port) {
    try {
      const raw = await fs.readFile(path.join(store.canvasDir, "runtime.json"), "utf-8");
      const parsed = JSON.parse(raw);
      if (typeof parsed?.port === "number") port = parsed.port;
    } catch {
      // ignore missing runtime.json
    }
  }
  return port || 4173;
}

async function tryProxySidecar(
  store: CanvasStore,
  endpointPath: string,
  init: RequestInit
): Promise<{ ok: boolean; status: number; data: unknown } | null> {
  try {
    const port = await resolveSidecarPort(store);
    const res = await fetch(`http://127.0.0.1:${port}${endpointPath}`, init);
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  } catch {
    return null;
  }
}

export function createCanvasMcpServer(
  store: CanvasStore,
  broadcast: (event: WsEvent) => void,
  snapshots?: SnapshotBroker,
  agents?: AgentPresenceManager
): McpServer {
  const skills = new DesignSkillRegistry(store);
  const references = new ReferenceLibraryRegistry();
  const designSystems = new DesignSystemRegistry(store);
  const isStdioMode = !snapshots;
  const server = new McpServer({
    name: "riquex-canvas-design",
    version: "0.2.0"
  });

  server.registerTool(
    "canvas_list_design_systems",
    {
      description:
        "Lista todos los Design Systems creados en el proyecto junto con sus rutas tokens.css y DESIGN.md.",
      inputSchema: z.object({})
    },
    async () => {
      const data = await designSystems.listSystems();
      return {
        content: [{ type: "text", text: JSON.stringify(data, null, 2) }]
      };
    }
  );

  server.registerTool(
    "canvas_list_prototypes",
    {
      description:
        "Lista todos los prototipos en el canvas (opcionalmente filtrados por linkedConversationId).",
      inputSchema: z.object({
        conversationId: z
          .string()
          .optional()
          .describe("Filtra solo prototipos vinculados a este conversationId.")
      })
    },
    async ({ conversationId }) => {
      const all = await store.listPrototypes();
      const filtered = conversationId
        ? all.filter((p) => p.linkedConversationId === conversationId)
        : all;
      const items = filtered.map((p) => ({
        ...p,
        htmlFile: store.prototypeHtmlPath(p.id),
        previewUrl: `/preview/${p.id}/`
      }));
      return {
        content: [{ type: "text", text: JSON.stringify(items, null, 2) }]
      };
    }
  );

  server.registerTool(
    "canvas_begin_prototype",
    {
      description:
        "Crea al instante (0ms) un frame en estado 'generating' con la pantalla de carga animada de Riquex Canvas y enfoca la cámara sobre él. Úsalo en tu primer turno cuando el usuario pida un diseño nuevo desde el chat, y luego rellena ese mismo frame con canvas_update_prototype (nunca crees un segundo frame duplicado).",
      inputSchema: z.object({
        title: z.string().min(1).describe("Título visible en el artboard."),
        id: z
          .string()
          .regex(/^[a-z0-9-]+$/)
          .optional()
          .describe("Slug opcional en kebab-case."),
        description: z.string().optional(),
        viewport: ViewportPresetSchema.default("desktop"),
        linkedConversationId: z
          .string()
          .nullable()
          .optional()
          .describe("ID de la conversación de Antigravity propietaria de este artefacto."),
        designSkillId: z
          .string()
          .nullable()
          .optional()
          .describe("ID de la skill oficial usada (ej. impeccable, frontend-design, emil-design-eng)."),
        designSystemId: z
          .string()
          .nullable()
          .optional()
          .describe("ID del Design System aplicado a este frame."),
        generationLabel: z
          .string()
          .optional()
          .describe("Texto corto del estado de carga (ej. 'Diseñando con Impeccable…').")
      })
    },
    async (args) => {
      const designSkill = args.designSkillId
        ? await skills.resolveSkillRef(args.designSkillId)
        : null;
      const designSystem = args.designSystemId
        ? await designSystems.resolveSystemRef(args.designSystemId)
        : null;
      const label =
        args.generationLabel?.trim() ||
        (designSkill ? `Diseñando con ${designSkill.name}…` : "Generando diseño…");
      const linkedConversationId =
        args.linkedConversationId !== undefined
          ? args.linkedConversationId
          : process.env.ANTIGRAVITY_CONVERSATION_ID ?? null;

      if (isStdioMode) {
        const proxied = await tryProxySidecar(store, "/api/prototypes", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: args.id,
            title: args.title,
            description: args.description,
            viewport: args.viewport,
            linkedConversationId,
            designSkill,
            designSystem,
            generationStatus: "generating",
            generationLabel: label
          })
        });
        if (proxied && proxied.ok) {
          const proto = proxied.data as { id: string };
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify(
                  {
                    prototype: proxied.data,
                    htmlFile: store.prototypeHtmlPath(proto.id),
                    nextStep: `El loader ya está visible en el canvas. Ahora actualiza este mismo frame con canvas_update_prototype("${proto.id}", { tsx, headHtml }) o { html }.`
                  },
                  null,
                  2
                )
              }
            ]
          };
        }
      }

      const proto = await store.createPrototype({
        id: args.id,
        title: args.title,
        description: args.description,
        viewport: args.viewport,
        linkedConversationId,
        designSkill,
        designSystem,
        generationStatus: "generating",
        generationLabel: label
      });
      broadcast({ type: "prototype:updated", prototype: proto });
      broadcast({ type: "canvas:focus", prototypeId: proto.id });
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                prototype: proto,
                htmlFile: store.prototypeHtmlPath(proto.id),
                nextStep: `El loader ya está visible en el canvas. Ahora actualiza este mismo frame con canvas_update_prototype("${proto.id}", { tsx, headHtml }) o { html }.`
              },
              null,
              2
            )
          }
        ]
      };
    }
  );

  server.registerTool(
    "canvas_create_prototype",
    {
      description:
        "Crea un nuevo artefacto HTML/TSX interactivo en el canvas y lo vincula al conversationId actual. Si ya existe un frame con pantalla de carga (por canvas_begin_prototype o enviado desde el Canvas), usa canvas_update_prototype en su lugar para evitar duplicados.",
      inputSchema: z.object({
        title: z.string().min(1).describe("Título visible en el artboard."),
        id: z
          .string()
          .regex(/^[a-z0-9-]+$/)
          .optional()
          .describe("Slug opcional en kebab-case."),
        description: z.string().optional(),
        html: z
          .string()
          .min(1)
          .optional()
          .describe("Código HTML completo y autocontenido del artefacto (opcional si pasas 'tsx')."),
        tsx: z
          .string()
          .min(1)
          .optional()
          .describe("Código React/TSX (export default function App) usando /kit/* (motion/react, @iconify/react, @riquex/kit/ui, @riquex/kit/charts, sonner, vaul, cmdk, gsap, lenis)."),
        headHtml: z
          .string()
          .optional()
          .describe("Etiquetas opcionales para <head> en modo React/TSX (Google Fonts, <style> con variables OKLCH)."),
        viewport: ViewportPresetSchema.default("desktop"),
        linkedConversationId: z
          .string()
          .nullable()
          .optional()
          .describe("ID de la conversación de Antigravity propietaria de este artefacto."),
        designSkillId: z
          .string()
          .nullable()
          .optional()
          .describe("ID de la skill de diseño usada (ej. impeccable, frontend-design, emil-design-eng o una skill propia)."),
        designSystemId: z
          .string()
          .nullable()
          .optional()
          .describe("ID del Design System aplicado a este frame.")
      })
    },
    async (args) => {
      const designSkill = args.designSkillId
        ? await skills.resolveSkillRef(args.designSkillId)
        : null;
      const designSystem = args.designSystemId
        ? await designSystems.resolveSystemRef(args.designSystemId)
        : null;
      let resolvedHtml = args.html || "";
      if (args.tsx && !resolvedHtml) {
        resolvedHtml = buildReactPrototypeHtml({ title: args.title, headHtml: args.headHtml });
      }
      if (!resolvedHtml) {
        return {
          isError: true,
          content: [{ type: "text", text: "Debes proporcionar 'html' o 'tsx'." }]
        };
      }
      const proto = await store.createPrototype({
        ...args,
        html: resolvedHtml,
        designSkill,
        designSystem,
        generationStatus: "ready",
        linkedConversationId:
          args.linkedConversationId !== undefined
            ? args.linkedConversationId
            : process.env.ANTIGRAVITY_CONVERSATION_ID ?? null
      });
      if (args.tsx) {
        const pDir = store.prototypeDir(proto.id);
        await fs.writeFile(path.join(pDir, "App.tsx"), args.tsx, "utf-8");
        if (!args.html) {
          const bundleJs = await bundleReactAppToIife(pDir, "App.tsx", store.workspaceDir);
          await fs.writeFile(path.join(pDir, "bundle.js"), bundleJs, "utf-8");
          const bundledHtml = buildReactPrototypeHtml({
            title: args.title,
            headHtml: args.headHtml
          });
          await store.updatePrototypeHtml(proto.id, bundledHtml, { generationStatus: "ready" });
        }
      }
      const staticScan = await scanPrototypeWithImpeccable(store, proto, { includeTrend: false });
      broadcast({ type: "prototype:updated", prototype: proto });
      broadcast({ type: "canvas:focus", prototypeId: proto.id });
      void agents?.anchorAgentToPrototype("agent-main", proto, {
        name: "Antigravity",
        status: "editing",
        activity: "Renderizando frame…",
        relX: 0.42,
        relY: 0.28
      });
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                prototype: proto,
                htmlFile: store.prototypeHtmlPath(proto.id),
                staticImpeccableFindingsCount: staticScan.findings.length,
                staticImpeccableFindings: staticScan.findings.slice(0, 8),
                nextRequiredStep: `Llama a canvas_snapshot_prototype("${proto.id}") y abre capturePaths + mobileCapturePaths con read_file en paralelo para verificar visualmente Desktop y Mobile.`
              },
              null,
              2
            )
          }
        ]
      };
    }
  );

  server.registerTool(
    "canvas_update_prototype",
    {
      description:
        "Actualiza in-place el HTML completo y/o metadatos de un prototipo existente en el canvas sin crear frames duplicados. Úsalo siempre para iterar, corregir hallazgos visuales o responder comentarios sobre un frame ya creado.",
      inputSchema: z.object({
        prototypeId: z.string().min(1).describe("ID del prototipo existente a actualizar."),
        html: z.string().min(1).optional().describe("Código HTML completo actualizado del artefacto (opcional si pasas 'tsx')."),
        tsx: z.string().min(1).optional().describe("Código React/TSX actualizado (App.tsx) para prototipos React."),
        headHtml: z.string().optional().describe("Etiquetas opcionales para <head> en modo React/TSX."),
        title: z.string().min(1).optional(),
        description: z.string().optional(),
        viewport: ViewportPresetSchema.optional(),
        designSkillId: z.string().nullable().optional(),
        designSystemId: z.string().nullable().optional()
      })
    },
    async (args) => {
      if (isStdioMode) {
        const proxied = await tryProxySidecar(
          store,
          `/api/prototypes/${encodeURIComponent(args.prototypeId)}/html`,
          {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(args)
          }
        );
        if (proxied) {
          if (!proxied.ok) {
            return {
              isError: true,
              content: [{ type: "text", text: JSON.stringify(proxied.data) }]
            };
          }
          return {
            content: [{ type: "text", text: JSON.stringify(proxied.data, null, 2) }]
          };
        }
      }

      const patch: Parameters<CanvasStore["updatePrototypeHtml"]>[2] = {};
      if (args.title !== undefined) patch.title = args.title;
      if (args.description !== undefined) patch.description = args.description;
      if (args.viewport !== undefined) patch.viewport = args.viewport;
      if (args.designSkillId !== undefined) {
        patch.designSkill = args.designSkillId
          ? await skills.resolveSkillRef(args.designSkillId)
          : null;
      }
      if (args.designSystemId !== undefined) {
        patch.designSystem = args.designSystemId
          ? await designSystems.resolveSystemRef(args.designSystemId)
          : null;
      }

      let nextHtml = args.html;
      if (args.tsx) {
        const pDir = store.prototypeDir(args.prototypeId);
        await fs.writeFile(path.join(pDir, "App.tsx"), args.tsx, "utf-8");
        if (!nextHtml) {
          const existing = await store.getPrototype(args.prototypeId);
          const bundleJs = await bundleReactAppToIife(pDir, "App.tsx", store.workspaceDir);
          await fs.writeFile(path.join(pDir, "bundle.js"), bundleJs, "utf-8");
          nextHtml = buildReactPrototypeHtml({
            title: args.title || existing?.title || args.prototypeId,
            headHtml: args.headHtml
          });
        }
      }
      if (!nextHtml) {
        return {
          isError: true,
          content: [{ type: "text", text: "Debes proporcionar 'html' o 'tsx'." }]
        };
      }

      const updated = await store.updatePrototypeHtml(args.prototypeId, nextHtml, {
        ...patch,
        generationStatus: "ready",
        generationLabel: undefined
      });
      if (!updated) {
        return {
          isError: true,
          content: [{ type: "text", text: `Prototipo no encontrado: ${args.prototypeId}` }]
        };
      }
      snapshots?.setReviewing(updated.id, false);
      const staticScan = await scanPrototypeWithImpeccable(store, updated, { includeTrend: false });
      broadcast({ type: "prototype:updated", prototype: updated });
      broadcast({
        type: "prototype:reload",
        prototypeId: updated.id,
        changedFile: "index.html",
        timestamp: Date.now()
      });
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                ok: true,
                prototype: updated,
                htmlFile: store.prototypeHtmlPath(updated.id),
                staticImpeccableFindingsCount: staticScan.findings.length,
                staticImpeccableFindings: staticScan.findings.slice(0, 8)
              },
              null,
              2
            )
          }
        ]
      };
    }
  );

  server.registerTool(
    "canvas_delete_prototype",
    {
      description:
        "Elimina un prototipo del canvas y limpia sus archivos y comentarios asociados.",
      inputSchema: z.object({
        prototypeId: z.string().min(1).describe("ID del prototipo a eliminar.")
      })
    },
    async ({ prototypeId }) => {
      if (isStdioMode) {
        const proxied = await tryProxySidecar(
          store,
          `/api/prototypes/${encodeURIComponent(prototypeId)}`,
          { method: "DELETE" }
        );
        if (proxied) {
          if (!proxied.ok) {
            return {
              isError: true,
              content: [{ type: "text", text: JSON.stringify(proxied.data) }]
            };
          }
          return {
            content: [{ type: "text", text: JSON.stringify({ ok: true, prototypeId }) }]
          };
        }
      }

      const ok = await store.deletePrototype(prototypeId);
      if (!ok) {
        return {
          isError: true,
          content: [{ type: "text", text: `Prototipo no encontrado: ${prototypeId}` }]
        };
      }
      broadcast({ type: "prototype:deleted", prototypeId });
      return {
        content: [{ type: "text", text: JSON.stringify({ ok: true, prototypeId }) }]
      };
    }
  );

  server.registerTool(
    "canvas_save_prototype_asset",
    {
      description:
        "Copia o guarda una imagen/asset (por ejemplo, una foto generada con image-generator) dentro de prototypes/<prototypeId>/assets/<fileName> y devuelve la ruta relativa './assets/<fileName>' lista para usar en el HTML del prototipo.",
      inputSchema: z.object({
        prototypeId: z.string().min(1).describe("ID del prototipo destino."),
        fileName: z
          .string()
          .min(1)
          .describe("Nombre del archivo de salida (ej. 'hero-studio.jpg')."),
        sourcePath: z
          .string()
          .optional()
          .describe("Ruta absoluta local del archivo a copiar (ej. salida de image-generator)."),
        base64Data: z
          .string()
          .optional()
          .describe("Alternativa a sourcePath: contenido binario en base64 (con o sin prefijo data:).")
      })
    },
    async ({ prototypeId, fileName, sourcePath, base64Data }) => {
      if (!sourcePath && !base64Data) {
        return {
          isError: true,
          content: [
            { type: "text", text: "Debes proporcionar 'sourcePath' o 'base64Data'." }
          ]
        };
      }

      if (isStdioMode) {
        const proxied = await tryProxySidecar(
          store,
          `/api/prototypes/${encodeURIComponent(prototypeId)}/assets`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ fileName, sourcePath, base64Data })
          }
        );
        if (proxied) {
          if (!proxied.ok) {
            return {
              isError: true,
              content: [{ type: "text", text: JSON.stringify(proxied.data) }]
            };
          }
          return {
            content: [{ type: "text", text: JSON.stringify(proxied.data, null, 2) }]
          };
        }
      }

      try {
        const buf = sourcePath
          ? await fs.readFile(sourcePath)
          : Buffer.from(
              (base64Data || "").replace(/^data:[^;]+;base64,/, ""),
              "base64"
            );
        const saved = await store.savePrototypeAsset(prototypeId, fileName, buf);
        if (!saved) {
          return {
            isError: true,
            content: [{ type: "text", text: `Prototipo no encontrado: ${prototypeId}` }]
          };
        }
        return {
          content: [{ type: "text", text: JSON.stringify({ ok: true, ...saved }, null, 2) }]
        };
      } catch (err) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: err instanceof Error ? err.message : String(err)
            }
          ]
        };
      }
    }
  );

  server.registerTool(
    "canvas_update_design_system",
    {
      description:
        "Actualiza tokens.css, DESIGN.md y/o metadatos de un Design System existente (sincronizando automáticamente los swatches de preview desde --ds-*) y devuelve el reporte de validación WCAG/semántica.",
      inputSchema: z.object({
        designSystemId: z.string().min(1).describe("ID del Design System a actualizar."),
        name: z.string().min(1).optional(),
        description: z.string().optional(),
        mode: DesignSystemModeSchema.optional(),
        tokensCss: z.string().optional().describe("Contenido completo de tokens.css."),
        designMd: z.string().optional().describe("Contenido completo de DESIGN.md."),
        preview: DesignSystemPreviewSchema.partial().optional(),
        status: z.enum(["ready", "generating"]).optional()
      })
    },
    async (args) => {
      if (isStdioMode) {
        const proxied = await tryProxySidecar(
          store,
          `/api/design-systems/${encodeURIComponent(args.designSystemId)}/files`,
          {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(args)
          }
        );
        if (proxied) {
          if (!proxied.ok) {
            return {
              isError: true,
              content: [{ type: "text", text: JSON.stringify(proxied.data) }]
            };
          }
          return {
            content: [{ type: "text", text: JSON.stringify(proxied.data, null, 2) }]
          };
        }
      }

      const updated = await designSystems.saveSystemFiles(args.designSystemId, {
        name: args.name,
        description: args.description,
        mode: args.mode,
        tokensCss: args.tokensCss,
        designMd: args.designMd,
        preview: args.preview,
        status: args.status
      });
      if (!updated) {
        return {
          isError: true,
          content: [{ type: "text", text: `Design System no encontrado: ${args.designSystemId}` }]
        };
      }
      const validation = await designSystems.validateSystem(args.designSystemId);
      broadcast({ type: "design-systems:updated", timestamp: Date.now() });
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({ ok: true, system: updated, validation }, null, 2)
          }
        ]
      };
    }
  );

  server.registerTool(
    "canvas_duplicate_prototype",
    {
      description:
        "Duplica un prototipo existente para crear una nueva variante lado a lado (ej. v1 -> v2).",
      inputSchema: z.object({
        sourceId: z.string().min(1),
        newTitle: z.string().optional()
      })
    },
    async ({ sourceId, newTitle }) => {
      const copy = await store.duplicatePrototype(sourceId, newTitle);
      if (!copy) {
        return {
          isError: true,
          content: [{ type: "text", text: `Prototipo origen no encontrado: ${sourceId}` }]
        };
      }
      broadcast({ type: "prototype:updated", prototype: copy });
      broadcast({ type: "canvas:focus", prototypeId: copy.id });
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                prototype: copy,
                htmlFile: store.prototypeHtmlPath(copy.id)
              },
              null,
              2
            )
          }
        ]
      };
    }
  );

  server.registerTool(
    "canvas_link_prototype",
    {
      description:
        "Vincula o desvincula un prototipo existente con una conversación de Antigravity.",
      inputSchema: z.object({
        prototypeId: z.string().min(1),
        conversationId: z.string().nullable()
      })
    },
    async ({ prototypeId, conversationId }) => {
      const updated = await store.updatePrototype(prototypeId, {
        linkedConversationId: conversationId
      });
      if (!updated) {
        return {
          isError: true,
          content: [{ type: "text", text: `Prototipo no encontrado: ${prototypeId}` }]
        };
      }
      broadcast({ type: "prototype:updated", prototype: updated });
      return {
        content: [{ type: "text", text: JSON.stringify(updated, null, 2) }]
      };
    }
  );

  server.registerTool(
    "canvas_list_comments",
    {
      description:
        "Lista comentarios del canvas (opcionalmente filtrados por prototypeId o estado).",
      inputSchema: z.object({
        prototypeId: z.string().optional(),
        status: CommentStatusSchema.optional()
      })
    },
    async ({ prototypeId, status }) => {
      let comments = await store.listComments();
      if (prototypeId) comments = comments.filter((c) => c.prototypeId === prototypeId);
      if (status) comments = comments.filter((c) => c.status === status);
      return {
        content: [{ type: "text", text: JSON.stringify(comments, null, 2) }]
      };
    }
  );

  server.registerTool(
    "canvas_get_comment",
    {
      description:
        "Obtiene el detalle completo de un comentario, incluyendo selector DOM, estilos computados y ruta de captura PNG.",
      inputSchema: z.object({
        commentId: z.string().min(1)
      })
    },
    async ({ commentId }) => {
      const comment = await store.getComment(commentId);
      if (!comment) {
        return {
          isError: true,
          content: [{ type: "text", text: `Comentario no encontrado: ${commentId}` }]
        };
      }
      return {
        content: [{ type: "text", text: JSON.stringify(comment, null, 2) }]
      };
    }
  );

  server.registerTool(
    "canvas_update_comment",
    {
      description:
        "Actualiza el estado de un comentario (in_progress, resolved, needs_clarification) y opcionalmente agrega una respuesta visible en el pin del canvas.",
      inputSchema: z.object({
        commentId: z.string().min(1),
        status: CommentStatusSchema.optional(),
        reply: z.string().optional().describe("Mensaje de respuesta de Antigravity para el usuario.")
      })
    },
    async ({ commentId, status, reply }) => {
      const updated = await store.updateComment(commentId, {
        status,
        reply: reply ? { author: "antigravity", body: reply } : undefined
      });
      if (!updated) {
        return {
          isError: true,
          content: [{ type: "text", text: `Comentario no encontrado: ${commentId}` }]
        };
      }
      broadcast({ type: "comment:updated", comment: updated });
      if (agents && updated.prototypeId) {
        const proto = await store.getPrototype(updated.prototypeId);
        if (proto) {
          if (status === "in_progress") {
            void agents.upsertPresence({
              agentId: "agent-main",
              name: "Antigravity",
              status: "editing",
              activity: "Atendiendo comentario…",
              prototypeId: proto.id,
              x: Math.round(proto.x + 8 + updated.x),
              y: Math.round(proto.y + 38 + updated.y)
            });
          } else if (status === "resolved") {
            void agents.markPrototypeDone(proto.id, "Comentario resuelto ✓");
          }
        }
      }
      return {
        content: [{ type: "text", text: JSON.stringify(updated, null, 2) }]
      };
    }
  );

  server.registerTool(
    "canvas_snapshot_prototype",
    {
      description:
        "Captura bandas JPEG de página completa del prototipo renderizado en vivo + auditoría DOM Multi-Resolución automática (Desktop + Mobile 390×844 + Laptop 720p + Wide 2K/4K) + escáner Impeccable detect.mjs + candado mustFixBeforeFinish. Abre capturePaths y mobileCapturePaths con read_file en paralelo; si mustFixBeforeFinish es true, corrige TODOS los selectores reportados con canvas_update_prototype y confirma con un re-snapshot.",
      inputSchema: z.object({
        prototypeId: z.string().min(1).describe("ID del prototipo a inspeccionar visualmente."),
        maxWidth: z
          .number()
          .min(480)
          .max(1440)
          .optional()
          .describe("Ancho máximo de la captura JPEG (por defecto 1024px)."),
        quality: z
          .number()
          .min(0.4)
          .max(0.95)
          .optional()
          .describe("Calidad JPEG entre 0.4 y 0.95 (por defecto 0.78)."),
        checkResponsive: z
          .boolean()
          .optional()
          .describe("Auditar automáticamente Mobile 390×844 + 720p + Wide 2K/4K en paralelo (por defecto true en frames desktop/tablet).")
      })
    },
    async ({ prototypeId, maxWidth, quality, checkResponsive }) => {
      if (snapshots) {
        try {
          void agents?.touchPrototypeActivity(
            prototypeId,
            "verifying",
            "Auditando Multi-Resolución…"
          );
          const result = await snapshots.requestSnapshot(prototypeId, {
            maxWidth,
            quality,
            checkResponsive
          });
          if (!result.mustFixBeforeFinish) {
            const score = Math.max(0, 100 - result.impeccableFindingsCount * 12);
            void agents?.markPrototypeDone(prototypeId, `Verificado ${score}/100 ✓`);
          } else {
            void agents?.touchPrototypeActivity(
              prototypeId,
              "editing",
              `Corrigiendo ${result.blockingReasons.length} detalle(s)…`
            );
          }
          return {
            content: [{ type: "text", text: JSON.stringify(result, null, 2) }]
          };
        } catch (err) {
          return {
            isError: true,
            content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }]
          };
        }
      }

      try {
        const port = await resolveSidecarPort(store);
        const res = await fetch(
          `http://127.0.0.1:${port}/api/prototypes/${encodeURIComponent(prototypeId)}/snapshot`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ maxWidth, quality, checkResponsive })
          }
        );
        const data = await res.json();
        if (!res.ok) {
          return {
            isError: true,
            content: [{ type: "text", text: data?.error || `HTTP ${res.status}` }]
          };
        }
        return {
          content: [{ type: "text", text: JSON.stringify(data, null, 2) }]
        };
      } catch (err) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: `No se pudo capturar el prototipo desde MCP stdio: ${err instanceof Error ? err.message : String(err)}`
            }
          ]
        };
      }
    }
  );

  server.registerTool(
    "canvas_ask_clarification",
    {
      description:
        "Muestra un cuestionario interactivo limpio directamente dentro del panel de Riquex Canvas cuando el brief del usuario carece por completo de dominio/propósito o el usuario pide definir requisitos antes de diseñar. No bloquea: al enviarlo, detén tu turno y espera las respuestas.",
      inputSchema: z.object({
        title: z.string().min(1).describe("Título corto del cuestionario."),
        context: z
          .string()
          .optional()
          .describe("Explicación breve de 1 frase sobre por qué estas preguntas ayudan."),
        targetKind: ClarificationTargetKindSchema.default("frame"),
        targetId: z.string().nullable().optional(),
        conversationId: z.string().nullable().optional(),
        originalPrompt: z
          .string()
          .optional()
          .describe("Resumen del brief original del usuario para reanudar con contexto completo."),
        designSkillId: z.string().nullable().optional(),
        designSystemId: z.string().nullable().optional(),
        questions: z
          .array(ClarificationQuestionSchema)
          .min(1)
          .max(5)
          .describe("Entre 1 y 5 preguntas concretas.")
      })
    },
    async (args) => {
      const conversationId =
        args.conversationId !== undefined
          ? args.conversationId
          : process.env.ANTIGRAVITY_CONVERSATION_ID ?? null;
      const session = await store.createClarification({
        ...args,
        conversationId
      });
      broadcast({ type: "clarification:created", clarification: session });
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                ok: true,
                clarificationId: session.id,
                status: "waiting_for_user",
                instruction:
                  "Las preguntas ya están visibles en el panel de Riquex Canvas. Responde brevemente al usuario que puede contestar en el canvas y detén tu turno ahora; cuando envíe sus respuestas recibirás automáticamente [Riquex Canvas Design — Respuestas de Clarificación]."
              },
              null,
              2
            )
          }
        ]
      };
    }
  );

  server.registerTool(
    "canvas_validate_design_system",
    {
      description:
        "Ejecuta el Gate determinista de calidad sobre un Design System (tokens obligatorios, contraste WCAG AA >= 4.5:1 en Hex/RGB/OKLCH, fuentes @import, completitud de DESIGN.md, metadatos system.json y Style Guide vivo). Si mustFixBeforeFinish es true, corrige todos los bloqueantes y vuelve a validar.",
      inputSchema: z.object({
        designSystemId: z.string().min(1).describe("ID del Design System a validar.")
      })
    },
    async ({ designSystemId }) => {
      const report = await designSystems.validateSystem(designSystemId);
      if (!report) {
        return {
          isError: true,
          content: [{ type: "text", text: `Design System no encontrado: ${designSystemId}` }]
        };
      }
      broadcast({ type: "design-systems:updated", timestamp: Date.now() });
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({ designSystemId, ...report }, null, 2)
          }
        ]
      };
    }
  );

  server.registerTool(
    "canvas_validate_skill",
    {
      description:
        "Ejecuta el Gate determinista de calidad sobre una Skill propia (.canvas/skills/<id>/SKILL.md): frontmatter YAML válido, status: ready, profundidad y secciones, reglas medibles concretas, cobertura de 5 dimensiones incluyendo prohibiciones/anti-patrones y cero placeholders.",
      inputSchema: z.object({
        skillId: z.string().min(1).describe("ID de la skill propia a validar.")
      })
    },
    async ({ skillId }) => {
      const report = await skills.validateCustomSkill(skillId);
      if (!report) {
        return {
          isError: true,
          content: [{ type: "text", text: `Skill no encontrada: ${skillId}` }]
        };
      }
      broadcast({ type: "skills:updated", timestamp: Date.now() });
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({ skillId, ...report }, null, 2)
          }
        ]
      };
    }
  );

  server.registerTool(
    "canvas_agent_presence",
    {
      description:
        "Reporta o actualiza la posición y actividad en vivo del cursor de un agente (o subagente paralelo) sobre el canvas de Riquex Canvas. Usa status='done' al terminar tu frame para despedir suavemente el cursor.",
      inputSchema: z.object({
        agentId: z.string().min(1),
        name: z.string().min(1).optional(),
        role: z.string().optional(),
        status: AgentCursorStatusSchema.default("designing"),
        activity: z.string().optional(),
        prototypeId: z.string().nullable().optional(),
        relX: z.number().min(0).max(1).optional(),
        relY: z.number().min(0).max(1).optional(),
        colorHue: z.number().min(0).max(360).optional()
      })
    },
    async (args) => {
      if (agents) {
        const state = await agents.upsertPresence(args);
        return {
          content: [{ type: "text", text: JSON.stringify({ ok: true, agent: state }) }]
        };
      }

      try {
        const port = await resolveSidecarPort(store);
        const res = await fetch(`http://127.0.0.1:${port}/api/agents/presence`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(args)
        });
        const data = await res.json().catch(() => ({ ok: res.ok }));
        return {
          content: [{ type: "text", text: JSON.stringify(data) }]
        };
      } catch (err) {
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                ok: false,
                note: err instanceof Error ? err.message : String(err)
              })
            }
          ]
        };
      }
    }
  );

  // ── Curated Design Reference Library (URL -> Global Pattern Vault) ──

  server.registerTool(
    "canvas_extract_url_sections",
    {
      description:
        "Abre una URL en Playwright (Chrome/Edge headless), segmenta automáticamente la página en secciones semánticas, recorta screenshots JPG por sección y extrae métricas reales del DOM. Devuelve un extractionId y las secciones candidatas para curar y guardar con canvas_save_reference.",
      inputSchema: z.object({
        url: z.string().url().describe("URL pública http(s) de la página de referencia a analizar."),
        includeMobile: z.boolean().default(false),
        maxSections: z.number().int().min(1).max(20).default(12),
        waitMs: z.number().int().min(0).max(10000).default(1200)
      })
    },
    async (args) => {
      try {
        const result = await references.extractFromUrl(args);
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  ok: true,
                  libraryRootDir: references.rootDir.replace(/\\/g, "/"),
                  ...result
                },
                null,
                2
              )
            }
          ]
        };
      } catch (err) {
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                ok: false,
                error: err instanceof Error ? err.message : String(err)
              })
            }
          ],
          isError: true
        };
      }
    }
  );

  server.registerTool(
    "canvas_save_reference",
    {
      description:
        "Guarda una sección aprobada de una extracción previa (extractionId + sectionId) en la biblioteca global curada (~/.riquex-canvas/references/) con su recorte visual, métricas computadas, anatomía estructural y notas (whyItWorks / avoidCopying).",
      inputSchema: z.object({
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
      })
    },
    async (args) => {
      try {
        const entry = await references.saveFromExtraction(args);
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({ ok: true, reference: entry }, null, 2)
            }
          ]
        };
      } catch (err) {
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                ok: false,
                error: err instanceof Error ? err.message : String(err)
              })
            }
          ],
          isError: true
        };
      }
    }
  );

  server.registerTool(
    "canvas_search_references",
    {
      description:
        "Busca o lista patrones en la biblioteca global curada de referencias (~/.riquex-canvas/references/) filtrando por categoría, registro, tono, industria, tag o texto libre.",
      inputSchema: z.object({
        query: z.string().optional(),
        category: ReferenceCategorySchema.optional(),
        register: ReferenceRegisterSchema.optional(),
        tone: ReferenceToneSchema.optional(),
        industry: z.string().optional(),
        tag: z.string().optional(),
        limit: z.number().int().min(1).max(20).default(8)
      })
    },
    async (args) => {
      const [all, matches] = await Promise.all([
        references.listReferences(),
        references.searchReferences(args)
      ]);
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                libraryRootDir: references.rootDir.replace(/\\/g, "/"),
                totalReferences: all.length,
                returned: matches.length,
                references: matches
              },
              null,
              2
            )
          }
        ]
      };
    }
  );

  server.registerTool(
    "canvas_delete_reference",
    {
      description: "Elimina una referencia curada de la biblioteca global por su ID.",
      inputSchema: z.object({
        id: z.string().min(1)
      })
    },
    async (args) => {
      const ok = await references.deleteReference(args.id);
      return {
        content: [{ type: "text", text: JSON.stringify({ ok, id: args.id }) }]
      };
    }
  );

  return server;
}

export function createMcpSubApp(
  store: CanvasStore,
  broadcast: (event: WsEvent) => void,
  snapshots?: SnapshotBroker,
  agents?: AgentPresenceManager
) {
  const mcpApp = createMcpHonoApp({
    host: "127.0.0.1",
    allowedHosts: ["127.0.0.1", "localhost", "[::1]"]
  });

  mcpApp.all("/", async (c) => {
    const server = createCanvasMcpServer(store, broadcast, snapshots, agents);
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined
    });
    await server.connect(transport);
    return transport.handleRequest(c.req.raw, {
      parsedBody: c.get("parsedBody" as never)
    });
  });

  return mcpApp;
}
