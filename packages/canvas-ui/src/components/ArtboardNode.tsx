import { memo, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { NodeResizer, type Node, type NodeProps } from "@xyflow/react";
import { AlertTriangle, AppWindow, Eye, Link2, Link2Off, Loader2, MoreHorizontal, Play, ShieldCheck } from "lucide-react";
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
    reviewState,
    isAnyGenerating,
    setMode,
    setSelectedCommentId,
    setDrawerOpen,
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
      reviewState: s.reviewingPrototypes[prototype.id] ?? null,
      isAnyGenerating: s.prototypes.some((p) => p.generationStatus === "generating"),
      setMode: s.setMode,
      setSelectedCommentId: s.setSelectedCommentId,
      setDrawerOpen: s.setDrawerOpen,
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
      const updated = (await res.json()) as PrototypeMeta;
      upsertPrototype(updated);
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
        message: "Pega el conversation_id de Antigravity para vincular este artefacto:",
        placeholder: "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx",
        confirmLabel: "Vincular",
        onSubmit: (manual) => {
          if (manual.trim()) {
            useCanvasStore.getState().setActiveConversationId(manual.trim());
            void patchPrototype({ linkedConversationId: manual.trim() });
            showToast("Artefacto vinculado al chat", "success");
          }
        }
      });
    }
  };

  const openMenuAt = (screenX: number, screenY: number) => {
    if (isAnyGenerating) return;
    setContextMenu({ kind: "node", prototypeId: prototype.id, screenX, screenY });
  };

  const [reviewingVisual, setReviewingVisual] = useState(false);

  const handleVisualReview = async () => {
    if (reviewingVisual) return;
    if (!prototype.linkedConversationId && !activeConversationId) {
      showToast("Vincula este frame al chat primero para revisarlo visualmente.", "warn");
      return;
    }
    setReviewingVisual(true);
    try {
      const res = await apiFetch(`api/prototypes/${prototype.id}/visual-review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversationId: prototype.linkedConversationId ?? activeConversationId
        })
      });
      if (res.ok) {
        showToast(`Antigravity está viendo "${prototype.title}"…`, "success");
      } else {
        const data = await res.json().catch(() => ({}));
        showToast(data.reason || "No se pudo iniciar la revisión visual.", "warn");
      }
    } finally {
      setReviewingVisual(false);
    }
  };

  const isLinked = Boolean(prototype.linkedConversationId);
  const isGenerating = prototype.generationStatus === "generating";
  const workingCount = comments.filter(
    (c) => c.status === "in_progress" || c.status === "queued"
  ).length;
  const isReviewing = reviewingVisual || Boolean(reviewState);
  const isMoveMode = mode === "move";
  const blockIframePointer = isMoveMode || draggingNode;
  const shellFill =
    selected || isReviewing || isGenerating ? "var(--cs-surface-high)" : "var(--cs-surface)";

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

      {/* Sculpted Caelestia Tabs Welded Flush to the Top Edge of the Frame */}
      <div className="relative z-20 flex h-[30px] shrink-0 cursor-grab items-end justify-between gap-4 px-[44px] active:cursor-grabbing">
        {/* Left Welded Title Tab (S=12 + R=14 = 26 <= H=30) */}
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

          {isGenerating ? (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--cs-primary)]" />
          ) : isReviewing ? (
            <Eye className="h-3.5 w-3.5 shrink-0 animate-pulse text-[var(--cs-primary)]" />
          ) : workingCount > 0 ? (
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
          ) : isReviewing ? (
            <span className="inline-flex h-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--cs-primary)] px-2.5 pt-[1.5px] text-[9.5px] font-semibold leading-none text-[var(--cs-on-primary)]">
              {reviewState?.label ?? "Revisando…"}
            </span>
          ) : workingCount > 0 ? (
            <span className="inline-flex h-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--cs-primary)] px-2.5 pt-[1.5px] text-[9.5px] font-semibold leading-none text-[var(--cs-on-primary)]">
              Editando
            </span>
          ) : prototype.designSkill || prototype.designSystem || prototype.lastAudit ? (
            <div className="flex shrink-0 items-center gap-1">
              {prototype.designSkill ? (
                <span className="inline-flex h-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--cs-surface)] px-2 pt-[1.5px] text-[9.5px] font-medium leading-none text-[var(--cs-ink-2)]">
                  {prototype.designSkill.name}
                </span>
              ) : null}
              {prototype.designSystem && (
                <span className="inline-flex h-[18px] shrink-0 items-center gap-1 rounded-full bg-[var(--cs-surface)] px-2 pt-[1px] text-[9.5px] font-medium leading-none text-[var(--cs-ink-2)]">
                  <span
                    className="h-2 w-2 rounded-full border border-white/15"
                    style={{
                      backgroundColor: prototype.designSystem.accentPreview || "var(--cs-primary)"
                    }}
                  />
                  <span>{prototype.designSystem.name}</span>
                </span>
              )}
              {prototype.lastAudit?.mustFix ? (
                <Tooltip
                  label="Defectos detectados (Multi-Resolución / Impeccable)"
                  description={(() => {
                    const a = prototype.lastAudit!;
                    const r = a.responsive;
                    const vpSummary = r
                      ? ` · 720p ${r.compactOk ? "✓" : `${r.compactIssues} fix`} · Mobile ${r.mobileOk ? "✓" : `${r.mobileIssues} fix`} · 2K/4K ${r.wideOk ? "✓" : `${r.wideIssues} fix`}`
                      : "";
                    return `P0: ${a.p0Count} · DOM: ${a.domIssueCount}${vpSummary} · Score ${a.score}/100. Clic para corregir ahora.`;
                  })()}
                  placement="top"
                >
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleVisualReview();
                    }}
                    className="nodrag inline-flex h-[18px] shrink-0 items-center justify-center gap-1 rounded-full bg-[var(--cs-surface)] px-2 text-[9.5px] font-medium leading-none tabular-nums text-[var(--cs-ink)] transition hover:bg-[var(--cs-surface-high)]"
                  >
                    <AlertTriangle className="h-2.5 w-2.5 shrink-0 text-[var(--cs-coral)]" />
                    <span className="[text-box:trim-both_cap_alphabetic] leading-none">
                      {prototype.lastAudit.p0Count + prototype.lastAudit.domIssueCount} fix
                    </span>
                  </button>
                </Tooltip>
              ) : prototype.lastAudit && !prototype.lastAudit.stale ? (
                <Tooltip
                  label={`Gate verificado (${prototype.lastAudit.score}/100)`}
                  description={
                    prototype.lastAudit.responsive
                      ? "Desktop ✓ · 720p ✓ · Mobile ✓ · 2K/4K ✓ — 0 defectos bloqueantes en DOM vivo, WCAG e Impeccable."
                      : "0 defectos bloqueantes en DOM vivo, WCAG e Impeccable."
                  }
                  placement="top"
                >
                  <span className="inline-flex h-[18px] shrink-0 items-center justify-center gap-1 rounded-full bg-[var(--cs-surface)] px-2 text-[9.5px] font-medium leading-none tabular-nums text-[var(--cs-ink-2)]">
                    <ShieldCheck className="h-2.5 w-2.5 shrink-0 text-[var(--cs-primary)]" />
                    <span className="[text-box:trim-both_cap_alphabetic] leading-none">
                      {prototype.lastAudit.score}
                    </span>
                  </span>
                </Tooltip>
              ) : prototype.lastAudit?.stale ? (
                <Tooltip
                  label="Editado sin re-verificar"
                  description="Clic para ejecutar una revisión visual y actualizar el Gate."
                  placement="top"
                >
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleVisualReview();
                    }}
                    className="nodrag inline-flex h-[18px] shrink-0 items-center gap-1 rounded-full bg-[var(--cs-surface)] px-2 pt-[1px] text-[9.5px] font-medium leading-none text-[var(--cs-ink-3)] transition hover:text-[var(--cs-ink)]"
                  >
                    <span>Sin verificar</span>
                  </button>
                </Tooltip>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* Right Welded Action Tab (S=12 + R=14 = 26 <= H=30) */}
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
            description="Interactúa con este frame como si fuera una página web real"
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
            label="Revisar visualmente"
            description="Captura una imagen ligera + chequeo DOM para que Antigravity vea y corrija fallos"
            placement="top"
          >
            <button
              type="button"
              disabled={reviewingVisual}
              onClick={(e) => {
                e.stopPropagation();
                void handleVisualReview();
              }}
              className="flex h-5 w-5 items-center justify-center rounded-full text-[var(--cs-ink-2)] transition-colors hover:bg-[var(--cs-shell)]/60 hover:text-[var(--cs-primary)] disabled:opacity-40"
            >
              {reviewingVisual ? (
                <Loader2 className="h-3 w-3 animate-spin text-[var(--cs-primary)]" />
              ) : (
                <Eye className="h-3 w-3" />
              )}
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

      {/* Double-Shell Caelestia Squircle Frame (40px -> 32px), seamless with welded top tabs */}
      <div
        style={{ backgroundColor: shellFill }}
        className="os-squircle relative z-10 flex flex-1 overflow-hidden rounded-[40px] p-[8px] transition-colors"
      >
        <div
          className={`os-squircle relative z-10 flex-1 overflow-hidden rounded-[32px] border bg-[var(--cs-canvas)] transition-colors ${
            isReviewing
              ? "border-[var(--cs-primary)]"
              : selected
                ? "border-[var(--cs-primary)]/50"
                : "border-[var(--cs-outline)]"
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

          {/* Live Visual Review Scanline Animation Overlay (zero shadow, dynamic OKLCH accent) */}
          <AnimatePresence>
            {isReviewing && (
              <motion.div
                key="visual-review-scan"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                className="pointer-events-none absolute inset-0 z-20 overflow-hidden"
              >
                {/* Soft breathing tonal border pulse */}
                <motion.div
                  animate={{ opacity: [0.35, 0.9, 0.35] }}
                  transition={{ duration: 1.8, repeat: Infinity, ease: "easeInOut" }}
                  className="os-squircle absolute inset-0 rounded-[32px] border-2 border-[var(--cs-primary)]"
                />

                {/* Smooth vertical OKLCH scan beam sweeping top -> bottom -> top */}
                <motion.div
                  initial={{ top: "-14%" }}
                  animate={{ top: ["-14%", "104%"] }}
                  transition={{
                    duration: 2.2,
                    repeat: Infinity,
                    ease: [0.45, 0, 0.55, 1]
                  }}
                  style={{
                    background:
                      "linear-gradient(180deg, transparent 0%, color-mix(in oklch, var(--cs-primary) 22%, transparent) 78%, var(--cs-primary) 100%)"
                  }}
                  className="absolute inset-x-0 h-[14%]"
                />

                {/* 4 precision reticle corners inside the frame */}
                <span className="absolute left-4 top-4 h-4 w-4 rounded-tl-[6px] border-l-2 border-t-2 border-[var(--cs-primary)]" />
                <span className="absolute right-4 top-4 h-4 w-4 rounded-tr-[6px] border-r-2 border-t-2 border-[var(--cs-primary)]" />
                <span className="absolute bottom-4 left-4 h-4 w-4 rounded-bl-[6px] border-b-2 border-l-2 border-[var(--cs-primary)]" />
                <span className="absolute bottom-4 right-4 h-4 w-4 rounded-br-[6px] border-b-2 border-r-2 border-[var(--cs-primary)]" />

                {/* Floating Caelestia status pill at bottom center */}
                <motion.div
                  initial={{ opacity: 0, y: 8, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 6, scale: 0.96 }}
                  transition={M3_SPRING_FAST}
                  className="os-squircle absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full bg-[var(--cs-surface-high)] px-3.5 py-1.5 text-[11px] font-medium text-[var(--cs-ink)]"
                >
                  <Eye className="h-3.5 w-3.5 animate-pulse text-[var(--cs-primary)]" />
                  <span>{reviewState?.label ?? "Antigravity revisando diseño…"}</span>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Tonal Caelestia Comment Pins Overlay */}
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
