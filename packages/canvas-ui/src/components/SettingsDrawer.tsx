import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AppWindow,
  Focus,
  Layers,
  Link2,
  Link2Off,
  Loader2,
  Palette,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  Trash2,
  X
} from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import type {
  DesignSystemsResponse,
  PrototypeMeta,
  SkillsResponse
} from "@riquex/shared";
import { useCanvasStore, type SettingsCategory } from "../store/canvasStore";
import { apiFetch } from "../lib/api";
import { ACCENT_PRESETS, accentToPreviewHex, hexToAccent } from "../lib/color";
import { M3_SPRING_FAST } from "../lib/motion";
import {
  confirmDeleteCustomSkill,
  confirmDeleteDesignSystem
} from "../lib/resourceActions";
import { ConcaveCorner } from "./ConcaveCorner";
import { Tooltip } from "./Tooltip";

interface SettingsDrawerProps {
  onNewPrototype: () => void;
}

const CATEGORIES: Array<{
  id: SettingsCategory;
  title: string;
  subtitle: string;
  icon: typeof Palette;
}> = [
  {
    id: "appearance",
    title: "Apariencia y Canvas",
    subtitle: "Color OKLCH, pines y referencias",
    icon: Palette
  },
  {
    id: "skills",
    title: "Skills de Diseño",
    subtitle: "Impeccable y tus skills propias",
    icon: Sparkles
  },
  {
    id: "design-systems",
    title: "Design Systems",
    subtitle: "Tokens, paletas y Style Guides",
    icon: Layers
  },
  {
    id: "frames",
    title: "Frames y Sesión",
    subtitle: "Prototipos y vínculo con el chat",
    icon: AppWindow
  }
];

function ToggleSwitch({
  checked,
  onChange,
  ariaLabel
}: {
  checked: boolean;
  onChange: () => void;
  ariaLabel: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={onChange}
      className={`flex h-7 w-12 shrink-0 items-center rounded-full p-1 transition-colors ${
        checked
          ? "justify-end bg-[var(--cs-primary)]"
          : "justify-start bg-[var(--cs-surface-highest)]"
      }`}
    >
      <motion.span
        layout
        transition={M3_SPRING_FAST}
        className={`h-5 w-5 rounded-full ${
          checked ? "bg-[var(--cs-on-primary)]" : "bg-[var(--cs-ink-2)]"
        }`}
      />
    </button>
  );
}

export function SettingsDrawer({ onNewPrototype }: SettingsDrawerProps) {
  const [query, setQuery] = useState("");
  const [refreshingSkills, setRefreshingSkills] = useState(false);

  const {
    settingsOpen,
    settingsCategory,
    autoRun,
    accentHue,
    accentIntensity,
    showPins,
    prototypes,
    activeConversationId,
    scopeToActiveConversation,
    designSkills,
    defaultSkillId,
    pinnedSkillIds,
    hiddenSkillIds,
    useCuratedReferences,
    designSystems,
    activeDesignSystemId,
    setSettingsOpen,
    setSettingsCategory,
    setAutoRun,
    setAccent,
    setShowPins,
    setActiveConversationId,
    setScopeToActiveConversation,
    setSkillsState,
    setActiveSkillId,
    setUseCuratedReferences,
    setDesignSystemsState,
    setSkillModal,
    setDesignSystemModal,
    upsertPrototype,
    removePrototype,
    requestFocusPrototype,
    showToast
  } = useCanvasStore(
    useShallow((s) => ({
      settingsOpen: s.settingsOpen,
      settingsCategory: s.settingsCategory,
      autoRun: s.autoRun,
      accentHue: s.accentHue,
      accentIntensity: s.accentIntensity,
      showPins: s.showPins,
      prototypes: s.prototypes,
      activeConversationId: s.activeConversationId,
      scopeToActiveConversation: s.scopeToActiveConversation,
      designSkills: s.designSkills,
      defaultSkillId: s.defaultSkillId,
      pinnedSkillIds: s.pinnedSkillIds,
      hiddenSkillIds: s.hiddenSkillIds,
      useCuratedReferences: s.useCuratedReferences,
      designSystems: s.designSystems,
      activeDesignSystemId: s.activeDesignSystemId,
      setSettingsOpen: s.setSettingsOpen,
      setSettingsCategory: s.setSettingsCategory,
      setAutoRun: s.setAutoRun,
      setAccent: s.setAccent,
      setShowPins: s.setShowPins,
      setActiveConversationId: s.setActiveConversationId,
      setScopeToActiveConversation: s.setScopeToActiveConversation,
      setSkillsState: s.setSkillsState,
      setActiveSkillId: s.setActiveSkillId,
      setUseCuratedReferences: s.setUseCuratedReferences,
      setDesignSystemsState: s.setDesignSystemsState,
      setSkillModal: s.setSkillModal,
      setDesignSystemModal: s.setDesignSystemModal,
      upsertPrototype: s.upsertPrototype,
      removePrototype: s.removePrototype,
      requestFocusPrototype: s.requestFocusPrototype,
      showToast: s.showToast
    }))
  );

  const q = query.trim().toLowerCase();
  const currentHex = accentToPreviewHex(accentHue, accentIntensity);

  const filteredSkills = useMemo(() => {
    if (!q) return designSkills;
    return designSkills.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.id.toLowerCase().includes(q) ||
        (s.description || "").toLowerCase().includes(q)
    );
  }, [designSkills, q]);

  const filteredDesignSystems = useMemo(() => {
    if (!q) return designSystems;
    return designSystems.filter(
      (ds) =>
        ds.name.toLowerCase().includes(q) ||
        ds.preview.fontDisplay.toLowerCase().includes(q) ||
        ds.preview.fontSans.toLowerCase().includes(q)
    );
  }, [designSystems, q]);

  const filteredPrototypes = useMemo(() => {
    if (!q) return prototypes;
    return prototypes.filter(
      (p) => p.title.toLowerCase().includes(q) || p.id.toLowerCase().includes(q)
    );
  }, [prototypes, q]);

  const reloadSkills = async () => {
    setRefreshingSkills(true);
    try {
      const res = await apiFetch("api/skills");
      if (res.ok) {
        const data = (await res.json()) as SkillsResponse;
        setSkillsState(data);
        showToast(`${data.skills.length} skills detectadas en disco`, "info");
      }
    } finally {
      setRefreshingSkills(false);
    }
  };

  const patchSkillsConfig = async (patch: {
    defaultSkillId?: string | null;
    pinnedSkillIds?: string[];
    hiddenSkillIds?: string[];
  }) => {
    const res = await apiFetch("api/skills/config", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch)
    });
    if (res.ok) {
      const data = (await res.json()) as SkillsResponse;
      setSkillsState(data);
      if (patch.defaultSkillId !== undefined) {
        setActiveSkillId(patch.defaultSkillId);
      }
    }
  };

  const setActiveDesignSystem = async (activeSystemId: string | null) => {
    const res = await apiFetch("api/design-systems/config", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ activeSystemId })
    });
    if (res.ok) {
      setDesignSystemsState((await res.json()) as DesignSystemsResponse);
    }
  };

  const patchPrototype = async (id: string, patch: Partial<PrototypeMeta>) => {
    const res = await apiFetch(`api/prototypes/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch)
    });
    if (res.ok) upsertPrototype((await res.json()) as PrototypeMeta);
  };

  const deletePrototype = (proto: PrototypeMeta) => {
    useCanvasStore.getState().setDialog({
      kind: "confirm",
      title: "Eliminar frame",
      message: `¿Seguro que quieres eliminar "${proto.title}"?`,
      confirmLabel: "Eliminar",
      danger: true,
      onConfirm: async () => {
        const res = await apiFetch(`api/prototypes/${proto.id}`, { method: "DELETE" });
        if (res.ok) {
          removePrototype(proto.id);
          showToast(`Frame "${proto.title}" eliminado`, "info");
        }
      }
    });
  };

  const configureChatId = () => {
    useCanvasStore.getState().setDialog({
      kind: "prompt",
      title: "ID de conversación",
      message: "Déjalo vacío para desvincular.",
      defaultValue: activeConversationId ?? "",
      placeholder: "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx",
      confirmLabel: "Guardar",
      onSubmit: (next) => {
        setActiveConversationId(next.trim() || null);
        showToast(next.trim() ? "Sesión actualizada" : "Sesión limpiada", "info");
      }
    });
  };

  const toggleAutoReferences = () => {
    const next = !useCuratedReferences;
    setUseCuratedReferences(next);
    void apiFetch("api/references/config", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ useCuratedReferences: next })
    });
  };

  const categoryMatchCounts = useMemo<Record<SettingsCategory, number>>(() => {
    if (!q) {
      return {
        appearance: 0,
        skills: 0,
        "design-systems": 0,
        frames: 0
      };
    }
    const appearanceTerms = [
      "color interfaz tono hue intensidad oklch tema paleta",
      "auto-run comentar automatico",
      "solo frames chat conversacion",
      "mostrar pines marcadores",
      "referencias curadas biblioteca"
    ];
    const appearanceHits = appearanceTerms.filter((t) => t.includes(q)).length;
    return {
      appearance: appearanceHits,
      skills: filteredSkills.length,
      "design-systems": filteredDesignSystems.length,
      frames: filteredPrototypes.length
    };
  }, [
    q,
    filteredSkills.length,
    filteredDesignSystems.length,
    filteredPrototypes.length
  ]);

  const activeCategoryMeta =
    CATEGORIES.find((c) => c.id === settingsCategory) || CATEGORIES[0];

  const categoryCountLabel = (() => {
    if (settingsCategory === "skills") return `${filteredSkills.length} disponibles`;
    if (settingsCategory === "design-systems") return `${filteredDesignSystems.length} sistemas`;
    if (settingsCategory === "frames") return `${filteredPrototypes.length} frames`;
    return `Tono ${accentHue}° · ${accentIntensity}%`;
  })();

  return (
    <AnimatePresence>
      {settingsOpen && (
        <motion.aside
          key="right-settings-drawer"
          initial={{ x: "104%" }}
          animate={{ x: "0%" }}
          exit={{ x: "104%" }}
          transition={{ type: "spring", stiffness: 360, damping: 34, mass: 0.88 }}
          className="os-squircle pointer-events-auto absolute bottom-[48px] right-0 top-[48px] z-40 flex w-[min(860px,calc(100%-16px))] rounded-l-[38px] bg-[var(--cs-shell)] p-5"
        >
          <ConcaveCorner
            position="bottom-left"
            size={20}
            className="absolute -right-[1px] -top-[20px]"
          />
          <ConcaveCorner
            position="top-left"
            size={20}
            className="absolute -bottom-[20px] -right-[1px]"
          />

          <div className="flex h-full w-full flex-col gap-4 overflow-hidden md:flex-row">
            <div className="flex w-full shrink-0 flex-col gap-2.5 md:w-[248px]">
              <div className="flex h-11 items-center gap-2.5 rounded-full bg-[var(--cs-surface)] px-4">
                <Search className="h-4 w-4 shrink-0 text-[var(--cs-ink-2)]" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Filtrar ajustes…"
                  className="w-full bg-transparent text-[14px] text-[var(--cs-ink)] placeholder-[var(--cs-ink-3)] outline-none"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery("")}
                    className="text-[var(--cs-ink-3)] hover:text-[var(--cs-ink)]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="flex flex-row gap-1 overflow-x-auto md:flex-1 md:flex-col md:overflow-y-auto">
                {CATEGORIES.map((cat, idx) => {
                  const Icon = cat.icon;
                  const active = settingsCategory === cat.id;
                  const isFirst = idx === 0;
                  const isLast = idx === CATEGORIES.length - 1;
                  const cornerClass = isFirst
                    ? "rounded-t-[22px] rounded-b-[8px]"
                    : isLast
                      ? "rounded-t-[8px] rounded-b-[22px]"
                      : "rounded-[8px]";

                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setSettingsCategory(cat.id)}
                      className={`os-squircle flex shrink-0 items-center gap-3 px-4 py-3 text-left transition-colors ${cornerClass} ${
                        active
                          ? "bg-[var(--cs-secondary-container)] text-[var(--cs-on-secondary)]"
                          : "bg-[var(--cs-surface)] text-[var(--cs-ink)] hover:bg-[var(--cs-surface-high)]"
                      }`}
                    >
                      <span
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                          active
                            ? "bg-[var(--cs-primary)] text-[var(--cs-on-primary)]"
                            : "bg-[var(--cs-surface-high)] text-[var(--cs-primary)]"
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-[14px] font-semibold leading-tight">
                            {cat.title}
                          </span>
                          {q && categoryMatchCounts[cat.id] > 0 && (
                            <span
                              className={`shrink-0 rounded-full px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none ${
                                active
                                  ? "bg-[var(--cs-primary)] text-[var(--cs-on-primary)]"
                                  : "bg-[var(--cs-surface-high)] text-[var(--cs-primary)]"
                              }`}
                            >
                              {categoryMatchCounts[cat.id]}
                            </span>
                          )}
                        </div>
                        <div
                          className={`mt-0.5 hidden truncate text-[12px] md:block ${
                            active ? "text-[var(--cs-on-secondary)]/80" : "text-[var(--cs-ink-2)]"
                          }`}
                        >
                          {cat.subtitle}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
              <div className="mb-4 flex items-center justify-between gap-3 px-2">
                <div className="min-w-0">
                  <h2 className="truncate text-[22px] font-semibold tracking-tight text-[var(--cs-ink)]">
                    {activeCategoryMeta.title}
                  </h2>
                  <p className="mt-0.5 text-[14px] text-[var(--cs-ink-2)]">
                    {activeCategoryMeta.subtitle} ·{" "}
                    <span className="text-[var(--cs-primary)]">{categoryCountLabel}</span>
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setSettingsOpen(false)}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--cs-surface)] text-[var(--cs-ink-2)] transition hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="flex-1 space-y-3 overflow-y-auto pr-1">
                {settingsCategory === "appearance" && (
                  <>
                    <div className="os-squircle rounded-[26px] bg-[var(--cs-surface)] p-5">
                      <div className="mb-4 flex items-center justify-between gap-3">
                        <div>
                          <h3 className="text-[16px] font-semibold tracking-tight text-[var(--cs-ink)]">
                            Color de la interfaz
                          </h3>
                          <p className="mt-0.5 text-[12.5px] text-[var(--cs-ink-2)]">
                            Genera toda la paleta OKLCH tonal del shell en tiempo real.
                          </p>
                        </div>

                        <Tooltip label="Elegir color personalizado" placement="left">
                          <label className="relative flex cursor-pointer items-center gap-2 rounded-full bg-[var(--cs-surface-high)] px-3.5 py-1.5 font-mono text-[12px] text-[var(--cs-ink)] transition hover:bg-[var(--cs-surface-highest)]">
                            <span
                              className="h-4 w-4 rounded-full ring-1 ring-[var(--cs-outline)]"
                              style={{ backgroundColor: "var(--cs-primary)" }}
                            />
                            <span>{currentHex.toUpperCase()}</span>
                            <input
                              type="color"
                              value={currentHex}
                              onChange={(e) => {
                                const { hue, intensity } = hexToAccent(e.target.value);
                                setAccent(hue, intensity);
                              }}
                              className="sr-only"
                            />
                          </label>
                        </Tooltip>
                      </div>

                      <div className="space-y-4">
                        <div>
                          <div className="mb-1.5 flex items-center justify-between text-[12.5px] text-[var(--cs-ink-2)]">
                            <span>Tono (Hue)</span>
                            <span className="font-mono tabular-nums text-[var(--cs-ink)]">
                              {accentHue}°
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={360}
                            value={accentHue}
                            onChange={(e) => setAccent(Number(e.target.value))}
                            className="cs-slider cs-hue-track w-full"
                          />
                        </div>

                        <div>
                          <div className="mb-1.5 flex items-center justify-between text-[12.5px] text-[var(--cs-ink-2)]">
                            <span>Intensidad tonal</span>
                            <span className="font-mono tabular-nums text-[var(--cs-ink)]">
                              {accentIntensity}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={100}
                            value={accentIntensity}
                            onChange={(e) => setAccent(accentHue, Number(e.target.value))}
                            style={{
                              background: `linear-gradient(to right, oklch(0.32 0 ${accentHue}), oklch(0.84 0.13 ${accentHue}))`
                            }}
                            className="cs-slider w-full"
                          />
                        </div>
                      </div>

                      <div className="mt-4 flex items-center gap-2">
                        {ACCENT_PRESETS.map((preset) => {
                          const isActive =
                            Math.abs(accentHue - preset.hue) <= 4 &&
                            Math.abs(accentIntensity - preset.intensity) <= 6;
                          return (
                            <Tooltip key={preset.id} label={preset.label} placement="top">
                              <button
                                type="button"
                                onClick={() => setAccent(preset.hue, preset.intensity)}
                                className={`flex h-9 flex-1 items-center justify-center rounded-full px-2 transition ${
                                  isActive
                                    ? "bg-[var(--cs-secondary-container)] ring-1 ring-[var(--cs-primary)]"
                                    : "bg-[var(--cs-shell)] hover:bg-[var(--cs-surface-high)]"
                                }`}
                              >
                                <span
                                  className="h-3.5 w-3.5 shrink-0 rounded-full ring-1 ring-[var(--cs-outline)]"
                                  style={{ backgroundColor: preset.swatch }}
                                />
                              </button>
                            </Tooltip>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <div className="os-squircle flex items-center justify-between gap-4 rounded-t-[26px] rounded-b-[10px] bg-[var(--cs-surface)] px-5 py-4">
                        <div className="min-w-0">
                          <div className="text-[14.5px] font-semibold text-[var(--cs-ink)]">
                            Auto-Run al comentar
                          </div>
                          <p className="mt-0.5 text-[12.5px] text-[var(--cs-ink-2)]">
                            Envía automáticamente cada comentario nuevo al chat de Antigravity.
                          </p>
                        </div>
                        <ToggleSwitch
                          checked={autoRun}
                          onChange={() => setAutoRun(!autoRun)}
                          ariaLabel="Auto-Run al comentar"
                        />
                      </div>

                      <div className="os-squircle flex items-center justify-between gap-4 rounded-[10px] bg-[var(--cs-surface)] px-5 py-4">
                        <div className="min-w-0">
                          <div className="text-[14.5px] font-semibold text-[var(--cs-ink)]">
                            Solo frames de este chat
                          </div>
                          <p className="mt-0.5 text-[12.5px] text-[var(--cs-ink-2)]">
                            Oculta en el lienzo los prototipos creados en otras conversaciones.
                          </p>
                        </div>
                        <ToggleSwitch
                          checked={scopeToActiveConversation}
                          onChange={() =>
                            setScopeToActiveConversation(!scopeToActiveConversation)
                          }
                          ariaLabel="Solo frames de este chat"
                        />
                      </div>

                      <div className="os-squircle flex items-center justify-between gap-4 rounded-[10px] bg-[var(--cs-surface)] px-5 py-4">
                        <div className="min-w-0">
                          <div className="text-[14.5px] font-semibold text-[var(--cs-ink)]">
                            Mostrar pines en el canvas
                          </div>
                          <p className="mt-0.5 text-[12.5px] text-[var(--cs-ink-2)]">
                            Visualiza marcadores flotantes de comentarios sobre tus prototipos.
                          </p>
                        </div>
                        <ToggleSwitch
                          checked={showPins}
                          onChange={() => setShowPins(!showPins)}
                          ariaLabel="Mostrar pines en el canvas"
                        />
                      </div>

                      <div className="os-squircle flex items-center justify-between gap-4 rounded-t-[10px] rounded-b-[26px] bg-[var(--cs-surface)] px-5 py-4">
                        <div className="min-w-0">
                          <div className="text-[14.5px] font-semibold text-[var(--cs-ink)]">
                            Usar Biblioteca de Referencias automáticamente
                          </div>
                          <p className="mt-0.5 text-[12.5px] text-[var(--cs-ink-2)]">
                            Desactivado por defecto: solo se inyectan referencias si las fijas
                            manualmente desde el panel de Referencias.
                          </p>
                        </div>
                        <ToggleSwitch
                          checked={useCuratedReferences}
                          onChange={toggleAutoReferences}
                          ariaLabel="Usar Biblioteca de Referencias automáticamente"
                        />
                      </div>
                    </div>
                  </>
                )}

                {settingsCategory === "skills" && (
                  <div className="os-squircle rounded-[26px] bg-[var(--cs-surface)] p-5">
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-[16px] font-semibold tracking-tight text-[var(--cs-ink)]">
                          Skills de diseño ({filteredSkills.length})
                        </h3>
                        <p className="mt-0.5 text-[12.5px] text-[var(--cs-ink-2)]">
                          Núcleo Antigravity + Impeccable. Crea también tus propias skills en formato SKILL.md.
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        <Tooltip label="Recargar skills desde disco" placement="top">
                          <button
                            type="button"
                            onClick={() => void reloadSkills()}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[var(--cs-shell)] text-[var(--cs-ink-2)] transition hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                          >
                            <RefreshCw
                              className={`h-4 w-4 ${refreshingSkills ? "animate-spin" : ""}`}
                            />
                          </button>
                        </Tooltip>
                        <button
                          type="button"
                          onClick={() => {
                            setSettingsOpen(false);
                            setSkillModal({ mode: "create", origin: "prompt" });
                          }}
                          className="inline-flex items-center gap-1.5 rounded-full bg-[var(--cs-primary)] px-4 py-2 text-[12.5px] font-medium text-[var(--cs-on-primary)] transition hover:brightness-105"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>Nueva skill</span>
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-col gap-2">
                      {filteredSkills.map((skill) => {
                        const isDefault = defaultSkillId === skill.id;
                        const isHidden = hiddenSkillIds.includes(skill.id);
                        return (
                          <div
                            key={skill.id}
                            className="os-squircle flex items-center justify-between gap-3 rounded-[18px] bg-[var(--cs-shell)] px-4 py-3"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="truncate text-[14px] font-semibold text-[var(--cs-ink)]">
                                  {skill.name}
                                </span>
                                {isDefault && (
                                  <span className="rounded-full bg-[var(--cs-secondary-container)] px-2 py-0.5 text-[10px] font-semibold text-[var(--cs-on-secondary)]">
                                    Default
                                  </span>
                                )}
                                {skill.isCustom && (
                                  <span className="rounded-full bg-[var(--cs-surface-high)] px-2 py-0.5 text-[10px] font-medium text-[var(--cs-primary)]">
                                    Propia
                                  </span>
                                )}
                                {skill.status === "generating" ? (
                                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--cs-primary)]" />
                                ) : skill.isCustom && skill.validation ? (
                                  <span
                                    title={
                                      skill.validation.ok
                                        ? `Skill validada (${skill.validation.score}/100)`
                                        : skill.validation.blockingReasons.join(" · ")
                                    }
                                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                      skill.validation.ok
                                        ? "bg-[var(--cs-secondary-container)] text-[var(--cs-on-secondary)]"
                                        : "bg-[var(--cs-coral)]/20 text-[var(--cs-coral)]"
                                    }`}
                                  >
                                    {skill.validation.ok
                                      ? `${skill.validation.score}`
                                      : `${skill.validation.blockingReasons.length} fix`}
                                  </span>
                                ) : null}
                              </div>
                              {skill.description && (
                                <p className="mt-0.5 line-clamp-2 text-[12px] leading-snug text-[var(--cs-ink-2)]">
                                  {skill.description}
                                </p>
                              )}
                            </div>

                            <div className="flex shrink-0 items-center gap-1.5">
                              {skill.isCustom && (
                                <>
                                  <Tooltip label="Ver o editar SKILL.md" placement="top">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setSettingsOpen(false);
                                        setSkillModal({ mode: "edit", skillId: skill.id });
                                      }}
                                      className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--cs-surface)] text-[var(--cs-ink-2)] transition hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                                    >
                                      <Pencil className="h-3.5 w-3.5" />
                                    </button>
                                  </Tooltip>
                                  <Tooltip label="Eliminar skill propia" placement="top">
                                    <button
                                      type="button"
                                      onClick={() => confirmDeleteCustomSkill(skill)}
                                      className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--cs-surface)] text-[var(--cs-ink-2)] transition hover:bg-[var(--cs-coral)]/18 hover:text-[var(--cs-coral)]"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </Tooltip>
                                </>
                              )}
                              <Tooltip
                                label={
                                  isDefault
                                    ? "Skill por defecto activa"
                                    : "Usar como skill por defecto"
                                }
                                placement="top"
                              >
                                <button
                                  type="button"
                                  onClick={() =>
                                    void patchSkillsConfig({ defaultSkillId: skill.id })
                                  }
                                  className={`flex h-8 w-8 items-center justify-center rounded-full transition ${
                                    isDefault
                                      ? "bg-[var(--cs-primary)] text-[var(--cs-on-primary)]"
                                      : "bg-[var(--cs-surface)] text-[var(--cs-ink-2)] hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                                  }`}
                                >
                                  <Star
                                    className={`h-3.5 w-3.5 ${isDefault ? "fill-current" : ""}`}
                                  />
                                </button>
                              </Tooltip>

                              {skill.pinned && skill.category === "other" ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void patchSkillsConfig({
                                      pinnedSkillIds: pinnedSkillIds.filter(
                                        (id) => id !== skill.id
                                      )
                                    })
                                  }
                                  className="rounded-full bg-[var(--cs-surface)] px-3 py-1.5 text-[11px] font-medium text-[var(--cs-ink-2)] transition hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                                >
                                  Quitar
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void patchSkillsConfig({
                                      hiddenSkillIds: isHidden
                                        ? hiddenSkillIds.filter((id) => id !== skill.id)
                                        : [...hiddenSkillIds, skill.id]
                                    })
                                  }
                                  className="rounded-full bg-[var(--cs-surface)] px-3 py-1.5 text-[11px] font-medium text-[var(--cs-ink-2)] transition hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                                >
                                  {isHidden ? "Mostrar" : "Ocultar"}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}

                      {filteredSkills.length === 0 && (
                        <p className="py-6 text-center text-[13px] text-[var(--cs-ink-2)]">
                          No se encontraron skills para "{query}".
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {settingsCategory === "design-systems" && (
                  <div className="os-squircle rounded-[26px] bg-[var(--cs-surface)] p-5">
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-[16px] font-semibold tracking-tight text-[var(--cs-ink)]">
                          Design Systems ({filteredDesignSystems.length})
                        </h3>
                        <p className="mt-0.5 text-[12.5px] text-[var(--cs-ink-2)]">
                          Activa un sistema para inyectar sus tokens CSS en los próximos frames.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSettingsOpen(false);
                          setDesignSystemModal({ mode: "create", origin: "prompt" });
                        }}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[var(--cs-primary)] px-4 py-2 text-[12.5px] font-medium text-[var(--cs-on-primary)] transition hover:brightness-105"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Nuevo sistema</span>
                      </button>
                    </div>

                    {filteredDesignSystems.length === 0 ? (
                      <div className="os-squircle rounded-[18px] bg-[var(--cs-shell)] p-6 text-center text-[13px] leading-relaxed text-[var(--cs-ink-2)]">
                        {query
                          ? `No se encontraron Design Systems para "${query}".`
                          : "Crea tu primer Design System desde un prompt, URL, imágenes o extráelo de cualquier frame con clic derecho."}
                      </div>
                    ) : (
                      <div className="flex flex-col gap-2">
                        {filteredDesignSystems.map((ds) => {
                          const isActive = activeDesignSystemId === ds.id;
                          return (
                            <div
                              key={ds.id}
                              className="os-squircle flex items-center justify-between gap-3 rounded-[18px] bg-[var(--cs-shell)] px-4 py-3"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="flex shrink-0 items-center gap-1">
                                    {[
                                      ds.preview.bg,
                                      ds.preview.surface,
                                      ds.preview.ink,
                                      ds.preview.accent
                                    ].map((hex, i) => (
                                      <span
                                        key={i}
                                        className="h-3 w-3 rounded-full ring-1 ring-[var(--cs-outline)]"
                                        style={{ backgroundColor: hex }}
                                      />
                                    ))}
                                  </span>
                                  <span className="truncate text-[14px] font-semibold text-[var(--cs-ink)]">
                                    {ds.name}
                                  </span>
                                  {isActive && (
                                    <span className="rounded-full bg-[var(--cs-secondary-container)] px-2 py-0.5 text-[10px] font-semibold text-[var(--cs-on-secondary)]">
                                      Activo
                                    </span>
                                  )}
                                  {ds.status === "generating" ? (
                                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--cs-primary)]" />
                                  ) : ds.validation ? (
                                    <span
                                      title={
                                        ds.validation.ok
                                          ? `Design System validado (${ds.validation.score}/100)`
                                          : ds.validation.blockingReasons.join(" · ")
                                      }
                                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                        ds.validation.ok
                                          ? "bg-[var(--cs-secondary-container)] text-[var(--cs-on-secondary)]"
                                          : "bg-[var(--cs-coral)]/20 text-[var(--cs-coral)]"
                                      }`}
                                    >
                                      {ds.validation.ok
                                        ? `${ds.validation.score}`
                                        : `${ds.validation.blockingReasons.length} fix`}
                                    </span>
                                  ) : null}
                                </div>
                                <p className="mt-1 truncate text-[12px] text-[var(--cs-ink-2)]">
                                  {ds.preview.fontDisplay} · {ds.preview.fontSans}
                                </p>
                              </div>

                              <div className="flex shrink-0 items-center gap-1.5">
                                <Tooltip
                                  label={
                                    isActive
                                      ? "Desactivar Design System activo"
                                      : "Activar como Design System del proyecto"
                                  }
                                  placement="top"
                                >
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void setActiveDesignSystem(isActive ? null : ds.id)
                                    }
                                    className={`flex h-8 w-8 items-center justify-center rounded-full transition ${
                                      isActive
                                        ? "bg-[var(--cs-primary)] text-[var(--cs-on-primary)]"
                                        : "bg-[var(--cs-surface)] text-[var(--cs-ink-2)] hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                                    }`}
                                  >
                                    <Star
                                      className={`h-3.5 w-3.5 ${isActive ? "fill-current" : ""}`}
                                    />
                                  </button>
                                </Tooltip>

                                {ds.specimenPrototypeId && (
                                  <Tooltip label="Ver Style Guide en el canvas" placement="top">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        requestFocusPrototype(ds.specimenPrototypeId!);
                                        setSettingsOpen(false);
                                      }}
                                      className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--cs-surface)] text-[var(--cs-ink-2)] transition hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                                    >
                                      <Focus className="h-3.5 w-3.5" />
                                    </button>
                                  </Tooltip>
                                )}

                                <Tooltip label="Ver o editar tokens.css / DESIGN.md" placement="top">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSettingsOpen(false);
                                      setDesignSystemModal({
                                        mode: "edit",
                                        systemId: ds.id
                                      });
                                    }}
                                    className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--cs-surface)] text-[var(--cs-ink-2)] transition hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                </Tooltip>

                                <Tooltip label="Eliminar Design System" placement="top">
                                  <button
                                    type="button"
                                    onClick={() => confirmDeleteDesignSystem(ds)}
                                    className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--cs-surface)] text-[var(--cs-ink-2)] transition hover:bg-[var(--cs-coral)]/18 hover:text-[var(--cs-coral)]"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </Tooltip>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {settingsCategory === "frames" && (
                  <>
                    <div className="os-squircle flex flex-wrap items-center justify-between gap-3 rounded-[26px] bg-[var(--cs-surface)] p-5">
                      <div className="min-w-0 flex-1">
                        <h3 className="text-[15.5px] font-semibold tracking-tight text-[var(--cs-ink)]">
                          Sesión de chat vinculada
                        </h3>
                        <p className="mt-0.5 truncate font-mono text-[12px] text-[var(--cs-ink-2)]">
                          {activeConversationId || "Sin ID de conversación configurado"}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={configureChatId}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[var(--cs-surface-high)] px-4 py-2 text-[12.5px] font-medium text-[var(--cs-ink)] transition hover:bg-[var(--cs-surface-highest)]"
                      >
                        <Link2 className="h-3.5 w-3.5 text-[var(--cs-primary)]" />
                        <span>Configurar ID</span>
                      </button>
                    </div>

                    <div className="os-squircle rounded-[26px] bg-[var(--cs-surface)] p-5">
                      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="text-[16px] font-semibold tracking-tight text-[var(--cs-ink)]">
                            Frames en el proyecto ({filteredPrototypes.length})
                          </h3>
                          <p className="mt-0.5 text-[12.5px] text-[var(--cs-ink-2)]">
                            Haz clic en cualquier frame para centrarlo en el lienzo.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setSettingsOpen(false);
                            onNewPrototype();
                          }}
                          className="inline-flex items-center gap-1.5 rounded-full bg-[var(--cs-primary)] px-4 py-2 text-[12.5px] font-medium text-[var(--cs-on-primary)] transition hover:brightness-105"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>Nuevo frame</span>
                        </button>
                      </div>

                      {filteredPrototypes.length === 0 ? (
                        <div className="os-squircle rounded-[18px] bg-[var(--cs-shell)] p-6 text-center text-[13px] text-[var(--cs-ink-2)]">
                          {query
                            ? `No se encontraron frames para "${query}".`
                            : "Aún no hay frames en este proyecto."}
                        </div>
                      ) : (
                        <div className="flex flex-col gap-2">
                          {filteredPrototypes.map((proto) => {
                            const linked = Boolean(proto.linkedConversationId);
                            const linkedToCurrent =
                              Boolean(activeConversationId) &&
                              proto.linkedConversationId === activeConversationId;
                            const fromOtherChat =
                              Boolean(activeConversationId) &&
                              Boolean(proto.linkedConversationId) &&
                              !linkedToCurrent;
                            return (
                              <div
                                key={proto.id}
                                onClick={() => {
                                  if (
                                    scopeToActiveConversation &&
                                    activeConversationId &&
                                    !linkedToCurrent
                                  ) {
                                    setScopeToActiveConversation(false);
                                  }
                                  useCanvasStore.getState().setSelectedPrototypeIds([proto.id]);
                                  requestFocusPrototype(proto.id);
                                  setSettingsOpen(false);
                                }}
                                className="os-squircle flex cursor-pointer items-center justify-between gap-3 rounded-[18px] bg-[var(--cs-shell)] px-4 py-3 transition hover:bg-[var(--cs-surface-high)]"
                              >
                                <div className="flex min-w-0 items-center gap-2.5">
                                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--cs-surface)] text-[var(--cs-primary)]">
                                    <AppWindow className="h-4 w-4" />
                                  </span>
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-2">
                                      <span className="truncate text-[14px] font-semibold text-[var(--cs-ink)]">
                                        {proto.title}
                                      </span>
                                      {fromOtherChat && (
                                        <span className="shrink-0 rounded-full bg-[var(--cs-surface)] px-2 py-0.5 text-[10px] font-medium text-[var(--cs-ink-3)]">
                                          Otro chat
                                        </span>
                                      )}
                                    </div>
                                    <span className="font-mono text-[11px] text-[var(--cs-ink-3)]">
                                      {proto.width} × {proto.height}
                                    </span>
                                  </div>
                                </div>

                                <div
                                  className="flex shrink-0 items-center gap-1.5"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <Tooltip
                                    label={
                                      linkedToCurrent
                                        ? "Desvincular de este chat"
                                        : "Vincular a este chat"
                                    }
                                    placement="top"
                                  >
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (linkedToCurrent) {
                                          void patchPrototype(proto.id, {
                                            linkedConversationId: null
                                          });
                                        } else if (activeConversationId) {
                                          void patchPrototype(proto.id, {
                                            linkedConversationId: activeConversationId
                                          });
                                        } else {
                                          configureChatId();
                                        }
                                      }}
                                      className={`flex h-8 w-8 items-center justify-center rounded-full transition ${
                                        linkedToCurrent
                                          ? "bg-[var(--cs-secondary-container)] text-[var(--cs-on-secondary)]"
                                          : linked
                                            ? "bg-[var(--cs-surface)] text-[var(--cs-ink-3)] hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                                            : "bg-[var(--cs-surface)] text-[var(--cs-ink-2)] hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                                      }`}
                                    >
                                      {linkedToCurrent ? (
                                        <Link2 className="h-3.5 w-3.5" />
                                      ) : (
                                        <Link2Off className="h-3.5 w-3.5" />
                                      )}
                                    </button>
                                  </Tooltip>

                                  <Tooltip label="Eliminar frame" placement="top">
                                    <button
                                      type="button"
                                      onClick={() => deletePrototype(proto)}
                                      className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--cs-surface)] text-[var(--cs-ink-2)] transition hover:bg-[var(--cs-coral)]/18 hover:text-[var(--cs-coral)]"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </Tooltip>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
