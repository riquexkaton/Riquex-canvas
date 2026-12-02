import { memo, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { NodeResizer, useReactFlow, type Node, type NodeProps } from "@xyflow/react";
import { AppWindow, Layers, Loader2, MoreHorizontal, Play, ScanEye, Square } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import type { CanvasComment, PrototypeMeta } from "@riquex/shared";
import { useCanvasStore } from "../store/canvasStore";
import { apiFetch, apiUrl } from "../lib/api";
import { M3_SPRING_FAST } from "../lib/motion";
import { ConcaveCorner } from "./ConcaveCorner";
import { Tooltip } from "./Tooltip";

export type ArtboardNodeData = {
  prototype: PrototypeMeta;
};

export type ArtboardFlowNode = Node<ArtboardNodeData, "artboard">;

const MORPH_SHAPES = [
  "M84.0 50.0 C84.0 52.9 83.6 56.0 82.8 58.8 C82.1 61.6 80.9 64.5 79.4 67.0 C78.0 69.5 76.1 72.0 74.0 74.0 C72.0 76.1 69.5 78.0 67.0 79.4 C64.5 80.9 61.6 82.1 58.8 82.8 C56.0 83.6 52.9 84.0 50.0 84.0 C47.1 84.0 44.0 83.6 41.2 82.8 C38.4 82.1 35.5 80.9 33.0 79.4 C30.5 78.0 28.0 76.1 26.0 74.0 C23.9 72.0 22.0 69.5 20.6 67.0 C19.1 64.5 17.9 61.6 17.2 58.8 C16.4 56.0 16.0 52.9 16.0 50.0 C16.0 47.1 16.4 44.0 17.2 41.2 C17.9 38.4 19.1 35.5 20.6 33.0 C22.0 30.5 23.9 28.0 26.0 26.0 C28.0 23.9 30.5 22.0 33.0 20.6 C35.5 19.1 38.4 17.9 41.2 17.2 C44.0 16.4 47.1 16.0 50.0 16.0 C52.9 16.0 56.0 16.4 58.8 17.2 C61.6 17.9 64.5 19.1 67.0 20.6 C69.5 22.0 72.0 23.9 74.0 26.0 C76.1 28.0 78.0 30.5 79.4 33.0 C80.9 35.5 82.1 38.4 82.8 41.2 C83.6 44.0 84.0 47.1 84.0 50.0 Z",
  "M88.2 50.0 C88.2 53.0 85.8 56.7 83.4 59.0 C81.0 61.2 76.5 62.4 73.7 63.7 C71.0 65.0 68.5 65.2 66.8 66.8 C65.2 68.5 65.0 71.0 63.7 73.7 C62.4 76.5 61.2 81.0 59.0 83.4 C56.7 85.8 53.0 88.2 50.0 88.2 C47.0 88.2 43.3 85.8 41.0 83.4 C38.8 81.0 37.6 76.5 36.3 73.7 C35.0 71.0 34.8 68.5 33.2 66.8 C31.5 65.2 29.0 65.0 26.3 63.7 C23.5 62.4 19.0 61.2 16.6 59.0 C14.2 56.7 11.8 53.0 11.8 50.0 C11.8 47.0 14.2 43.3 16.6 41.0 C19.0 38.8 23.5 37.6 26.3 36.3 C29.0 35.0 31.5 34.8 33.2 33.2 C34.8 31.5 35.0 29.0 36.3 26.3 C37.6 23.5 38.8 19.0 41.0 16.6 C43.3 14.2 47.0 11.8 50.0 11.8 C53.0 11.8 56.7 14.2 59.0 16.6 C61.2 19.0 62.4 23.5 63.7 26.3 C65.0 29.0 65.2 31.5 66.8 33.2 C68.5 34.8 71.0 35.0 73.7 36.3 C76.5 37.6 81.0 38.8 83.4 41.0 C85.8 43.3 88.2 47.0 88.2 50.0 Z",
  "M80.2 50.0 C80.2 52.8 80.9 55.3 81.0 58.3 C81.2 61.3 81.8 64.9 81.1 67.9 C80.4 71.0 78.9 74.5 76.7 76.7 C74.5 78.9 71.0 80.4 68.0 81.1 C64.9 81.8 61.3 81.2 58.3 81.0 C55.3 80.9 52.8 80.2 50.0 80.2 C47.2 80.2 44.7 80.9 41.7 81.0 C38.7 81.2 35.1 81.8 32.1 81.1 C29.0 80.4 25.5 78.9 23.3 76.7 C21.1 74.5 19.6 71.0 18.9 67.9 C18.2 64.9 18.8 61.3 19.0 58.3 C19.1 55.3 19.8 52.8 19.8 50.0 C19.8 47.2 19.1 44.7 19.0 41.7 C18.8 38.7 18.2 35.1 18.9 32.0 C19.6 29.0 21.1 25.5 23.3 23.3 C25.5 21.1 29.0 19.6 32.0 18.9 C35.1 18.2 38.7 18.8 41.7 19.0 C44.7 19.1 47.2 19.8 50.0 19.8 C52.8 19.8 55.3 19.1 58.3 19.0 C61.3 18.8 64.9 18.2 68.0 18.9 C71.0 19.6 74.5 21.1 76.7 23.3 C78.9 25.5 80.4 29.0 81.1 32.0 C81.8 35.1 81.2 38.7 81.0 41.7 C80.9 44.7 80.2 47.2 80.2 50.0 Z",
  "M88.1 50.0 C88.1 52.8 83.9 56.2 81.4 58.4 C78.9 60.7 74.7 61.0 73.3 63.4 C71.9 65.9 73.7 69.7 73.0 73.0 C72.3 76.2 71.5 81.6 69.1 83.0 C66.6 84.4 61.6 82.4 58.4 81.4 C55.2 80.4 52.8 76.9 50.0 76.9 C47.2 76.9 44.8 80.4 41.6 81.4 C38.4 82.4 33.4 84.4 31.0 83.0 C28.5 81.6 27.7 76.2 27.0 73.0 C26.3 69.7 28.1 65.9 26.7 63.4 C25.3 61.0 21.1 60.7 18.6 58.4 C16.1 56.2 11.9 52.8 11.9 50.0 C11.9 47.2 16.1 43.8 18.6 41.6 C21.1 39.3 25.3 39.0 26.7 36.5 C28.1 34.1 26.3 30.3 27.0 27.0 C27.7 23.8 28.5 18.4 30.9 17.0 C33.4 15.6 38.4 17.6 41.6 18.6 C44.8 19.6 47.2 23.1 50.0 23.1 C52.8 23.1 55.2 19.6 58.4 18.6 C61.6 17.6 66.6 15.6 69.1 17.0 C71.5 18.4 72.3 23.8 73.0 27.0 C73.7 30.3 71.9 34.1 73.3 36.5 C74.7 39.0 78.9 39.3 81.4 41.6 C83.9 43.8 88.1 47.2 88.1 50.0 Z",
  "M87.9 50.0 C87.9 53.1 86.6 56.7 84.8 59.3 C83.0 61.9 79.9 64.1 77.3 65.8 C74.7 67.4 71.5 68.1 69.1 69.1 C66.6 70.1 64.6 70.6 62.6 71.7 C60.5 72.9 59.1 74.4 57.0 76.1 C54.9 77.7 52.7 80.0 50.0 81.5 C47.3 83.0 43.8 84.6 40.7 84.8 C37.5 85.0 33.7 84.4 31.1 82.8 C28.4 81.3 25.9 78.3 24.5 75.5 C23.1 72.6 22.8 68.8 22.7 65.8 C22.6 62.7 23.6 59.6 23.9 57.0 C24.3 54.4 24.9 52.3 24.9 50.0 C24.9 47.7 24.3 45.6 23.9 43.0 C23.6 40.4 22.6 37.3 22.7 34.2 C22.8 31.2 23.1 27.4 24.5 24.5 C25.9 21.7 28.4 18.7 31.0 17.2 C33.7 15.6 37.5 15.0 40.7 15.2 C43.8 15.4 47.3 17.0 50.0 18.5 C52.7 20.0 54.9 22.3 57.0 23.9 C59.1 25.6 60.5 27.1 62.6 28.3 C64.6 29.4 66.6 29.9 69.1 30.9 C71.5 31.9 74.7 32.6 77.3 34.2 C79.9 35.9 83.0 38.1 84.8 40.7 C86.6 43.3 87.9 46.9 87.9 50.0 Z"
];
const MORPH_VALUES = [...MORPH_SHAPES, MORPH_SHAPES[0]].join(";");

function pinToneClass(status: CanvasComment["status"], selected: boolean): string {
  if (selected) {
    return "border-[var(--cs-shell)] bg-[var(--cs-primary)] text-[var(--cs-on-primary)]";
  }
  if (status === "in_progress" || status === "queued") {
    return "border-[var(--cs-primary)] bg-[var(--cs-secondary-container)] text-[var(--cs-on-secondary)]";
  }
  if (status === "error") {
    return "border-[var(--cs-coral)] bg-[var(--cs-shell)] text-[var(--cs-coral)]";
  }
  return "border-[var(--cs-primary)]/75 bg-[var(--cs-shell)] text-[var(--cs-ink)] hover:border-[var(--cs-primary)]";
}

export const ArtboardNode = memo(function ArtboardNode({
  data,
  selected
}: NodeProps<ArtboardFlowNode>) {
  const { prototype } = data;
  const { getZoom } = useReactFlow();
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [reviewing, setReviewing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const pinDragRef = useRef<{
    id: string;
    startClientX: number;
    startClientY: number;
    startX: number;
    startY: number;
    moved: boolean;
    lastX: number;
    lastY: number;
  } | null>(null);
  const suppressPinClickIdRef = useRef<string | null>(null);

  const {
    mode,
    draggingNode,
    showPins,
    activeConversationId,
    allComments,
    reloadToken,
    contentHeight,
    livePositions,
    selectedCommentId,
    isAnyGenerating,
    setMode,
    setSelectedCommentId,
    setContextMenu,
    setPlayingPrototypeId,
    upsertPrototype,
    removePrototype,
    upsertComment,
    showToast
  } = useCanvasStore(
    useShallow((s) => ({
      mode: s.mode,
      draggingNode: s.draggingNode,
      showPins: s.showPins,
      activeConversationId: s.activeConversationId,
      allComments: s.comments,
      reloadToken: s.reloadTokens[prototype.id] ?? 0,
      contentHeight: s.contentHeights[prototype.id],
      livePositions: s.livePinPositions[prototype.id],
      selectedCommentId: s.selectedCommentId,
      isAnyGenerating: s.prototypes.some((p) => p.generationStatus === "generating"),
      setMode: s.setMode,
      setSelectedCommentId: s.setSelectedCommentId,
      setContextMenu: s.setContextMenu,
      setPlayingPrototypeId: s.setPlayingPrototypeId,
      upsertPrototype: s.upsertPrototype,
      removePrototype: s.removePrototype,
      upsertComment: s.upsertComment,
      showToast: s.showToast
    }))
  );

  const comments = useMemo(
    () => allComments.filter((c) => c.prototypeId === prototype.id),
    [allComments, prototype.id]
  );

  const [displayedToken, setDisplayedToken] = useState(reloadToken);
  const [loadedToken, setLoadedToken] = useState(reloadToken);
  const holdLoaderForReloadRef = useRef(false);
  const lastLoaderKindRef = useRef<"create" | "edit">("create");
  const loadSettleTimerRef = useRef<number | null>(null);
  const loadSafetyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    const bridgeMode = mode === "move" ? "interact" : mode;
    win.postMessage({ type: "rq:set-mode", mode: bridgeMode, prototypeId: prototype.id }, "*");
    const selectors = comments
      .filter((c) => c.anchorType === "dom" && c.dom?.selector)
      .map((c) => ({ commentId: c.id, selector: c.dom!.selector }));
    win.postMessage({ type: "rq:track-selectors", selectors }, "*");
  }, [mode, comments, prototype.id, displayedToken]);

  const patchPrototype = async (patch: Partial<PrototypeMeta>) => {
    const res = await apiFetch(`api/prototypes/${prototype.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch)
    });
    if (res.ok) {
      upsertPrototype((await res.json()) as PrototypeMeta);
    }
  };

  const openMenuAt = (screenX: number, screenY: number) => {
    if (isAnyGenerating) return;
    setContextMenu({ kind: "node", prototypeId: prototype.id, screenX, screenY });
  };

  const runVisualReview = async () => {
    if (reviewing || isAnyGenerating) return;
    const convId = prototype.linkedConversationId ?? activeConversationId;
    if (!convId) {
      showToast("Vincula primero este frame a una conversación para revisarlo.", "warn");
      return;
    }
    setReviewing(true);
    try {
      const res = await apiFetch(`api/prototypes/${encodeURIComponent(prototype.id)}/visual-review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId: convId, mode: "fix" })
      });
      const payload = await res.json().catch(() => ({}));
      if (res.ok && payload?.dispatched) {
        const domCount = Number(payload.findingsCount ?? 0);
        const shots = Number(payload.screenshotsCount ?? 1);
        const sec = ((Number(payload.durationMs ?? 0) || 0) / 1000).toFixed(1);
        showToast(
          `Revisión enviada (${domCount} alerta${domCount === 1 ? "" : "s"} DOM · ${shots} captura${shots === 1 ? "" : "s"} · ${sec}s)`,
          "success"
        );
      } else if (payload?.cancelled) {
        showToast("Revisión cancelada", "info");
      } else {
        showToast(payload?.reason || "No se pudo iniciar la revisión visual.", "warn");
      }
    } catch {
      showToast("Error de red al revisar el frame.", "error");
    } finally {
      setReviewing(false);
    }
  };

  const cancelGenerationOrReview = async () => {
    if (cancelling) return;
    setCancelling(true);
    try {
      const res = await apiFetch(`api/prototypes/${encodeURIComponent(prototype.id)}/cancel`, {
        method: "POST"
      });
      const payload = await res.json().catch(() => ({}));
      if (res.ok && payload?.ok) {
        if (payload.action === "deleted") {
          removePrototype(prototype.id);
          if (payload.abortedBeforeDispatch) {
            showToast(`Creación cancelada antes de enviar (0 tokens)`, "info");
          } else {
            showToast(
              `Frame cancelado en el canvas · pulsa Stop en el chat si el agente sigue respondiendo`,
              "warn"
            );
          }
        } else {
          if (payload.prototype) upsertPrototype(payload.prototype as PrototypeMeta);
          if (payload.abortedBeforeDispatch || reviewing) {
            showToast(`Proceso detenido antes de enviar (0 tokens)`, "info");
          } else {
            showToast(
              `Detenido en el canvas · pulsa Stop en el chat si el agente sigue respondiendo`,
              "warn"
            );
          }
        }
      } else {
        showToast(payload?.error || "No se pudo detener el proceso.", "warn");
      }
    } catch {
      showToast("Error de red al detener.", "error");
    } finally {
      setCancelling(false);
      setReviewing(false);
    }
  };

  const isGenerating = prototype.generationStatus === "generating";
  const genLabel = prototype.generationLabel || "";
  const isReviewing = reviewing || (isGenerating && genLabel === "Revisando…");
  const isFidelityCheck = isGenerating && genLabel.startsWith("Verificando fidelidad");
  const isScanningOp = isReviewing || isFidelityCheck;
  const isStatic = prototype.interactive === false;

  const activeOperation = useMemo<null | {
    kind: "scan" | "edit" | "create";
    badge: string;
    detail: string;
  }>(() => {
    if (reviewing) {
      return {
        kind: "scan",
        badge: "Revisando…",
        detail:
          prototype.viewport === "mobile"
            ? "Escaneando Mobile y Tablet…"
            : "Escaneando 6 viewports (Mobile → 4K)…"
      };
    }
    if (isGenerating) {
      if (genLabel === "Revisando…") {
        return {
          kind: "scan",
          badge: "Revisando…",
          detail: "IA revisando y corrigiendo diseño…"
        };
      }
      if (genLabel.startsWith("Verificando fidelidad")) {
        return {
          kind: "scan",
          badge: "Fidelidad…",
          detail: "IA verificando fidelidad visual…"
        };
      }
      if (genLabel === "Enviando…") {
        return {
          kind: "create",
          badge: "Enviando…",
          detail: "Enviando solicitud a la IA…"
        };
      }
      if (genLabel === "Editando…") {
        return {
          kind: "edit",
          badge: "Editando…",
          detail: "IA editando este frame…"
        };
      }
      if (genLabel.startsWith("Impeccable") || genLabel.startsWith("Auditando")) {
        return {
          kind: "edit",
          badge: genLabel,
          detail: `IA ejecutando ${genLabel}`
        };
      }
      return {
        kind: "create",
        badge: genLabel || "Generando…",
        detail: "IA generando diseño del frame…"
      };
    }
    return null;
  }, [reviewing, isGenerating, genLabel, prototype.viewport]);

  if (isGenerating && !isScanningOp) {
    holdLoaderForReloadRef.current = true;
    lastLoaderKindRef.current = activeOperation?.kind === "create" ? "create" : "edit";
  }

  const hasPendingIframeLoad = reloadToken !== loadedToken;
  const isHoldingLoaderForPaint =
    !isGenerating && holdLoaderForReloadRef.current && hasPendingIframeLoad;
  const showMorphLoader = (isGenerating && !isScanningOp) || isHoldingLoaderForPaint;
  const morphKind: "create" | "edit" = isGenerating
    ? activeOperation?.kind === "create"
      ? "create"
      : "edit"
    : lastLoaderKindRef.current;

  const effectiveHeight =
    isStatic && !isGenerating && !isHoldingLoaderForPaint && contentHeight
      ? Math.max(320, contentHeight)
      : prototype.height;

  // Hold iframe navigation until generation completes so intermediate edits never flicker
  useEffect(() => {
    if (isGenerating) return;
    if (displayedToken !== reloadToken) {
      setDisplayedToken(reloadToken);
    } else if (loadedToken === reloadToken) {
      holdLoaderForReloadRef.current = false;
    }
  }, [isGenerating, reloadToken, displayedToken, loadedToken]);

  // Safety fallback in case iframe onLoad never fires (e.g. blocked external resource)
  useEffect(() => {
    if (displayedToken === loadedToken) return;
    if (loadSafetyTimerRef.current !== null) {
      window.clearTimeout(loadSafetyTimerRef.current);
    }
    loadSafetyTimerRef.current = window.setTimeout(() => {
      loadSafetyTimerRef.current = null;
      holdLoaderForReloadRef.current = false;
      setLoadedToken(displayedToken);
    }, 1800);
    return () => {
      if (loadSafetyTimerRef.current !== null) {
        window.clearTimeout(loadSafetyTimerRef.current);
        loadSafetyTimerRef.current = null;
      }
    };
  }, [displayedToken, loadedToken]);

  useEffect(() => {
    return () => {
      if (loadSettleTimerRef.current !== null) window.clearTimeout(loadSettleTimerRef.current);
      if (loadSafetyTimerRef.current !== null) window.clearTimeout(loadSafetyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    win.postMessage(
      {
        type: "rq:set-full-height",
        enabled: isStatic && !isGenerating,
        baseViewportHeight: prototype.height
      },
      "*"
    );
  }, [isStatic, isGenerating, prototype.height, displayedToken]);

  const handleIframeLoad = () => {
    const win = iframeRef.current?.contentWindow;
    if (win) {
      const bridgeMode = mode === "move" ? "interact" : mode;
      win.postMessage({ type: "rq:set-mode", mode: bridgeMode, prototypeId: prototype.id }, "*");
      const selectors = comments
        .filter((c) => c.anchorType === "dom" && c.dom?.selector)
        .map((c) => ({ commentId: c.id, selector: c.dom!.selector }));
      win.postMessage({ type: "rq:track-selectors", selectors }, "*");
      win.postMessage(
        {
          type: "rq:set-full-height",
          enabled: isStatic && !isGenerating,
          baseViewportHeight: prototype.height
        },
        "*"
      );
    }
    if (displayedToken === loadedToken) return;
    if (loadSettleTimerRef.current !== null) {
      window.clearTimeout(loadSettleTimerRef.current);
    }
    // Brief paint settle so Tailwind v4 browser JIT & Lucide finish styling behind the loader
    loadSettleTimerRef.current = window.setTimeout(() => {
      loadSettleTimerRef.current = null;
      holdLoaderForReloadRef.current = false;
      setLoadedToken(displayedToken);
    }, 150);
  };
  const isMoveMode = mode === "move";
  const blockIframePointer = (mode !== "pick" && mode !== "free-pin") || draggingNode;
  const shellFill = selected || Boolean(activeOperation) ? "var(--cs-surface-high)" : "var(--cs-surface)";

  return (
    <div
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        openMenuAt(e.clientX, e.clientY);
      }}
      className="relative flex flex-col"
      style={{
        width: prototype.width + 16,
        height: effectiveHeight + 46
      }}
    >
      <NodeResizer
        isVisible={selected}
        minWidth={336}
        minHeight={390}
        color="var(--cs-primary)"
        lineStyle={{ borderColor: "var(--cs-outline-strong)" }}
        handleStyle={{
          width: 9,
          height: 9,
          borderRadius: 4,
          backgroundColor: "var(--cs-primary)",
          borderColor: "var(--cs-shell)"
        }}
        onResizeStart={() => useCanvasStore.getState().setDraggingNode(true)}
        onResizeEnd={(_evt, params) => {
          useCanvasStore.getState().setDraggingNode(false);
          void patchPrototype({
            viewport: "custom",
            width: Math.max(320, Math.round(params.width - 16)),
            height: isStatic ? prototype.height : Math.max(320, Math.round(params.height - 46))
          });
        }}
      />

      <div className="relative z-20 flex h-[30px] shrink-0 cursor-grab items-end justify-between gap-4 px-[44px] active:cursor-grabbing">
        <div
          style={{ backgroundColor: shellFill }}
          className="os-squircle relative -mb-[1px] flex h-[30px] min-w-0 max-w-[65%] items-center gap-2 rounded-t-[14px] px-3.5 transition-colors"
        >
          <ConcaveCorner
            position="bottom-left"
            size={12}
            fill={shellFill}
            className="absolute -bottom-[1px] -left-[12px]"
          />
          <ConcaveCorner
            position="bottom-right"
            size={12}
            fill={shellFill}
            className="absolute -bottom-[1px] -right-[12px]"
          />

          {activeOperation ? (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--cs-primary)]" />
          ) : (
            <AppWindow className="h-3.5 w-3.5 shrink-0 text-[var(--cs-primary)]" />
          )}
          <span className="truncate text-[11.5px] font-medium tracking-[-0.01em] text-[var(--cs-ink)]">
            {prototype.title}
          </span>
          {activeOperation ? (
            <span className="inline-flex h-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--cs-primary)] px-2.5 pt-[1.5px] text-[9.5px] font-semibold leading-none text-[var(--cs-on-primary)]">
              {activeOperation.badge}
            </span>
          ) : null}
        </div>

        <div
          style={{ backgroundColor: shellFill }}
          className="nodrag os-squircle relative -mb-[1px] flex h-[30px] shrink-0 items-center gap-1 rounded-t-[14px] px-2 transition-colors"
        >
          <ConcaveCorner
            position="bottom-left"
            size={12}
            fill={shellFill}
            className="absolute -bottom-[1px] -left-[12px]"
          />
          <ConcaveCorner
            position="bottom-right"
            size={12}
            fill={shellFill}
            className="absolute -bottom-[1px] -right-[12px]"
          />

          {isStatic ? (
            <Tooltip
              label="Frame estático"
              description="Diseño completo visible en el lienzo (solo visualización y comentarios)"
              placement="top"
            >
              <span className="flex h-5 items-center gap-1 rounded-full bg-[var(--cs-surface-highest)] px-2.5 text-[10.5px] font-medium text-[var(--cs-ink-2)]">
                <Layers className="h-2.5 w-2.5 text-[var(--cs-primary)]" />
                <span>Estático</span>
              </span>
            </Tooltip>
          ) : (
            <Tooltip
              label="Probar prototipo"
              description="Interactúa con este frame a pantalla completa"
              placement="top"
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setPlayingPrototypeId(prototype.id);
                }}
                className="flex h-5 items-center gap-1 rounded-full bg-[var(--cs-primary)] px-2.5 text-[10.5px] font-medium text-[var(--cs-on-primary)] transition hover:brightness-105"
              >
                <Play className="h-2.5 w-2.5 fill-current" />
                <span>Play</span>
              </button>
            </Tooltip>
          )}

          {activeOperation ? (
            <Tooltip
              label={isScanningOp ? "Detener revisión" : "Detener operación"}
              description={
                isScanningOp
                  ? "Detiene la revisión visual y desbloquea este frame"
                  : "Detiene y cancela la operación actual de la IA sobre este frame"
              }
              placement="top"
            >
              <button
                type="button"
                disabled={cancelling}
                onClick={(e) => {
                  e.stopPropagation();
                  void cancelGenerationOrReview();
                }}
                className="flex h-5 items-center gap-1 rounded-full bg-[var(--cs-coral)]/20 px-2.5 text-[10.5px] font-semibold text-[var(--cs-coral)] transition hover:bg-[var(--cs-coral)] hover:text-white disabled:opacity-50"
              >
                <Square className="h-2.5 w-2.5 fill-current" />
                <span>{cancelling ? "Deteniendo…" : "Detener"}</span>
              </button>
            </Tooltip>
          ) : (
            <Tooltip
              label="Revisión visual multi-dispositivo"
              description="Audita DOM en 6 viewports (0 tokens) + capturas inteligentes (Mobile → 4K) para corregir con máxima precisión"
              placement="top"
            >
              <button
                type="button"
                disabled={isAnyGenerating}
                onClick={(e) => {
                  e.stopPropagation();
                  void runVisualReview();
                }}
                className="flex h-5 items-center gap-1 rounded-full bg-[var(--cs-surface-highest)] px-2 text-[10.5px] font-medium text-[var(--cs-ink)] transition hover:bg-[var(--cs-secondary-container)] hover:text-[var(--cs-on-secondary)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ScanEye className="h-2.5 w-2.5 text-[var(--cs-primary)]" />
                <span>Revisar</span>
              </button>
            </Tooltip>
          )}

          <Tooltip
            label={isAnyGenerating ? "Menú bloqueado durante la generación" : "Acciones del frame"}
            placement="top"
          >
            <button
              type="button"
              disabled={isAnyGenerating}
              onClick={(e) => {
                e.stopPropagation();
                if (isAnyGenerating) return;
                const rect = e.currentTarget.getBoundingClientRect();
                openMenuAt(rect.right - 220, rect.bottom + 8);
              }}
              className="flex h-5 w-5 items-center justify-center rounded-full text-[var(--cs-ink-2)] transition-colors hover:bg-[var(--cs-shell)]/60 hover:text-[var(--cs-ink)] disabled:cursor-not-allowed disabled:opacity-35"
            >
              <MoreHorizontal className="h-3.5 w-3.5" />
            </button>
          </Tooltip>
        </div>
      </div>

      <div
        style={{ backgroundColor: shellFill }}
        className="os-squircle relative z-10 flex flex-1 overflow-hidden rounded-[40px] p-[8px] transition-colors"
      >
        <div
          className={`os-squircle relative z-10 flex-1 overflow-hidden rounded-[32px] border bg-[var(--cs-canvas)] transition-colors ${
            activeOperation
              ? "border-[var(--cs-primary)] ring-2 ring-[var(--cs-primary)]/35"
              : selected
                ? "border-[var(--cs-primary)]/50"
                : "border-[var(--cs-outline)]"
          } ${mode !== "pick" && mode !== "free-pin" ? "cursor-grab active:cursor-grabbing" : "nodrag nowheel nopan"}`}
          onDoubleClick={() => {
            if (!isStatic && isMoveMode) {
              setPlayingPrototypeId(prototype.id);
            }
          }}
        >
          <iframe
            ref={iframeRef}
            data-prototype-id={prototype.id}
            key={prototype.id}
            src={apiUrl(`preview/${prototype.id}/?rq_static=1&v=${displayedToken}`)}
            onLoad={handleIframeLoad}
            title={prototype.title}
            scrolling="no"
            className={`h-full w-full border-0 bg-[var(--cs-canvas)] ${
              blockIframePointer ? "pointer-events-none select-none" : ""
            }`}
            sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups"
          />

          {isScanningOp && (
            <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden bg-[var(--cs-canvas)]/20">
              <motion.div
                initial={{ top: "0%" }}
                animate={{ top: ["0%", "96%", "0%"] }}
                transition={{ duration: 2.8, repeat: Infinity, ease: "easeInOut" }}
                className="absolute left-0 right-0 h-[2px] bg-[var(--cs-primary)] shadow-[0_0_18px_4px_var(--cs-primary)]"
              />
            </div>
          )}

          <AnimatePresence>
            {showMorphLoader && (
              <motion.div
                key="morph-loader"
                initial={{ opacity: morphKind === "create" ? 1 : 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2, ease: "easeOut" }}
                className={`pointer-events-none absolute inset-0 z-20 flex items-center justify-center ${
                  morphKind === "create"
                    ? "bg-[var(--cs-canvas)]"
                    : "bg-[var(--cs-canvas)]/50 backdrop-blur-[2.5px]"
                }`}
              >
                <motion.svg
                  animate={{ rotate: 360 }}
                  transition={{ duration: 4.5, repeat: Infinity, ease: "linear" }}
                  viewBox="0 0 100 100"
                  className={
                    morphKind === "create" && prototype.viewport !== "mobile"
                      ? "h-28 w-28 overflow-visible"
                      : "h-24 w-24 overflow-visible"
                  }
                  aria-hidden="true"
                >
                  <path fill="var(--cs-primary)" d={MORPH_SHAPES[0]}>
                    <animate
                      attributeName="d"
                      dur="4.5s"
                      repeatCount="indefinite"
                      calcMode="spline"
                      keyTimes="0;0.2;0.4;0.6;0.8;1"
                      keySplines="0.45 0 0.2 1;0.45 0 0.2 1;0.45 0 0.2 1;0.45 0 0.2 1;0.45 0 0.2 1"
                      values={MORPH_VALUES}
                    />
                  </path>
                </motion.svg>
              </motion.div>
            )}
          </AnimatePresence>

          <AnimatePresence>
            {activeOperation && (
              <motion.div
                initial={{ opacity: 0, y: -8, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.96 }}
                transition={M3_SPRING_FAST}
                className="pointer-events-none absolute left-1/2 top-4 z-30 flex max-w-[calc(100%-32px)] -translate-x-1/2 items-center gap-2 rounded-full border border-[var(--cs-primary)]/45 bg-[var(--cs-shell)]/92 px-3.5 py-1.5 text-[11px] font-medium text-[var(--cs-ink)] shadow-lg backdrop-blur-md"
              >
                {activeOperation.kind === "scan" ? (
                  <ScanEye className="h-3.5 w-3.5 shrink-0 animate-pulse text-[var(--cs-primary)]" />
                ) : (
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--cs-primary)]" />
                )}
                <span className="truncate">{activeOperation.detail}</span>
              </motion.div>
            )}
          </AnimatePresence>

          <AnimatePresence>
            {showPins && (
              <div className="pointer-events-none absolute inset-0 overflow-hidden">
                {comments.map((comment, index) => {
                  const live =
                    comment.anchorType === "dom" ? livePositions?.[comment.id] : undefined;
                  if (live && !live.visible) return null;
                  const left = live ? live.x : comment.x;
                  const top = live ? live.y : comment.y;
                  const isSelected = selectedCommentId === comment.id;

                  const handlePinPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
                    if (e.button !== 0) return;
                    e.stopPropagation();
                    pinDragRef.current = {
                      id: comment.id,
                      startClientX: e.clientX,
                      startClientY: e.clientY,
                      startX: left,
                      startY: top,
                      moved: false,
                      lastX: left,
                      lastY: top
                    };
                    e.currentTarget.setPointerCapture(e.pointerId);
                  };

                  const handlePinPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
                    const drag = pinDragRef.current;
                    if (!drag || drag.id !== comment.id) return;
                    e.stopPropagation();
                    const dist = Math.hypot(
                      e.clientX - drag.startClientX,
                      e.clientY - drag.startClientY
                    );
                    if (!drag.moved && dist < 4) return;
                    drag.moved = true;
                    const zoom = getZoom() || 1;
                    const nextX = Math.max(
                      12,
                      Math.min(prototype.width - 12, Math.round(drag.startX + (e.clientX - drag.startClientX) / zoom))
                    );
                    const nextY = Math.max(
                      12,
                      Math.min(effectiveHeight - 12, Math.round(drag.startY + (e.clientY - drag.startClientY) / zoom))
                    );
                    if (nextX === drag.lastX && nextY === drag.lastY) return;
                    drag.lastX = nextX;
                    drag.lastY = nextY;
                    upsertComment({
                      ...comment,
                      x: nextX,
                      y: nextY,
                      anchorType: "artboard",
                      dom: undefined
                    });
                  };

                  const handlePinPointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
                    const drag = pinDragRef.current;
                    if (!drag || drag.id !== comment.id) return;
                    e.stopPropagation();
                    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    }
                    pinDragRef.current = null;
                    if (drag.moved) {
                      suppressPinClickIdRef.current = comment.id;
                      void apiFetch(`api/comments/${comment.id}`, {
                        method: "PATCH",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                          x: drag.lastX,
                          y: drag.lastY,
                          anchorType: "artboard",
                          clearDom: true
                        })
                      });
                    }
                  };

                  const isWorking = comment.status === "in_progress";
                  const isQueued = comment.status === "queued";
                  const isActiveComment = isWorking || isQueued;

                  return (
                    <motion.button
                      key={comment.id}
                      data-comment-pin-id={comment.id}
                      initial={{ scale: 0.4, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={{ scale: 0.4, opacity: 0 }}
                      whileHover={{ scale: 1.12 }}
                      whileTap={{ scale: 0.92 }}
                      transition={M3_SPRING_FAST}
                      type="button"
                      aria-label={
                        isWorking
                          ? `IA aplicando comentario #${index + 1}`
                          : isQueued
                            ? `Comentario #${index + 1} en cola`
                            : `Comentario #${index + 1}`
                      }
                      title={
                        isWorking
                          ? `IA trabajando en comentario #${index + 1}`
                          : isQueued
                            ? `Comentario #${index + 1} en cola`
                            : undefined
                      }
                      onPointerDown={handlePinPointerDown}
                      onPointerMove={handlePinPointerMove}
                      onPointerUp={handlePinPointerUp}
                      onPointerCancel={handlePinPointerUp}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (suppressPinClickIdRef.current === comment.id) {
                          suppressPinClickIdRef.current = null;
                          return;
                        }
                        setSelectedCommentId(isSelected ? null : comment.id);
                      }}
                      style={{
                        left: `${left}px`,
                        top: `${top}px`,
                        x: "-50%",
                        y: "-50%"
                      }}
                      className={
                        isActiveComment
                          ? "nodrag nopan pointer-events-auto absolute flex h-9 w-9 cursor-grab items-center justify-center rounded-full border-0 bg-transparent p-0 font-mono text-[11px] font-semibold active:cursor-grabbing"
                          : `nodrag nopan os-squircle pointer-events-auto absolute flex h-8 min-w-8 cursor-grab items-center justify-center rounded-[15px] border-[2.5px] px-2 font-mono text-[11px] font-semibold transition-colors active:cursor-grabbing ${pinToneClass(
                              comment.status,
                              isSelected
                            )}`
                      }
                    >
                      {isActiveComment ? (
                        <>
                          {isWorking && (
                            <span
                              className="pointer-events-none absolute -inset-1 rounded-full bg-[var(--cs-primary)]/18 animate-pulse"
                              aria-hidden="true"
                            />
                          )}
                          <svg
                            viewBox="0 0 36 36"
                            className="pointer-events-none absolute inset-0 h-full w-full"
                            aria-hidden="true"
                          >
                            <circle
                              cx="18"
                              cy="18"
                              r="16"
                              fill="none"
                              stroke="var(--cs-primary)"
                              strokeOpacity="0.22"
                              strokeWidth="2.75"
                            />
                          </svg>
                          {isWorking ? (
                            <motion.svg
                              viewBox="0 0 36 36"
                              animate={{ rotate: 360 }}
                              transition={{ duration: 0.95, repeat: Infinity, ease: "linear" }}
                              className="pointer-events-none absolute inset-0 h-full w-full"
                              aria-hidden="true"
                            >
                              <circle
                                cx="18"
                                cy="18"
                                r="16"
                                fill="none"
                                stroke="var(--cs-primary)"
                                strokeWidth="2.75"
                                strokeLinecap="round"
                                strokeDasharray="34 67"
                              />
                            </motion.svg>
                          ) : (
                            <svg
                              viewBox="0 0 36 36"
                              className="pointer-events-none absolute inset-0 h-full w-full animate-pulse"
                              aria-hidden="true"
                            >
                              <circle
                                cx="18"
                                cy="18"
                                r="16"
                                fill="none"
                                stroke="var(--cs-primary)"
                                strokeOpacity="0.72"
                                strokeWidth="2.25"
                                strokeLinecap="round"
                                strokeDasharray="5 5"
                              />
                            </svg>
                          )}
                          <span
                            className={`relative z-10 flex h-[26px] w-[26px] items-center justify-center rounded-full transition-colors ${
                              isSelected
                                ? "bg-[var(--cs-primary)] text-[var(--cs-on-primary)]"
                                : "bg-[var(--cs-shell)] text-[var(--cs-ink)]"
                            }`}
                          >
                            {index + 1}
                          </span>
                        </>
                      ) : (
                        <span>{index + 1}</span>
                      )}
                    </motion.button>
                  );
                })}
              </div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
});
