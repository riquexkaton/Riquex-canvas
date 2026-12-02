import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AppWindow, Sparkles, X } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import type { PrototypeMeta, ViewportPreset } from "@riquex/shared";
import { useCanvasStore } from "../store/canvasStore";
import { apiFetch } from "../lib/api";
import { M3_EASE_EFFECTS, M3_SPRING_FAST, M3_SPRING_SPATIAL } from "../lib/motion";

interface NewPrototypeModalProps {
  open: boolean;
  initialPos?: { x: number; y: number } | null;
  onClose: () => void;
}

type ModalMode = "ai" | "blank";

export function NewPrototypeModal({ open, initialPos, onClose }: NewPrototypeModalProps) {
  const {
    activeConversationId,
    agentapiAvailable,
    upsertPrototype,
    requestFocusPrototype,
    showToast
  } = useCanvasStore(
    useShallow((s) => ({
      activeConversationId: s.activeConversationId,
      agentapiAvailable: s.agentapiAvailable,
      upsertPrototype: s.upsertPrototype,
      requestFocusPrototype: s.requestFocusPrototype,
      showToast: s.showToast
    }))
  );

  const canUseAi = Boolean(activeConversationId || agentapiAvailable);
  const [modalMode, setModalMode] = useState<ModalMode>(canUseAi ? "ai" : "blank");
  const [title, setTitle] = useState("");
  const [brief, setBrief] = useState("");
  const [viewport, setViewport] = useState<Exclude<ViewportPreset, "custom">>("desktop");
  const [interactive, setInteractive] = useState(true);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (!open) return;
    setModalMode(canUseAi ? "ai" : "blank");
  }, [open, canUseAi]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creating) return;

    if (modalMode === "ai") {
      if (!brief.trim()) return;
      setCreating(true);
      try {
        const res = await apiFetch("api/prompt", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: title.trim() || undefined,
            prompt: brief.trim(),
            viewport,
            interactive,
            intentMode: "create",
            x: initialPos?.x,
            y: initialPos?.y,
            conversationId: activeConversationId
          })
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.dispatched) {
          if (data.prototype) {
            upsertPrototype(data.prototype as PrototypeMeta);
            requestFocusPrototype(data.prototype.id);
          }
          setTitle("");
          setBrief("");
          showToast("Generando diseño…", "success");
          onClose();
        } else {
          showToast(data.reason || "No se pudo iniciar el diseño.", "warn");
        }
      } finally {
        setCreating(false);
      }
      return;
    }

    if (!title.trim()) return;
    setCreating(true);
    try {
      const res = await apiFetch("api/prototypes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          viewport,
          interactive,
          x: initialPos?.x,
          y: initialPos?.y,
          linkedConversationId: activeConversationId
        })
      });
      if (res.ok) {
        const created = (await res.json()) as PrototypeMeta;
        upsertPrototype(created);
        requestFocusPrototype(created.id);
        setTitle("");
        showToast(`Frame "${created.title}" creado`, "success");
        onClose();
      }
    } finally {
      setCreating(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="new-proto-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={M3_EASE_EFFECTS}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
        >
          <motion.div
            key="new-proto-card"
            initial={{ opacity: 0, scale: 0.92, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 8 }}
            transition={M3_SPRING_SPATIAL}
            className="os-squircle w-full max-w-md overflow-hidden rounded-[28px] bg-[var(--cs-shell)] p-5"
          >
            <div className="mb-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--cs-surface)] text-[var(--cs-primary)]">
                  {modalMode === "ai" ? <Sparkles className="h-4 w-4" /> : <AppWindow className="h-4 w-4" />}
                </span>
                <h3 className="text-[14px] font-medium text-[var(--cs-ink)]">Nuevo frame</h3>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--cs-ink-2)] hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mb-4 grid grid-cols-2 gap-1 rounded-full bg-[var(--cs-surface)] p-1">
              {(
                [
                  { id: "ai", label: "Diseñar con IA" },
                  { id: "blank", label: "Frame en blanco" }
                ] as const
              ).map((tab) => {
                const active = modalMode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setModalMode(tab.id)}
                    className={`relative rounded-full py-1.5 text-[11.5px] font-medium transition-colors ${
                      active ? "text-[var(--cs-on-primary)]" : "text-[var(--cs-ink-2)] hover:text-[var(--cs-ink)]"
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="new-proto-mode"
                        transition={M3_SPRING_FAST}
                        className="absolute inset-0 rounded-full bg-[var(--cs-primary)]"
                      />
                    )}
                    <span className="relative z-10">{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <form onSubmit={handleSubmit} className="space-y-3.5">
              {modalMode === "ai" ? (
                <div className="flex flex-col gap-1">
                  <div className="os-squircle rounded-t-[18px] rounded-b-[6px] bg-[var(--cs-surface)] px-3.5 py-2.5">
                    <label className="mb-1 block text-[10.5px] font-medium text-[var(--cs-ink-2)]">
                      ¿Qué quieres diseñar?
                    </label>
                    <textarea
                      rows={3}
                      required
                      autoFocus
                      value={brief}
                      onChange={(e) => setBrief(e.target.value)}
                      placeholder="Ej. Dashboard financiero oscuro con 4 KPIs, gráfica de ingresos y tabla de transacciones…"
                      className="w-full resize-none bg-transparent text-[12.5px] leading-relaxed text-[var(--cs-ink)] placeholder-[var(--cs-ink-3)] outline-none"
                    />
                  </div>
                  <div className="os-squircle rounded-t-[6px] rounded-b-[18px] bg-[var(--cs-surface)] px-3.5 py-2">
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="Título (opcional)"
                      className="w-full bg-transparent text-[12px] text-[var(--cs-ink)] placeholder-[var(--cs-ink-3)] outline-none"
                    />
                  </div>
                </div>
              ) : (
                <div className="os-squircle rounded-[18px] bg-[var(--cs-surface)] px-3.5 py-2.5">
                  <label className="mb-1 block text-[10.5px] font-medium text-[var(--cs-ink-2)]">
                    Título
                  </label>
                  <input
                    type="text"
                    required
                    autoFocus
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Ej. Landing SaaS"
                    className="w-full bg-transparent text-[13px] text-[var(--cs-ink)] placeholder-[var(--cs-ink-3)] outline-none"
                  />
                </div>
              )}

              <div>
                <span className="mb-1.5 block px-1 text-[11px] font-medium text-[var(--cs-ink-2)]">
                  Viewport
                </span>
                <div className="grid grid-cols-3 gap-1 rounded-full bg-[var(--cs-surface)] p-1">
                  {(["desktop", "tablet", "mobile"] as const).map((v) => {
                    const active = viewport === v;
                    return (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setViewport(v)}
                        className={`relative rounded-full py-1.5 text-[11.5px] font-medium capitalize transition-colors ${
                          active ? "text-[var(--cs-on-primary)]" : "text-[var(--cs-ink-2)] hover:text-[var(--cs-ink)]"
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="new-proto-vp"
                            transition={M3_SPRING_FAST}
                            className="absolute inset-0 rounded-full bg-[var(--cs-primary)]"
                          />
                        )}
                        <span className="relative z-10">{v}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <span className="mb-1.5 block px-1 text-[11px] font-medium text-[var(--cs-ink-2)]">
                  Vista del frame
                </span>
                <div className="grid grid-cols-2 gap-1 rounded-full bg-[var(--cs-surface)] p-1">
                  {(
                    [
                      { id: true, label: "Interactivo (viewport)" },
                      { id: false, label: "Estático (página completa)" }
                    ] as const
                  ).map((opt) => {
                    const active = interactive === opt.id;
                    return (
                      <button
                        key={String(opt.id)}
                        type="button"
                        onClick={() => setInteractive(opt.id)}
                        className={`relative rounded-full py-1.5 text-[11px] font-medium transition-colors ${
                          active ? "text-[var(--cs-on-primary)]" : "text-[var(--cs-ink-2)] hover:text-[var(--cs-ink)]"
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="new-proto-interactive"
                            transition={M3_SPRING_FAST}
                            className="absolute inset-0 rounded-full bg-[var(--cs-primary)]"
                          />
                        )}
                        <span className="relative z-10">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-full bg-[var(--cs-surface-high)] px-4 py-2 text-[12px] font-medium text-[var(--cs-ink)] hover:bg-[var(--cs-surface-highest)]"
                >
                  Cancelar
                </button>
                <motion.button
                  whileTap={{ scale: 0.94 }}
                  type="submit"
                  disabled={creating || (modalMode === "ai" ? !brief.trim() || !canUseAi : !title.trim())}
                  className="rounded-full bg-[var(--cs-primary)] px-5 py-2 text-[12px] font-medium text-[var(--cs-on-primary)] transition hover:brightness-105 disabled:opacity-35"
                >
                  {creating ? "Creando…" : modalMode === "ai" ? "Crear y diseñar" : "Crear frame"}
                </motion.button>
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
