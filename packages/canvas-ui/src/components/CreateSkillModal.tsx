import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AppWindow,
  FileCode2,
  Globe,
  Loader2,
  Save,
  Sparkles,
  Trash2,
  X
} from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import type { DesignSkillDescriptor, SkillsResponse } from "@riquex/shared";
import { useCanvasStore } from "../store/canvasStore";
import { apiFetch } from "../lib/api";
import { M3_SPRING_FAST } from "../lib/motion";
import { confirmDeleteCustomSkill } from "../lib/resourceActions";

export function CreateSkillModal() {
  const {
    skillModal,
    prototypes,
    activeConversationId,
    setSkillModal,
    setSkillsState,
    setActiveSkillId,
    showToast
  } = useCanvasStore(
    useShallow((s) => ({
      skillModal: s.skillModal,
      prototypes: s.prototypes,
      activeConversationId: s.activeConversationId,
      setSkillModal: s.setSkillModal,
      setSkillsState: s.setSkillsState,
      setActiveSkillId: s.setActiveSkillId,
      showToast: s.showToast
    }))
  );

  // Create state
  const [origin, setOrigin] = useState<"prompt" | "frame" | "manual">("prompt");
  const [name, setName] = useState("");
  const [prompt, setPrompt] = useState("");
  const [markdown, setMarkdown] = useState("");
  const [sourcePrototypeId, setSourcePrototypeId] = useState<string>("");
  const [setAsDefault, setSetAsDefault] = useState(false);
  const [exportGlobal, setExportGlobal] = useState(false);

  // Edit state
  const [editingSkill, setEditingSkill] = useState<DesignSkillDescriptor | null>(null);
  const [loadingContent, setLoadingContent] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!skillModal) return;
    setSaving(false);

    if (skillModal.mode === "create") {
      setEditingSkill(null);
      const initialOrigin = skillModal.origin ?? "prompt";
      setOrigin(initialOrigin);
      const initialProto =
        skillModal.sourcePrototypeId ?? prototypes[0]?.id ?? "";
      setSourcePrototypeId(initialProto);
      const protoTitle = prototypes.find((p) => p.id === initialProto)?.title;
      setName(
        initialOrigin === "frame" && protoTitle
          ? `Estilo ${protoTitle.replace(/\s+—.*$/, "").trim()}`
          : ""
      );
      setPrompt("");
      setMarkdown("");
      setSetAsDefault(false);
      setExportGlobal(false);
      return;
    }

    // Edit mode
    setLoadingContent(true);
    void apiFetch(`api/skills/${encodeURIComponent(skillModal.skillId)}/content`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { skill: DesignSkillDescriptor; markdown: string } | null) => {
        if (data) {
          setEditingSkill(data.skill);
          setMarkdown(data.markdown);
        }
      })
      .finally(() => setLoadingContent(false));
  }, [skillModal, prototypes]);

  useEffect(() => {
    if (!skillModal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSkillModal(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [skillModal, setSkillModal]);

  const close = () => setSkillModal(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || !name.trim()) return;
    if (origin === "prompt" && !prompt.trim()) {
      showToast("Describe la estética o reglas de tu skill.", "warn");
      return;
    }
    if (origin === "frame" && !sourcePrototypeId) {
      showToast("Selecciona un frame existente para extraer la skill.", "warn");
      return;
    }
    if (origin === "manual" && !markdown.trim()) {
      showToast("Escribe o pega el contenido Markdown de tu skill.", "warn");
      return;
    }

    setSaving(true);
    try {
      const res = await apiFetch("api/skills/custom", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          origin,
          prompt: prompt.trim() || undefined,
          markdown: origin === "manual" ? markdown : undefined,
          sourcePrototypeId: origin === "frame" ? sourcePrototypeId : null,
          conversationId: activeConversationId,
          setAsDefault,
          exportGlobal
        })
      });
      const data = await res.json().catch(() => ({}));
      if (data.state) {
        setSkillsState(data.state as SkillsResponse);
      }
      if (res.ok && data.skill) {
        if (setAsDefault) {
          setActiveSkillId(data.skill.id);
        }
        showToast(
          origin === "manual"
            ? `Skill "${data.skill.name}" creada y lista`
            : `Antigravity está redactando "${data.skill.name}"…`,
          "success"
        );
        close();
      } else {
        showToast(data.reason || data.error || "No se pudo crear la skill.", "warn");
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!editingSkill || !editingSkill.isCustom || saving) return;
    setSaving(true);
    try {
      const res = await apiFetch(`api/skills/${encodeURIComponent(editingSkill.id)}/content`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ markdown })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        if (data.state) setSkillsState(data.state as SkillsResponse);
        showToast(`Skill "${editingSkill.name}" guardada`, "success");
        close();
      } else {
        showToast(data.error || "No se pudo guardar la skill.", "warn");
      }
    } finally {
      setSaving(false);
    }
  };

  const handleExportGlobal = async () => {
    if (!editingSkill) return;
    const res = await apiFetch(`api/skills/${encodeURIComponent(editingSkill.id)}/export-global`, {
      method: "POST"
    });
    const data = await res.json().catch(() => ({}));
    showToast(data.message || (res.ok ? "Exportada a global" : "Error al exportar"), res.ok ? "success" : "warn");
  };

  const handleDelete = () => {
    if (!editingSkill || !editingSkill.isCustom) return;
    confirmDeleteCustomSkill(editingSkill, {
      onDeleted: () => close()
    });
  };

  return (
    <AnimatePresence>
      {skillModal && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={close}
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/55 p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 6 }}
            transition={M3_SPRING_FAST}
            onClick={(e) => e.stopPropagation()}
            className="os-squircle w-full max-w-[540px] rounded-[28px] bg-[var(--cs-shell)] p-5 text-[var(--cs-ink)]"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-[var(--cs-primary)]" />
                <h2 className="text-[14px] font-semibold">
                  {skillModal.mode === "create"
                    ? "Nueva Skill de Diseño"
                    : editingSkill?.name || "Editar Skill"}
                </h2>
              </div>
              <button
                type="button"
                onClick={close}
                className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--cs-ink-2)] hover:bg-[var(--cs-surface)] hover:text-[var(--cs-ink)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {skillModal.mode === "create" ? (
              <form onSubmit={handleCreate} className="mt-4 flex flex-col gap-3.5">
                {/* Origin segmented control */}
                <div className="os-squircle grid grid-cols-3 gap-1 rounded-[16px] bg-[var(--cs-surface)] p-1">
                  {(
                    [
                      { id: "prompt" as const, label: "Desde Prompt", icon: Sparkles },
                      { id: "frame" as const, label: "Desde Frame", icon: AppWindow },
                      { id: "manual" as const, label: "Manual (MD)", icon: FileCode2 }
                    ] as const
                  ).map(({ id, label, icon: Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setOrigin(id)}
                      className={`os-squircle flex items-center justify-center gap-1.5 rounded-[12px] py-2 text-[11.5px] font-medium transition ${
                        origin === id
                          ? "bg-[var(--cs-primary)] text-[var(--cs-on-primary)]"
                          : "text-[var(--cs-ink-2)] hover:text-[var(--cs-ink)]"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>

                <div>
                  <label className="mb-1.5 block text-[11px] font-medium text-[var(--cs-ink-2)]">
                    Nombre de la skill
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Ej. Neo-Editorial Suizo, Fintech Oscuro, Brutalismo Manga…"
                    className="os-squircle w-full rounded-[14px] bg-[var(--cs-surface)] px-3.5 py-2.5 text-[13px] text-[var(--cs-ink)] placeholder:text-[var(--cs-ink-3)] outline-none focus:bg-[var(--cs-surface-high)]"
                  />
                </div>

                {origin === "frame" && (
                  <div>
                    <label className="mb-1.5 block text-[11px] font-medium text-[var(--cs-ink-2)]">
                      Frame origen
                    </label>
                    {prototypes.length === 0 ? (
                      <div className="os-squircle rounded-[14px] bg-[var(--cs-surface)] px-3.5 py-2.5 text-[12px] text-[var(--cs-ink-3)]">
                        No hay frames en el canvas todavía.
                      </div>
                    ) : (
                      <select
                        value={sourcePrototypeId}
                        onChange={(e) => setSourcePrototypeId(e.target.value)}
                        className="os-squircle w-full rounded-[14px] bg-[var(--cs-surface)] px-3.5 py-2.5 text-[12.5px] text-[var(--cs-ink)] outline-none"
                      >
                        {prototypes.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.title}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                )}

                {origin === "manual" ? (
                  <div>
                    <label className="mb-1.5 block text-[11px] font-medium text-[var(--cs-ink-2)]">
                      Instrucciones Markdown (SKILL.md)
                    </label>
                    <textarea
                      rows={8}
                      value={markdown}
                      onChange={(e) => setMarkdown(e.target.value)}
                      placeholder={"# Filosofía visual\n- Contraste alto, cero gradientes genéricos…\n\n# Tipografía\n- ..."}
                      className="os-squircle w-full resize-y rounded-[16px] bg-[var(--cs-surface)] px-3.5 py-3 font-mono text-[12px] leading-relaxed text-[var(--cs-ink)] placeholder:text-[var(--cs-ink-3)] outline-none focus:bg-[var(--cs-surface-high)]"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="mb-1.5 block text-[11px] font-medium text-[var(--cs-ink-2)]">
                      {origin === "frame"
                        ? "Notas adicionales (opcional — qué conservar o reforzar)"
                        : "Describe la estética, reglas tipográficas, composición y anti-patrones"}
                    </label>
                    <textarea
                      rows={4}
                      value={prompt}
                      onChange={(e) => setPrompt(e.target.value)}
                      placeholder={
                        origin === "frame"
                          ? "Ej. Conserva el contraste editorial y el ritmo asimétrico, pero permite usarla también en dashboards…"
                          : "Ej. Interfaz técnica inspirada en instrumentos de audio Teenage Engineering: grillas visibles, acentos naranja señal, cero sombras, tipografía mono…"
                      }
                      className="os-squircle w-full resize-none rounded-[16px] bg-[var(--cs-surface)] px-3.5 py-3 text-[13px] leading-relaxed text-[var(--cs-ink)] placeholder:text-[var(--cs-ink-3)] outline-none focus:bg-[var(--cs-surface-high)]"
                    />
                  </div>
                )}

                <div className="os-squircle flex flex-col gap-2 rounded-[16px] bg-[var(--cs-surface)] px-3.5 py-2.5 text-[11.5px] text-[var(--cs-ink-2)]">
                  <label className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={setAsDefault}
                      onChange={(e) => setSetAsDefault(e.target.checked)}
                      className="accent-[var(--cs-primary)]"
                    />
                    <span>Establecer como skill por defecto en el canvas</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={exportGlobal}
                      onChange={(e) => setExportGlobal(e.target.checked)}
                      className="accent-[var(--cs-primary)]"
                    />
                    <span>Copiar también a global (~/.claude/skills/)</span>
                  </label>
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={close}
                    className="rounded-full px-4 py-2 text-[12px] font-medium text-[var(--cs-ink-2)] hover:bg-[var(--cs-surface)] hover:text-[var(--cs-ink)]"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={saving || !name.trim()}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[var(--cs-primary)] px-4 py-2 text-[12px] font-semibold text-[var(--cs-on-primary)] transition hover:brightness-105 disabled:opacity-45"
                  >
                    {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>
                      {origin === "manual"
                        ? "Guardar skill"
                        : origin === "frame"
                          ? "Extraer skill"
                          : "Crear con IA"}
                    </span>
                  </button>
                </div>
              </form>
            ) : (
              <div className="mt-4 flex flex-col gap-3">
                {loadingContent ? (
                  <div className="flex items-center justify-center py-12 text-[12px] text-[var(--cs-ink-2)]">
                    <Loader2 className="mr-2 h-4 w-4 animate-spin text-[var(--cs-primary)]" />
                    Cargando SKILL.md…
                  </div>
                ) : (
                  <>
                    <textarea
                      rows={13}
                      readOnly={!editingSkill?.isCustom}
                      value={markdown}
                      onChange={(e) => setMarkdown(e.target.value)}
                      className="os-squircle w-full resize-y rounded-[16px] bg-[var(--cs-surface)] px-3.5 py-3 font-mono text-[12px] leading-relaxed text-[var(--cs-ink)] outline-none"
                    />
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <div className="flex items-center gap-1.5">
                        {editingSkill?.isCustom && (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleExportGlobal()}
                              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--cs-surface)] px-3 py-1.5 text-[11px] font-medium text-[var(--cs-ink-2)] hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                            >
                              <Globe className="h-3 w-3 text-[var(--cs-primary)]" />
                              <span>Exportar global</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDelete()}
                              className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-medium text-[var(--cs-coral)] hover:bg-[var(--cs-coral)]/15"
                            >
                              <Trash2 className="h-3 w-3" />
                              <span>Eliminar</span>
                            </button>
                          </>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={close}
                          className="rounded-full px-4 py-1.5 text-[12px] font-medium text-[var(--cs-ink-2)] hover:bg-[var(--cs-surface)]"
                        >
                          Cerrar
                        </button>
                        {editingSkill?.isCustom && (
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleSaveEdit()}
                            className="inline-flex items-center gap-1.5 rounded-full bg-[var(--cs-primary)] px-4 py-1.5 text-[12px] font-semibold text-[var(--cs-on-primary)]"
                          >
                            <Save className="h-3.5 w-3.5" />
                            <span>Guardar</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
