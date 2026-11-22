import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { X } from "lucide-react";
import { useCanvasStore } from "../store/canvasStore";
import { M3_EASE_EFFECTS, M3_SPRING_SPATIAL } from "../lib/motion";

export function DialogModal() {
  const dialog = useCanvasStore((s) => s.dialog);
  const setDialog = useCanvasStore((s) => s.setDialog);
  const [value, setValue] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const confirmBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!dialog) return;
    setValue(dialog.kind === "prompt" ? dialog.defaultValue ?? "" : "");
    window.setTimeout(() => {
      if (dialog.kind === "prompt") {
        inputRef.current?.focus();
        inputRef.current?.select();
      } else {
        confirmBtnRef.current?.focus();
      }
    }, 20);
  }, [dialog]);

  const close = () => setDialog(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!dialog) return;
    const current = dialog;
    close();
    if (current.kind === "confirm") {
      current.onConfirm();
    } else {
      current.onSubmit(value);
    }
  };

  return (
    <AnimatePresence>
      {dialog && (
        <motion.div
          key="dialog-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={M3_EASE_EFFECTS}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) close();
          }}
          className="fixed inset-0 z-[120] flex items-center justify-center bg-black/55 p-4"
        >
          <motion.form
            key="dialog-card"
            initial={{ opacity: 0, scale: 0.92, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 8 }}
            transition={M3_SPRING_SPATIAL}
            onSubmit={handleSubmit}
            onKeyDown={(e) => {
              if (e.key === "Escape") close();
            }}
            className="os-squircle w-full max-w-sm overflow-hidden rounded-[28px] border border-[var(--cs-outline)] bg-[var(--cs-shell)] p-5"
          >
            <div className="mb-3 flex items-center justify-between gap-3">
              <h3 className="text-[14px] font-medium text-[var(--cs-ink)]">{dialog.title}</h3>
              <button
                type="button"
                onClick={close}
                className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--cs-ink-2)] transition hover:bg-[var(--cs-surface-high)] hover:text-[var(--cs-ink)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            {dialog.message && (
              <p className="mb-4 text-[12px] leading-relaxed text-[var(--cs-ink-2)]">
                {dialog.message}
              </p>
            )}

            {dialog.kind === "prompt" && (
              <input
                ref={inputRef}
                type="text"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder={dialog.placeholder}
                className="os-squircle mb-4 w-full rounded-[16px] border border-transparent bg-[var(--cs-surface)] px-3.5 py-2.5 text-[12.5px] text-[var(--cs-ink)] placeholder-[var(--cs-ink-3)] outline-none focus:border-[var(--cs-primary)]/50"
              />
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={close}
                className="rounded-full bg-[var(--cs-surface-high)] px-4 py-2 text-[12px] font-medium text-[var(--cs-ink)] transition hover:bg-[var(--cs-surface-highest)]"
              >
                Cancelar
              </button>
              <motion.button
                whileTap={{ scale: 0.94 }}
                ref={confirmBtnRef}
                type="submit"
                className={`rounded-full px-4 py-2 text-[12px] font-medium transition ${
                  dialog.kind === "confirm" && dialog.danger
                    ? "bg-[var(--cs-coral)] text-[#1a0b0b] hover:brightness-105"
                    : "bg-[var(--cs-primary)] text-[var(--cs-on-primary)] hover:brightness-105"
                }`}
              >
                {dialog.confirmLabel || (dialog.kind === "confirm" ? "Confirmar" : "Guardar")}
              </motion.button>
            </div>
          </motion.form>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
