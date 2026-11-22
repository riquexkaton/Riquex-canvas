import { useEffect } from "react";
import type {
  DesignSystemsResponse,
  DomSnapshot,
  SkillsResponse,
  VirtualViewportSpec,
  WorkflowsResponse,
  WsEvent
} from "@riquex/shared";
import { useCanvasStore } from "../store/canvasStore";
import { apiFetch, apiUrl } from "../lib/api";

interface RawSnapshotPayload {
  requestId: string;
  prototypeId: string;
  dataUrl?: string | null;
  slices?: string[];
  width?: number;
  height?: number;
  totalHeight?: number;
  domHealth?: unknown;
}

const pendingSnapshotCallbacks = new Map<string, (payload: RawSnapshotPayload) => void>();

function captureExistingIframe(
  iframe: HTMLIFrameElement,
  requestId: string,
  maxWidth: number,
  quality: number
): Promise<RawSnapshotPayload | null> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (payload: RawSnapshotPayload | null) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      pendingSnapshotCallbacks.delete(requestId);
      resolve(payload);
    };

    const timer = window.setTimeout(() => finish(null), 9500);
    pendingSnapshotCallbacks.set(requestId, (payload) => finish(payload));

    const dispatchCapture = () => {
      iframe.contentWindow?.postMessage(
        {
          type: "rq:capture-snapshot",
          requestId,
          maxWidth,
          quality,
          captureMode: "always"
        },
        "*"
      );
    };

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
      const sendOnce = () => {
        if (sent) return;
        sent = true;
        iframe.removeEventListener("load", sendOnce);
        window.setTimeout(dispatchCapture, 120);
      };
      iframe.addEventListener("load", sendOnce, { once: true });
      window.setTimeout(sendOnce, 900);
    }
  });
}

function captureVirtualViewport(
  prototypeId: string,
  parentRequestId: string,
  spec: VirtualViewportSpec,
  quality: number
): Promise<{
  key: VirtualViewportSpec["key"];
  label: string;
  width: number;
  height: number;
  slices: string[];
  totalHeight?: number;
  domHealth?: unknown;
} | null> {
  return new Promise((resolve) => {
    const virtualReqId = `${parentRequestId}__vp_${spec.key}`;
    let finished = false;
    let captureSent = false;

    const iframe = document.createElement("iframe");
    iframe.setAttribute("aria-hidden", "true");
    iframe.setAttribute("tabindex", "-1");
    iframe.setAttribute("data-virtual-viewport", spec.key);
    iframe.sandbox.add(
      "allow-scripts",
      "allow-same-origin",
      "allow-forms",
      "allow-modals",
      "allow-popups"
    );
    Object.assign(iframe.style, {
      position: "fixed",
      top: "0px",
      left: "0px",
      width: `${spec.width}px`,
      height: `${spec.height}px`,
      minWidth: `${spec.width}px`,
      minHeight: `${spec.height}px`,
      maxWidth: "none",
      maxHeight: "none",
      border: "0",
      opacity: "0.001",
      pointerEvents: "none",
      zIndex: "-1"
    });

    const cleanup = () => {
      pendingSnapshotCallbacks.delete(virtualReqId);
      window.removeEventListener("message", onBridgeReady);
      try {
        iframe.remove();
      } catch {
        // ignore DOM removal error
      }
    };

    const finish = (
      result: {
        key: VirtualViewportSpec["key"];
        label: string;
        width: number;
        height: number;
        slices: string[];
        totalHeight?: number;
        domHealth?: unknown;
      } | null
    ) => {
      if (finished) return;
      finished = true;
      window.clearTimeout(hardTimer);
      window.clearTimeout(fallbackSendTimer);
      cleanup();
      resolve(result);
    };

    const sendCapture = () => {
      if (captureSent || finished) return;
      captureSent = true;
      iframe.contentWindow?.postMessage(
        {
          type: "rq:capture-snapshot",
          requestId: virtualReqId,
          maxWidth: spec.maxWidth,
          quality,
          maxBands: spec.maxBands,
          captureMode: spec.captureMode
        },
        "*"
      );
    };

    const onBridgeReady = (evt: MessageEvent) => {
      if (evt.source !== iframe.contentWindow) return;
      if (evt.data && evt.data.type === "rq:bridge-ready") {
        window.setTimeout(sendCapture, 120);
      }
    };

    pendingSnapshotCallbacks.set(virtualReqId, (payload) => {
      finish({
        key: spec.key,
        label: spec.label,
        width: spec.width,
        height: spec.height,
        slices: Array.isArray(payload.slices) ? payload.slices : [],
        totalHeight: payload.totalHeight,
        domHealth: payload.domHealth
      });
    });

    window.addEventListener("message", onBridgeReady);
    const hardTimer = window.setTimeout(() => finish(null), 8500);
    const fallbackSendTimer = window.setTimeout(sendCapture, 2200);

    iframe.addEventListener(
      "load",
      () => {
        window.setTimeout(sendCapture, 260);
      },
      { once: true }
    );

    iframe.src = apiUrl(`preview/${encodeURIComponent(prototypeId)}/?v=${Date.now()}&rvp=${spec.key}`);
    document.body.appendChild(iframe);
  });
}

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
        clarifications: event.clarifications,
        agents: event.agents,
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
    case "clarification:created":
    case "clarification:updated":
      store.upsertClarification(event.clarification);
      break;
    case "clarification:deleted":
      store.removeClarification(event.clarificationId);
      break;
    case "agent:presence":
      store.upsertAgent(event.agent);
      break;
    case "agent:removed":
      store.removeAgent(event.agentId);
      break;
    case "canvas:focus":
      store.requestFocusPrototype(event.prototypeId);
      break;
    case "prototype:snapshot-request": {
      // Ignore snapshot requests in hidden/collapsed (0x0) webviews so the visible tab responds
      if (document.visibilityState !== "visible" || window.innerWidth < 80 || window.innerHeight < 80) {
        break;
      }
      const iframe =
        document.querySelector<HTMLIFrameElement>(
          `iframe[data-player-prototype-id="${event.prototypeId}"]`
        ) ||
        document.querySelector<HTMLIFrameElement>(
          `iframe[data-prototype-id="${event.prototypeId}"]`
        );
      const rect = iframe?.getBoundingClientRect();
      if (iframe?.contentWindow && rect && rect.width >= 60 && rect.height >= 60) {
        const maxWidth = event.maxWidth ?? 1024;
        const quality = event.quality ?? 0.78;
        const extraViewports = Array.isArray(event.extraViewports) ? event.extraViewports : [];
        void (async () => {
          const [primary, ...virtualResults] = await Promise.all([
            captureExistingIframe(iframe, event.requestId, maxWidth, quality),
            ...extraViewports.map((spec) =>
              captureVirtualViewport(event.prototypeId, event.requestId, spec, Math.min(quality, 0.74))
            )
          ]);
          const responsiveCaptures = virtualResults.filter(
            (r): r is NonNullable<typeof r> => r !== null
          );
          void apiFetch(`api/snapshots/${encodeURIComponent(event.requestId)}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              prototypeId: primary?.prototypeId || event.prototypeId,
              dataUrl: primary?.dataUrl ?? null,
              slices: primary?.slices,
              width: primary?.width,
              height: primary?.height,
              totalHeight: primary?.totalHeight,
              domHealth: primary?.domHealth,
              responsiveCaptures
            })
          });
        })();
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
              clarifications: data.clarifications ?? [],
              agents: Array.isArray(data.agents) ? data.agents : [],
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
          const cb = pendingSnapshotCallbacks.get(requestId);
          if (cb) {
            cb({
              requestId,
              prototypeId: String(data.prototypeId || ""),
              dataUrl: data.dataUrl ?? null,
              slices: Array.isArray(data.slices) ? data.slices : undefined,
              width: data.width,
              height: data.height,
              totalHeight: data.totalHeight,
              domHealth: data.domHealth
            });
          } else {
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
        }
      } else if (data.type === "rq:bridge-ready") {
        const prototypeId = String(data.prototypeId);
        const iframe = resolveIframe(prototypeId);
        if (iframe?.contentWindow && event.source === iframe.contentWindow) {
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
