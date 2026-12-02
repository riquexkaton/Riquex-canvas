import type { PrototypeMeta } from "@riquex/shared";
import { apiFetch } from "./api";

type ShowToastFn = (
  message: string,
  tone?: "info" | "warn" | "error" | "success"
) => void;

export async function downloadPrototypeHtml(
  proto: Pick<PrototypeMeta, "id" | "title">,
  showToast: ShowToastFn
): Promise<boolean> {
  try {
    const res = await apiFetch(`api/prototypes/${encodeURIComponent(proto.id)}/export`, {
      method: "POST"
    });
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      fileName?: string;
      folderName?: string;
      error?: string;
    } | null;

    if (res.ok && data?.ok && data.fileName) {
      const folder = data.folderName || "Downloads";
      showToast(`Guardado en ${folder}: ${data.fileName}`, "success");
      return true;
    }

    // Fallback to browser Blob download (with delayed revoke so Chromium finishes reading it)
    const htmlRes = await apiFetch(`api/prototypes/${encodeURIComponent(proto.id)}/html`);
    if (!htmlRes.ok) {
      showToast(data?.error || "No se pudo descargar el HTML.", "warn");
      return false;
    }
    const html = await htmlRes.text();
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${proto.id}.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    showToast(`Descargado ${proto.id}.html`, "success");
    return true;
  } catch {
    showToast("No se pudo descargar el HTML.", "error");
    return false;
  }
}
