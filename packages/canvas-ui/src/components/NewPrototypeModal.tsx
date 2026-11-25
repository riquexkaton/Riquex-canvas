import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AppWindow, Check, Columns3, Sparkles, X } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import type { PrototypeMeta, ViewportPreset } from "@riquex/shared";
import { useCanvasStore } from "../store/canvasStore";
import { apiFetch } from "../lib/api";
import { M3_EASE_EFFECTS, M3_SPRING_FAST, M3_SPRING_SPATIAL } from "../lib/motion";
import { getVisibleDesignSkills, SkillSelect } from "./SkillSelect";
import { DesignSystemSelect } from "./DesignSystemSelect";

interface NewPrototypeModalProps {
  open: boolean;
  initialPos?: { x: number; y: number } | null;
  onClose: () => void;
}

type ModalMode = "ai" | "blank";

export function NewPrototypeModal({ open, initialPos, onClose }: NewPrototypeModalProps) {
  const {
    activeConversationId,
    designSkills,
    designSystems,
    activeSkillId,
    defaultSkillId,
    activeDesignSystemId,
    pinnedReferenceIds,
    upsertPrototype,
    requestFocusPrototype,
    setSettingsOpen,
    showToast
  } = useCanvasStore(
    useShallow((s) => ({
      activeConversationId: s.activeConversationId,
      designSkills: s.designSkills,
      designSystems: s.designSystems,
      activeSkillId: s.activeSkillId,
      defaultSkillId: s.defaultSkillId,
      activeDesignSystemId: s.activeDesignSystemId,
      pinnedReferenceIds: s.pinnedReferenceIds,
      upsertPrototype: s.upsertPrototype,
      requestFocusPrototype: s.requestFocusPrototype,
      setSettingsOpen: s.setSettingsOpen,
      showToast: s.showToast
    }))
  );

  const visibleSkills = useMemo(() => getVisibleDesignSkills(designSkills), [designSkills]);

  const [modalMode, setModalMode] = useState<ModalMode>(
    activeConversationId ? "ai" : "blank"
  );
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [brief, setBrief] = useState("");
  const [viewport, setViewport] = useState<Exclude<ViewportPreset, "custom">>("desktop");
  const [linkToChat, setLinkToChat] = useState(Boolean(activeConversationId));
  const [selectedSkillId, setSelectedSkillId] = useState<string | null>(
    activeSkillId ?? defaultSkillId
  );
  const [selectedDesignSystemId, setSelectedDesignSystemId] = useState<string | null>(
    activeDesignSystemId
  );
  const [compareMode, setCompareMode] = useState(false);
  const [compareSkillIds, setCompareSkillIds] = useState<Array<string | null>>([]);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (!open) return;
    const initial = activeSkillId ?? defaultSkillId ?? null;
    setSelectedSkillId(initial);
    setSelectedDesignSystemId(activeDesignSystemId);
    setModalMode(activeConversationId ? "ai" : "blank");
    setLinkToChat(Boolean(activeConversationId));
    setCompareMode(false);
    const seed: Array<string | null> = [];
    for (const s of visibleSkills.slice(0, 2)) {
      seed.push(s.id);
    }
    if (seed.length < 2) seed.push(null);
    setCompareSkillIds(seed);
  }, [
    open,
    activeConversationId,
    activeSkillId,
    defaultSkillId,
    activeDesignSystemId,
    visibleSkills
  ]);

  const toggleCompareSkill = (id: string | null) => {
    setCompareSkillIds((prev) => {
      const exists = prev.includes(id);
      if (exists) {
        if (prev.length <= 1) return prev;
        return prev.filter((x) => x !== id);
      }
      if (prev.length >= 3) {
        showToast("Puedes comparar hasta 3 skills a la vez", "info");
        return prev;
      }
      return [...prev, id];
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creating) return;

    if (modalMode === "ai") {
      if (!brief.trim()) return;
      if (!activeConversationId) {
        showToast("Vincula primero una conversación de Antigravity para diseñar con IA.", "warn");
        return;
      }
      setCreating(true);
      try {
        const skillIds = compareMode ? compareSkillIds : [selectedSkillId];
        const res = await apiFetch("api/prototypes/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: title.trim() || undefined,
            prompt: brief.trim(),
            viewport,
            x: initialPos?.x,
            y: initialPos?.y,
            conversationId: activeConversationId,
            skillIds,
            designSystemId: selectedDesignSystemId,
            pinnedReferenceIds
          })
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.dispatched) {
          if (Array.isArray(data.prototypes)) {
            for (const p of data.prototypes as PrototypeMeta[]) {
              upsertPrototype(p);
            }
            if (data.prototypes[0]) {
              requestFocusPrototype(data.prototypes[0].id);
            }
          }
          setTitle("");
          setBrief("");
          showToast(
            compareMode && skillIds.length > 1
              ? `Comparativa con ${skillIds.length} skills enviada a Antigravity`
              : "Diseño enviado a Antigravity",
            "success"
          );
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
      const chosenSkill =
        selectedSkillId ? designSkills.find((s) => s.id === selectedSkillId) ?? null : null;
      const chosenDs = selectedDesignSystemId
        ? designSystems.find((d) => d.id === selectedDesignSystemId) ?? null
        : null;
      const res = await apiFetch("api/prototypes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim() || undefined,
          viewport,
          x: initialPos?.x,
          y: initialPos?.y,
          linkedConversationId: linkToChat ? activeConversationId : null,
          designSkill: chosenSkill
            ? {
                id: chosenSkill.id,
                name: chosenSkill.name,
                skillFile: chosenSkill.skillFile,
                skillDir: chosenSkill.skillDir,
                source: chosenSkill.source
              }
            : null,
          designSystem: chosenDs
            ? {
                id: chosenDs.id,
                name: chosenDs.name,
                tokensFile: chosenDs.tokensFile,
                docFile: chosenDs.docFile,
                tokensUrl: chosenDs.tokensUrl,
                accentPreview: chosenDs.preview.accent
              }
            : null
        })
      });
      if (res.ok) {
        const created = (await res.json()) as PrototypeMeta;
        upsertPrototype(created);
        requestFocusPrototype(created.id);
        setTitle("");
        setDescription("");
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
                  {modalMode === "ai" ? (
                    <Sparkles className="h-4 w-4" />
                  ) : (
                    <AppWindow className="h-4 w-4" />
                  )}
                </span>
                <h3 className="text-[14px] font-medium text-[var(--cs-ink)]">Nuevo frame</h3>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--cs-ink-2)] transition-colors hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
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
                      active
                        ? "text-[var(--cs-on-primary)]"
                        : "text-[var(--cs-ink-2)] hover:text-[var(--cs-ink)]"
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
                <>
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
                        onKeyDown={(e) => {
                          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                            e.preventDefault();
                            void handleSubmit(e);
                          }
                        }}
                        placeholder="Ej. Portafolio minimalista para un arquitecto de sistemas, estética editorial…"
                        className="w-full resize-none bg-transparent text-[12.5px] leading-relaxed text-[var(--cs-ink)] placeholder-[var(--cs-ink-3)] outline-none"
                      />
                    </div>

                    <div className="os-squircle rounded-t-[6px] rounded-b-[18px] bg-[var(--cs-surface)] px-3.5 py-2">
                      <input
                        type="text"
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        placeholder="Título del frame (opcional, se genera del brief)"
                        className="w-full bg-transparent text-[12px] text-[var(--cs-ink)] placeholder-[var(--cs-ink-3)] outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="mb-1.5 flex items-center justify-between px-1">
                      <span className="text-[11px] font-medium text-[var(--cs-ink-2)]">
                        {compareMode ? "Comparar skills" : "Skill de diseño"}
                      </span>
                      <button
                        type="button"
                        onClick={() => setCompareMode((v) => !v)}
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium transition ${
                          compareMode
                            ? "bg-[var(--cs-secondary-container)] text-[var(--cs-on-secondary)]"
                            : "bg-[var(--cs-surface)] text-[var(--cs-ink-2)] hover:text-[var(--cs-ink)]"
                        }`}
                      >
                        <Columns3 className="h-3 w-3" />
                        <span>{compareMode ? "Comparando lado a lado" : "Comparar varias"}</span>
                      </button>
                    </div>

                    {!compareMode ? (
                      <SkillSelect
                        value={selectedSkillId}
                        onChange={setSelectedSkillId}
                        placement="bottom-start"
                        onOpenManage={() => {
                          onClose();
                          setSettingsOpen(true, "skills");
                        }}
                      />
                    ) : (
                      <div className="os-squircle flex flex-col gap-1 rounded-[18px] bg-[var(--cs-surface)] p-2">
                        {visibleSkills.map((skill) => {
                          const checked = compareSkillIds.includes(skill.id);
                          return (
                            <button
                              key={skill.id}
                              type="button"
                              onClick={() => toggleCompareSkill(skill.id)}
                              className={`os-squircle flex items-center justify-between gap-2 rounded-[12px] px-2.5 py-1.5 text-left transition ${
                                checked
                                  ? "bg-[var(--cs-secondary-container)] text-[var(--cs-on-secondary)]"
                                  : "text-[var(--cs-ink-2)] hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                              }`}
                            >
                              <span className="truncate text-[11.5px] font-medium">
                                {skill.name}
                              </span>
                              <span
                                className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-[5px] border ${
                                  checked
                                    ? "border-transparent bg-[var(--cs-primary)] text-[var(--cs-on-primary)]"
                                    : "border-[var(--cs-outline)]"
                                }`}
                              >
                                {checked && <Check className="h-3 w-3 stroke-[2.6]" />}
                              </span>
                            </button>
                          );
                        })}
                        <button
                          type="button"
                          onClick={() => toggleCompareSkill(null)}
                          className={`os-squircle flex items-center justify-between gap-2 rounded-[12px] px-2.5 py-1.5 text-left transition ${
                            compareSkillIds.includes(null)
                              ? "bg-[var(--cs-secondary-container)] text-[var(--cs-on-secondary)]"
                              : "text-[var(--cs-ink-2)] hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                          }`}
                        >
                          <span className="truncate text-[11.5px] font-medium">
                            Libre (sin skill)
                          </span>
                          <span
                            className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-[5px] border ${
                              compareSkillIds.includes(null)
                                ? "border-transparent bg-[var(--cs-primary)] text-[var(--cs-on-primary)]"
                                : "border-[var(--cs-outline)]"
                            }`}
                          >
                            {compareSkillIds.includes(null) && (
                              <Check className="h-3 w-3 stroke-[2.6]" />
                            )}
                          </span>
                        </button>
                        <p className="px-1 pt-0.5 text-[10px] text-[var(--cs-ink-3)]">
                          Elige hasta 3 skills para generar el mismo brief lado a lado.
                        </p>
                      </div>
                    )}
                  </div>

                  <div>
                    <span className="mb-1.5 block px-1 text-[11px] font-medium text-[var(--cs-ink-2)]">
                      Design System (opcional)
                    </span>
                    <DesignSystemSelect
                      value={selectedDesignSystemId}
                      onChange={setSelectedDesignSystemId}
                      placement="bottom-start"
                      onBeforeCreate={onClose}
                    />
                  </div>
                </>
              ) : (
                <>
                  <div className="flex flex-col gap-1">
                    <div className="os-squircle rounded-t-[18px] rounded-b-[6px] bg-[var(--cs-surface)] px-3.5 py-2.5">
                      <label className="mb-1 block text-[10.5px] font-medium text-[var(--cs-ink-2)]">
                        Título
                      </label>
                      <input
                        type="text"
                        required
                        autoFocus
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        placeholder="Ej. Checkout Flow v2"
                        className="w-full bg-transparent text-[13px] text-[var(--cs-ink)] placeholder-[var(--cs-ink-3)] outline-none"
                      />
                    </div>

                    <div className="os-squircle rounded-t-[6px] rounded-b-[18px] bg-[var(--cs-surface)] px-3.5 py-2.5">
                      <label className="mb-1 block text-[10.5px] font-medium text-[var(--cs-ink-2)]">
                        Descripción (opcional)
                      </label>
                      <input
                        type="text"
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        placeholder="Breve objetivo del prototipo…"
                        className="w-full bg-transparent text-[12.5px] text-[var(--cs-ink)] placeholder-[var(--cs-ink-3)] outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <span className="mb-1.5 block px-1 text-[11px] font-medium text-[var(--cs-ink-2)]">
                      Skill asignada al frame
                    </span>
                    <SkillSelect
                      value={selectedSkillId}
                      onChange={setSelectedSkillId}
                      placement="bottom-start"
                      onOpenManage={() => {
                        onClose();
                        setSettingsOpen(true, "skills");
                      }}
                    />
                  </div>
                </>
              )}

              <div>
                <span className="mb-1.5 block px-1 text-[11px] font-medium text-[var(--cs-ink-2)]">
                  Viewport inicial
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
                          active
                            ? "text-[var(--cs-on-primary)]"
                            : "text-[var(--cs-ink-2)] hover:text-[var(--cs-ink)]"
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

              {modalMode === "blank" && activeConversationId && (
                <div className="os-squircle flex items-center justify-between rounded-[18px] bg-[var(--cs-surface)] px-3.5 py-2.5">
                  <span className="text-[12px] font-medium text-[var(--cs-ink)]">
                    Vincular a esta conversación
                  </span>
                  <button
                    type="button"
                    onClick={() => setLinkToChat(!linkToChat)}
                    className={`flex h-6 w-11 items-center rounded-full p-0.5 transition-colors ${
                      linkToChat
                        ? "justify-end bg-[var(--cs-primary)]"
                        : "justify-start bg-[var(--cs-surface-highest)]"
                    }`}
                  >
                    <motion.span
                      layout
                      transition={M3_SPRING_FAST}
                      className={`h-5 w-5 rounded-full ${
                        linkToChat ? "bg-[var(--cs-on-primary)]" : "bg-[var(--cs-ink-2)]"
                      }`}
                    />
                  </button>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-full bg-[var(--cs-surface-high)] px-4 py-2 text-[12px] font-medium text-[var(--cs-ink)] transition hover:bg-[var(--cs-surface-highest)]"
                >
                  Cancelar
                </button>
                <motion.button
                  whileTap={{ scale: 0.94 }}
                  type="submit"
                  disabled={
                    creating ||
                    (modalMode === "ai"
                      ? !brief.trim() || !activeConversationId || (compareMode && compareSkillIds.length === 0)
                      : !title.trim())
                  }
                  className="rounded-full bg-[var(--cs-primary)] px-5 py-2 text-[12px] font-medium text-[var(--cs-on-primary)] transition hover:brightness-105 disabled:opacity-35"
                >
                  {creating
                    ? "Creando…"
                    : modalMode === "ai"
                      ? compareMode && compareSkillIds.length > 1
                        ? `Comparar (${compareSkillIds.length} frames)`
                        : "Crear y diseñar"
                      : "Crear en Canvas"}
                </motion.button>
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
