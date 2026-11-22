import type {
  AgentCursorState,
  AgentCursorStatus,
  AgentPresenceInput,
  PrototypeMeta,
  WsEvent
} from "@riquex/shared";
import type { CanvasStore } from "./store.js";

/**
 * Curated perceptually-balanced OKLCH hues for distinct live agent cursors:
 * Coral (24°), Sky (235°), Mint (156°), Amber (86°), Violet (305°), Teal (195°).
 */
export const AGENT_PALETTE_HUES = [24, 235, 156, 86, 305, 195] as const;

const WORKING_WAYPOINTS: Array<[number, number]> = [
  [0.28, 0.22],
  [0.64, 0.34],
  [0.36, 0.56],
  [0.68, 0.74],
  [0.48, 0.42]
];

export interface AssignedAgentSlot {
  agentId: string;
  name: string;
  role: string;
  colorHue: number;
  prototypeId: string;
  prototypeTitle: string;
}

export class AgentPresenceManager {
  private agents = new Map<string, AgentCursorState>();
  private timers = new Map<string, NodeJS.Timeout>();
  private waypointCursor = new Map<string, number>();

  constructor(
    private readonly store: CanvasStore,
    private readonly broadcast: (event: WsEvent) => void
  ) {}

  listAgents(): AgentCursorState[] {
    return Array.from(this.agents.values());
  }

  resolveHue(agentId: string, preferredHue?: number): number {
    if (typeof preferredHue === "number" && Number.isFinite(preferredHue)) {
      return ((Math.round(preferredHue) % 360) + 360) % 360;
    }
    const existing = this.agents.get(agentId);
    if (existing) return existing.colorHue;
    let hash = 0;
    for (let i = 0; i < agentId.length; i++) {
      hash = (hash * 31 + agentId.charCodeAt(i)) >>> 0;
    }
    return AGENT_PALETTE_HUES[hash % AGENT_PALETTE_HUES.length];
  }

  buildRosterForTargets(
    targets: Array<{ id: string; title: string; roleHint?: string }>
  ): AssignedAgentSlot[] {
    return targets.map((t, idx) => {
      const cleanShort =
        t.title
          .replace(/^.*—\s*/, "")
          .trim()
          .slice(0, 22) || `Frame ${idx + 1}`;
      const role = t.roleHint || `Diseñador · ${cleanShort}`;
      return {
        agentId: `agent-${idx + 1}-${t.id.slice(0, 14)}`,
        name: targets.length > 1 ? `Agente ${idx + 1}` : "Antigravity",
        role,
        colorHue: AGENT_PALETTE_HUES[idx % AGENT_PALETTE_HUES.length],
        prototypeId: t.id,
        prototypeTitle: t.title
      };
    });
  }

  async upsertPresence(input: AgentPresenceInput): Promise<AgentCursorState> {
    const prev = this.agents.get(input.agentId);
    const prototypeId =
      input.prototypeId !== undefined ? input.prototypeId : prev?.prototypeId ?? null;

    let x = typeof input.x === "number" ? input.x : prev?.x ?? 260;
    let y = typeof input.y === "number" ? input.y : prev?.y ?? 200;
    let relX = input.relX ?? prev?.relX;
    let relY = input.relY ?? prev?.relY;

    if (prototypeId && (typeof input.x !== "number" || typeof input.y !== "number")) {
      const proto = await this.store.getPrototype(prototypeId);
      if (proto) {
        const rx = typeof input.relX === "number" ? input.relX : relX ?? 0.52;
        const ry = typeof input.relY === "number" ? input.relY : relY ?? 0.36;
        relX = rx;
        relY = ry;
        x = Math.round(proto.x + 8 + rx * proto.width);
        y = Math.round(proto.y + 38 + ry * proto.height);
      }
    }

    const state: AgentCursorState = {
      agentId: input.agentId,
      name: input.name?.trim() || prev?.name || "Antigravity",
      role: input.role !== undefined ? input.role : prev?.role,
      status: input.status,
      activity: input.activity !== undefined ? input.activity : prev?.activity,
      prototypeId,
      x,
      y,
      relX,
      relY,
      colorHue: this.resolveHue(input.agentId, input.colorHue),
      updatedAt: new Date().toISOString()
    };

    this.agents.set(state.agentId, state);
    this.broadcast({ type: "agent:presence", agent: state });
    this.scheduleExpiry(state.agentId, state.status);
    return state;
  }

  removeAgent(agentId: string): boolean {
    const prevTimer = this.timers.get(agentId);
    if (prevTimer) {
      clearTimeout(prevTimer);
      this.timers.delete(agentId);
    }
    this.waypointCursor.delete(agentId);
    const existed = this.agents.delete(agentId);
    if (existed) {
      this.broadcast({ type: "agent:removed", agentId });
    }
    return existed;
  }

  /**
   * Automatically moves the assigned agent (or spawns Antigravity's cursor)
   * when a prototype file is saved on disk.
   */
  async touchPrototypeActivity(
    prototypeId: string,
    status: AgentCursorStatus = "editing",
    activity = "Actualizando diseño…"
  ): Promise<void> {
    const assigned = Array.from(this.agents.values()).find(
      (a) => a.prototypeId === prototypeId && a.status !== "done"
    );
    const agentId = assigned?.agentId ?? "agent-main";
    const idx = (this.waypointCursor.get(agentId) ?? 0) % WORKING_WAYPOINTS.length;
    this.waypointCursor.set(agentId, idx + 1);
    const [relX, relY] = WORKING_WAYPOINTS[idx];

    await this.upsertPresence({
      agentId,
      name: assigned?.name ?? "Antigravity",
      role: assigned?.role,
      colorHue: assigned?.colorHue,
      status,
      activity,
      prototypeId,
      relX,
      relY
    });
  }

  async markPrototypeDone(prototypeId: string, activity = "Verificado ✓"): Promise<void> {
    const assigned = Array.from(this.agents.values()).filter(
      (a) => a.prototypeId === prototypeId
    );
    if (assigned.length === 0) return;
    await Promise.all(
      assigned.map((a) =>
        this.upsertPresence({
          agentId: a.agentId,
          status: "done",
          activity,
          prototypeId
        })
      )
    );
  }

  async seedRosterPresence(
    roster: AssignedAgentSlot[],
    activity = "Planificando…"
  ): Promise<void> {
    await Promise.all(
      roster.map((slot, idx) => {
        const [relX, relY] = WORKING_WAYPOINTS[idx % WORKING_WAYPOINTS.length];
        return this.upsertPresence({
          agentId: slot.agentId,
          name: slot.name,
          role: slot.role,
          colorHue: slot.colorHue,
          status: "thinking",
          activity,
          prototypeId: slot.prototypeId,
          relX,
          relY
        });
      })
    );
  }

  async anchorAgentToPrototype(
    agentId: string,
    proto: PrototypeMeta,
    opts: {
      name?: string;
      role?: string;
      status: AgentCursorStatus;
      activity?: string;
      relX?: number;
      relY?: number;
      colorHue?: number;
    }
  ): Promise<AgentCursorState> {
    return this.upsertPresence({
      agentId,
      name: opts.name,
      role: opts.role,
      status: opts.status,
      activity: opts.activity,
      prototypeId: proto.id,
      relX: opts.relX ?? 0.5,
      relY: opts.relY ?? 0.35,
      colorHue: opts.colorHue
    });
  }

  private scheduleExpiry(agentId: string, status: AgentCursorStatus) {
    const prev = this.timers.get(agentId);
    if (prev) clearTimeout(prev);

    const ttlMs = status === "idle" ? 1200 : status === "done" ? 4500 : 65000;
    const timer = setTimeout(() => {
      this.timers.delete(agentId);
      this.removeAgent(agentId);
    }, ttlMs);
    this.timers.set(agentId, timer);
  }
}
