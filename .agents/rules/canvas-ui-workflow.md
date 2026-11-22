---
trigger: always_on
description: Flujo obligatorio para cualquier cambio o feature en la UI de la extensión Riquex Canvas Design (packages/canvas-ui/**).
---

# Regla de Trabajo UI — Riquex Canvas Design

Siempre que el usuario pida un cambio, ajuste o nueva feature en `packages/canvas-ui/**`, sigue estrictamente este flujo:

1. **Leer primero la skill del Design System de la app:**
   - Antes de diseñar o editar código UI, lee `.agents/skills/caelestia-canvas-ui/SKILL.md`.
   - Respeta al 100% sus tokens OKLCH `--cs-*`, geometría `.os-squircle`, estética *borderless* (cero `border border-[var(--cs-outline)]` en popovers/selectores/modales) y prohibición de colores Tailwind hardcodeados (`emerald-*`, `green-*`, `blue-*`, `red-*`).

2. **Crítica con Impeccable (solo para cambios grandes):**
   - **Cuándo aplica:** nuevos modales, drawers, secciones completas, rediseños o features que toquen múltiples componentes.
   - **Qué hacer:** al terminar de implementar el cambio, realiza una autocrítica guiada por `~/.claude/skills/impeccable/reference/critique.md` contrastando el resultado contra `.agents/skills/caelestia-canvas-ui/SKILL.md` (armonía tonal en cualquier `--cs-hue`, ausencia de bordes sobrantes, jerarquía tipográfica, capas tonales y densidad) y aplica las correcciones directamente en el código antes de cerrar.
   - **Cuándo omitir:** en cambios pequeños o puntuales (ajustar un padding, cambiar un texto, corregir un token o quitar un borde), omite la crítica de Impeccable para ahorrar tokens y aplica el cambio directo siguiendo la skill.

3. **Verificación obligatoria:**
   - Compila con `pnpm --filter @riquex/canvas-ui exec tsc --noEmit` y `pnpm --filter @riquex/canvas-ui build` antes de dar por terminado el cambio.
