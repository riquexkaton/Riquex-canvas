import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowRight,
  Check,
  ChevronDown,
  HelpCircle,
  Loader2,
  Palette,
  SkipForward,
  Sparkles,
  AppWindow,
  X
} from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import type { ClarificationAnswer, ClarificationSession } from "@riquex/shared";
import { useCanvasStore } from "../store/canvasStore";
import { apiFetch } from "../lib/api";
import { M3_SPRING_FAST } from "../lib/motion";

const TARGET_BADGE: Record<
  ClarificationSession["targetKind"],
  { label: string; icon: typeof AppWindow }
> = {
  frame: { label: "Frame", icon: AppWindow },
  "design-system": { label: "Design System", icon: Palette },
  skill: { label: "Skill", icon: Sparkles }
};

export function ClarificationModal() {
  const { clarifications, upsertClarification, removeClarification, showToast } =
    useCanvasStore(
      useShallow((s) => ({
        clarifications: s.clarifications,
        upsertClarification: s.upsertClarification,
        removeClarification: s.removeClarification,
        showToast: s.showToast
      }))
    );

  const activeSession = useMemo(
    () => clarifications.find((c) => c.status === "pending") ?? null,
    [clarifications]
  );

  const [minimized, setMinimized] = useState(false);
  const [selectedMap, setSelectedMap] = useState<Record<string, string[]>>({});
  const [customMap, setCustomMap] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  // Reset form state when a new clarification session arrives
  useEffect(() => {
    if (!activeSession) {
      setSelectedMap({});
      setCustomMap({});
      setMinimized(false);
      return;
    }
    setSelectedMap({});
    setCustomMap({});
    setMinimized(false);
  }, [activeSession?.id]);

  if (!activeSession) return null;

  const badge = TARGET_BADGE[activeSession.targetKind] ?? TARGET_BADGE.frame;
  const BadgeIcon = badge.icon;

  const toggleOption = (qId: string, optId: string, multi: boolean) => {
    setSelectedMap((prev) => {
      const curr = prev[qId] ?? [];
      if (multi) {
        return {
          ...prev,
          [qId]: curr.includes(optId)
            ? curr.filter((x) => x !== optId)
            : [...curr, optId]
        };
      }
      return {
        ...prev,
        [qId]: curr[0] === optId ? [] : [optId]
      };
    });
  };

  const canSubmit = activeSession.questions.every((q) => {
    if (!q.required) return true;
    const sel = selectedMap[q.id] ?? [];
    const custom = (customMap[q.id] ?? "").trim();
    return sel.length > 0 || custom.length > 0;
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !canSubmit) return;
    setSubmitting(true);
    try {
      const answers: ClarificationAnswer[] = activeSession.questions.map((q) => {
        const ids = selectedMap[q.id] ?? [];
        const labels = ids
          .map((id) => q.options.find((o) => o.id === id)?.label ?? id)
          .filter(Boolean);
        const customText = (customMap[q.id] ?? "").trim() || undefined;
        return {
          questionId: q.id,
          question: q.question,
          selectedOptionIds: ids,
          selectedLabels: labels,
          customText
        };
      });

      const res = await apiFetch(
        `api/clarifications/${encodeURIComponent(activeSession.id)}/answer`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ answers })
        }
      );
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.clarification) {
        upsertClarification(data.clarification as ClarificationSession);
        showToast("Respuestas enviadas — Antigravity continúa diseñando…", "success");
      } else {
        showToast(data.reason || data.error || "No se pudieron enviar las respuestas.", "warn");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSkip = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const res = await apiFetch(
        `api/clarifications/${encodeURIComponent(activeSession.id)}/skip`,
        { method: "POST" }
      );
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.clarification) {
        upsertClarification(data.clarification as ClarificationSession);
        showToast("Antigravity decidirá la dirección y empezará ahora…", "info");
      } else {
        showToast(data.reason || data.error || "No se pudo continuar.", "warn");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleDismiss = async () => {
    if (submitting) return;
    const res = await apiFetch(
      `api/clarifications/${encodeURIComponent(activeSession.id)}`,
      { method: "DELETE" }
    );
    if (res.ok) {
      removeClarification(activeSession.id);
    }
  };

  if (minimized) {
    return (
      <motion.button
        type="button"
        initial={{ opacity: 0, y: 12, scale: 0.94 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={M3_SPRING_FAST}
        onClick={() => setMinimized(false)}
        className="os-squircle fixed bottom-16 right-5 z-[95] flex items-center gap-2 rounded-full border border-[var(--cs-primary)]/40 bg-[var(--cs-shell)] px-3.5 py-2 text-[11.5px] font-medium text-[var(--cs-ink)] shadow-lg transition hover:bg-[var(--cs-surface-high)]"
      >
        <span className="h-2 w-2 animate-pulse rounded-full bg-[var(--cs-primary)]" />
        <HelpCircle className="h-3.5 w-3.5 text-[var(--cs-primary)]" />
        <span>Antigravity tiene {activeSession.questions.length} preguntas</span>
      </motion.button>
    );
  }

  return (
    <AnimatePresence>
      <motion.div
        key={activeSession.id}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-[95] flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
      >
        <motion.form
          onSubmit={handleSubmit}
          initial={{ opacity: 0, scale: 0.95, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 8 }}
          transition={M3_SPRING_FAST}
          className="os-squircle flex max-h-[84vh] w-full max-w-[540px] flex-col overflow-hidden rounded-[28px] bg-[var(--cs-shell)] text-[var(--cs-ink)] shadow-2xl"
        >
          {/* Header */}
          <div className="flex items-start justify-between gap-3 border-b border-[var(--cs-outline)]/60 px-5 py-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--cs-primary)]/15 px-2 py-0.5 text-[10px] font-semibold text-[var(--cs-primary)]">
                  <BadgeIcon className="h-2.5 w-2.5" />
                  {badge.label}
                </span>
                <span className="text-[10.5px] text-[var(--cs-ink-3)]">
                  Brief guiado · {activeSession.questions.length}{" "}
                  {activeSession.questions.length === 1 ? "pregunta" : "preguntas"}
                </span>
              </div>
              <h2 className="mt-1.5 text-[14.5px] font-semibold leading-snug text-[var(--cs-ink)]">
                {activeSession.title}
              </h2>
              {activeSession.context && (
                <p className="mt-0.5 text-[11.5px] leading-relaxed text-[var(--cs-ink-2)]">
                  {activeSession.context}
                </p>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                title="Minimizar para ver el canvas"
                onClick={() => setMinimized(true)}
                className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--cs-ink-2)] transition hover:bg-[var(--cs-surface)] hover:text-[var(--cs-ink)]"
              >
                <ChevronDown className="h-4 w-4" />
              </button>
              <button
                type="button"
                title="Descartar"
                onClick={() => void handleDismiss()}
                className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--cs-ink-2)] transition hover:bg-[var(--cs-surface)] hover:text-[var(--cs-ink)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Questions */}
          <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
            {activeSession.questions.map((q, idx) => {
              const selected = selectedMap[q.id] ?? [];
              const customVal = customMap[q.id] ?? "";
              const isMulti = q.type === "multi";
              const isTextOnly = q.type === "text" || q.options.length === 0;

              return (
                <div
                  key={q.id}
                  className="os-squircle rounded-[18px] bg-[var(--cs-surface)] p-3.5"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="text-[12.5px] font-medium text-[var(--cs-ink)]">
                      <span className="mr-1.5 text-[11px] font-semibold text-[var(--cs-primary)]">
                        {idx + 1}.
                      </span>
                      {q.question}
                    </p>
                    {isMulti && (
                      <span className="shrink-0 text-[9.5px] text-[var(--cs-ink-3)]">
                        Varias opciones
                      </span>
                    )}
                  </div>

                  {!isTextOnly && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {q.options.map((opt) => {
                        const active = selected.includes(opt.id);
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => toggleOption(q.id, opt.id, isMulti)}
                            className={`os-squircle flex items-center gap-2 rounded-[12px] border px-3 py-1.5 text-left text-[11.5px] transition ${
                              active
                                ? "border-[var(--cs-primary)] bg-[var(--cs-primary)]/15 font-medium text-[var(--cs-ink)]"
                                : "border-[var(--cs-outline)]/60 bg-[var(--cs-shell)]/60 text-[var(--cs-ink-2)] hover:border-[var(--cs-outline-strong)] hover:text-[var(--cs-ink)]"
                            }`}
                          >
                            {opt.swatch && (
                              <span
                                className="h-3 w-3 shrink-0 rounded-full border border-white/20"
                                style={{ backgroundColor: opt.swatch }}
                              />
                            )}
                            <span className="min-w-0">
                              <span className="block leading-tight">{opt.label}</span>
                              {opt.hint && (
                                <span className="block text-[9.5px] font-normal text-[var(--cs-ink-3)]">
                                  {opt.hint}
                                </span>
                              )}
                            </span>
                            {active && (
                              <Check className="h-3 w-3 shrink-0 text-[var(--cs-primary)]" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {(isTextOnly || q.allowCustom) && (
                    <input
                      type="text"
                      value={customVal}
                      onChange={(e) =>
                        setCustomMap((prev) => ({ ...prev, [q.id]: e.target.value }))
                      }
                      placeholder={
                        q.placeholder ||
                        (isTextOnly ? "Escribe tu respuesta…" : "Otra respuesta o detalle opcional…")
                      }
                      className="os-squircle mt-2.5 w-full rounded-[12px] border border-[var(--cs-outline)]/70 bg-[var(--cs-shell)]/70 px-3 py-2 text-[11.5px] text-[var(--cs-ink)] placeholder-[var(--cs-ink-3)] outline-none transition focus:border-[var(--cs-primary)]"
                    />
                  )}
                </div>
              );
            })}
          </div>

          {/* Footer */}
          <div className="flex items-center justify-between gap-2 border-t border-[var(--cs-outline)]/60 px-5 py-3.5">
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleSkip()}
              className="os-squircle inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11.5px] font-medium text-[var(--cs-ink-2)] transition hover:bg-[var(--cs-surface)] hover:text-[var(--cs-ink)] disabled:opacity-40"
            >
              <SkipForward className="h-3.5 w-3.5" />
              <span>Decide tú (saltar)</span>
            </button>

            <button
              type="submit"
              disabled={!canSubmit || submitting}
              className="os-squircle inline-flex items-center gap-1.5 rounded-full bg-[var(--cs-primary)] px-4 py-1.5 text-[11.5px] font-semibold text-[var(--cs-on-primary)] transition hover:brightness-105 disabled:opacity-40"
            >
              {submitting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <>
                  <span>Continuar con mi diseño</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </>
              )}
            </button>
          </div>
        </motion.form>
      </motion.div>
    </AnimatePresence>
  );
}
