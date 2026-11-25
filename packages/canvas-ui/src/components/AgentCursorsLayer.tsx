import { ViewportPortal } from "@xyflow/react";
import { AnimatePresence, motion } from "motion/react";
import { Check, Loader2, ShieldCheck, Sparkles } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import type { AgentCursorState } from "@riquex/shared";
import { useCanvasStore } from "../store/canvasStore";
import { M3_SPRING_FAST, M3_SPRING_SPATIAL } from "../lib/motion";

function agentTone(hue: number) {
  const h = ((Math.round(hue) % 360) + 360) % 360;
  return {
    accent: `oklch(0.84 0.135 ${h})`,
    pillBg: `oklch(0.235 0.034 ${h})`,
    pillInk: `oklch(0.945 0.022 ${h})`,
    pillSub: `oklch(0.76 0.035 ${h})`
  };
}

function StatusGlyph({ status, color }: { status: AgentCursorState["status"]; color: string }) {
  if (status === "done") {
    return <Check className="h-3 w-3 shrink-0" style={{ color }} />;
  }
  if (status === "verifying") {
    return <ShieldCheck className="h-3 w-3 shrink-0" style={{ color }} />;
  }
  if (status === "thinking") {
    return <Sparkles className="h-3 w-3 shrink-0 animate-pulse" style={{ color }} />;
  }
  return <Loader2 className="h-3 w-3 shrink-0 animate-spin" style={{ color }} />;
}

export function AgentCursorsLayer() {
  const { agents, prototypes, activeConversationId, scopeToActiveConversation, zoom } =
    useCanvasStore(
      useShallow((s) => ({
        agents: s.agents,
        prototypes: s.prototypes,
        activeConversationId: s.activeConversationId,
        scopeToActiveConversation: s.scopeToActiveConversation,
        zoom: s.zoom
      }))
    );

  const visibleAgents =
    scopeToActiveConversation && activeConversationId
      ? agents.filter((agent) => {
          if (!agent.prototypeId) return true;
          const proto = prototypes.find((p) => p.id === agent.prototypeId);
          return !proto || proto.linkedConversationId === activeConversationId;
        })
      : agents;

  if (visibleAgents.length === 0) return null;

  // Keep cursor legible when zoomed out to view 3 parallel artboards, pinned to arrow tip
  const invScale = Math.max(0.78, Math.min(1.85, 1 / Math.max(zoom, 0.2)));

  return (
    <ViewportPortal>
      <div className="pointer-events-none absolute left-0 top-0 z-[60]">
        <AnimatePresence>
          {visibleAgents.map((agent) => {
            const tone = agentTone(agent.colorHue);
            return (
              <motion.div
                key={agent.agentId}
                initial={{ opacity: 0, x: agent.x, y: agent.y, scale: 0.72 }}
                animate={{ opacity: 1, x: agent.x, y: agent.y, scale: 1 }}
                exit={{ opacity: 0, scale: 0.8 }}
                transition={{
                  x: M3_SPRING_SPATIAL,
                  y: M3_SPRING_SPATIAL,
                  opacity: M3_SPRING_FAST,
                  scale: M3_SPRING_FAST
                }}
                style={{
                  position: "absolute",
                  left: 0,
                  top: 0,
                  transformOrigin: "top left"
                }}
              >
                <div
                  style={{
                    transform: `scale(${invScale})`,
                    transformOrigin: "top left"
                  }}
                  className="relative"
                >
                  {/* Crisp Figma-style Vector Pointer anchored to exact (0,0) tip */}
                  <svg
                    width="20"
                    height="22"
                    viewBox="0 0 20 22"
                    fill="none"
                    className="-ml-[2px] -mt-[2px]"
                    aria-hidden="true"
                  >
                    <path
                      d="M2.2 1.8L17.4 11.4L10.3 12.6L7.2 19.3L2.2 1.8Z"
                      fill={tone.accent}
                      stroke="var(--cs-shell)"
                      strokeWidth="1.6"
                      strokeLinejoin="round"
                    />
                  </svg>

                  {/* Borderless Caelestia Squircle Agent Tag */}
                  <div
                    style={{
                      backgroundColor: tone.pillBg,
                      color: tone.pillInk
                    }}
                    className="os-squircle ml-3.5 -mt-1 inline-flex max-w-[220px] items-center gap-1.5 rounded-[14px] px-2.5 py-1.5"
                  >
                    <StatusGlyph status={agent.status} color={tone.accent} />
                    <div className="min-w-0 leading-tight">
                      <div className="flex items-center gap-1.5 whitespace-nowrap">
                        <span className="shrink-0 text-[11px] font-medium tracking-[-0.01em]">
                          {agent.name}
                        </span>
                        {agent.role && (
                          <span
                            style={{ color: tone.pillSub }}
                            className="truncate text-[9.5px] font-normal"
                          >
                            · {agent.role}
                          </span>
                        )}
                      </div>
                      {agent.activity && (
                        <div
                          style={{ color: tone.pillSub }}
                          className="mt-0.5 truncate text-[9.5px] leading-none"
                        >
                          {agent.activity}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </ViewportPortal>
  );
}
