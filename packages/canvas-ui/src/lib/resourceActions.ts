import type {
  DesignSkillDescriptor,
  DesignSystemDescriptor,
  DesignSystemsResponse,
  SkillsResponse
} from "@riquex/shared";
import { apiFetch } from "./api";
import { useCanvasStore } from "../store/canvasStore";

export function confirmDeleteCustomSkill(
  skill: Pick<DesignSkillDescriptor, "id" | "name" | "isCustom">,
  options?: { onDeleted?: () => void }
): void {
  if (!skill.isCustom) return;
  const store = useCanvasStore.getState();
  store.setDialog({
    kind: "confirm",
    title: "Eliminar skill propia",
    message: `¿Seguro que quieres eliminar "${skill.name}"? Se borrará permanentemente de .canvas/skills/${skill.id}.`,
    confirmLabel: "Eliminar",
    danger: true,
    onConfirm: async () => {
      const res = await apiFetch(`api/skills/${encodeURIComponent(skill.id)}`, {
        method: "DELETE"
      });
      const data = await res.json().catch(() => ({}));
      const latest = useCanvasStore.getState();
      if (res.ok) {
        if (data.state) {
          latest.setSkillsState(data.state as SkillsResponse);
        }
        latest.showToast(`Skill "${skill.name}" eliminada`, "info");
        options?.onDeleted?.();
      } else {
        latest.showToast(
          data.error || "No se pudo eliminar la skill.",
          "warn"
        );
      }
    }
  });
}

export function confirmDeleteDesignSystem(
  ds: Pick<DesignSystemDescriptor, "id" | "name">,
  options?: { onDeleted?: () => void }
): void {
  const store = useCanvasStore.getState();
  store.setDialog({
    kind: "confirm",
    title: "Eliminar Design System",
    message: `¿Seguro que quieres eliminar "${ds.name}"? Se borrarán sus tokens.css, DESIGN.md y referencias.`,
    confirmLabel: "Eliminar",
    danger: true,
    onConfirm: async () => {
      const res = await apiFetch(
        `api/design-systems/${encodeURIComponent(ds.id)}`,
        {
          method: "DELETE"
        }
      );
      const data = await res.json().catch(() => ({}));
      const latest = useCanvasStore.getState();
      if (res.ok) {
        if (data.state) {
          latest.setDesignSystemsState(data.state as DesignSystemsResponse);
        }
        latest.showToast(`Design System "${ds.name}" eliminado`, "info");
        options?.onDeleted?.();
      } else {
        latest.showToast(
          data.error || "No se pudo eliminar el Design System.",
          "warn"
        );
      }
    }
  });
}
