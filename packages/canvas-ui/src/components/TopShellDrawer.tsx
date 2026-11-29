import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  Check,
  ChevronDown,
  Crosshair,
  Loader2,
  MessageSquare,
  MousePointerClick,
  Pin,
  Send,
  Trash2,
  X
} from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import type { CanvasComment } from "@riquex/shared";
import { useCanvasStore } from "../store/canvasStore";
import { apiFetch } from "../lib/api";
import { ConcaveCorner } from "./ConcaveCorner";

const COLLAPSED_HEIGHT = 36;
const EXPANDED_WIDTH = 440;

function StatusChip({ status }: { status: CanvasComment["status"] }) {
  const map: Record<CanvasComment["status"], { cls: string; label: string }> = {
    in_progress: {
      cls: "bg-[var(--cs-secondary-container)] text-[var(--cs-on-secondary)]",
      label: "Editando"
    },
    queued: {
      cls: "bg-[var(--cs-secondary-container)] text-[var(--cs-on-secondary)]",
      label: "En cola"
    },
    resolved: { cls: "bg-[var(--cs-surface-high)] text-[var(--cs-ink-2)]", label: "Resuelto" },
    unlinked: { cls: "bg-[var(--cs-shell)] text-[var(--cs-ink-3)]", label: "Sin vínculo" },
    error: { cls: "bg-[var(--cs-coral)]/18 text-[var(--cs-coral)]", label: "Error" },
    pending: { cls: "bg-[var(--cs-surface-high)] text-[var(--cs-primary)]", label: "Pendiente" }
  };
  const item = map[status] || map.pending;
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium ${item.cls}`}>
      {item.label}
    </span>
  );
}

export function TopShellDrawer() {
  const collapsedMeasureRef = useRef<HTMLDivElement>(null);
  const expandedMeasureRef = useRef<HTMLDivElement>(null);
  const [collapsedWidth, setCollapsedWidth] = useState(176);
  const [expandedHeight, setExpandedHeight] = useState(220);
  const [viewportWidth, setViewportWidth] = useState(() => window.innerWidth);
  const [dispatchingBatch, setDispatchingBatch] = useState(false);
  const [cleaning, setCleaning] = useState(false);

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const {
    topDrawerTab,
    mode,
    autoRun,
    prototypes,
    comments,
    curatingReferenceIds,
    activeConversationId,
    toast,
    setTopDrawerTab,
    setAutoRun,
    setSelectedCommentId,
    upsertComment,
    removeComment,
    requestFocusPrototype,
    showToast
  } = useCanvasStore(
    useShallow((s) => ({
      topDrawerTab: s.topDrawerTab,
      mode: s.mode,
      autoRun: s.autoRun,
      prototypes: s.prototypes,
      comments: s.comments,
      curatingReferenceIds: s.curatingReferenceIds,
      activeConversationId: s.activeConversationId,
      toast: s.toast,
      setTopDrawerTab: s.setTopDrawerTab,
      setAutoRun: s.setAutoRun,
      setSelectedCommentId: s.setSelectedCommentId,
      upsertComment: s.upsertComment,
      removeComment: s.removeComment,
      requestFocusPrototype: s.requestFocusPrototype,
      showToast: s.showToast
    }))
  );

  const isOpen = topDrawerTab !== null;
  const scopedProtos = activeConversationId
    ? prototypes.filter((p) => p.linkedConversationId === activeConversationId)
    : [];
  const scopedProtoIds = new Set(scopedProtos.map((p) => p.id));
  const visibleComments = activeConversationId
    ? comments.filter(
        (c) =>
          c.linkedConversationId === activeConversationId ||
          (c.prototypeId !== null && scopedProtoIds.has(c.prototypeId))
      )
    : [];

  const workingCount = visibleComments.filter(
    (c) => c.status === "in_progress" || c.status === "queued"
  ).length;
  const openCommentsCount = visibleComments.filter((c) => c.status !== "resolved").length;
  const resolvedComments = visibleComments.filter((c) => c.status === "resolved");
  const pendingLinked = visibleComments.filter(
    (c) =>
      c.status === "pending" &&
      c.anchorType !== "canvas" &&
      Boolean(c.linkedConversationId)
  );
  const activeOpProto = scopedProtos.find((p) => p.generationStatus === "generating") ?? null;
  const generatingAny = Boolean(activeOpProto);
  const curatingAny = curatingReferenceIds.length > 0;
  const activeOpLabel = activeOpProto?.generationLabel;

  const collapsedLabel = toast
    ? toast.message
    : activeOpLabel === "Revisando…"
      ? "Revisando diseño…"
      : activeOpLabel === "Editando…"
        ? "Editando diseño…"
        : activeOpLabel && activeOpLabel !== "Generando…"
          ? activeOpLabel
          : generatingAny
            ? "Generando diseño…"
            : curatingAny
              ? curatingReferenceIds.length > 1
                ? `Curando ${curatingReferenceIds.length} referencias…`
                : "Curando referencia con IA…"
              : workingCount > 0
                ? "Aplicando comentarios…"
                : mode === "pick"
                  ? "Señala un elemento"
                  : mode === "free-pin"
                    ? "Haz clic para dejar pin"
                    : mode === "interact"
                      ? "Interactuando"
                      : openCommentsCount > 0
                        ? `Comentarios (${openCommentsCount})`
                        : "Riquex Canvas";

  useLayoutEffect(() => {
    const el = collapsedMeasureRef.current;
    if (!el) return;
    const measure = () => {
      const w = Math.ceil(el.getBoundingClientRect().width);
      if (w > 80) setCollapsedWidth(w);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [collapsedLabel]);

  useEffect(() => {
    if (!isOpen) return;
    const el = expandedMeasureRef.current;
    if (!el) return;
    const measure = () => {
      const h = Math.ceil(el.getBoundingClientRect().height);
      if (h > COLLAPSED_HEIGHT) setExpandedHeight(h);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isOpen, visibleComments.length, pendingLinked.length]);

  const handleDispatchBatch = async () => {
    if (pendingLinked.length === 0 || dispatchingBatch) return;
    setDispatchingBatch(true);
    try {
      const res = await apiFetch("api/comments/dispatch-batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ commentIds: pendingLinked.map((c) => c.id) })
      });
      if (res.ok) {
        showToast(`Lote de ${pendingLinked.length} comentarios enviado`, "success");
      }
    } finally {
      setDispatchingBatch(false);
    }
  };

  const handleDelete = async (id: string) => {
    const res = await apiFetch(`api/comments/${id}`, { method: "DELETE" });
    if (res.ok) removeComment(id);
  };

  const deleteCommentList = async (targets: CanvasComment[]) => {
    if (targets.length === 0 || cleaning) return;
    setCleaning(true);
    try {
      const results = await Promise.all(
        targets.map(async (c) => {
          const res = await apiFetch(`api/comments/${c.id}`, { method: "DELETE" });
          return res.ok ? c.id : null;
        })
      );
      let removed = 0;
      for (const id of results) {
        if (id) {
          removeComment(id);
          removed++;
        }
      }
      if (removed > 0) {
        showToast(
          `${removed} comentario${removed === 1 ? "" : "s"} limpiado${removed === 1 ? "" : "s"}`,
          "info"
        );
      }
    } finally {
      setCleaning(false);
    }
  };

  const handleCleanComments = () => {
    if (cleaning || visibleComments.length === 0) return;
    if (resolvedComments.length > 0) {
      void deleteCommentList(resolvedComments);
      return;
    }
    useCanvasStore.getState().setDialog({
      kind: "confirm",
      title: "Limpiar comentarios",
      message: `¿Seguro que quieres eliminar los ${visibleComments.length} comentarios de este chat?`,
      confirmLabel: "Limpiar todo",
      danger: true,
      onConfirm: () => {
        void deleteCommentList(visibleComments);
      }
    });
  };

  const handleResolve = async (c: CanvasComment) => {
    const nextStatus = c.status === "resolved" ? "pending" : "resolved";
    const res = await apiFetch(`api/comments/${c.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: nextStatus })
    });
    if (res.ok) upsertComment((await res.json()) as CanvasComment);
  };

  const targetWidth = Math.min(EXPANDED_WIDTH, Math.max(300, viewportWidth - 108));

  return (
    <div className="pointer-events-none absolute left-0 right-0 top-0 z-30 flex justify-center">
      <div
        ref={collapsedMeasureRef}
        aria-hidden="true"
        className="pointer-events-none invisible fixed -top-40 left-0 flex h-[36px] items-center gap-2 whitespace-nowrap px-4 text-[11.5px] font-medium"
      >
        <MessageSquare className="h-3.5 w-3.5 shrink-0" />
        <span>{collapsedLabel}</span>
        <ChevronDown className="h-3 w-3 shrink-0" />
      </div>

      <motion.div
        initial={false}
        animate={{
          width: isOpen ? targetWidth : collapsedWidth,
          height: isOpen ? Math.min(expandedHeight, 440) : COLLAPSED_HEIGHT,
          borderBottomLeftRadius: isOpen ? 26 : 18,
          borderBottomRightRadius: isOpen ? 26 : 18
        }}
        transition={{ type: "spring", stiffness: 360, damping: 30, mass: 0.9 }}
        style={{ maxWidth: "calc(100vw - 108px)" }}
        className="os-squircle pointer-events-auto relative bg-[var(--cs-shell)]"
      >
        <ConcaveCorner
          position="top-left"
          size={16}
          className="absolute -left-[16px] -top-[1px]"
        />
        <ConcaveCorner
          position="top-right"
          size={16}
          className="absolute -right-[16px] -top-[1px]"
        />

        <div className="os-squircle relative h-full w-full overflow-hidden rounded-[inherit]">
          <AnimatePresence initial={false}>
            {!isOpen && (
              <motion.button
                key="top-pill"
                type="button"
                onClick={() => setTopDrawerTab("comments")}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                style={{ width: collapsedWidth, x: "-50%" }}
                className="absolute left-1/2 top-0 flex h-[36px] items-center justify-center gap-2 whitespace-nowrap px-4 text-[11.5px] font-medium text-[var(--cs-ink-2)] transition-colors hover:text-[var(--cs-ink)]"
              >
                {generatingAny || workingCount > 0 || curatingAny ? (
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--cs-primary)]" />
                ) : mode === "pick" ? (
                  <Crosshair className="h-3.5 w-3.5 shrink-0 text-[var(--cs-primary)]" />
                ) : mode === "free-pin" ? (
                  <Pin className="h-3.5 w-3.5 shrink-0 text-[var(--cs-primary)]" />
                ) : mode === "interact" ? (
                  <MousePointerClick className="h-3.5 w-3.5 shrink-0 text-[var(--cs-primary)]" />
                ) : (
                  <MessageSquare className="h-3.5 w-3.5 shrink-0 text-[var(--cs-primary)]" />
                )}
                <span className="max-w-[260px] truncate">{collapsedLabel}</span>
                <ChevronDown className="h-3 w-3 shrink-0 opacity-60" />
              </motion.button>
            )}

            {isOpen && (
              <motion.div
                ref={expandedMeasureRef}
                key="top-drawer"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                style={{ width: targetWidth, x: "-50%" }}
                className="absolute left-1/2 top-0 flex max-h-[440px] flex-col p-3.5"
              >
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-[12.5px] font-semibold text-[var(--cs-ink)]">
                      Comentarios
                    </span>
                    <button
                      type="button"
                      onClick={() => setAutoRun(!autoRun)}
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-medium transition ${
                        autoRun
                          ? "bg-[var(--cs-secondary-container)] text-[var(--cs-on-secondary)]"
                          : "bg-[var(--cs-surface)] text-[var(--cs-ink-2)]"
                      }`}
                    >
                      {autoRun ? "Envío inmediato" : "Modo lote (ahorra tokens)"}
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {pendingLinked.length > 0 && (
                      <button
                        type="button"
                        disabled={dispatchingBatch}
                        onClick={() => void handleDispatchBatch()}
                        className="inline-flex h-7 items-center gap-1.5 rounded-full bg-[var(--cs-primary)] px-3 text-[11px] font-medium text-[var(--cs-on-primary)] transition hover:brightness-105 disabled:opacity-40"
                      >
                        <Send className="h-3 w-3" />
                        <span>Enviar lote ({pendingLinked.length})</span>
                      </button>
                    )}
                    {visibleComments.length > 0 && (
                      <button
                        type="button"
                        disabled={cleaning}
                        onClick={handleCleanComments}
                        title={
                          resolvedComments.length > 0
                            ? `Eliminar ${resolvedComments.length} comentario(s) resuelto(s)`
                            : `Eliminar los ${visibleComments.length} comentarios de este chat`
                        }
                        className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--cs-surface)] px-2.5 text-[10.5px] font-medium text-[var(--cs-ink-2)] transition hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-coral)] disabled:opacity-40"
                      >
                        <Trash2 className="h-3 w-3" />
                        <span>
                          {resolvedComments.length > 0
                            ? `Limpiar (${resolvedComments.length})`
                            : "Limpiar"}
                        </span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setTopDrawerTab(null)}
                      className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--cs-ink-2)] hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="flex-1 space-y-2 overflow-y-auto pr-0.5">
                  {visibleComments.length === 0 && (
                    <div className="rounded-[18px] bg-[var(--cs-surface)] p-5 text-center text-[11.5px] text-[var(--cs-ink-3)]">
                      Presiona <kbd className="rounded bg-[var(--cs-shell)] px-1.5 py-0.5 font-mono">C</kbd> y haz clic sobre cualquier elemento para comentar.
                    </div>
                  )}

                  {visibleComments.map((c) => {
                    const proto = c.prototypeId
                      ? prototypes.find((p) => p.id === c.prototypeId)
                      : null;
                    return (
                      <div
                        key={c.id}
                        onClick={() => {
                          setSelectedCommentId(c.id);
                          setTopDrawerTab(null);
                          if (proto) requestFocusPrototype(proto.id);
                        }}
                        className="os-squircle cursor-pointer rounded-[18px] bg-[var(--cs-surface)] p-3 transition hover:bg-[var(--cs-surface-high)]"
                      >
                        <div className="mb-1.5 flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <StatusChip status={c.status} />
                            {proto && (
                              <span className="truncate text-[10.5px] text-[var(--cs-ink-3)]">
                                {proto.title}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              title="Marcar resuelto"
                              onClick={() => void handleResolve(c)}
                              className="flex h-6 w-6 items-center justify-center rounded-full text-[var(--cs-ink-3)] hover:bg-[var(--cs-shell)] hover:text-[var(--cs-primary)]"
                            >
                              <Check className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              title="Eliminar"
                              onClick={() => void handleDelete(c.id)}
                              className="flex h-6 w-6 items-center justify-center rounded-full text-[var(--cs-ink-3)] hover:bg-[var(--cs-shell)] hover:text-[var(--cs-coral)]"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                        <p className="text-[12px] leading-snug text-[var(--cs-ink)]">{c.body}</p>
                        {c.dom && (
                          <code className="mt-1.5 block truncate font-mono text-[10px] text-[var(--cs-ink-3)]">
                            &lt;{c.dom.tagName}&gt; {c.dom.selector}
                          </code>
                        )}
                      </div>
                    );
                  })}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </motion.div>
    </div>
  );
}
