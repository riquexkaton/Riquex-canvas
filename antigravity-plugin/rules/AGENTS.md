# Riquex Canvas — Flujo Rápido (HTML + Tailwind)

- **Solo aplica estas reglas** cuando el usuario pida diseñar/editar en el Canvas o recibas un mensaje `[Riquex Canvas — ...]`.
- **Crear frame (1 turno):** escribe un único HTML autocontenido en la ruta indicada en `Archivo:` (o en `C:/Users/Windows 11 Pro/Documents/Riquex/riquex-canvas-design/prototypes/<slug>/index.html` si vienes directo del chat) usando `write_file` (`Overwrite: true`).
- **Stack local automático:** el canvas inyecta Tailwind v4, Lucide (`<i data-lucide="nombre"></i>`, hidratado automáticamente) y `Chart.js` (si usas `new Chart(...)`). No hace falta agregar CDNs ni SVGs inline largos.
- **Presupuesto v1 (velocidad y ahorro de tokens):** ~120–240 líneas limpias, 3–4 ítems de datos de ejemplo y diseño responsive.
- **Frame no interactivo (página completa):** si el usuario pide un frame no interactivo o estático, incluye `<meta name="rq-interactive" content="false" />` en `<head>` (sin JS interactivo innecesario) para que el canvas muestre toda la página completa.
- **Varios frames en paralelo:** cuando el prompt incluya múltiples rutas con loader activo, delega cada frame en paralelo (un subagente `self` por frame con `invoke_subagent`, o `write_file` en paralelo) para que cada loader se resuelva en cuanto su archivo quede listo.
- **Editar / Comentarios (1 turno):** aplica `edit_file` quirúrgico sobre el `index.html` del frame (evita reescribir el archivo entero en cambios puntuales). El canvas recarga y resuelve automáticamente los comentarios al guardar.
- **Imágenes de referencia:** si el mensaje trae rutas de imágenes adjuntas, léelas en paralelo con `read_file` antes de escribir/editar.
- **Impeccable:** disponible como skill opcional fuera del core; cárgala solo cuando el usuario la pida explícitamente.
