import { useEffect } from "react";
import type { DesignReferenceEntry, DomSnapshot, WsEvent } from "@riquex/shared";
import { readHostConversationId, useCanvasStore } from "../store/canvasStore";
import { apiFetch, apiUrl } from "../lib/api";

export function refreshReferencesFromServer() {
  void apiFetch("api/references")
    .then((r) => (r.ok ? r.json() : null))
    .then((data: { references?: DesignReferenceEntry[]; useCuratedReferences?: boolean } | null) => {
      if (data && Array.isArray(data.references)) {
        useCanvasStore.getState().setReferences(data.references);
        if (typeof data.useCuratedReferences === "boolean") {
          useCanvasStore.getState().setUseCuratedReferences(data.useCuratedReferences);
        }
      }
    })
    .catch(() => {});
}

function applyRealtimeEvent(event: WsEvent) {
  const store = useCanvasStore.getState();

  switch (event.type) {
    case "state:sync":
      store.setFullState({
        prototypes: event.prototypes,
        comments: event.comments,
        serverConversationId: event.serverConversationId,
        agentapiAvailable: event.agentapiAvailable,
        workspaceDir: event.workspaceDir
      });
      break;
    case "prototype:updated":
      store.upsertPrototype(event.prototype);
      break;
    case "prototype:reload":
      store.bumpReload(event.prototypeId);
      break;
    case "prototype:deleted":
      store.removePrototype(event.prototypeId);
      break;
    case "comment:created":
    case "comment:updated":
      store.upsertComment(event.comment);
      break;
    case "comment:deleted":
      store.removeComment(event.commentId);
      break;
    case "canvas:focus":
      store.requestFocusPrototype(event.prototypeId);
      break;
    case "references:updated":
      refreshReferencesFromServer();
      break;
    case "ui:reload":
      window.location.reload();
      break;
  }
}

export function useCanvasSocket() {
  useEffect(() => {
    let es: EventSource | null = null;
    let reconnectTimer: number | null = null;
    let pollTimer: number | null = null;
    let disposed = false;

    const hydrateHttp = () => {
      void apiFetch("api/state")
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (!disposed && data && Array.isArray(data.prototypes)) {
            useCanvasStore.getState().setFullState({
              prototypes: data.prototypes,
              comments: data.comments ?? [],
              serverConversationId: data.serverConversationId ?? null,
              agentapiAvailable: Boolean(data.agentapiAvailable),
              workspaceDir: data.workspaceDir ?? ""
            });
          }
        })
        .catch(() => {});
    };

    const syncHostConversation = () => {
      const hostConv = readHostConversationId();
      if (hostConv && useCanvasStore.getState().activeConversationId !== hostConv) {
        useCanvasStore.getState().setActiveConversationId(hostConv);
      }
    };

    syncHostConversation();
    const hostSyncTimer = window.setTimeout(syncHostConversation, 250);
    hydrateHttp();
    refreshReferencesFromServer();

    const connectSse = () => {
      if (disposed) return;
      try {
        es = new EventSource(apiUrl("api/events"));

        es.onopen = () => {
          useCanvasStore.getState().setConnected(true);
          if (pollTimer) {
            clearInterval(pollTimer);
            pollTimer = null;
          }
        };

        es.onmessage = (evt) => {
          try {
            const event = JSON.parse(String(evt.data)) as WsEvent;
            applyRealtimeEvent(event);
          } catch {
            // ignore malformed SSE payloads
          }
        };

        es.onerror = () => {
          useCanvasStore.getState().setConnected(false);
          es?.close();
          es = null;
          if (!disposed) {
            if (!pollTimer) {
              pollTimer = window.setInterval(hydrateHttp, 2500);
            }
            reconnectTimer = window.setTimeout(connectSse, 2000);
          }
        };
      } catch {
        if (!pollTimer) {
          pollTimer = window.setInterval(hydrateHttp, 2500);
        }
      }
    };

    connectSse();

    const handleMessage = (event: MessageEvent) => {
      const data = event.data;
      if (!data || typeof data !== "object" || typeof data.type !== "string") return;

      const store = useCanvasStore.getState();

      const resolveIframe = (prototypeId: string) =>
        document.querySelector<HTMLIFrameElement>(
          `iframe[data-player-prototype-id="${prototypeId}"]`
        ) ||
        document.querySelector<HTMLIFrameElement>(
          `iframe[data-prototype-id="${prototypeId}"]`
        );

      if (data.type === "rq:element-picked") {
        const prototypeId = String(data.prototypeId);
        const iframe = resolveIframe(prototypeId);
        const iframeRect = iframe?.getBoundingClientRect();
        const scale =
          iframe && iframeRect && iframe.offsetWidth ? iframeRect.width / iframe.offsetWidth : 1;

        store.setDraftComment({
          anchorType: "dom",
          prototypeId,
          x: Number(data.relX) || 0,
          y: Number(data.relY) || 0,
          screenX: iframeRect
            ? iframeRect.left + (Number(data.relX) || 0) * scale
            : window.innerWidth / 2,
          screenY: iframeRect
            ? iframeRect.top + (Number(data.relY) || 0) * scale
            : window.innerHeight / 2,
          dom: data.dom as DomSnapshot
        });
      } else if (data.type === "rq:artboard-clicked") {
        const prototypeId = String(data.prototypeId);
        const iframe = resolveIframe(prototypeId);
        const iframeRect = iframe?.getBoundingClientRect();
        const scale =
          iframe && iframeRect && iframe.offsetWidth ? iframeRect.width / iframe.offsetWidth : 1;

        store.setDraftComment({
          anchorType: "artboard",
          prototypeId,
          x: Number(data.relX) || 0,
          y: Number(data.relY) || 0,
          screenX: iframeRect
            ? iframeRect.left + (Number(data.relX) || 0) * scale
            : window.innerWidth / 2,
          screenY: iframeRect
            ? iframeRect.top + (Number(data.relY) || 0) * scale
            : window.innerHeight / 2
        });
      } else if (data.type === "rq:pin-positions") {
        store.setLivePinPositions(String(data.prototypeId), data.positions || {});
      } else if (data.type === "rq:content-height") {
        const prototypeId = String(data.prototypeId);
        const canvasIframe = document.querySelector<HTMLIFrameElement>(
          `iframe[data-prototype-id="${prototypeId}"]`
        );
        if (
          canvasIframe?.contentWindow &&
          event.source === canvasIframe.contentWindow &&
          typeof data.height === "number" &&
          Number.isFinite(data.height)
        ) {
          store.setContentHeight(prototypeId, data.height);
        }
      } else if (data.type === "rq:bridge-ready") {
        const prototypeId = String(data.prototypeId);
        const iframe = resolveIframe(prototypeId);
        if (iframe?.contentWindow && event.source === iframe.contentWindow) {
          const isPlayer = iframe.hasAttribute("data-player-prototype-id");
          const proto = store.prototypes.find((p) => p.id === prototypeId);
          const bridgeMode = isPlayer
            ? store.mode === "pick"
              ? "pick"
              : "interact"
            : store.mode === "move"
              ? "interact"
              : store.mode;
          iframe.contentWindow.postMessage(
            { type: "rq:set-mode", mode: bridgeMode, prototypeId },
            "*"
          );
          iframe.contentWindow.postMessage(
            { type: "rq:set-theme", hue: store.accentHue, intensity: store.accentIntensity },
            "*"
          );
          if (!isPlayer) {
            iframe.contentWindow.postMessage(
              {
                type: "rq:set-full-height",
                enabled: proto?.interactive === false && proto?.generationStatus !== "generating",
                baseViewportHeight: proto?.height ?? 780
              },
              "*"
            );
          }
          const selectors = store.comments
            .filter((c) => c.prototypeId === prototypeId && c.dom?.selector)
            .map((c) => ({ commentId: c.id, selector: c.dom!.selector }));
          iframe.contentWindow.postMessage(
            { type: "rq:track-selectors", selectors },
            "*"
          );
        }
      }
    };

    window.addEventListener("message", handleMessage);

    return () => {
      disposed = true;
      clearTimeout(hostSyncTimer);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pollTimer) clearInterval(pollTimer);
      es?.close();
      window.removeEventListener("message", handleMessage);
    };
  }, []);
}
