import { create } from "zustand";
import { temporal } from "zundo";
import type {
  CanvasComment,
  CanvasMode,
  CommentAnchorType,
  DesignReferenceEntry,
  DomSnapshot,
  PrototypeMeta,
  ReferenceMode
} from "@riquex/shared";
import { applyAccentToRoot } from "../lib/color";

export type TopDrawerTab = "comments";
export type SettingsCategory = "appearance" | "frames";

export interface DraftComment {
  anchorType: CommentAnchorType;
  prototypeId: string | null;
  x: number;
  y: number;
  screenX: number;
  screenY: number;
  dom?: DomSnapshot;
}

export interface LivePinPosition {
  x: number;
  y: number;
  visible: boolean;
}

export type DialogState =
  | {
      kind: "confirm";
      title: string;
      message?: string;
      confirmLabel?: string;
      danger?: boolean;
      onConfirm: () => void;
    }
  | {
      kind: "prompt";
      title: string;
      message?: string;
      placeholder?: string;
      defaultValue?: string;
      confirmLabel?: string;
      onSubmit: (value: string) => void;
    }
  | null;

export type ContextMenuState =
  | {
      kind: "node";
      prototypeId: string;
      screenX: number;
      screenY: number;
    }
  | {
      kind: "pane";
      screenX: number;
      screenY: number;
      flowX: number;
      flowY: number;
    }
  | null;

export function readHostConversationId(): string | null {
  const params = new URLSearchParams(window.location.search);
  const sidecarConv = (window as unknown as { sidecar?: { conversationId?: string } }).sidecar
    ?.conversationId;
  return (
    params.get("conversation_id")?.trim() ||
    params.get("conversationId")?.trim() ||
    sidecarConv?.trim() ||
    null
  );
}

function readInitialConversationId(): string | null {
  return readHostConversationId() || localStorage.getItem("rq_active_conversation_id") || null;
}

function readInitialHue(): number {
  const saved = Number(localStorage.getItem("rq_accent_hue"));
  if (Number.isFinite(saved) && saved >= 0 && saved <= 360) return saved;
  return 290;
}

function readInitialIntensity(): number {
  const saved = localStorage.getItem("rq_accent_intensity");
  if (saved !== null) {
    const num = Number(saved);
    if (Number.isFinite(num) && num >= 0 && num <= 100) return num;
  }
  return 72;
}

export interface CanvasState {
  prototypes: PrototypeMeta[];
  comments: CanvasComment[];
  mode: CanvasMode;
  autoRun: boolean;
  activeConversationId: string | null;
  connected: boolean;
  agentapiAvailable: boolean;
  workspaceDir: string;
  reloadTokens: Record<string, number>;
  contentHeights: Record<string, number>;
  livePinPositions: Record<string, Record<string, LivePinPosition>>;
  draftComment: DraftComment | null;
  selectedCommentId: string | null;
  selectedPrototypeIds: string[];
  draggingNode: boolean;
  contextMenu: ContextMenuState;
  dialog: DialogState;
  topDrawerTab: TopDrawerTab | null;
  launcherOpen: boolean;
  helpOpen: boolean;
  settingsOpen: boolean;
  settingsCategory: SettingsCategory;
  referencesOpen: boolean;
  references: DesignReferenceEntry[];
  pinnedReferenceIds: string[];
  referenceMode: ReferenceMode;
  prototypeReferenceMap: Record<string, string>;
  useCuratedReferences: boolean;
  accentHue: number;
  accentIntensity: number;
  showPins: boolean;
  zoom: number;
  focusRequestId: string | null;
  playingPrototypeId: string | null;
  toast: { message: string; tone: "info" | "warn" | "error" | "success" } | null;

  setFullState: (payload: {
    prototypes: PrototypeMeta[];
    comments: CanvasComment[];
    serverConversationId: string | null;
    agentapiAvailable: boolean;
    workspaceDir: string;
  }) => void;
  setConnected: (connected: boolean) => void;
  setMode: (mode: CanvasMode) => void;
  setAutoRun: (autoRun: boolean) => void;
  setActiveConversationId: (id: string | null) => void;
  upsertPrototype: (proto: PrototypeMeta) => void;
  removePrototype: (id: string) => void;
  bumpReload: (prototypeId: string) => void;
  setContentHeight: (prototypeId: string, height: number) => void;
  upsertComment: (comment: CanvasComment) => void;
  removeComment: (id: string) => void;
  setLivePinPositions: (prototypeId: string, positions: Record<string, LivePinPosition>) => void;
  setDraftComment: (draft: DraftComment | null) => void;
  setSelectedCommentId: (id: string | null) => void;
  setSelectedPrototypeIds: (ids: string[]) => void;
  setDraggingNode: (dragging: boolean) => void;
  setContextMenu: (menu: ContextMenuState) => void;
  setDialog: (dialog: DialogState) => void;
  setTopDrawerTab: (tab: TopDrawerTab | null) => void;
  setDrawerOpen: (open: boolean) => void;
  setLauncherOpen: (open: boolean) => void;
  setHelpOpen: (open: boolean) => void;
  setSettingsOpen: (open: boolean, category?: SettingsCategory) => void;
  setSettingsCategory: (category: SettingsCategory) => void;
  setReferencesOpen: (open: boolean) => void;
  setReferences: (entries: DesignReferenceEntry[]) => void;
  togglePinnedReference: (id: string) => void;
  clearPinnedReferences: () => void;
  setReferenceMode: (mode: ReferenceMode) => void;
  linkPrototypeReference: (prototypeId: string, referenceId: string) => void;
  setUseCuratedReferences: (enabled: boolean) => void;
  setAccent: (hue: number, intensity?: number) => void;
  setShowPins: (show: boolean) => void;
  setZoom: (zoom: number) => void;
  requestFocusPrototype: (id: string | null) => void;
  setPlayingPrototypeId: (id: string | null) => void;
  showToast: (message: string, tone?: "info" | "warn" | "error" | "success") => void;
}

export const useCanvasStore = create<CanvasState>()(
  temporal(
    (set) => ({
      prototypes: [],
      comments: [],
      mode: "move",
      autoRun: true,
      activeConversationId: readInitialConversationId(),
      connected: false,
      agentapiAvailable: false,
      workspaceDir: "",
      reloadTokens: {},
      contentHeights: {},
      livePinPositions: {},
      draftComment: null,
      selectedCommentId: null,
      selectedPrototypeIds: [],
      draggingNode: false,
      contextMenu: null,
      dialog: null,
      topDrawerTab: null,
      launcherOpen: false,
      helpOpen: false,
      settingsOpen: false,
      settingsCategory: "appearance",
      referencesOpen: false,
      references: [],
      pinnedReferenceIds: [],
      referenceMode: "faithful",
      prototypeReferenceMap: {},
      useCuratedReferences: localStorage.getItem("rq_use_curated_refs") === "true",
      accentHue: readInitialHue(),
      accentIntensity: readInitialIntensity(),
      showPins: true,
      zoom: 1,
      focusRequestId: null,
      playingPrototypeId: null,
      toast: null,

      setFullState: ({
        prototypes,
        comments,
        serverConversationId,
        agentapiAvailable,
        workspaceDir
      }) =>
        set((state) => {
          const hostConv = readHostConversationId();
          const resolvedConv = hostConv ?? serverConversationId ?? state.activeConversationId;
          return {
            prototypes,
            comments,
            agentapiAvailable,
            workspaceDir,
            activeConversationId: resolvedConv
          };
        }),

      setConnected: (connected) => set({ connected }),
      setMode: (mode) => set({ mode, draftComment: null, contextMenu: null }),
      setAutoRun: (autoRun) => set({ autoRun }),

      setActiveConversationId: (id) => {
        const cleaned = id?.trim() || null;
        if (cleaned) {
          localStorage.setItem("rq_active_conversation_id", cleaned);
        } else {
          localStorage.removeItem("rq_active_conversation_id");
        }
        set({ activeConversationId: cleaned });
      },

      upsertPrototype: (proto) =>
        set((state) => {
          const exists = state.prototypes.some((p) => p.id === proto.id);
          const nextPrototypes = exists
            ? state.prototypes.map((p) => (p.id === proto.id ? proto : p))
            : [...state.prototypes, proto];
          return {
            prototypes: nextPrototypes,
            ...(proto.generationStatus === "generating" ? { contextMenu: null } : {})
          };
        }),

      removePrototype: (id) =>
        set((state) => {
          const nextHeights = { ...state.contentHeights };
          delete nextHeights[id];
          return {
            prototypes: state.prototypes.filter((p) => p.id !== id),
            comments: state.comments.filter((c) => c.prototypeId !== id),
            selectedPrototypeIds: state.selectedPrototypeIds.filter((sid) => sid !== id),
            contentHeights: nextHeights
          };
        }),

      bumpReload: (prototypeId) =>
        set((state) => ({
          reloadTokens: {
            ...state.reloadTokens,
            [prototypeId]: (state.reloadTokens[prototypeId] ?? 0) + 1
          }
        })),

      setContentHeight: (prototypeId, height) =>
        set((state) => {
          const clamped = Math.max(320, Math.min(16000, Math.round(height)));
          if (state.contentHeights[prototypeId] === clamped) return state;
          return {
            contentHeights: {
              ...state.contentHeights,
              [prototypeId]: clamped
            }
          };
        }),

      upsertComment: (comment) =>
        set((state) => {
          const exists = state.comments.some((c) => c.id === comment.id);
          return {
            comments: exists
              ? state.comments.map((c) => (c.id === comment.id ? comment : c))
              : [...state.comments, comment]
          };
        }),

      removeComment: (id) =>
        set((state) => ({
          comments: state.comments.filter((c) => c.id !== id),
          selectedCommentId: state.selectedCommentId === id ? null : state.selectedCommentId
        })),

      setLivePinPositions: (prototypeId, positions) =>
        set((state) => ({
          livePinPositions: {
            ...state.livePinPositions,
            [prototypeId]: positions
          }
        })),

      setDraftComment: (draftComment) => set({ draftComment }),
      setSelectedCommentId: (selectedCommentId) => set({ selectedCommentId }),
      setSelectedPrototypeIds: (selectedPrototypeIds) => set({ selectedPrototypeIds }),
      setDraggingNode: (draggingNode) => set({ draggingNode }),
      setContextMenu: (contextMenu) =>
        set((state) => {
          if (
            contextMenu !== null &&
            state.prototypes.some((p) => p.generationStatus === "generating")
          ) {
            return { contextMenu: null };
          }
          return { contextMenu };
        }),
      setDialog: (dialog) => set({ dialog }),
      setTopDrawerTab: (topDrawerTab) =>
        set((s) => ({
          topDrawerTab,
          helpOpen: topDrawerTab ? false : s.helpOpen,
          settingsOpen: topDrawerTab ? false : s.settingsOpen,
          referencesOpen: topDrawerTab ? false : s.referencesOpen
        })),
      setDrawerOpen: (open) =>
        set((s) => ({
          topDrawerTab: open ? "comments" : null,
          helpOpen: open ? false : s.helpOpen,
          settingsOpen: open ? false : s.settingsOpen,
          referencesOpen: open ? false : s.referencesOpen
        })),
      setLauncherOpen: (launcherOpen) => set({ launcherOpen }),
      setHelpOpen: (helpOpen) =>
        set((s) => ({
          helpOpen,
          settingsOpen: helpOpen ? false : s.settingsOpen,
          referencesOpen: helpOpen ? false : s.referencesOpen,
          topDrawerTab: helpOpen ? null : s.topDrawerTab,
          launcherOpen: helpOpen ? false : s.launcherOpen
        })),
      setSettingsOpen: (settingsOpen, category) =>
        set((s) => ({
          settingsOpen,
          settingsCategory: category ?? s.settingsCategory,
          helpOpen: settingsOpen ? false : s.helpOpen,
          referencesOpen: settingsOpen ? false : s.referencesOpen,
          topDrawerTab: settingsOpen ? null : s.topDrawerTab,
          launcherOpen: settingsOpen ? false : s.launcherOpen
        })),
      setSettingsCategory: (settingsCategory) => set({ settingsCategory }),
      setReferencesOpen: (referencesOpen) =>
        set((s) => ({
          referencesOpen,
          helpOpen: referencesOpen ? false : s.helpOpen,
          settingsOpen: referencesOpen ? false : s.settingsOpen,
          topDrawerTab: referencesOpen ? null : s.topDrawerTab,
          launcherOpen: referencesOpen ? false : s.launcherOpen
        })),
      setReferences: (references) =>
        set((s) => {
          const valid = new Set(references.map((r) => r.id));
          return {
            references,
            pinnedReferenceIds: s.pinnedReferenceIds.filter((id) => valid.has(id))
          };
        }),
      togglePinnedReference: (id) =>
        set((s) => {
          const exists = s.pinnedReferenceIds.includes(id);
          if (exists) {
            return { pinnedReferenceIds: s.pinnedReferenceIds.filter((x) => x !== id) };
          }
          return { pinnedReferenceIds: [...s.pinnedReferenceIds.slice(-2), id] };
        }),
      clearPinnedReferences: () => set({ pinnedReferenceIds: [] }),
      setReferenceMode: (referenceMode) => set({ referenceMode }),
      linkPrototypeReference: (prototypeId, referenceId) =>
        set((s) => ({
          prototypeReferenceMap: { ...s.prototypeReferenceMap, [prototypeId]: referenceId }
        })),
      setUseCuratedReferences: (enabled) => {
        localStorage.setItem("rq_use_curated_refs", enabled ? "true" : "false");
        set({ useCuratedReferences: enabled });
      },
      setAccent: (hue, intensity) =>
        set((state) => {
          const nextHue = ((Math.round(hue) % 360) + 360) % 360;
          const nextIntensity =
            intensity !== undefined
              ? Math.max(0, Math.min(100, Math.round(intensity)))
              : state.accentIntensity;
          localStorage.setItem("rq_accent_hue", String(nextHue));
          localStorage.setItem("rq_accent_intensity", String(nextIntensity));
          applyAccentToRoot(nextHue, nextIntensity);
          return { accentHue: nextHue, accentIntensity: nextIntensity };
        }),
      setShowPins: (showPins) => set({ showPins }),
      setZoom: (zoom) => set({ zoom }),
      requestFocusPrototype: (focusRequestId) => set({ focusRequestId }),
      setPlayingPrototypeId: (playingPrototypeId) =>
        set({
          playingPrototypeId,
          topDrawerTab: null,
          settingsOpen: false,
          helpOpen: false,
          referencesOpen: false,
          contextMenu: null,
          draftComment: null,
          mode: playingPrototypeId ? "interact" : "move"
        }),

      showToast: (message, tone = "info") => {
        set({ toast: { message, tone } });
        window.setTimeout(() => {
          set((s) => (s.toast?.message === message ? { toast: null } : s));
        }, 3800);
      }
    }),
    {
      partialize: (state) => ({ prototypes: state.prototypes }),
      limit: 30
    }
  )
);
