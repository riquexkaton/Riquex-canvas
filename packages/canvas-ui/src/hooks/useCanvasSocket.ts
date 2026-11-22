import { useEffect } from "react";
import type {
  DesignSystemsResponse,
  DomSnapshot,
  SkillsResponse,
  WorkflowsResponse,
  WsEvent
} from "@riquex/shared";
import { useCanvasStore } from "../store/canvasStore";
import { apiFetch, apiUrl } from "../lib/api";

export function refreshSkillsFromServer() {
  void apiFetch("api/skills")
    .then((r) => (r.ok ? r.json() : null))
    .then((data: SkillsResponse | null) => {
      if (data && Array.isArray(data.skills)) {
        useCanvasStore.getState().setSkillsState(data);
      }
    })
    .catch(() => {});
}

export function refreshWorkflowsFromServer() {
  void apiFetch("api/workflows")
    .then((r) => (r.ok ? r.json() : null))
    .then((data: WorkflowsResponse | null) => {
      if (data && Array.isArray(data.workflows)) {
        useCanvasStore.getState().setWorkflowsState(data);
      }
    })
    .catch(() => {});
}

export function refreshDesignSystemsFromServer() {
  void apiFetch("api/design-systems")
    .then((r) => (r.ok ? r.json() : null))
    .then((data: DesignSystemsResponse | null) => {
      if (data && Array.isArray(data.systems)) {
        useCanvasStore.getState().setDesignSystemsState(data);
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
    case "prototype:snapshot-request": {
      const iframe =
        document.querySelector<HTMLIFrameElement>(
          `iframe[data-player-prototype-id="${event.prototypeId}"]`
        ) ||
        document.querySelector<HTMLIFrameElement>(
          `iframe[data-prototype-id="${event.prototypeId}"]`
        );
      if (iframe?.contentWindow) {
        const dispatchCapture = () => {
          iframe.contentWindow?.postMessage(
            {
              type: "rq:capture-snapshot",
              requestId: event.requestId,
              maxWidth: event.maxWidth ?? 1024,
              quality: event.quality ?? 0.78
            },
            "*"
          );
        };
        // Avoid capturing mid-reload if the iframe document is still loading
        let ready = false;
        try {
          ready = iframe.contentDocument?.readyState === "complete";
        } catch {
          ready = true;
        }
        if (ready) {
          dispatchCapture();
        } else {
          let sent = false;
          const finish = () => {
            if (sent) return;
            sent = true;
            iframe.removeEventListener("load", finish);
            window.setTimeout(dispatchCapture, 120);
          };
          iframe.addEventListener("load", finish, { once: true });
          window.setTimeout(finish, 900);
        }
      } else {
        void apiFetch(`api/snapshots/${encodeURIComponent(event.requestId)}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            prototypeId: event.prototypeId,
            dataUrl: null
          })
        });
      }
      break;
    }
    case "prototype:review-state":
      store.setPrototypeReviewing(event.prototypeId, event.reviewing, event.label);
      break;
    case "skills:updated":
      refreshSkillsFromServer();
      refreshWorkflowsFromServer();
      break;
    case "workflows:updated":
      refreshWorkflowsFromServer();
      break;
    case "design-systems:updated":
      refreshDesignSystemsFromServer();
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

    // Immediate initial load over HTTP
    hydrateHttp();
    refreshSkillsFromServer();
    refreshWorkflowsFromServer();
    refreshDesignSystemsFromServer();

    // Realtime Server-Sent Events (works over plugin://, https://, and http://)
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
            // Ignore malformed SSE payloads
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
        // Fallback polling if EventSource is unavailable
        if (!pollTimer) {
          pollTimer = window.setInterval(hydrateHttp, 2500);
        }
      }
    };

    connectSse();

    // Listen to DOM bridge postMessage events from same-origin prototype iframes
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
          dom: data.dom as DomSnapshot,
          captureDataUrl: data.captureDataUrl as string | undefined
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
      } else if (data.type === "rq:snapshot-result") {
        const requestId = String(data.requestId || "");
        if (requestId) {
          void apiFetch(`api/snapshots/${encodeURIComponent(requestId)}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              prototypeId: String(data.prototypeId || ""),
              dataUrl: data.dataUrl ?? null,
              slices: Array.isArray(data.slices) ? data.slices : undefined,
              width: data.width,
              height: data.height,
              totalHeight: data.totalHeight,
              domHealth: data.domHealth
            })
          });
        }
      } else if (data.type === "rq:bridge-ready") {
        const prototypeId = String(data.prototypeId);
        const iframe = resolveIframe(prototypeId);
        if (iframe?.contentWindow) {
          const isPlayer = iframe.hasAttribute("data-player-prototype-id");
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
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pollTimer) clearInterval(pollTimer);
      es?.close();
      window.removeEventListener("message", handleMessage);
    };
  }, []);
}
