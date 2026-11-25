---
name: caelestia-canvas-ui
description: Design System oficial de la interfaz de Riquex Canvas Design (Caelestia Shell — Material 3 Expressive OKLCH tonal, borderless, squircle y Google Sans Flex).
origin: manual
status: ready
---

# Caelestia Canvas UI — Design System de la Extensión

Esta skill define el lenguaje visual obligatorio para **toda la interfaz de la extensión** en `packages/canvas-ui/`. Cualquier cambio, componente nuevo o ajuste debe obedecer estas reglas sin excepciones.

## 1. Dirección Estética y Atmósfera

- **Sistema:** Caelestia Shell — Material 3 Expressive en modo oscuro tonal dinámico.
- **Carácter:** Silencioso, táctil, monocromático-dinámico y sin ruido visual. El protagonismo pertenece siempre a los prototipos del canvas, nunca al cromo de la herramienta.
- **Elevación tonal plana sin bordes ni sombras (*Flat Borderless-first*):** las jerarquías de contenedores, popovers, selectores y modales se separan únicamente por salto tonal (`--cs-canvas` → `--cs-shell` → `--cs-surface` → `--cs-surface-high` → `--cs-surface-highest`), **sin bordes perimetrales `1px` y sin sombras (`shadow-*`)**.

## 2. Motor de Color OKLCH Dinámico (`--cs-*`)

Todos los colores derivan dinámicamente de `--cs-hue` (0–360°) y `--cs-chroma` definidos en `packages/canvas-ui/src/index.css`:

- **Superficies tonales:**
  - `--cs-canvas`: `oklch(0.152 calc(var(--cs-chroma) * 0.24) var(--cs-hue))` — fondo del lienzo infinito.
  - `--cs-shell`: `oklch(0.185 calc(var(--cs-chroma) * 0.28) var(--cs-hue))` — marco exterior, rails, drawers, popovers y modales.
  - `--cs-surface`: `oklch(0.228 calc(var(--cs-chroma) * 0.34) var(--cs-hue))` — tarjetas, pestañas, inputs y controles en reposo.
  - `--cs-surface-high`: `oklch(0.278 calc(var(--cs-chroma) * 0.42) var(--cs-hue))` — hover, ítems activos y pestañas seleccionadas.
  - `--cs-surface-highest`: `oklch(0.335 calc(var(--cs-chroma) * 0.48) var(--cs-hue))` — estado presionado / máxima elevación tonal.
- **Tipografía tonal (contraste WCAG AA >= 4.5:1):**
  - `--cs-ink`: texto principal (`L = 0.935`).
  - `--cs-ink-2`: texto secundario / iconos (`L = 0.735`).
  - `--cs-ink-3`: texto terciario / hints (`L = 0.545`).
- **Contenedores expresivos:**
  - `--cs-primary` + `--cs-on-primary`: CTA principal, tab activo y acento clave.
  - `--cs-secondary-container` + `--cs-on-secondary`: pills activas, chips de estado positivos/verificados y selecciones tonales.
- **Acentos semánticos (uso mínimo y solo cuando aportan señal real):**
  - `--cs-coral` (`oklch(0.74 0.145 24)`): errores, acciones destructivas o bloqueantes (`fix`).
  - `--cs-amber` (`oklch(0.86 0.125 86)`): advertencias puntuales.
  - `--cs-mint` (`oklch(0.86 0.115 156)`): reservado solo para confirmaciones técnicas puntuales; **los indicadores cotidianos en el canvas (como el score `100` en pestañas de artboards o badges en Ajustes) deben usar el sistema tonal (`--cs-surface` / `--cs-secondary-container` + `--cs-primary` / `--cs-on-secondary`)** para armonizar con cualquier hue elegido por el usuario.

## 3. Tipografía

- **UI Sans:** `Google Sans Flex` (`var(--font-sans)`), `letter-spacing: -0.01em`.
- **Mono / código / selectores:** `Google Sans Code` (`var(--font-mono)`).
- **Escala compacta de herramienta:**
  - Títulos de modal/drawer: `14px–14.5px`, `font-semibold`.
  - Controles, ítems de lista y inputs: `11.5px–12.5px`, `font-medium`.
  - Metadatos, badges y descripciones secundarias: `9.5px–10.5px`.

## 4. Geometría, Layout y Componentes

- **Superelipses obligatorias:** aplica `.os-squircle` (`corner-shape: squircle`) en modales, popovers, tarjetas, tabs y botones rectangulares.
- **Radios estandarizados:**
  - Modales: `rounded-[28px]`, `bg-[var(--cs-shell)]`, `p-5`, **sin borde exterior**.
  - Popovers y selectores (`WorkflowSelect`, `DesignSystemSelect`, `SkillSelect`, menú Impeccable): `rounded-[22px]`, `bg-[var(--cs-surface-high)]` (un escalón tonal por encima del `BottomPromptBar` `--cs-shell` y su input `--cs-surface` para separarse limpiamente sin fundirse), `p-1.5`–`p-2`, **sin borde exterior ni sombras**, con hover/activo en `--cs-surface-highest` o `--cs-secondary-container`.
  - Contenedores internos / grupos: `rounded-[16px]`–`rounded-[20px]`.
  - Ítems de lista y tabs segmentados: `rounded-[11px]`–`rounded-[14px]`; tabs con icono + texto, activo en `bg-[var(--cs-primary)] text-[var(--cs-on-primary)]`.
  - Pills, botones de acción e iconos circulares: `rounded-full`.
- **Pestañas soldadas:** los artboards y barras flotantes usan `ConcaveCorner` con el mismo `shellFill` tonal.
- **Micro-interacciones:** usar exclusivamente los springs de `packages/canvas-ui/src/lib/motion.ts` (`M3_SPRING_FAST`, `M3_SPRING_SPATIAL`).
- **Loader de generación:** morph SVG minimalista de 5 formas en `--cs-primary` **sin círculo de fondo ni texto debajo**.

## 5. Prohibiciones y Anti-Patrones (Nunca hacer)

- **PROHIBIDO usar colores Tailwind hardcodeados** (`bg-emerald-*`, `text-emerald-*`, `bg-green-*`, `bg-blue-*`, `bg-red-*`, `text-amber-*`, `#hex` fijos en JSX). Todo color debe venir de variables `--cs-*`.
- **PROHIBIDO añadir `border border-[var(--cs-outline)]` en el perímetro de popovers, selectores o modales**; usa contraste tonal (`--cs-shell` / `--cs-surface`) y sombra suave.
- **PROHIBIDO apilar capas redundantes de fondos** dentro de menús desplegables (máximo 2 niveles tonales: contenedor `--cs-shell` + ítem activo/hover `--cs-surface`).
- **PROHIBIDO romper la compacidad del cromo** con paddings excesivos, sombras duras o badges chillones que compitan con los prototipos del canvas.
