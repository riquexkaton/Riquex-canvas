import { useMemo, useRef } from "react";
import { useReactFlow, ViewportPortal } from "@xyflow/react";
import { useShallow } from "zustand/react/shallow";
import type { CanvasComment } from "@riquex/shared";
import { useCanvasStore } from "../store/canvasStore";
import { apiFetch } from "../lib/api";
import { CommentPinMorphLoader } from "./CommentPinMorphLoader";

export function CommentPinsLayer() {
  const { screenToFlowPosition } = useReactFlow();
  const dragRef = useRef<{
    id: string;
    startClientX: number;
    startClientY: number;
    offsetX: number;
    offsetY: number;
    moved: boolean;
    lastX: number;
    lastY: number;
  } | null>(null);
  const suppressClickIdRef = useRef<string | null>(null);

  const {
    allComments,
    showPins,
    selectedCommentId,
    activeConversationId,
    setSelectedCommentId,
    upsertComment
  } = useCanvasStore(
    useShallow((s) => ({
      allComments: s.comments,
      showPins: s.showPins,
      selectedCommentId: s.selectedCommentId,
      activeConversationId: s.activeConversationId,
      setSelectedCommentId: s.setSelectedCommentId,
      upsertComment: s.upsertComment
    }))
  );

  const freeComments = useMemo(
    () =>
      allComments.filter((c) => {
        if (c.anchorType !== "canvas") return false;
        if (!activeConversationId) return false;
        return c.linkedConversationId === activeConversationId;
      }),
    [allComments, activeConversationId]
  );

  if (!showPins || freeComments.length === 0) return null;

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>, comment: CanvasComment) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const startFlow = screenToFlowPosition({ x: e.clientX, y: e.clientY });
    dragRef.current = {
      id: comment.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      offsetX: comment.x - startFlow.x,
      offsetY: comment.y - startFlow.y,
      moved: false,
      lastX: comment.x,
      lastY: comment.y
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>, comment: CanvasComment) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== comment.id) return;
    e.stopPropagation();
    const dist = Math.hypot(e.clientX - drag.startClientX, e.clientY - drag.startClientY);
    if (!drag.moved && dist < 4) return;
    drag.moved = true;
    const flow = screenToFlowPosition({ x: e.clientX, y: e.clientY });
    const nextX = Math.round(flow.x + drag.offsetX);
    const nextY = Math.round(flow.y + drag.offsetY);
    if (nextX === drag.lastX && nextY === drag.lastY) return;
    drag.lastX = nextX;
    drag.lastY = nextY;
    upsertComment({ ...comment, x: nextX, y: nextY });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLButtonElement>, comment: CanvasComment) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== comment.id) return;
    e.stopPropagation();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dragRef.current = null;
    if (drag.moved) {
      suppressClickIdRef.current = comment.id;
      void apiFetch(`api/comments/${comment.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ x: drag.lastX, y: drag.lastY })
      });
    }
  };

  return (
    <ViewportPortal>
      <div className="pointer-events-none absolute left-0 top-0">
        {freeComments.map((comment, idx) => {
          const selected = selectedCommentId === comment.id;
          const isWorking = comment.status === "in_progress";
          const isQueued = comment.status === "queued";
          const isActiveComment = isWorking || isQueued;
          return (
            <button
              key={comment.id}
              type="button"
              data-comment-pin-id={comment.id}
              aria-label={
                isWorking
                  ? `IA aplicando nota N${idx + 1}`
                  : isQueued
                    ? `Nota N${idx + 1} en cola`
                    : `Nota N${idx + 1}`
              }
              onPointerDown={(e) => handlePointerDown(e, comment)}
              onPointerMove={(e) => handlePointerMove(e, comment)}
              onPointerUp={(e) => handlePointerUp(e, comment)}
              onPointerCancel={(e) => handlePointerUp(e, comment)}
              onClick={(e) => {
                e.stopPropagation();
                if (suppressClickIdRef.current === comment.id) {
                  suppressClickIdRef.current = null;
                  return;
                }
                setSelectedCommentId(selected ? null : comment.id);
              }}
              style={{
                position: "absolute",
                left: `${comment.x}px`,
                top: `${comment.y}px`,
                translate: "-50% -50%"
              }}
              className={
                isActiveComment
                  ? "nodrag nopan pointer-events-auto flex h-11 w-11 cursor-grab items-center justify-center rounded-full border-0 bg-transparent p-0 font-mono text-[11px] font-semibold transition-transform duration-150 hover:scale-105 active:cursor-grabbing"
                  : `nodrag nopan os-squircle pointer-events-auto flex h-8 min-w-8 cursor-grab items-center justify-center rounded-[15px] border-[2.5px] px-2 font-mono text-[11px] font-semibold transition-transform duration-150 hover:scale-105 active:cursor-grabbing ${
                      selected
                        ? "border-[var(--cs-shell)] bg-[var(--cs-primary)] text-[var(--cs-on-primary)]"
                        : "border-[var(--cs-primary)]/75 bg-[var(--cs-shell)] text-[var(--cs-ink)] hover:border-[var(--cs-primary)]"
                    }`
              }
            >
              {isActiveComment ? (
                <CommentPinMorphLoader
                  label={`N${idx + 1}`}
                  isWorking={isWorking}
                  selected={selected}
                />
              ) : (
                <span>N{idx + 1}</span>
              )}
            </button>
          );
        })}
      </div>
    </ViewportPortal>
  );
}
