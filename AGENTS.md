# Riquex Canvas Design — Reglas del Repositorio

Cuando realices cualquier cambio o feature en la interfaz de la extensión (`packages/canvas-ui/**`):

1. **Lee primero** `.agents/skills/caelestia-canvas-ui/SKILL.md` (el Design System Caelestia OKLCH de la aplicación).
2. **Aplica el cambio** usando exclusivamente variables `--cs-*`, `.os-squircle`, `Google Sans Flex` y elevación tonal sin bordes exteriores en popovers, selectores y modales (nunca colores Tailwind hardcodeados como `emerald-*` o `red-*`).
3. **Solo en cambios grandes** (nuevos modales, vistas, drawers o rediseños): al terminar, haz una autocrítica con Impeccable (`~/.claude/skills/impeccable/reference/critique.md`) contrastada contra `caelestia-canvas-ui` y aplica los ajustes en el código antes de entregar. En cambios pequeños/puntuales, omite la crítica para ahorrar tokens.
4. Verifica siempre con `pnpm --filter @riquex/canvas-ui exec tsc --noEmit` y `pnpm --filter @riquex/canvas-ui build`.
