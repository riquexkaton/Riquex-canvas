import { useMemo } from "react";
import { ViewportPortal } from "@xyflow/react";
import { useShallow } from "zustand/react/shallow";
import { useCanvasStore } from "../store/canvasStore";

export function CommentPinsLayer() {
  const {
    allComments,
    showPins,
    selectedCommentId,
    activeConversationId,
    scopeToActiveConversation,
    setSelectedCommentId
  } = useCanvasStore(
    useShallow((s) => ({
      allComments: s.comments,
      showPins: s.showPins,
      selectedCommentId: s.selectedCommentId,
      activeConversationId: s.activeConversationId,
      scopeToActiveConversation: s.scopeToActiveConversation,
      setSelectedCommentId: s.setSelectedCommentId
    }))
  );

  const freeComments = useMemo(
    () =>
      allComments.filter((c) => {
        if (c.anchorType !== "canvas") return false;
        if (scopeToActiveConversation && activeConversationId) {
          return c.linkedConversationId === activeConversationId;
        }
        return true;
      }),
    [allComments, scopeToActiveConversation, activeConversationId]
  );

  if (!showPins || freeComments.length === 0) return null;

  return (
    <ViewportPortal>
      <div className="pointer-events-none absolute left-0 top-0">
        {freeComments.map((comment, idx) => {
          const selected = selectedCommentId === comment.id;
          return (
            <button
              key={comment.id}
              type="button"
              data-comment-pin-id={comment.id}
              onClick={(e) => {
                e.stopPropagation();
                setSelectedCommentId(selected ? null : comment.id);
              }}
              style={{
                position: "absolute",
                transform: `translate(${comment.x}px, ${comment.y}px) translate(-50%, -50%)`
              }}
              className={`os-squircle pointer-events-auto flex h-8 min-w-8 items-center justify-center rounded-[15px] border-[2.5px] px-2 font-mono text-[11px] font-semibold transition hover:scale-105 ${
                selected
                  ? "border-[var(--cs-shell)] bg-[var(--cs-primary)] text-[var(--cs-on-primary)]"
                  : "border-[var(--cs-primary)]/75 bg-[var(--cs-shell)] text-[var(--cs-ink)] hover:border-[var(--cs-primary)]"
              }`}
            >
              <span>N{idx + 1}</span>
            </button>
          );
        })}
      </div>
    </ViewportPortal>
  );
}
