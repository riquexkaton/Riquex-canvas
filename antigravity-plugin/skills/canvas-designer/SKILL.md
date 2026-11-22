---
name: canvas-designer
description: Crea, duplica e itera prototipos visuales interactivos en Riquex Canvas Design y resuelve comentarios anclados al DOM o libres desde el panel lateral de Antigravity.
---

# Riquex Canvas Designer

Usa este flujo cuando el usuario quiera diseñar, comparar variantes o iterar prototipos visuales en el canvas lateral de Antigravity.

## Herramientas MCP (`riquex-canvas`)

- `canvas_list_prototypes`: Lista prototipos existentes y sus rutas de archivo.
- `canvas_create_prototype`: Crea un prototipo HTML/Tailwind nuevo y lo vincula al `conversationId` actual (`linkedConversationId`).
- `canvas_duplicate_prototype`: Clona un prototipo existente para iterar variantes lado a lado (`v1 -> v2`).
- `canvas_link_prototype`: Vincula o desvincula un prototipo a una conversación.
- `canvas_list_comments` / `canvas_get_comment`: Consulta hilos y detalles DOM.
- `canvas_update_comment`: Cambia el estado (`in_progress`, `resolved`, `needs_clarification`) y deja una respuesta visible en el pin del canvas.

## Estándares para Prototipos

1. Genera documentos HTML completos autocontenidos usando Tailwind CDN (`https://cdn.tailwindcss.com`) y `<link rel="stylesheet" href="/design-system/tokens.css" />`.
2. Incluye interactividad real en JS vanilla cuando aporte valor (tabs, toggles, modales, estados hover/active).
3. Usa `id` semánticos en elementos clave (botones CTA, cards, headers) para que el selector `@medv/finder` genere selectores limpios y duraderos.
4. Siempre pasa tu `conversationId` actual al campo `linkedConversationId` de `canvas_create_prototype` para habilitar la edición inmediata al comentar.
