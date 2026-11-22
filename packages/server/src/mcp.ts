import fs from "node:fs/promises";
import path from "node:path";
import * as z from "zod";
import { McpServer, WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/server";
import { createMcpHonoApp } from "@modelcontextprotocol/hono";
import { CommentStatusSchema, ConcreteWorkflowIdSchema, ViewportPresetSchema, WsEvent } from "@riquex/shared";
import { CanvasStore } from "./store.js";
import { DesignSkillRegistry } from "./skills.js";
import { DesignSystemRegistry } from "./designSystems.js";
import type { SnapshotBroker } from "./snapshots.js";

export function createCanvasMcpServer(
  store: CanvasStore,
  broadcast: (event: WsEvent) => void,
  snapshots?: SnapshotBroker
): McpServer {
  const skills = new DesignSkillRegistry(store);
  const designSystems = new DesignSystemRegistry(store);
  const server = new McpServer({
    name: "riquex-canvas-design",
    version: "0.1.0"
  });

  server.registerTool(
    "canvas_list_design_systems",
    {
      description: "Lista todos los Design Systems creados en el proyecto junto con sus rutas tokens.css y DESIGN.md.",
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
    "canvas_create_prototype",
    {
      description:
        "Crea un nuevo prototipo interactivo HTML/Tailwind en el canvas y lo vincula al conversationId actual para permitir edición instantánea al comentar.",
      inputSchema: z.object({
        title: z.string().min(1).describe("Título visible en el artboard."),
        id: z
          .string()
          .regex(/^[a-z0-9-]+$/)
          .optional()
          .describe("Slug opcional en kebab-case."),
        description: z.string().optional(),
        html: z.string().optional().describe("Código HTML completo del prototipo."),
        viewport: ViewportPresetSchema.default("desktop"),
        linkedConversationId: z
          .string()
          .nullable()
          .optional()
          .describe("ID de la conversación de Antigravity propietaria de este artefacto."),
        workflowId: ConcreteWorkflowIdSchema.nullable()
          .optional()
          .describe("ID del flujo de diseño usado (web-app, mobile-app, landing, editorial, explore-3x)."),
        designSkillId: z
          .string()
          .nullable()
          .optional()
          .describe("ID de la skill de diseño usada para crear este frame (ej. impeccable, oil-ui, taste-skill)."),
        designSystemId: z
          .string()
          .nullable()
          .optional()
          .describe("ID del Design System aplicado a este frame (ej. studio-obsidian).")
      })
    },
    async (args) => {
      const designSkill = args.designSkillId
        ? await skills.resolveSkillRef(args.designSkillId)
        : null;
      const designSystem = args.designSystemId
        ? await designSystems.resolveSystemRef(args.designSystemId)
        : null;
      const proto = await store.createPrototype({
        ...args,
        workflowId: args.workflowId ?? null,
        designSkill,
        designSystem,
        linkedConversationId:
          args.linkedConversationId !== undefined
            ? args.linkedConversationId
            : process.env.ANTIGRAVITY_CONVERSATION_ID ?? null
      });
      broadcast({ type: "prototype:updated", prototype: proto });
      broadcast({ type: "canvas:focus", prototypeId: proto.id });
      if (!args.html?.trim()) {
        if (snapshots) {
          snapshots.setReviewing(proto.id, true, "Elaborando…", 90000);
        } else {
          broadcast({
            type: "prototype:review-state",
            prototypeId: proto.id,
            reviewing: true,
            label: "Elaborando…"
          });
        }
      }
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                prototype: proto,
                htmlFile: store.prototypeHtmlPath(proto.id)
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
      return {
        content: [{ type: "text", text: JSON.stringify(updated, null, 2) }]
      };
    }
  );

  server.registerTool(
    "canvas_snapshot_prototype",
    {
      description:
        "Captura bandas JPEG de página completa del prototipo renderizado en vivo + auditoría DOM de 7 dimensiones (overflow/recortes incluso con overflow-x:hidden, solapamientos/botones tapados, contraste WCAG real, fuentes, imágenes deformadas, secciones en opacity:0, targets táctiles) + escáner Anti-Slop y Impeccable detect.mjs + candado mustFixBeforeFinish. Abre capturePaths con read_file; si mustFixBeforeFinish es true, corrige cada selector reportado y confirma con un re-snapshot.",
      inputSchema: z.object({
        prototypeId: z.string().min(1).describe("ID del prototipo a inspeccionar visualmente."),
        maxWidth: z
          .number()
          .min(480)
          .max(1440)
          .optional()
          .describe("Ancho máximo de la captura JPEG (por defecto 1024px para ahorrar tokens)."),
        quality: z
          .number()
          .min(0.4)
          .max(0.95)
          .optional()
          .describe("Calidad JPEG entre 0.4 y 0.95 (por defecto 0.78).")
      })
    },
    async ({ prototypeId, maxWidth, quality }) => {
      if (snapshots) {
        try {
          const result = await snapshots.requestSnapshot(prototypeId, { maxWidth, quality });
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

      // Stdio MCP fallback: proxy snapshot request to the live sidecar HTTP server via .canvas/runtime.json
      try {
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
        if (!port) port = 4173;

        const res = await fetch(
          `http://127.0.0.1:${port}/api/prototypes/${encodeURIComponent(prototypeId)}/snapshot`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ maxWidth, quality })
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

  return server;
}

export function createMcpSubApp(
  store: CanvasStore,
  broadcast: (event: WsEvent) => void,
  snapshots?: SnapshotBroker
) {
  const mcpApp = createMcpHonoApp({
    host: "127.0.0.1",
    allowedHosts: ["127.0.0.1", "localhost", "[::1]"]
  });

  mcpApp.all("/", async (c) => {
    const server = createCanvasMcpServer(store, broadcast, snapshots);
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
