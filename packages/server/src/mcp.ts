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
  ConcreteWorkflowIdSchema,
  ViewportPresetSchema,
  WsEvent
} from "@riquex/shared";
import { CanvasStore } from "./store.js";
import { DesignSkillRegistry } from "./skills.js";
import { DesignSystemRegistry } from "./designSystems.js";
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

export function createCanvasMcpServer(
  store: CanvasStore,
  broadcast: (event: WsEvent) => void,
  snapshots?: SnapshotBroker,
  agents?: AgentPresenceManager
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
      void agents?.anchorAgentToPrototype("agent-main", proto, {
        name: "Antigravity",
        status: args.html?.trim() ? "editing" : "designing",
        activity: args.html?.trim() ? "Renderizando frame…" : "Creando frame…",
        relX: 0.42,
        relY: 0.28
      });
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
                htmlFile: store.prototypeHtmlPath(proto.id),
                nextRequiredStep: !args.html?.trim()
                  ? `1. Escribe el HTML completo en htmlFile aplicando la skill/DS y reglas Humanizer. 2. Llama a canvas_snapshot_prototype("${proto.id}") y abre capturePaths con read_file. 3. Si mustFixBeforeFinish es true, corrige y re-verifica.`
                  : `Llama a canvas_snapshot_prototype("${proto.id}") y abre capturePaths con read_file para pasar el Gate visual y Anti-Slop.`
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
        "Captura bandas JPEG de página completa del prototipo renderizado en vivo + auditoría DOM Multi-Resolución automática (Desktop artboard + Mobile 390×844 con captura visual + Laptop 720p 1280×720 + Wide 2K/4K 2560×1440 con captura on-issue) + escáner Anti-Slop y Impeccable detect.mjs + candado mustFixBeforeFinish. Abre capturePaths, mobileCapturePaths (y compactCapturePaths/wideCapturePaths si existen) con read_file en paralelo; si mustFixBeforeFinish es true, corrige TODOS los selectores reportados en todos los viewports y confirma con un re-snapshot.",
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
          .describe("Calidad JPEG entre 0.4 y 0.95 (por defecto 0.78)."),
        checkResponsive: z
          .boolean()
          .optional()
          .describe("Auditar automáticamente Mobile 390×844 + 720p 1280×720 + Wide 2K/4K 2560×1440 en paralelo (por defecto true en frames desktop/tablet).")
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
            void agents?.markPrototypeDone(prototypeId, `Verificado ${result.antiSlopReport?.score ?? 100}/100 ✓`);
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
        "Muestra un cuestionario interactivo limpio directamente dentro del panel de Riquex Canvas cuando el brief del usuario es demasiado vago o faltan 2+ decisiones estructurales de diseño (para un frame, Design System o skill). No bloquea: al enviarlo, detén tu turno y espera a que el usuario responda en la extensión (recibirás automáticamente [Riquex Canvas Design — Respuestas de Clarificación]).",
      inputSchema: z.object({
        title: z.string().min(1).describe("Título corto del cuestionario (ej. 'Afinemos el brief antes de diseñar')."),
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
        workflowId: ConcreteWorkflowIdSchema.nullable().optional(),
        designSkillId: z.string().nullable().optional(),
        designSystemId: z.string().nullable().optional(),
        questions: z
          .array(ClarificationQuestionSchema)
          .min(1)
          .max(5)
          .describe("Entre 1 y 5 preguntas concretas (preferiblemente 2-4 de opción múltiple rápida).")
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
        "Ejecuta el Gate determinista de calidad sobre una Skill propia (.canvas/skills/<id>/SKILL.md): frontmatter YAML válido, status: ready, profundidad y secciones, reglas medibles concretas, cobertura de 5 dimensiones incluyendo prohibiciones/anti-patrones y cero placeholders. Si mustFixBeforeFinish es true, corrige todos los bloqueantes y vuelve a validar.",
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
        agentId: z
          .string()
          .min(1)
          .describe("Identificador único del agente (ej. 'agent-main', 'agent-1-landing', 'agent-2-dashboard')."),
        name: z
          .string()
          .min(1)
          .optional()
          .describe("Nombre corto visible en el cursor (ej. 'Antigravity', 'Agente 1', 'Agente Editorial')."),
        role: z
          .string()
          .optional()
          .describe("Rol breve del agente (ej. 'Landing Hero', 'Dashboard SaaS')."),
        status: AgentCursorStatusSchema.default("designing").describe(
          "Estado actual: thinking | designing | editing | verifying | done | idle."
        ),
        activity: z
          .string()
          .optional()
          .describe("Micro-estado visible junto al cursor (ej. 'Diseñando hero…', 'Auditando Mobile…')."),
        prototypeId: z
          .string()
          .nullable()
          .optional()
          .describe("ID del frame sobre el que trabaja el agente (calcula x/y automáticamente)."),
        relX: z
          .number()
          .min(0)
          .max(1)
          .optional()
          .describe("Posición horizontal normalizada dentro del frame (0.0 a 1.0)."),
        relY: z
          .number()
          .min(0)
          .max(1)
          .optional()
          .describe("Posición vertical normalizada dentro del frame (0.0 a 1.0)."),
        colorHue: z
          .number()
          .min(0)
          .max(360)
          .optional()
          .describe("Tono OKLCH opcional (0–360) para distinguir visualmente a este agente.")
      })
    },
    async (args) => {
      if (agents) {
        const state = await agents.upsertPresence(args);
        return {
          content: [{ type: "text", text: JSON.stringify({ ok: true, agent: state }) }]
        };
      }

      // Stdio MCP fallback: proxy presence update to the live sidecar HTTP server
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
