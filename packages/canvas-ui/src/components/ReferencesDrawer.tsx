import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowLeft,
  Bookmark,
  Check,
  ExternalLink,
  Globe,
  Layers,
  LayoutGrid,
  Loader2,
  Pin,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X
} from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import type {
  DesignReferenceEntry,
  ExtractedSectionCandidate,
  ReferenceCategory,
  ReferenceTone,
  UrlExtractionResult
} from "@riquex/shared";
import { useCanvasStore } from "../store/canvasStore";
import { apiFetch, apiUrl } from "../lib/api";
import { M3_SPRING_FAST } from "../lib/motion";
import { ConcaveCorner } from "./ConcaveCorner";
import { Tooltip } from "./Tooltip";

type CategoryGroup =
  | "all"
  | "hero"
  | "editorial"
  | "sections"
  | "conversion"
  | "product"
  | "chrome";

const CATEGORY_GROUPS: Array<{
  id: CategoryGroup;
  label: string;
  subtitle: string;
  matches: ReferenceCategory[];
}> = [
  { id: "all", label: "Todas", subtitle: "Biblioteca completa", matches: [] },
  { id: "hero", label: "Heroes", subtitle: "Aperturas y above-the-fold", matches: ["hero"] },
  {
    id: "editorial",
    label: "Editorial",
    subtitle: "Índices, manifiestos y hairlines",
    matches: ["editorial-index", "full-page"]
  },
  {
    id: "sections",
    label: "Bandas y Bentos",
    subtitle: "Features, grids y cards",
    matches: ["feature-band", "bento", "card-system"]
  },
  {
    id: "conversion",
    label: "Pricing y CTA",
    subtitle: "Precios, prueba social y cierres",
    matches: ["pricing", "social-proof", "cta"]
  },
  {
    id: "product",
    label: "App / Product UI",
    subtitle: "Dashboards, tablas y widgets",
    matches: ["dashboard-shell", "data-table", "interactive-widget"]
  },
  {
    id: "chrome",
    label: "Navbar y Footer",
    subtitle: "Navegación y pies de página",
    matches: ["navbar", "footer", "other"]
  }
];

const CATEGORY_LABELS: Record<ReferenceCategory, string> = {
  hero: "Hero",
  navbar: "Navbar",
  "feature-band": "Feature",
  bento: "Bento",
  "editorial-index": "Editorial",
  pricing: "Pricing",
  "social-proof": "Social Proof",
  cta: "CTA",
  footer: "Footer",
  "dashboard-shell": "Dashboard",
  "data-table": "Tabla",
  "card-system": "Cards",
  "interactive-widget": "Widget",
  "full-page": "Página",
  other: "Otro"
};

function stagingImageUrl(extractionId: string, desktopImagePath: string): string {
  const fileName = desktopImagePath.split(/[\\/]/).pop() || "sec-01-desktop.jpg";
  return apiUrl(`api/references/staging/${encodeURIComponent(extractionId)}/${encodeURIComponent(fileName)}`);
}

export function ReferencesDrawer() {
  const [group, setGroup] = useState<CategoryGroup>("all");
  const [toneFilter, setToneFilter] = useState<"all" | ReferenceTone>("all");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [selectedRef, setSelectedRef] = useState<DesignReferenceEntry | null>(null);

  // URL Extractor sub-view state
  const [extractMode, setExtractMode] = useState(false);
  const [urlInput, setUrlInput] = useState("");
  const [extracting, setExtracting] = useState(false);
  const [extraction, setExtraction] = useState<UrlExtractionResult | null>(null);
  const [savingSectionIds, setSavingSectionIds] = useState<Record<string, boolean>>({});
  const [savedSectionIds, setSavedSectionIds] = useState<Record<string, boolean>>({});
  const [sectionNotes, setSectionNotes] = useState<Record<string, string>>({});

  const {
    referencesOpen,
    references,
    pinnedReferenceIds,
    useCuratedReferences,
    setReferencesOpen,
    setReferences,
    togglePinnedReference,
    setUseCuratedReferences,
    showToast
  } = useCanvasStore(
    useShallow((s) => ({
      referencesOpen: s.referencesOpen,
      references: s.references,
      pinnedReferenceIds: s.pinnedReferenceIds,
      useCuratedReferences: s.useCuratedReferences,
      setReferencesOpen: s.setReferencesOpen,
      setReferences: s.setReferences,
      togglePinnedReference: s.togglePinnedReference,
      setUseCuratedReferences: s.setUseCuratedReferences,
      showToast: s.showToast
    }))
  );

  const loadReferences = async () => {
    setLoading(true);
    try {
      const res = await apiFetch("api/references");
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.references)) {
          setReferences(data.references);
        }
      }
    } catch {
      // ignore transient errors
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (referencesOpen) {
      void loadReferences();
    }
  }, [referencesOpen]);

  const filteredReferences = useMemo(() => {
    const activeGroup = CATEGORY_GROUPS.find((g) => g.id === group);
    const q = query.trim().toLowerCase();
    return references.filter((ref) => {
      if (activeGroup && activeGroup.matches.length > 0 && !activeGroup.matches.includes(ref.category)) {
        return false;
      }
      if (toneFilter !== "all" && ref.tone !== toneFilter) return false;
      if (!q) return true;
      const blob = [
        ref.title,
        ref.sourceHostname,
        ref.category,
        ref.layoutAnatomy,
        ref.industries.join(" "),
        ref.tags.join(" "),
        ref.userNotes
      ]
        .join(" ")
        .toLowerCase();
      return blob.includes(q);
    });
  }, [references, group, toneFilter, query]);

  const handleToggleAutoUse = async () => {
    const next = !useCuratedReferences;
    setUseCuratedReferences(next);
    showToast(
      next
        ? "Auto-inspiración con tu biblioteca activada"
        : "Auto-inspiración desactivada (solo usará las referencias que fijes)",
      "info"
    );
    await apiFetch("api/references/config", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ useCuratedReferences: next })
    }).catch(() => {});
  };

  const handleDelete = async (ref: DesignReferenceEntry) => {
    const res = await apiFetch(`api/references/${encodeURIComponent(ref.id)}`, {
      method: "DELETE"
    });
    if (res.ok) {
      setReferences(references.filter((r) => r.id !== ref.id));
      if (selectedRef?.id === ref.id) setSelectedRef(null);
      showToast("Referencia eliminada de la biblioteca", "info");
    }
  };

  const handleExtractUrl = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const raw = urlInput.trim();
    if (!raw || extracting) return;
    const normalized = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    setExtracting(true);
    setExtraction(null);
    setSavedSectionIds({});
    setSectionNotes({});
    try {
      const res = await apiFetch("api/references/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: normalized, includeMobile: false, maxSections: 12 })
      });
      const data = await res.json();
      if (res.ok && data?.ok && data.extraction) {
        setExtraction(data.extraction);
        showToast(
          `${data.extraction.sections.length} secciones detectadas en ${data.extraction.hostname}`,
          "success"
        );
      } else {
        showToast(data?.error || "No se pudo extraer esa URL.", "error");
      }
    } catch {
      showToast("Error de red al analizar la URL.", "error");
    } finally {
      setExtracting(false);
    }
  };

  const handleQuickSaveSection = async (sec: ExtractedSectionCandidate) => {
    if (!extraction || savingSectionIds[sec.sectionId]) return;
    setSavingSectionIds((prev) => ({ ...prev, [sec.sectionId]: true }));
    try {
      const note = (sectionNotes[sec.sectionId] || "").trim();
      const fonts = sec.metrics.fontFamilies.slice(0, 2).join(" + ") || "Sans editorial";
      const layoutAnatomy = `Bloque ${sec.metrics.layoutType} de ${sec.metrics.width}×${sec.metrics.height}px${sec.metrics.gridColumns ? ` (grid: ${sec.metrics.gridColumns})` : ""}, tipografía ${fonts} (H:${sec.metrics.headingPx ?? "auto"}px / body:${sec.metrics.bodyPx ?? "auto"}px), paddingY ${sec.metrics.paddingY}px, radio ${sec.metrics.borderRadius}.`;
      const whyItWorks = [
        note || `Composición ${sec.metrics.layoutType} limpia en tono ${extraction.paletteSummary.tone} capturada desde ${extraction.hostname}`,
        `Escala tipográfica y proporción vertical (${sec.metrics.height}px) bien equilibradas`
      ];

      const res = await apiFetch("api/references/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          extractionId: extraction.extractionId,
          sectionId: sec.sectionId,
          title: `${extraction.hostname} — ${sec.suggestedTitle}`,
          category: sec.suggestedCategory,
          register: ["dashboard-shell", "data-table", "interactive-widget"].includes(
            sec.suggestedCategory
          )
            ? "product"
            : "brand",
          tone: extraction.paletteSummary.tone,
          density: sec.metrics.paddingY >= 96 ? "airy" : sec.metrics.paddingY <= 32 ? "dense" : "balanced",
          industries: [],
          tags: [sec.metrics.layoutType, extraction.paletteSummary.tone],
          layoutAnatomy,
          whyItWorks,
          avoidCopying: [`No copiar marca ni textos literales de ${extraction.hostname}`],
          userNotes: note
        })
      });
      const data = await res.json();
      if (res.ok && data?.ok) {
        setSavedSectionIds((prev) => ({ ...prev, [sec.sectionId]: true }));
        void loadReferences();
        showToast("Sección guardada en tu biblioteca global", "success");
      } else {
        showToast(data?.error || "No se pudo guardar la sección.", "error");
      }
    } finally {
      setSavingSectionIds((prev) => ({ ...prev, [sec.sectionId]: false }));
    }
  };

  return (
    <AnimatePresence>
      {referencesOpen && (
        <motion.aside
          key="references-drawer"
          initial={{ x: "104%" }}
          animate={{ x: "0%" }}
          exit={{ x: "104%" }}
          transition={{ type: "spring", stiffness: 360, damping: 34, mass: 0.88 }}
          className="os-squircle pointer-events-auto absolute bottom-[48px] right-0 top-[48px] z-40 flex w-[min(920px,calc(100%-16px))] flex-col rounded-l-[38px] bg-[var(--cs-shell)] p-5"
        >
          {/* Welded Concave Corners Fusing the Drawer into the Right Bezel */}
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

          {/* Top Bar */}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5">
              {extractMode || selectedRef ? (
                <motion.button
                  whileTap={{ scale: 0.92 }}
                  transition={M3_SPRING_FAST}
                  type="button"
                  onClick={() => {
                    if (selectedRef) setSelectedRef(null);
                    else setExtractMode(false);
                  }}
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--cs-surface)] text-[var(--cs-ink-2)] transition-colors hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                >
                  <ArrowLeft className="h-4 w-4" />
                </motion.button>
              ) : (
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--cs-secondary-container)] text-[var(--cs-on-secondary)]">
                  <Bookmark className="h-4 w-4" />
                </div>
              )}
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-[14.5px] font-semibold tracking-[-0.01em] text-[var(--cs-ink)]">
                    {selectedRef
                      ? selectedRef.title
                      : extractMode
                        ? "Extraer referencias desde URL"
                        : "Biblioteca de Referencias"}
                  </h2>
                  {!extractMode && !selectedRef && (
                    <span className="rounded-full bg-[var(--cs-secondary-container)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--cs-on-secondary)]">
                      {references.length}
                    </span>
                  )}
                </div>
                <p className="text-[10.5px] text-[var(--cs-ink-3)]">
                  {extractMode
                    ? "Pega una URL real, elige qué secciones valen la pena y guárdalas para todos tus proyectos"
                    : selectedRef
                      ? `${selectedRef.sourceHostname} · ${CATEGORY_LABELS[selectedRef.category]} · ${selectedRef.tone}`
                      : "Global (~/.riquex-canvas/references/) · Fija piezas puntuales o activa auto-inspiración"}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {!extractMode && !selectedRef && (
                <>
                  <Tooltip
                    label={
                      useCuratedReferences
                        ? "Auto-inspiración activada"
                        : "Auto-inspiración desactivada"
                    }
                    description={
                      useCuratedReferences
                        ? "El motor buscará patrones afines automáticamente al diseñar."
                        : "No se usará tu biblioteca automáticamente; solo las piezas que fijes con el pin."
                    }
                    placement="bottom"
                  >
                    <motion.button
                      whileTap={{ scale: 0.94 }}
                      transition={M3_SPRING_FAST}
                      type="button"
                      onClick={() => void handleToggleAutoUse()}
                      className={`flex h-8 items-center gap-1.5 rounded-full px-3 text-[11.5px] font-medium transition-colors ${
                        useCuratedReferences
                          ? "bg-[var(--cs-secondary-container)] text-[var(--cs-on-secondary)]"
                          : "bg-[var(--cs-surface)] text-[var(--cs-ink-2)] hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                      }`}
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>Auto: {useCuratedReferences ? "ON" : "OFF"}</span>
                    </motion.button>
                  </Tooltip>

                  <motion.button
                    whileTap={{ scale: 0.94 }}
                    transition={M3_SPRING_FAST}
                    type="button"
                    onClick={() => setExtractMode(true)}
                    className="flex h-8 items-center gap-1.5 rounded-full bg-[var(--cs-primary)] px-3.5 text-[11.5px] font-semibold text-[var(--cs-on-primary)] transition-opacity hover:opacity-92"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Extraer URL</span>
                  </motion.button>
                </>
              )}

              <motion.button
                whileTap={{ scale: 0.9 }}
                transition={M3_SPRING_FAST}
                type="button"
                onClick={() => setReferencesOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--cs-surface)] text-[var(--cs-ink-2)] transition-colors hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
              >
                <X className="h-4 w-4" />
              </motion.button>
            </div>
          </div>

          {/* MODE A: Single Reference Detail View */}
          {selectedRef ? (
            <div className="flex flex-1 flex-col gap-4 overflow-y-auto pr-1 md:flex-row">
              <div className="flex flex-1 flex-col gap-3">
                <div className="os-squircle overflow-hidden rounded-[20px] bg-[var(--cs-surface)]">
                  <img
                    src={apiUrl(`api/references/${encodeURIComponent(selectedRef.id)}/image`)}
                    alt={selectedRef.title}
                    className="max-h-[420px] w-full object-contain bg-[var(--cs-canvas)]"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-[16px] bg-[var(--cs-surface)] px-4 py-2.5">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--cs-ink-2)]">
                    <span className="font-mono text-[var(--cs-ink)]">
                      {selectedRef.metrics.width}×{selectedRef.metrics.height}px
                    </span>
                    <span>·</span>
                    <span>{selectedRef.metrics.layoutType}</span>
                    {selectedRef.metrics.fontFamilies[0] && (
                      <>
                        <span>·</span>
                        <span>{selectedRef.metrics.fontFamilies[0]}</span>
                      </>
                    )}
                    <span>·</span>
                    <span>radius {selectedRef.metrics.borderRadius}</span>
                  </div>
                  <a
                    href={selectedRef.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-1 text-[11px] font-medium text-[var(--cs-primary)] hover:underline"
                  >
                    <span>Abrir sitio</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>

              <div className="flex w-full shrink-0 flex-col gap-3 md:w-[310px]">
                <div className="os-squircle flex flex-col gap-2.5 rounded-[20px] bg-[var(--cs-surface)] p-4">
                  <span className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--cs-ink-3)]">
                    Anatomía estructural
                  </span>
                  <p className="text-[12px] leading-relaxed text-[var(--cs-ink)]">
                    {selectedRef.layoutAnatomy}
                  </p>
                </div>

                {selectedRef.whyItWorks.length > 0 && (
                  <div className="os-squircle flex flex-col gap-2 rounded-[20px] bg-[var(--cs-surface)] p-4">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--cs-ink-3)]">
                      Por qué funciona
                    </span>
                    <ul className="flex flex-col gap-1.5 text-[11.5px] leading-snug text-[var(--cs-ink-2)]">
                      {selectedRef.whyItWorks.map((w, i) => (
                        <li key={i} className="flex gap-2">
                          <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--cs-primary)]" />
                          <span>{w}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {selectedRef.avoidCopying.length > 0 && (
                  <div className="os-squircle flex flex-col gap-2 rounded-[20px] bg-[var(--cs-surface)] p-4">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--cs-ink-3)]">
                      Qué NO copiar
                    </span>
                    <ul className="flex flex-col gap-1 text-[11px] leading-snug text-[var(--cs-ink-3)]">
                      {selectedRef.avoidCopying.map((a, i) => (
                        <li key={i}>• {a}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="mt-auto flex items-center gap-2 pt-1">
                  <motion.button
                    whileTap={{ scale: 0.95 }}
                    transition={M3_SPRING_FAST}
                    type="button"
                    onClick={() => {
                      togglePinnedReference(selectedRef.id);
                      const nowPinned = !pinnedReferenceIds.includes(selectedRef.id);
                      showToast(
                        nowPinned
                          ? "Referencia fijada para tu próximo prompt"
                          : "Referencia desfijada",
                        "success"
                      );
                    }}
                    className={`flex flex-1 items-center justify-center gap-1.5 rounded-full py-2.5 text-[12px] font-semibold transition-colors ${
                      pinnedReferenceIds.includes(selectedRef.id)
                        ? "bg-[var(--cs-secondary-container)] text-[var(--cs-on-secondary)]"
                        : "bg-[var(--cs-primary)] text-[var(--cs-on-primary)]"
                    }`}
                  >
                    <Pin className="h-3.5 w-3.5" />
                    <span>
                      {pinnedReferenceIds.includes(selectedRef.id)
                        ? "Fijada en el prompt"
                        : "Fijar en el prompt"}
                    </span>
                  </motion.button>

                  <motion.button
                    whileTap={{ scale: 0.92 }}
                    transition={M3_SPRING_FAST}
                    type="button"
                    onClick={() => void handleDelete(selectedRef)}
                    className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--cs-surface)] text-[var(--cs-ink-2)] transition-colors hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-coral)]"
                  >
                    <Trash2 className="h-4 w-4" />
                  </motion.button>
                </div>
              </div>
            </div>
          ) : extractMode ? (
            /* MODE B: URL Extractor View */
            <div className="flex flex-1 flex-col gap-4 overflow-hidden">
              <form onSubmit={handleExtractUrl} className="flex items-center gap-2">
                <div className="flex h-11 flex-1 items-center gap-2.5 rounded-full bg-[var(--cs-surface)] px-4">
                  <Globe className="h-4 w-4 shrink-0 text-[var(--cs-ink-2)]" />
                  <input
                    type="text"
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    placeholder="https://linear.app o cualquier sitio web…"
                    className="w-full bg-transparent text-[13px] text-[var(--cs-ink)] placeholder-[var(--cs-ink-3)] outline-none"
                  />
                  {urlInput && (
                    <button
                      type="button"
                      onClick={() => setUrlInput("")}
                      className="text-[var(--cs-ink-3)] hover:text-[var(--cs-ink)]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <motion.button
                  whileTap={{ scale: 0.95 }}
                  transition={M3_SPRING_FAST}
                  type="submit"
                  disabled={extracting || !urlInput.trim()}
                  className="flex h-11 items-center gap-2 rounded-full bg-[var(--cs-primary)] px-5 text-[12.5px] font-semibold text-[var(--cs-on-primary)] transition-opacity disabled:opacity-45"
                >
                  {extracting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Analizando…</span>
                    </>
                  ) : (
                    <span>Analizar secciones</span>
                  )}
                </motion.button>
              </form>

              <div className="flex-1 overflow-y-auto pr-1">
                {!extraction && !extracting && (
                  <div className="os-squircle flex h-full min-h-[260px] flex-col items-center justify-center gap-2 rounded-[24px] bg-[var(--cs-surface)] p-8 text-center">
                    <Globe className="h-7 w-7 text-[var(--cs-primary)]" />
                    <p className="text-[13px] font-semibold text-[var(--cs-ink)]">
                      Extrae bloques reales con Playwright
                    </p>
                    <p className="max-w-[420px] text-[11.5px] leading-relaxed text-[var(--cs-ink-3)]">
                      Pega una URL de Minimal Gallery, Godly, Land-book o cualquier landing HTML/CSS.
                      Detectaremos sus secciones y recortaremos cada una para que guardes solo las mejores.
                    </p>
                  </div>
                )}

                {extraction && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {extraction.sections.map((sec) => {
                      const isSaved = Boolean(savedSectionIds[sec.sectionId]);
                      const isSaving = Boolean(savingSectionIds[sec.sectionId]);
                      return (
                        <div
                          key={sec.sectionId}
                          className="os-squircle flex flex-col overflow-hidden rounded-[20px] bg-[var(--cs-surface)]"
                        >
                          <div className="relative aspect-[16/10] w-full overflow-hidden bg-[var(--cs-canvas)]">
                            <img
                              src={stagingImageUrl(extraction.extractionId, sec.desktopImagePath)}
                              alt={sec.suggestedTitle}
                              className="h-full w-full object-cover object-top"
                            />
                            <span className="absolute left-2.5 top-2.5 rounded-full bg-[var(--cs-shell)]/90 px-2.5 py-0.5 font-mono text-[10px] font-medium text-[var(--cs-ink)]">
                              {CATEGORY_LABELS[sec.suggestedCategory]} · {sec.bbox.width}×{sec.bbox.height}
                            </span>
                          </div>
                          <div className="flex flex-1 flex-col gap-2.5 p-3.5">
                            <div>
                              <p className="truncate text-[12.5px] font-semibold text-[var(--cs-ink)]">
                                {sec.suggestedTitle}
                              </p>
                              <p className="mt-0.5 truncate font-mono text-[10px] text-[var(--cs-ink-3)]">
                                {sec.metrics.layoutType} · {sec.metrics.fontFamilies[0] || "sans"} · {sec.metrics.backgroundColor || "auto"}
                              </p>
                            </div>
                            <input
                              type="text"
                              value={sectionNotes[sec.sectionId] || ""}
                              onChange={(e) =>
                                setSectionNotes((prev) => ({
                                  ...prev,
                                  [sec.sectionId]: e.target.value
                                }))
                              }
                              placeholder="Nota opcional (qué te gustó de este bloque)…"
                              className="h-8 w-full rounded-full bg-[var(--cs-surface-high)] px-3 text-[11px] text-[var(--cs-ink)] placeholder-[var(--cs-ink-3)] outline-none"
                            />
                            <motion.button
                              whileTap={{ scale: 0.96 }}
                              transition={M3_SPRING_FAST}
                              type="button"
                              disabled={isSaved || isSaving}
                              onClick={() => void handleQuickSaveSection(sec)}
                              className={`flex h-8 items-center justify-center gap-1.5 rounded-full text-[11.5px] font-semibold transition-colors ${
                                isSaved
                                  ? "bg-[var(--cs-secondary-container)] text-[var(--cs-on-secondary)]"
                                  : "bg-[var(--cs-primary)] text-[var(--cs-on-primary)] hover:opacity-92"
                              }`}
                            >
                              {isSaved ? (
                                <>
                                  <Check className="h-3.5 w-3.5" />
                                  <span>Guardada</span>
                                </>
                              ) : isSaving ? (
                                <>
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  <span>Guardando…</span>
                                </>
                              ) : (
                                <>
                                  <Bookmark className="h-3.5 w-3.5" />
                                  <span>Guardar en biblioteca</span>
                                </>
                              )}
                            </motion.button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* MODE C: Main Curated Gallery View */
            <div className="flex flex-1 flex-col gap-4 overflow-hidden md:flex-row">
              {/* Left Category Sidebar (M3 Expressive Segmented Stack) */}
              <div className="flex w-full shrink-0 flex-col gap-2.5 md:w-[226px]">
                <div className="flex h-10 items-center gap-2 rounded-full bg-[var(--cs-surface)] px-3.5">
                  <Search className="h-3.5 w-3.5 shrink-0 text-[var(--cs-ink-2)]" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Buscar patrón o sitio…"
                    className="w-full bg-transparent text-[12.5px] text-[var(--cs-ink)] placeholder-[var(--cs-ink-3)] outline-none"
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

                {/* Tone quick filter */}
                <div className="flex items-center gap-1 rounded-full bg-[var(--cs-surface)] p-1">
                  {(
                    [
                      { id: "all", label: "Todos" },
                      { id: "dark", label: "Oscuro" },
                      { id: "light", label: "Claro" },
                      { id: "tinted", label: "Tintado" }
                    ] as const
                  ).map((t) => {
                    const active = toneFilter === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setToneFilter(t.id)}
                        className={`flex-1 rounded-full py-1 text-[10.5px] font-medium transition-colors ${
                          active
                            ? "bg-[var(--cs-primary)] text-[var(--cs-on-primary)]"
                            : "text-[var(--cs-ink-2)] hover:text-[var(--cs-ink)]"
                        }`}
                      >
                        {t.label}
                      </button>
                    );
                  })}
                </div>

                {/* Segmented Category Stack */}
                <div className="flex flex-row gap-1 overflow-x-auto md:flex-1 md:flex-col md:overflow-y-auto">
                  {CATEGORY_GROUPS.map((g, idx) => {
                    const active = group === g.id;
                    const count =
                      g.id === "all"
                        ? references.length
                        : references.filter((r) => g.matches.includes(r.category)).length;
                    const isFirst = idx === 0;
                    const isLast = idx === CATEGORY_GROUPS.length - 1;
                    const cornerClass = isFirst
                      ? "rounded-t-[20px] rounded-b-[8px]"
                      : isLast
                        ? "rounded-t-[8px] rounded-b-[20px]"
                        : "rounded-[8px]";

                    return (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => setGroup(g.id)}
                        className={`os-squircle flex shrink-0 items-center justify-between gap-2 px-3.5 py-2.5 text-left transition-colors ${cornerClass} ${
                          active
                            ? "bg-[var(--cs-secondary-container)] text-[var(--cs-on-secondary)]"
                            : "bg-[var(--cs-surface)] text-[var(--cs-ink)] hover:bg-[var(--cs-surface-high)]"
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="truncate text-[12px] font-medium">{g.label}</div>
                          <div
                            className={`hidden truncate text-[10px] md:block ${
                              active ? "opacity-80" : "text-[var(--cs-ink-3)]"
                            }`}
                          >
                            {g.subtitle}
                          </div>
                        </div>
                        <span
                          className={`shrink-0 rounded-full px-1.5 py-0.5 font-mono text-[10px] ${
                            active
                              ? "bg-[var(--cs-on-secondary)]/15 text-[var(--cs-on-secondary)]"
                              : "bg-[var(--cs-surface-high)] text-[var(--cs-ink-2)]"
                          }`}
                        >
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Right Gallery Grid */}
              <div className="flex flex-1 flex-col gap-3 overflow-hidden">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-[11px] text-[var(--cs-ink-2)]">
                    <LayoutGrid className="h-3.5 w-3.5 text-[var(--cs-primary)]" />
                    <span>
                      {filteredReferences.length}{" "}
                      {filteredReferences.length === 1 ? "patrón" : "patrones"}
                    </span>
                    {pinnedReferenceIds.length > 0 && (
                      <span className="rounded-full bg-[var(--cs-secondary-container)] px-2 py-0.5 text-[10px] font-medium text-[var(--cs-on-secondary)]">
                        {pinnedReferenceIds.length} fijada{pinnedReferenceIds.length > 1 ? "s" : ""} para el prompt
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadReferences()}
                    className="flex items-center gap-1 rounded-full bg-[var(--cs-surface)] px-2.5 py-1 text-[10.5px] text-[var(--cs-ink-2)] transition-colors hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
                  >
                    <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
                    <span>Actualizar</span>
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto pr-1">
                  {filteredReferences.length === 0 ? (
                    <div className="os-squircle flex h-full min-h-[260px] flex-col items-center justify-center gap-2.5 rounded-[24px] bg-[var(--cs-surface)] p-8 text-center">
                      <Layers className="h-7 w-7 text-[var(--cs-ink-3)]" />
                      <p className="text-[13px] font-semibold text-[var(--cs-ink)]">
                        {references.length === 0
                          ? "Tu biblioteca está vacía"
                          : "Sin resultados con este filtro"}
                      </p>
                      <p className="max-w-[360px] text-[11.5px] text-[var(--cs-ink-3)]">
                        {references.length === 0
                          ? "Extrae secciones desde cualquier URL o pídemelo en el chat para construir tu catálogo de buen diseño."
                          : "Prueba cambiando la categoría, el tono o el texto de búsqueda."}
                      </p>
                      {references.length === 0 && (
                        <button
                          type="button"
                          onClick={() => setExtractMode(true)}
                          className="mt-1 rounded-full bg-[var(--cs-primary)] px-4 py-1.5 text-[11.5px] font-semibold text-[var(--cs-on-primary)]"
                        >
                          + Extraer primera URL
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {filteredReferences.map((ref) => {
                        const isPinned = pinnedReferenceIds.includes(ref.id);
                        return (
                          <div
                            key={ref.id}
                            className="os-squircle group flex flex-col overflow-hidden rounded-[20px] bg-[var(--cs-surface)] transition-colors hover:bg-[var(--cs-surface-high)]"
                          >
                            <button
                              type="button"
                              onClick={() => setSelectedRef(ref)}
                              className="relative aspect-[16/10] w-full overflow-hidden bg-[var(--cs-canvas)] text-left"
                            >
                              <img
                                src={apiUrl(`api/references/${encodeURIComponent(ref.id)}/image`)}
                                alt={ref.title}
                                loading="lazy"
                                className="h-full w-full object-cover object-top transition-transform duration-300 group-hover:scale-[1.02]"
                              />
                              <div className="absolute left-2.5 top-2.5 flex items-center gap-1.5">
                                <span className="rounded-full bg-[var(--cs-shell)]/90 px-2.5 py-0.5 text-[10px] font-semibold text-[var(--cs-ink)]">
                                  {CATEGORY_LABELS[ref.category]}
                                </span>
                                <span className="rounded-full bg-[var(--cs-shell)]/80 px-2 py-0.5 font-mono text-[9.5px] text-[var(--cs-ink-2)]">
                                  {ref.sourceHostname}
                                </span>
                              </div>
                            </button>

                            <div className="flex flex-1 flex-col gap-2 p-3.5">
                              <button
                                type="button"
                                onClick={() => setSelectedRef(ref)}
                                className="text-left"
                              >
                                <h3 className="line-clamp-1 text-[12.5px] font-semibold text-[var(--cs-ink)]">
                                  {ref.title}
                                </h3>
                                <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-[var(--cs-ink-2)]">
                                  {ref.layoutAnatomy}
                                </p>
                              </button>

                              <div className="mt-auto flex items-center justify-between gap-2 pt-1.5">
                                <motion.button
                                  whileTap={{ scale: 0.94 }}
                                  transition={M3_SPRING_FAST}
                                  type="button"
                                  onClick={() => {
                                    togglePinnedReference(ref.id);
                                    showToast(
                                      isPinned
                                        ? "Referencia quitada del prompt"
                                        : "Fijada para inspirar tu próximo diseño",
                                      "info"
                                    );
                                  }}
                                  className={`flex h-7 items-center gap-1.5 rounded-full px-3 text-[11px] font-medium transition-colors ${
                                    isPinned
                                      ? "bg-[var(--cs-secondary-container)] text-[var(--cs-on-secondary)]"
                                      : "bg-[var(--cs-surface-high)] text-[var(--cs-ink-2)] hover:bg-[var(--cs-surface-highest)] hover:text-[var(--cs-ink)]"
                                  }`}
                                >
                                  <Pin className="h-3 w-3" />
                                  <span>{isPinned ? "Fijada" : "Fijar"}</span>
                                </motion.button>

                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => setSelectedRef(ref)}
                                    className="rounded-full px-2.5 py-1 text-[10.5px] font-medium text-[var(--cs-ink-2)] transition-colors hover:bg-[var(--cs-surface-highest)] hover:text-[var(--cs-ink)]"
                                  >
                                    Ver ficha
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleDelete(ref)}
                                    className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--cs-ink-3)] transition-colors hover:bg-[var(--cs-surface-highest)] hover:text-[var(--cs-coral)]"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
