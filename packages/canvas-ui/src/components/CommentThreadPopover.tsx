import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  arrow,
  autoUpdate,
  flip,
  FloatingArrow,
  offset,
  shift,
  useFloating
} from "@floating-ui/react";
import { ArrowUp, Check, Loader2, RotateCcw, Send, Trash2, X } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import type { CanvasComment } from "@riquex/shared";
import { useCanvasStore } from "../store/canvasStore";
import { apiFetch } from "../lib/api";
import { M3_SPRING_FAST } from "../lib/motion";

function statusMeta(status: CanvasComment["status"]): { label: string; className: string } {
  switch (status) {
    case "resolved":
      return {
        label: "Resuelto",
        className: "bg-[var(--cs-primary)]/16 text-[var(--cs-primary)]"
      };
    case "in_progress":
      return {
        label: "Editando…",
        className: "bg-[var(--cs-secondary-container)] text-[var(--cs-on-secondary)]"
      };
    case "queued":
      return {
        label: "En cola",
        className: "bg-[var(--cs-surface)] text-[var(--cs-primary)]"
      };
    case "error":
      return {
        label: "Error",
        className: "bg-[var(--cs-coral)]/18 text-[var(--cs-coral)]"
      };
    case "unlinked":
      return {
        label: "Sin vínculo",
        className: "bg-[var(--cs-shell)] text-[var(--cs-ink-3)]"
      };
    default:
      return {
        label: "Pendiente",
        className: "bg-[var(--cs-shell)] text-[var(--cs-ink-2)]"
      };
  }
}

export function CommentThreadPopover() {
  const {
    selectedCommentId,
    comments,
    draftComment,
    topDrawerTab,
    autoRun,
    setSelectedCommentId,
    upsertComment,
    removeComment,
    showToast
  } = useCanvasStore(
    useShallow((s) => ({
      selectedCommentId: s.selectedCommentId,
      comments: s.comments,
      draftComment: s.draftComment,
      topDrawerTab: s.topDrawerTab,
      autoRun: s.autoRun,
      setSelectedCommentId: s.setSelectedCommentId,
      upsertComment: s.upsertComment,
      removeComment: s.removeComment,
      showToast: s.showToast
    }))
  );

  const [replyText, setReplyText] = useState("");
  const [busy, setBusy] = useState(false);
  const bubbleRef = useRef<HTMLDivElement>(null);
  const arrowRef = useRef<SVGSVGElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const comment =
    selectedCommentId && !draftComment && !topDrawerTab
      ? comments.find((c) => c.id === selectedCommentId) ?? null
      : null;

  const { refs, floatingStyles, context } = useFloating({
    open: Boolean(comment),
    placement: "top",
    middleware: [
      offset(12),
      flip({ padding: 14 }),
      shift({ padding: 14 }),
      arrow({ element: arrowRef, padding: 20 })
    ],
    whileElementsMounted: autoUpdate
  });

  useEffect(() => {
    setReplyText("");
    if (!comment) return;

    const findAnchor = () =>
      document.querySelector<HTMLElement>(
        `[data-comment-pin-id="${CSS.escape(comment.id)}"]`
      );

    const anchorEl = findAnchor();
    if (anchorEl) {
      refs.setReference(anchorEl);
    } else {
      refs.setPositionReference({
        getBoundingClientRect() {
          return {
            width: 0,
            height: 0,
            x: window.innerWidth / 2,
            y: window.innerHeight / 2,
            top: window.innerHeight / 2,
            left: window.innerWidth / 2,
            right: window.innerWidth / 2,
            bottom: window.innerHeight / 2
          };
        }
      });
    }
  }, [comment?.id, refs]);

  // Close when clicking outside the thread bubble or its pin
  useEffect(() => {
    if (!comment) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (bubbleRef.current?.contains(target)) return;
      if (target?.closest?.(`[data-comment-pin-id]`)) return;
      setSelectedCommentId(null);
    };
    window.addEventListener("mousedown", onDown, true);
    return () => window.removeEventListener("mousedown", onDown, true);
  }, [comment, setSelectedCommentId]);

  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(110, Math.max(22, el.scrollHeight))}px`;
  }, [replyText, comment?.id]);

  if (!comment) return null;

  const statusInfo = statusMeta(comment.status);
  const isResolved = comment.status === "resolved";

  const handleReplySubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const text = replyText.trim();
    if (!text || busy) return;
    setBusy(true);
    try {
      const res = await apiFetch(`api/comments/${comment.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reply: { author: "user", body: text },
          autoDispatch: autoRun
        })
      });
      if (res.ok) {
        const updated = (await res.json()) as CanvasComment;
        upsertComment(updated);
        setReplyText("");
        if (autoRun && updated.linkedConversationId) {
          showToast("Respuesta enviada a Antigravity…", "success");
        }
      }
    } finally {
      setBusy(false);
    }
  };

  const handleToggleResolve = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const nextStatus = isResolved ? "pending" : "resolved";
      const res = await apiFetch(`api/comments/${comment.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus })
      });
      if (res.ok) {
        upsertComment((await res.json()) as CanvasComment);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDispatchNow = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await apiFetch(`api/comments/${comment.id}/dispatch`, {
        method: "POST"
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.dispatched) {
        showToast("Enviado a Antigravity", "success");
      } else {
        showToast(data.reason || "Vincula este frame al chat primero.", "warn");
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await apiFetch(`api/comments/${comment.id}`, {
        method: "DELETE"
      });
      if (res.ok) {
        removeComment(comment.id);
        setSelectedCommentId(null);
        showToast("Comentario eliminado", "info");
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <AnimatePresence>
      <div ref={refs.setFloating} style={floatingStyles} className="z-50">
        <motion.div
          ref={bubbleRef}
          key={`thread-${comment.id}`}
          initial={{ opacity: 0, scale: 0.92, y: 6 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.94, y: 4 }}
          transition={M3_SPRING_FAST}
          className="relative"
        >
          <FloatingArrow
            ref={arrowRef}
            context={context}
            width={16}
            height={9}
            tipRadius={2.5}
            fill="var(--cs-surface-high)"
          />

          <div className="os-squircle flex w-[310px] max-w-[92vw] flex-col rounded-[26px] bg-[var(--cs-surface-high)] px-4 pb-3 pt-3">
            {/* Compact Header: Status + Quick Actions */}
            <div className="flex items-center justify-between gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold ${statusInfo.className}`}
              >
                {comment.status === "in_progress" && (
                  <Loader2 className="h-3 w-3 shrink-0 animate-spin text-[var(--cs-primary)]" />
                )}
                <span>{statusInfo.label}</span>
              </span>

              <div className="flex items-center gap-1">
                {(comment.status === "pending" || comment.status === "unlinked") && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleDispatchNow()}
                    title="Enviar a Antigravity"
                    className="flex h-6 w-6 items-center justify-center rounded-full text-[var(--cs-ink-2)] hover:bg-[var(--cs-shell)] hover:text-[var(--cs-primary)]"
                  >
                    <Send className="h-3 w-3" />
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleToggleResolve()}
                  title={isResolved ? "Reabrir comentario" : "Marcar resuelto"}
                  className="flex h-6 w-6 items-center justify-center rounded-full text-[var(--cs-ink-2)] hover:bg-[var(--cs-shell)] hover:text-[var(--cs-primary)]"
                >
                  {isResolved ? (
                    <RotateCcw className="h-3 w-3" />
                  ) : (
                    <Check className="h-3.5 w-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleDelete()}
                  title="Eliminar comentario"
                  className="flex h-6 w-6 items-center justify-center rounded-full text-[var(--cs-ink-3)] hover:bg-[var(--cs-shell)] hover:text-[var(--cs-coral)]"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedCommentId(null)}
                  title="Cerrar"
                  className="flex h-6 w-6 items-center justify-center rounded-full text-[var(--cs-ink-3)] hover:bg-[var(--cs-shell)] hover:text-[var(--cs-ink)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Comment Body & Thread Replies */}
            <div className="mt-2.5 max-h-[220px] space-y-2 overflow-y-auto pr-0.5">
              <p className="text-[12.5px] leading-relaxed text-[var(--cs-ink)]">
                {comment.body}
              </p>

              {comment.lastError && (
                <div className="os-squircle rounded-[14px] bg-[var(--cs-coral)]/12 px-2.5 py-1.5 text-[11px] text-[var(--cs-coral)]">
                  {comment.lastError}
                </div>
              )}

              {comment.replies.map((rep) => {
                const isAgent = rep.author === "antigravity";
                return (
                  <div
                    key={rep.id}
                    className={`os-squircle rounded-[15px] px-3 py-2 text-[11.5px] leading-relaxed ${
                      isAgent
                        ? "bg-[var(--cs-shell)]/75 text-[var(--cs-ink)]"
                        : "bg-[var(--cs-primary)]/14 text-[var(--cs-ink)]"
                    }`}
                  >
                    <div className="mb-0.5 text-[10px] font-semibold text-[var(--cs-ink-3)]">
                      {isAgent ? "Antigravity" : "Tú"}
                    </div>
                    <div>{rep.body}</div>
                  </div>
                );
              })}
            </div>

            {/* Borderless Follow-Up Input */}
            <form
              onSubmit={handleReplySubmit}
              className="mt-2.5 flex items-end gap-2 border-t border-[var(--cs-outline)]/45 pt-2"
            >
              <textarea
                ref={textareaRef}
                rows={1}
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void handleReplySubmit();
                  } else if (e.key === "Escape") {
                    setSelectedCommentId(null);
                  }
                }}
                placeholder="Responder en este hilo…"
                className="w-full resize-none border-0 bg-transparent text-[12px] leading-snug text-[var(--cs-ink)] placeholder-[var(--cs-ink-3)] outline-none"
              />
              <motion.button
                whileTap={{ scale: 0.9 }}
                type="submit"
                disabled={!replyText.trim() || busy}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--cs-primary)] text-[var(--cs-on-primary)] transition hover:brightness-105 disabled:opacity-30"
              >
                <ArrowUp className="h-3.5 w-3.5 stroke-[2.4]" />
              </motion.button>
            </form>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
