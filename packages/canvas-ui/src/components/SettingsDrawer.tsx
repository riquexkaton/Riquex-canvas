import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AppWindow,
  Focus,
  Link2,
  Link2Off,
  Palette,
  Plus,
  Search,
  Trash2,
  X
} from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import type { PrototypeMeta } from "@riquex/shared";
import { useCanvasStore, type SettingsCategory } from "../store/canvasStore";
import { apiFetch } from "../lib/api";
import { ACCENT_PRESETS, accentToPreviewHex, hexToAccent } from "../lib/color";
import { M3_SPRING_FAST } from "../lib/motion";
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
        checked ? "justify-end bg-[var(--cs-primary)]" : "justify-start bg-[var(--cs-surface-highest)]"
      }`}
    >
      <motion.span
        layout
        transition={M3_SPRING_FAST}
        className={`h-5 w-5 rounded-full ${checked ? "bg-[var(--cs-on-primary)]" : "bg-[var(--cs-ink-2)]"}`}
      />
    </button>
  );
}

export function SettingsDrawer({ onNewPrototype }: SettingsDrawerProps) {
  const [query, setQuery] = useState("");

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
    useCuratedReferences,
    setSettingsOpen,
    setSettingsCategory,
    setAutoRun,
    setAccent,
    setShowPins,
    setActiveConversationId,
    setScopeToActiveConversation,
    setUseCuratedReferences,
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
      useCuratedReferences: s.useCuratedReferences,
      setSettingsOpen: s.setSettingsOpen,
      setSettingsCategory: s.setSettingsCategory,
      setAutoRun: s.setAutoRun,
      setAccent: s.setAccent,
      setShowPins: s.setShowPins,
      setActiveConversationId: s.setActiveConversationId,
      setScopeToActiveConversation: s.setScopeToActiveConversation,
      setUseCuratedReferences: s.setUseCuratedReferences,
      upsertPrototype: s.upsertPrototype,
      removePrototype: s.removePrototype,
      requestFocusPrototype: s.requestFocusPrototype,
      showToast: s.showToast
    }))
  );

  const q = query.trim().toLowerCase();
  const currentHex = accentToPreviewHex(accentHue, accentIntensity);

  const filteredPrototypes = useMemo(() => {
    if (!q) return prototypes;
    return prototypes.filter(
      (p) => p.title.toLowerCase().includes(q) || p.id.toLowerCase().includes(q)
    );
  }, [prototypes, q]);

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

  return (
    <AnimatePresence>
      {settingsOpen && (
        <motion.aside
          key="settings-drawer"
          initial={{ x: "104%" }}
          animate={{ x: "0%" }}
          exit={{ x: "104%" }}
          transition={{ type: "spring", stiffness: 360, damping: 34, mass: 0.88 }}
          className="os-squircle pointer-events-auto absolute bottom-[48px] right-0 top-[48px] z-40 flex w-[min(760px,calc(100%-16px))] rounded-l-[38px] bg-[var(--cs-shell)] p-5"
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
            <div className="flex w-full shrink-0 flex-col gap-2.5 md:w-[228px]">
              <div className="flex flex-row gap-1 overflow-x-auto md:flex-col">
                {CATEGORIES.map((cat, idx) => {
                  const Icon = cat.icon;
                  const active = settingsCategory === cat.id;
                  const cornerClass =
                    idx === 0 ? "rounded-t-[20px] rounded-b-[8px]" : "rounded-t-[8px] rounded-b-[20px]";
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setSettingsCategory(cat.id)}
                      className={`os-squircle flex shrink-0 items-center gap-3 px-3.5 py-3 text-left transition-colors ${cornerClass} ${
                        active
                          ? "bg-[var(--cs-secondary-container)] text-[var(--cs-on-secondary)]"
                          : "bg-[var(--cs-surface)] text-[var(--cs-ink)] hover:bg-[var(--cs-surface-high)]"
                      }`}
                    >
                      <span
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                          active
                            ? "bg-[var(--cs-primary)] text-[var(--cs-on-primary)]"
                            : "bg-[var(--cs-surface-high)] text-[var(--cs-primary)]"
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-[13px] font-semibold">{cat.title}</div>
                        <div className="hidden truncate text-[11px] opacity-75 md:block">{cat.subtitle}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
              <div className="mb-3 flex items-center justify-between gap-2 px-1">
                <h2 className="text-[18px] font-semibold text-[var(--cs-ink)]">
                  {settingsCategory === "appearance" ? "Apariencia y Canvas" : "Frames y Sesión"}
                </h2>
                <button
                  type="button"
                  onClick={() => setSettingsOpen(false)}
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--cs-surface)] text-[var(--cs-ink-2)] hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="flex-1 space-y-3 overflow-y-auto pr-1">
                {settingsCategory === "appearance" ? (
                  <>
                    {/* Full OKLCH Custom Color Controls */}
                    <div className="os-squircle rounded-[26px] bg-[var(--cs-surface)] p-5">
                      <div className="mb-4 flex items-center justify-between gap-3">
                        <div>
                          <h3 className="text-[15px] font-semibold tracking-tight text-[var(--cs-ink)]">
                            Color de la interfaz
                          </h3>
                          <p className="mt-0.5 text-[12px] text-[var(--cs-ink-2)]">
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
                          <div className="mb-1.5 flex items-center justify-between text-[12px] text-[var(--cs-ink-2)]">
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
                          <div className="mb-1.5 flex items-center justify-between text-[12px] text-[var(--cs-ink-2)]">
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

                      <div className="mt-4 flex flex-wrap items-center gap-2">
                        {ACCENT_PRESETS.map((preset) => {
                          const isActive =
                            Math.abs(accentHue - preset.hue) <= 4 &&
                            Math.abs(accentIntensity - preset.intensity) <= 6;
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() => setAccent(preset.hue, preset.intensity)}
                              className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-medium transition ${
                                isActive
                                  ? "bg-[var(--cs-secondary-container)] text-[var(--cs-on-secondary)] ring-1 ring-[var(--cs-primary)]"
                                  : "bg-[var(--cs-shell)] text-[var(--cs-ink-2)] hover:text-[var(--cs-ink)]"
                              }`}
                            >
                              <span
                                className="h-3 w-3 rounded-full"
                                style={{ backgroundColor: preset.swatch }}
                              />
                              <span>{preset.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="os-squircle space-y-3 rounded-[22px] bg-[var(--cs-surface)] p-4">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <div className="text-[13px] font-medium text-[var(--cs-ink)]">Enviar comentarios al instante</div>
                          <div className="text-[11px] text-[var(--cs-ink-2)]">
                            Desactívalo para agrupar varios comentarios en 1 solo envío (ahorra tokens)
                          </div>
                        </div>
                        <ToggleSwitch
                          checked={autoRun}
                          onChange={() => setAutoRun(!autoRun)}
                          ariaLabel="Enviar comentarios al instante"
                        />
                      </div>

                      <div className="h-px bg-[var(--cs-outline)]/40" />

                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <div className="text-[13px] font-medium text-[var(--cs-ink)]">Inyectar referencias automáticamente</div>
                          <div className="text-[11px] text-[var(--cs-ink-2)]">
                            Sugiere patrones de tu Biblioteca en cada prompt (desactivado ahorra tokens; siempre puedes fijarlas manualmente)
                          </div>
                        </div>
                        <ToggleSwitch
                          checked={useCuratedReferences}
                          onChange={toggleAutoReferences}
                          ariaLabel="Inyectar referencias automáticamente"
                        />
                      </div>

                      <div className="h-px bg-[var(--cs-outline)]/40" />

                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <div className="text-[13px] font-medium text-[var(--cs-ink)]">Mostrar pines sobre el canvas</div>
                          <div className="text-[11px] text-[var(--cs-ink-2)]">Oculta los números para ver el diseño limpio</div>
                        </div>
                        <ToggleSwitch
                          checked={showPins}
                          onChange={() => setShowPins(!showPins)}
                          ariaLabel="Mostrar pines"
                        />
                      </div>

                      <div className="h-px bg-[var(--cs-outline)]/40" />

                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <div className="text-[13px] font-medium text-[var(--cs-ink)]">Filtrar frames del chat actual</div>
                          <div className="text-[11px] text-[var(--cs-ink-2)]">Muestra solo los frames vinculados a esta conversación</div>
                        </div>
                        <ToggleSwitch
                          checked={scopeToActiveConversation}
                          onChange={() => setScopeToActiveConversation(!scopeToActiveConversation)}
                          ariaLabel="Filtrar por chat actual"
                        />
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="os-squircle flex items-center justify-between gap-3 rounded-[22px] bg-[var(--cs-surface)] p-4">
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-semibold text-[var(--cs-ink)]">Conversación activa</div>
                        <code className="block truncate font-mono text-[11px] text-[var(--cs-ink-2)]">
                          {activeConversationId || "Sin vincular"}
                        </code>
                      </div>
                      <button
                        type="button"
                        onClick={configureChatId}
                        className="shrink-0 rounded-full bg-[var(--cs-surface-high)] px-3 py-1.5 text-[11.5px] font-medium text-[var(--cs-ink)] hover:bg-[var(--cs-surface-highest)]"
                      >
                        Cambiar ID
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      <div className="flex h-9 flex-1 items-center gap-2 rounded-full bg-[var(--cs-surface)] px-3.5">
                        <Search className="h-3.5 w-3.5 text-[var(--cs-ink-3)]" />
                        <input
                          type="text"
                          value={query}
                          onChange={(e) => setQuery(e.target.value)}
                          placeholder="Buscar frame…"
                          className="w-full bg-transparent text-[12px] text-[var(--cs-ink)] placeholder-[var(--cs-ink-3)] outline-none"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSettingsOpen(false);
                          onNewPrototype();
                        }}
                        className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--cs-primary)] px-3.5 text-[11.5px] font-medium text-[var(--cs-on-primary)]"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Nuevo</span>
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      {filteredPrototypes.map((p) => (
                        <div
                          key={p.id}
                          className="os-squircle flex items-center justify-between gap-2 rounded-[18px] bg-[var(--cs-surface)] px-3.5 py-2.5"
                        >
                          <div className="min-w-0">
                            <div className="truncate text-[12.5px] font-medium text-[var(--cs-ink)]">{p.title}</div>
                            <div className="text-[10.5px] text-[var(--cs-ink-3)]">
                              {p.viewport} · {p.width}×{p.height}
                            </div>
                          </div>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              title="Centrar"
                              onClick={() => {
                                setSettingsOpen(false);
                                requestFocusPrototype(p.id);
                              }}
                              className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--cs-ink-2)] hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                            >
                              <Focus className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              title={p.linkedConversationId ? "Desvincular" : "Vincular al chat"}
                              onClick={() =>
                                void patchPrototype(p.id, {
                                  linkedConversationId: p.linkedConversationId ? null : activeConversationId
                                })
                              }
                              className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--cs-ink-2)] hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-primary)]"
                            >
                              {p.linkedConversationId ? <Link2Off className="h-3.5 w-3.5" /> : <Link2 className="h-3.5 w-3.5" />}
                            </button>
                            <button
                              type="button"
                              title="Eliminar"
                              onClick={() => deletePrototype(p)}
                              className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--cs-ink-3)] hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-coral)]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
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
