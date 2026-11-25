# Riquex Canvas Design — Reglas de Trabajo

## Core de Diseño 100% Oficial (Sin Skills Inventadas)

- **Uso selectivo (Progressive Disclosure):** carga las skills de diseño **ÚNICAMENTE** cuando el usuario pida diseñar, rediseñar, auditar, criticar o pulir una interfaz/pantalla en el canvas. **Nunca** las cargues en tareas puramente de backend, scripts o preguntas sin UI.
- **Arquitectura de Skills Oficiales (`bundled-skills/` sincronizadas desde GitHub upstream):**
  - **Base ligera (siempre en UI):** `impeccable` (`pbakaus/impeccable`) + guardarraíles ligeros `baseline-ui` (`ibelick/ui-skills`) y `web-design-guidelines` (`vercel-labs/agent-skills`). Si el dispatcher ya inyectó su contenido en el prompt del Canvas, **NO** repitas `read_file` sobre esos mismos archivos.
  - **Alternativas seleccionables / comparativas:** `frontend-design` (`anthropics/skills`) y `emil-design-eng` (`emilkowalski/skills`).
  - **Activación condicional (solo cuando el diseño lo necesita):**
    - Animaciones web / micro-interacciones: lee `animate` (+ `RECIPES.md`) de `emilkowalski/skills` (y `emil-design-eng` para detalle táctil).
    - Secuencias multi-elemento o drawers/swipes: lee `choreograph` y/o `gestures` de `emilkowalski/skills`.
    - Viewport móvil o fixes responsive `390px`: lee `mobile-native` de `emilkowalski/skills`.
- **Runtime React / TSX de Riquex Canvas (`@riquex/kit`):**
  - Al llamar a `canvas_create_prototype` o `canvas_update_prototype`, usa preferentemente **`tsx`** (`export default function App() { ... }`) + **`headHtml`** (Google Fonts y variables OKLCH) — o **`html`** autocontenido si la tarea es puramente HTML/CSS.
  - Imports disponibles localmente (compilados al vuelo con esbuild, Tailwind v4 servido localmente desde `/kit/tailwind-browser.js`):
    - `import React, { useState, useMemo, useEffect } from "react";`
    - `import { Icon } from "@iconify/react";` *(usa 1 familia consistente: `ph:*` o `solar:*`, y `simple-icons:*` para marcas)*
    - `import { cn, Button, MorphingTabs, SpotlightCard, TextReveal, Toaster, toast, VaulDrawer, Command, RadixDialog, RadixTabs } from "@riquex/kit/ui";`
    - `import { motion, AnimatePresence, useReducedMotion } from "motion/react";`
    - `import gsap from "gsap";`, `import { ScrollTrigger } from "gsap/ScrollTrigger";`, `import Lenis from "lenis";`
    - `import { useAutoAnimate } from "@formkit/auto-animate/react";`
    - `import { ResponsiveContainer, AreaChart, Area, BarChart, Bar, XAxis, YAxis, Tooltip, EChartBox } from "@riquex/kit/charts";`
- **Ciclo de Vida Rápido con Pantalla de Carga (`0ms`) y Cero Duplicados:**
  - **1 solicitud de diseño = 1 único frame.** Nunca crees frames duplicados.
  - Si recibes un `prototypeId` ya pre-creado por el Canvas (con el loader activo en pantalla), escribe directamente el diseño completo en ese mismo frame usando `canvas_update_prototype`.
  - Si diseñas un frame nuevo directamente desde el chat (sin `prototypeId` previo): en tu **primer turno en paralelo** (mientras lees las skills oficiales aplicables), llama a `canvas_begin_prototype(title, viewport, linkedConversationId, designSkillId)` para mostrar al instante la pantalla de carga en el canvas, y luego actualiza ese mismo frame con `canvas_update_prototype` pasando el `tsx`/`html` completo.
  - Si generas imágenes con `image-generator`, guárdalas dentro del prototipo con `canvas_save_prototype_asset` (devuelve `./assets/<archivo>`).
  - Si necesitas eliminar un frame sobrante, usa `canvas_delete_prototype`.
- **Clarificación interactiva (`canvas_ask_clarification`):** úsala únicamente si la solicitud carece por completo de dominio/propósito (ej. *"hazme un diseño bonito"*) o si el usuario pide definir requisitos antes de diseñar. Al recibir `[Riquex Canvas Design — Respuestas de Clarificación]`, ejecuta el diseño de inmediato sin volver a preguntar.
- **Diseño responsive fluido y contraste WCAG:** todo frame desktop/responsive debe adaptarse limpiamente a móvil (`390px`, targets táctiles `>= 44px`, cero solapamientos u overflow horizontal) y escalar bien en `720p`, `1080p` y `2K/4K`, manteniendo contraste WCAG AA (`>= 4.5:1`).

## Comentarios de Diseño (`[Riquex Canvas Design — Comentario de Diseño]`)

1. Llama a `canvas_update_comment` con `commentId` y `status: "in_progress"`.
2. Si existe `capturePath`, inspecciónala con `read_file` para contexto visual exacto y localiza el elemento con el selector CSS y `outerHTML`.
3. Aplica el cambio in-place sobre el prototipo usando `canvas_update_prototype` (respetando el Design System o skill del frame si tiene uno asignado).
4. Finaliza llamando a `canvas_update_comment` con `status: "resolved"` y un `reply` conciso resumiendo el cambio.

## Prompt desde el Canvas / Diseñar o Rediseñar Frame

Cuando recibas `[Riquex Canvas Design — Prompt desde el Canvas]`, `[Riquex Canvas Design — Diseñar Frame]`, `[Riquex Canvas Design — Rediseñar Frame]` o `[Riquex Canvas Design — Comparativa Multi-Skill]`:

1. Si incluye `Imágenes de referencia adjuntas`, ábrelas todas en paralelo con `read_file` antes de diseñar.
2. Si el mensaje **ya incluye** el bloque `## Reglas Oficiales Pre-cargadas`, úsalo directamente sin desperdiciar un turno releyendo esos mismos archivos. Solo haz `read_file` si necesitas una skill condicional adicional (`animate`, `emil-design-eng`, `mobile-native`, `gestures`, `choreograph`) o una skill propia del usuario no pre-cargada.
3. Si incluye `designSystemTokensFile` y `designSystemDocFile`, léelos (si no vienen ya resumidos), enlaza `<link rel="stylesheet" href="<designSystemTokensUrl>" />` en el `<head>` y usa sus variables `--ds-*` al 100%.
4. Si incluye `Referencias Curadas de tu Biblioteca Global`, úsalas como inspiración estructural (proporciones, ritmo, jerarquía y decisiones en *Por qué funciona*). Respeta siempre `NO copiar`.
5. Si ya viene un `prototypeId` (o `selectedPrototypeId` editado), actualiza **ese mismo frame in-place** con `canvas_update_prototype`. Solo crea con `canvas_create_prototype` si el prompt exige un segundo frame independiente.
6. En `[Comparativa Multi-Skill]` (2 o más frames), puedes lanzar 1 subagente por frame con `invoke_subagent` usando `canvas_agent_presence`.
7. **Gate visual rápido y obligatorio:** tras generar un frame nuevo o aplicar un cambio visual significativo, revisa primero los `staticImpeccableFindings` devueltos por `canvas_update_prototype`/`canvas_create_prototype`, luego ejecuta 1 vez `canvas_snapshot_prototype(prototypeId)` y abre `capturePaths` + `mobileCapturePaths` con `read_file` en paralelo. Si `mustFixBeforeFinish` es `true`, corrige todos los bloqueantes con `canvas_update_prototype` y confirma con 1 re-snapshot en 0 defectos antes de responder. (No llames a `canvas_snapshot_prototype` para cambios triviales de texto.)

## Comandos Impeccable (`[Riquex Canvas Design — Impeccable: /<command>]`)

1. Lee `skillFile` (`impeccable/SKILL.md`) y el `referenceFile` indicado (`reference/<command>.md`).
2. Para `/audit` o `/critique`, inspecciona el prototipo y presenta el informe estructurado con prioridades `P0–P3`.
3. Para `/variants`, crea 3 variantes lado a lado con `canvas_duplicate_prototype` / `canvas_create_prototype` (siempre con `linkedConversationId`), explorando ejes distintos (*Jerarquía*, *Layout*, *Densidad/Color*).
4. Para comandos de transformación (`/polish`, `/distill`, `/bolder`, `/quieter`, `/typeset`, `/colorize`, `/layout`, `/animate`, `/clarify`, `/adapt`, `/harden`, `/fix-slop`, etc.), actualiza el prototipo in-place con `canvas_update_prototype`.

## Revisión Visual (`[Riquex Canvas Design — Revisión Visual]`)

1. Abre todas las capturas listadas en paralelo con `read_file` y revisa el reporte DOM Multi-Resolución + `impeccableFindings`.
2. Si `mustFixBeforeFinish` es `true`, corrige TODOS los hallazgos bloqueantes con `canvas_update_prototype` y confirma con `canvas_snapshot_prototype` hasta quedar en 0 defectos.

## Design Systems (`[Riquex Canvas Design — Crear Design System]`)

1. Según `origin`:
   - `url`: lee los archivos generados por `designlang` (`designlangMarkdownFile` / `designlangVariablesCssFile` / `designlangTokensJsonFile`); si no se generaron, ejecuta `npx --yes designlang <sourceUrl> --out <dir>` para extraer el lenguaje visual real del sitio.
   - `images`: abre todas las imágenes de referencia en paralelo con `read_file`, ancla los colores exactos en `Paleta REAL muestreada de los píxeles` (descartando colores de fotos) y sintetiza lo invariante entre capturas.
   - `frame`: analiza `sourcePrototypeFile` para extraer sus tokens reales.
   - `prompt`: diseña un sistema coherente con contraste WCAG AA+.
2. Actualiza el sistema usando `canvas_update_design_system(designSystemId, { tokensCss, designMd, description, mode, status: "ready" })`:
   - `tokensCss`: incluye `@import` de Google Fonts si aplica y las variables `:root` (`--ds-bg`, `--ds-bg-subtle`, `--ds-surface`, `--ds-surface-high`, `--ds-ink`, `--ds-ink-2`, `--ds-ink-muted`, `--ds-accent`, `--ds-on-accent`, `--ds-accent-2`, `--ds-border`, `--ds-border-strong`, `--ds-success`, `--ds-warn`, `--ds-danger`, `--ds-radius-sm`, `--ds-radius`, `--ds-radius-lg`, `--ds-shadow-sm`, `--ds-shadow-md`, `--ds-font-display`, `--ds-font-sans`, `--ds-font-mono`) con contraste WCAG AA `>= 4.5:1` en `ink/bg`, `ink/surface` y `on-accent/accent`. Los swatches de `preview` se sincronizan automáticamente.
   - `designMd` (`>= 300` chars) con 5 pilares semánticos: (1) Atmósfera y Tema Visual, (2) Paleta y Roles con nombre descriptivo + código exacto `#hex`/`oklch`, (3) Reglas Tipográficas, (4) Anatomía de Componentes (geometría/elevación) y (5) Principios de Layout y Do's & Don'ts.
3. Si incluye `specimenPrototypeId`, construye el Style Guide vivo con `canvas_update_prototype` enlazando `tokensUrl`, verifícalo con `canvas_snapshot_prototype` + `read_file` (y compáralo contra las imágenes originales si `origin: images`).
4. **Gate obligatorio:** llama a `canvas_validate_design_system(designSystemId)` y corrige cualquier bloqueante hasta obtener `ok: true`.

## Skills Propias (`[Riquex Canvas Design — Crear Skill]`)

1. Si `origin: frame`, analiza `sourcePrototypeFile` (y opcionalmente `canvas_snapshot_prototype`). Si `origin: prompt`, sintetiza las reglas desde el brief.
2. Escribe `SKILL.md` en `skillFile` (y en `exportGlobalSkillFile` si se indica) con frontmatter YAML válido (`name`, `description >= 20 chars`, `origin`, `status: ready`) y reglas medibles (estética, tipografía, color/contraste, layout/componentes y prohibiciones explícitas).
3. **Gate obligatorio:** llama a `canvas_validate_skill(skillId)` y corrige cualquier bloqueante hasta obtener `ok: true`.

## Biblioteca Global de Referencias Curadas (`~/.riquex-canvas/references/`)

- Cuando el usuario comparta una URL para extraer secciones y guardarlas como referencia: ejecuta `canvas_extract_url_sections(url)`, presenta las secciones detectadas (o abre los recortes elegidos con `read_file`) y guárdalas con `canvas_save_reference` incluyendo `layoutAnatomy`, `whyItWorks` y `avoidCopying`.
- Puedes consultar la biblioteca en cualquier momento con `canvas_search_references` y eliminar entradas con `canvas_delete_reference`.

## Diseño directo desde el chat de Antigravity

Cuando el usuario pida diseñar una interfaz/página directamente en el chat (sin venir del panel):

1. En un solo turno paralelo: lee la skill oficial base (`impeccable` + `baseline-ui` + `web-design-guidelines`, y `animate`/`emil-design-eng`/`mobile-native` solo si aplican) **Y** llama a `canvas_begin_prototype` con tu `conversationId` actual en `linkedConversationId` para mostrar inmediatamente la pantalla de carga en el canvas.
2. En el siguiente turno, rellena ese mismo frame con `canvas_update_prototype` pasando el `tsx` + `headHtml` (o `html`) completo.
3. Pasa el Gate visual con `canvas_snapshot_prototype(prototypeId)` + `read_file` sobre `capturePaths` y `mobileCapturePaths`, corrigiendo cualquier bloqueante con `canvas_update_prototype` antes de entregar.
