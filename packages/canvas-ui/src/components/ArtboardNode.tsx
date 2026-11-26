import { memo, useEffect, useMemo, useRef } from "react";
import { AnimatePresence, motion } from "motion/react";
import { NodeResizer, type Node, type NodeProps } from "@xyflow/react";
import { AppWindow, Link2, Link2Off, Loader2, MoreHorizontal, Play } from "lucide-react";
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
  const iframeRef = useRef<HTMLIFrameElement>(null);

  const {
    mode,
    draggingNode,
    showPins,
    allComments,
    reloadToken,
    livePositions,
    selectedCommentId,
    activeConversationId,
    isAnyGenerating,
    setMode,
    setSelectedCommentId,
    setContextMenu,
    setPlayingPrototypeId,
    upsertPrototype,
    showToast
  } = useCanvasStore(
    useShallow((s) => ({
      mode: s.mode,
      draggingNode: s.draggingNode,
      showPins: s.showPins,
      allComments: s.comments,
      reloadToken: s.reloadTokens[prototype.id] ?? 0,
      livePositions: s.livePinPositions[prototype.id],
      selectedCommentId: s.selectedCommentId,
      activeConversationId: s.activeConversationId,
      isAnyGenerating: s.prototypes.some((p) => p.generationStatus === "generating"),
      setMode: s.setMode,
      setSelectedCommentId: s.setSelectedCommentId,
      setContextMenu: s.setContextMenu,
      setPlayingPrototypeId: s.setPlayingPrototypeId,
      upsertPrototype: s.upsertPrototype,
      showToast: s.showToast
    }))
  );

  const comments = useMemo(
    () => allComments.filter((c) => c.prototypeId === prototype.id),
    [allComments, prototype.id]
  );

  useEffect(() => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    const bridgeMode = mode === "move" ? "interact" : mode;
    win.postMessage({ type: "rq:set-mode", mode: bridgeMode, prototypeId: prototype.id }, "*");
    const selectors = comments
      .filter((c) => c.anchorType === "dom" && c.dom?.selector)
      .map((c) => ({ commentId: c.id, selector: c.dom!.selector }));
    win.postMessage({ type: "rq:track-selectors", selectors }, "*");
  }, [mode, comments, prototype.id, reloadToken]);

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

  const handleToggleLink = () => {
    if (prototype.linkedConversationId) {
      void patchPrototype({ linkedConversationId: null });
      showToast(`"${prototype.title}" desvinculado`, "info");
    } else if (activeConversationId) {
      void patchPrototype({ linkedConversationId: activeConversationId });
      showToast(`"${prototype.title}" vinculado al chat activo`, "success");
    } else {
      useCanvasStore.getState().setDialog({
        kind: "prompt",
        title: "Vincular conversación",
        message: "Pega el conversation_id de Antigravity para vincular este frame:",
        placeholder: "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx",
        confirmLabel: "Vincular",
        onSubmit: (manual) => {
          if (manual.trim()) {
            useCanvasStore.getState().setActiveConversationId(manual.trim());
            void patchPrototype({ linkedConversationId: manual.trim() });
            showToast("Frame vinculado al chat", "success");
          }
        }
      });
    }
  };

  const openMenuAt = (screenX: number, screenY: number) => {
    if (isAnyGenerating) return;
    setContextMenu({ kind: "node", prototypeId: prototype.id, screenX, screenY });
  };

  const isLinked = Boolean(prototype.linkedConversationId);
  const isGenerating = prototype.generationStatus === "generating";
  const workingCount = comments.filter(
    (c) => c.status === "in_progress" || c.status === "queued"
  ).length;
  const isMoveMode = mode === "move";
  const blockIframePointer = isMoveMode || draggingNode;
  const shellFill = selected || isGenerating ? "var(--cs-surface-high)" : "var(--cs-surface)";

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
        height: prototype.height + 46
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
            height: Math.max(320, Math.round(params.height - 46))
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

          {isGenerating || workingCount > 0 ? (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--cs-primary)]" />
          ) : (
            <AppWindow className="h-3.5 w-3.5 shrink-0 text-[var(--cs-primary)]" />
          )}
          <span className="truncate text-[11.5px] font-medium tracking-[-0.01em] text-[var(--cs-ink)]">
            {prototype.title}
          </span>
          {isGenerating ? (
            <span className="inline-flex h-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--cs-primary)] px-2.5 pt-[1.5px] text-[9.5px] font-semibold leading-none text-[var(--cs-on-primary)]">
              {prototype.generationLabel || "Generando…"}
            </span>
          ) : workingCount > 0 ? (
            <span className="inline-flex h-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--cs-primary)] px-2.5 pt-[1.5px] text-[9.5px] font-semibold leading-none text-[var(--cs-on-primary)]">
              Editando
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

          <Tooltip
            label={isLinked ? "Vinculado al chat" : "Sin vínculo"}
            description={
              isLinked
                ? "Clic para desvincular este frame"
                : "Clic para vincular con la conversación activa"
            }
            placement="top"
          >
            <button
              type="button"
              onClick={handleToggleLink}
              className={`flex h-5 items-center gap-1.5 rounded-full px-2 text-[10.5px] font-medium transition-colors ${
                isLinked
                  ? "bg-[var(--cs-secondary-container)] text-[var(--cs-on-secondary)] hover:brightness-110"
                  : "text-[var(--cs-ink-2)] hover:bg-[var(--cs-shell)]/60 hover:text-[var(--cs-ink)]"
              }`}
            >
              {isLinked ? <Link2 className="h-3 w-3" /> : <Link2Off className="h-3 w-3" />}
              <span>{isLinked ? "Chat" : "Libre"}</span>
            </button>
          </Tooltip>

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
            selected ? "border-[var(--cs-primary)]/50" : "border-[var(--cs-outline)]"
          } ${isMoveMode ? "cursor-grab active:cursor-grabbing" : "nodrag nowheel nopan"}`}
          onDoubleClick={() => {
            if (isMoveMode) {
              setMode("interact");
              showToast("Interactuando con el frame (ESC para volver)", "info");
            }
          }}
        >
          <iframe
            ref={iframeRef}
            data-prototype-id={prototype.id}
            key={`${prototype.id}-${reloadToken}`}
            src={apiUrl(`preview/${prototype.id}/?v=${reloadToken}`)}
            title={prototype.title}
            className={`h-full w-full border-0 bg-[var(--cs-canvas)] ${
              blockIframePointer ? "pointer-events-none select-none" : ""
            }`}
            sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups"
          />

          <AnimatePresence>
            {showPins && (
              <div className="pointer-events-none absolute inset-0 overflow-hidden">
                {comments.map((comment, index) => {
                  const live = livePositions?.[comment.id];
                  if (live && !live.visible) return null;
                  const left = live ? live.x : comment.x;
                  const top = live ? live.y : comment.y;
                  const isSelected = selectedCommentId === comment.id;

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
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedCommentId(isSelected ? null : comment.id);
                      }}
                      style={{
                        left: `${left}px`,
                        top: `${top}px`,
                        x: "-50%",
                        y: "-50%"
                      }}
                      className={`nodrag os-squircle pointer-events-auto absolute flex h-8 min-w-8 items-center justify-center rounded-[15px] border-[2.5px] px-2 font-mono text-[11px] font-semibold transition-colors ${pinToneClass(
                        comment.status,
                        isSelected
                      )}`}
                    >
                      <span>{index + 1}</span>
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
