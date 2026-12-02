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
import { CommentPinMorphLoader, MORPH_SHAPES, MORPH_VALUES } from "./CommentPinMorphLoader";
import { Tooltip } from "./Tooltip";

export type ArtboardNodeData = {
  prototype: PrototypeMeta;
};

export type ArtboardFlowNode = Node<ArtboardNodeData, "artboard">;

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
      if (prototype.generationKind === "scan") {
        const isFidelity = genLabel.startsWith("Verificando fidelidad");
        return {
          kind: "scan",
          badge: isFidelity ? "Fidelidad…" : genLabel || "Revisando…",
          detail: isFidelity
            ? "IA verificando fidelidad visual…"
            : "IA escaneando vista y auditando fallos…"
        };
      }
      if (prototype.generationKind === "edit") {
        const badge = genLabel || "Editando…";
        const detail =
          badge === "Editando…"
            ? "IA editando este frame…"
            : badge.startsWith("Impeccable") || badge.startsWith("Auditando")
              ? `IA ejecutando ${badge}`
              : badge;
        return {
          kind: "edit",
          badge,
          detail
        };
      }
      if (prototype.generationKind === "create") {
        if (genLabel === "Enviando…") {
          return {
            kind: "create",
            badge: "Enviando…",
            detail: "Enviando solicitud a la IA…"
          };
        }
        return {
          kind: "create",
          badge: genLabel || "Generando…",
          detail: "IA generando diseño del frame…"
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
  }, [reviewing, isGenerating, genLabel, prototype.generationKind, prototype.viewport]);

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

      <div
        className={`relative z-20 flex h-[30px] shrink-0 cursor-grab items-end justify-between gap-6 active:cursor-grabbing ${
          prototype.width <= 460 ? "px-[34px]" : "px-[44px]"
        }`}
      >
        <div
          style={{ backgroundColor: shellFill }}
          className="os-squircle relative -mb-[1px] flex h-[30px] min-w-0 items-center gap-2 rounded-t-[14px] px-3 transition-colors"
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
          <span
            className={`min-w-0 truncate text-[11.5px] font-medium tracking-[-0.01em] text-[var(--cs-ink)] ${
              activeOperation && prototype.width <= 460 ? "hidden" : ""
            }`}
          >
            {prototype.title}
          </span>
          {activeOperation ? (
            <span className="inline-flex h-[18px] min-w-0 max-w-[160px] items-center rounded-full bg-[var(--cs-primary)] px-2.5 pt-[1.5px] text-[9.5px] font-semibold leading-none text-[var(--cs-on-primary)]">
              <span className="truncate">{activeOperation.badge}</span>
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
                          ? "nodrag nopan pointer-events-auto absolute flex h-11 w-11 cursor-grab items-center justify-center rounded-full border-0 bg-transparent p-0 font-mono text-[11px] font-semibold active:cursor-grabbing"
                          : `nodrag nopan os-squircle pointer-events-auto absolute flex h-8 min-w-8 cursor-grab items-center justify-center rounded-[15px] border-[2.5px] px-2 font-mono text-[11px] font-semibold transition-colors active:cursor-grabbing ${pinToneClass(
                              comment.status,
                              isSelected
                            )}`
                      }
                    >
                      {isActiveComment ? (
                        <CommentPinMorphLoader
                          label={index + 1}
                          isWorking={isWorking}
                          selected={isSelected}
                        />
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
