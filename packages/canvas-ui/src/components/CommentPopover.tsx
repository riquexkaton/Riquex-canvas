import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  arrow,
  autoUpdate,
  flip,
  FloatingArrow,
  FloatingPortal,
  offset,
  shift,
  size,
  useFloating
} from "@floating-ui/react";
import { ArrowUp, Check, ChevronDown, Sparkles, X } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import {
  IMPECCABLE_COMMANDS,
  IMPECCABLE_ELEMENT_CHIPS,
  type ImpeccableCommand
} from "@riquex/shared";
import { useCanvasStore } from "../store/canvasStore";
import { apiFetch } from "../lib/api";
import { M3_SPRING_FAST } from "../lib/motion";

const ELEMENT_COMMAND_OPTIONS = IMPECCABLE_ELEMENT_CHIPS.map((chip) => {
  const full = IMPECCABLE_COMMANDS.find((c) => c.id === chip.id);
  return {
    id: chip.id,
    label: chip.label,
    shortDesc: full?.shortDesc ?? chip.label
  };
});

export function CommentPopover() {
  const {
    draftComment,
    prototypes,
    autoRun,
    activeConversationId,
    setDraftComment,
    upsertComment,
    setSelectedCommentId,
    setDrawerOpen,
    showToast
  } = useCanvasStore(
    useShallow((s) => ({
      draftComment: s.draftComment,
      prototypes: s.prototypes,
      autoRun: s.autoRun,
      activeConversationId: s.activeConversationId,
      setDraftComment: s.setDraftComment,
      upsertComment: s.upsertComment,
      setSelectedCommentId: s.setSelectedCommentId,
      setDrawerOpen: s.setDrawerOpen,
      showToast: s.showToast
    }))
  );

  const [body, setBody] = useState("");
  const [selectedCommand, setSelectedCommand] = useState<ImpeccableCommand | null>(null);
  const [selectOpen, setSelectOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const bubbleRef = useRef<HTMLDivElement>(null);
  const selectMenuRef = useRef<HTMLDivElement>(null);
  const arrowRef = useRef<SVGSVGElement>(null);

  const { refs, floatingStyles, context } = useFloating({
    open: Boolean(draftComment),
    placement: "top",
    middleware: [
      offset(14),
      flip({ padding: 14 }),
      shift({ padding: 14 }),
      arrow({ element: arrowRef, padding: 20 })
    ],
    whileElementsMounted: autoUpdate
  });

  const {
    refs: selectRefs,
    floatingStyles: selectFloatingStyles,
    placement: selectPlacement
  } = useFloating({
    open: selectOpen,
    placement: "top-start",
    middleware: [
      offset(8),
      flip({
        padding: 12,
        fallbackPlacements: ["bottom-start", "top-end", "bottom-end"],
        fallbackStrategy: "bestFit"
      }),
      shift({ padding: 12 }),
      size({
        padding: 12,
        apply({ availableHeight, elements }) {
          const list = elements.floating.querySelector<HTMLElement>(
            "[data-impeccable-list='true']"
          );
          if (list) {
            list.style.maxHeight = `${Math.max(120, Math.min(340, Math.floor(availableHeight - 16)))}px`;
          }
        }
      })
    ],
    whileElementsMounted: autoUpdate
  });

  useEffect(() => {
    if (!draftComment) {
      setBody("");
      setSelectedCommand(null);
      setSelectOpen(false);
      return;
    }
    const { screenX, screenY } = draftComment;
    refs.setPositionReference({
      getBoundingClientRect() {
        return {
          width: 0,
          height: 0,
          x: screenX,
          y: screenY,
          top: screenY,
          left: screenX,
          right: screenX,
          bottom: screenY
        };
      }
    });
    const timer = window.setTimeout(() => textareaRef.current?.focus(), 20);
    return () => clearTimeout(timer);
  }, [draftComment, refs]);

  useEffect(() => {
    if (!draftComment) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (bubbleRef.current?.contains(target) || selectMenuRef.current?.contains(target)) {
        return;
      }
      setDraftComment(null);
    };
    window.addEventListener("mousedown", onDown, true);
    return () => window.removeEventListener("mousedown", onDown, true);
  }, [draftComment, setDraftComment]);

  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(140, Math.max(24, el.scrollHeight))}px`;
  }, [body, draftComment]);

  if (!draftComment) return null;

  const targetProto = draftComment.prototypeId
    ? prototypes.find((p) => p.id === draftComment.prototypeId) ?? null
    : null;

  const isCanvasNote = draftComment.anchorType === "canvas";

  const hasLinkedTarget = targetProto
    ? Boolean(targetProto.linkedConversationId || activeConversationId)
    : Boolean(activeConversationId);

  const willTriggerImmediately = !isCanvasNote && autoRun && hasLinkedTarget;

  const selectedOption = selectedCommand
    ? ELEMENT_COMMAND_OPTIONS.find((opt) => opt.id === selectedCommand) ?? null
    : null;

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (submitting) return;
    if (selectedCommand) {
      await handleImpeccableChip(selectedCommand);
      return;
    }
    if (!body.trim()) return;
    setSubmitting(true);
    try {
      const res = await apiFetch("api/comments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          anchorType: draftComment.anchorType,
          prototypeId: draftComment.prototypeId,
          x: draftComment.x,
          y: draftComment.y,
          body: body.trim(),
          dom: draftComment.dom,
          autoDispatch: isCanvasNote ? false : autoRun,
          activeConversationId
        })
      });
      if (res.ok) {
        const data = await res.json();
        upsertComment(data.comment);
        setSelectedCommentId(null);
        setDraftComment(null);
        if (isCanvasNote) {
          showToast("Nota fijada en el canvas", "info");
        } else if (willTriggerImmediately) {
          showToast("Enviado a Antigravity — editando…", "success");
        } else if (!hasLinkedTarget) {
          showToast("Guardado sin envío: vincula el frame al chat.", "warn");
          setDrawerOpen(true);
        } else {
          showToast("Comentario guardado.", "info");
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleImpeccableChip = async (command: ImpeccableCommand) => {
    if (submitting) return;
    if (!hasLinkedTarget) {
      showToast("Vincula este frame al chat primero para aplicar Impeccable.", "warn");
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch("api/impeccable/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          command,
          prototypeId: draftComment.prototypeId,
          conversationId: targetProto?.linkedConversationId ?? activeConversationId,
          customPrompt: body.trim() || undefined,
          dom: draftComment.dom
        })
      });
      if (res.ok) {
        setDraftComment(null);
        showToast(`Impeccable /${command} aplicado al elemento`, "success");
      } else {
        const data = await res.json().catch(() => ({}));
        showToast(data.reason || "No se pudo ejecutar Impeccable.", "warn");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      <div ref={refs.setFloating} style={floatingStyles} className="z-50">
        <motion.div
          ref={bubbleRef}
          key="comment-bubble"
          initial={{ opacity: 0, scale: 0.9, y: 6 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.92, y: 4 }}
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

          <form
            onSubmit={handleSubmit}
            className="os-squircle relative flex w-[280px] max-w-[92vw] flex-col rounded-[26px] bg-[var(--cs-surface-high)] px-4 pb-2.5 pt-3"
          >
            <textarea
              ref={textareaRef}
              rows={1}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void handleSubmit();
                } else if (e.key === "Escape") {
                  if (selectOpen) {
                    setSelectOpen(false);
                  } else {
                    setDraftComment(null);
                  }
                }
              }}
              placeholder={
                isCanvasNote
                  ? "Deja una nota en el canvas…"
                  : selectedOption
                    ? `Nota opcional para /${selectedOption.id}…`
                    : "Escribe un comentario…"
              }
              className="w-full resize-none border-0 bg-transparent pr-1 text-[12.5px] leading-snug text-[var(--cs-ink)] placeholder-[var(--cs-ink-3)] outline-none"
            />

            <div className="mt-2 flex items-center justify-between gap-2">
              {isCanvasNote ? (
                <span className="rounded-full bg-[var(--cs-shell)]/75 px-2.5 py-1 text-[10.5px] font-medium text-[var(--cs-ink-3)]">
                  Pin libre (nota)
                </span>
              ) : (
              <div className="relative">
                <div className="flex items-center gap-1">
                  <button
                    ref={selectRefs.setReference}
                    type="button"
                    disabled={submitting}
                    onClick={() => setSelectOpen((v) => !v)}
                    className={`flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[11px] font-medium transition-none ${
                      selectedOption
                        ? "bg-[var(--cs-primary)]/18 text-[var(--cs-primary)]"
                        : "bg-[var(--cs-shell)]/75 text-[var(--cs-ink-2)] hover:bg-[var(--cs-shell)] hover:text-[var(--cs-ink)]"
                    }`}
                  >
                    <Sparkles className="h-3 w-3 shrink-0" />
                    <span>{selectedOption ? `/${selectedOption.id}` : "Impeccable"}</span>
                    <ChevronDown
                      className={`h-3 w-3 shrink-0 opacity-70 transition-transform duration-150 ${
                        selectOpen ? "rotate-180" : ""
                      }`}
                    />
                  </button>

                  {selectedOption && (
                    <button
                      type="button"
                      title="Quitar comando"
                      onClick={() => setSelectedCommand(null)}
                      className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--cs-shell)]/65 text-[var(--cs-ink-3)] hover:text-[var(--cs-ink)]"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>

                <FloatingPortal id="cs-portal-root">
                  <AnimatePresence>
                    {selectOpen && (
                      <div
                        ref={(node) => {
                          selectMenuRef.current = node;
                          selectRefs.setFloating(node);
                        }}
                        style={selectFloatingStyles}
                        className="z-[110] w-[236px]"
                      >
                        <motion.div
                          initial={{
                            opacity: 0,
                            scale: 0.95,
                            y: selectPlacement.startsWith("top") ? 4 : -4
                          }}
                          animate={{ opacity: 1, scale: 1, y: 0 }}
                          exit={{
                            opacity: 0,
                            scale: 0.96,
                            y: selectPlacement.startsWith("top") ? 4 : -4
                          }}
                          transition={M3_SPRING_FAST}
                          className="os-squircle rounded-[22px] bg-[var(--cs-surface-high)] p-1.5"
                        >
                          <div
                            data-impeccable-list="true"
                            className="flex flex-col gap-0.5 overflow-y-auto p-0.5"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedCommand(null);
                                setSelectOpen(false);
                                textareaRef.current?.focus();
                              }}
                              className={`os-squircle flex w-full items-center justify-between rounded-[11px] px-2.5 py-1.5 text-left text-[11px] transition-none ${
                                !selectedCommand
                                  ? "bg-[var(--cs-surface-highest)] font-medium text-[var(--cs-ink)]"
                                  : "text-[var(--cs-ink-2)] hover:bg-[var(--cs-surface-highest)] hover:text-[var(--cs-ink)]"
                              }`}
                            >
                              <span>Comentario libre</span>
                              {!selectedCommand && (
                                <Check className="h-3 w-3 shrink-0 text-[var(--cs-primary)]" />
                              )}
                            </button>

                            <div className="mx-2 my-0.5 h-[1px] shrink-0 bg-[var(--cs-outline)]/45" />

                            {ELEMENT_COMMAND_OPTIONS.map((opt) => {
                              const active = selectedCommand === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => {
                                    setSelectedCommand(opt.id);
                                    setSelectOpen(false);
                                    textareaRef.current?.focus();
                                  }}
                                  className={`os-squircle flex w-full items-center justify-between gap-2 rounded-[11px] px-2.5 py-1.5 text-left transition-none ${
                                    active
                                      ? "bg-[var(--cs-primary)] text-[var(--cs-on-primary)]"
                                      : "text-[var(--cs-ink)] hover:bg-[var(--cs-surface-highest)]"
                                  }`}
                                >
                                  <div className="flex min-w-0 items-center gap-2">
                                    <span
                                      className={`font-mono text-[10.5px] font-semibold ${
                                        active ? "text-[var(--cs-on-primary)]" : "text-[var(--cs-primary)]"
                                      }`}
                                    >
                                      /{opt.id}
                                    </span>
                                    <span
                                      className={`truncate text-[11px] ${
                                        active
                                          ? "font-medium text-[var(--cs-on-primary)]"
                                          : "text-[var(--cs-ink-2)]"
                                      }`}
                                    >
                                      {opt.label}
                                    </span>
                                  </div>
                                  {active && <Check className="h-3 w-3 shrink-0" />}
                                </button>
                              );
                            })}
                          </div>
                        </motion.div>
                      </div>
                    )}
                  </AnimatePresence>
                </FloatingPortal>
              </div>
              )}

              <motion.button
                whileTap={{ scale: 0.9 }}
                type="submit"
                disabled={(!body.trim() && !selectedCommand) || submitting}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--cs-primary)] text-[var(--cs-on-primary)] transition hover:brightness-105 disabled:opacity-30"
              >
                <ArrowUp className="h-3.5 w-3.5 stroke-[2.4]" />
              </motion.button>
            </div>
          </form>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
