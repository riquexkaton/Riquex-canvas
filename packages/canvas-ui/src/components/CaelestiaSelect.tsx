import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  autoUpdate,
  flip,
  FloatingPortal,
  offset,
  shift,
  size,
  useFloating,
  type Placement
} from "@floating-ui/react";
import { Check, ChevronDown } from "lucide-react";
import { M3_SPRING_FAST } from "../lib/motion";

export interface CaelestiaSelectOption<T extends string = string> {
  value: T;
  label: string;
  hint?: string;
}

interface CaelestiaSelectProps<T extends string = string> {
  value: T;
  options: Array<CaelestiaSelectOption<T>>;
  onChange: (value: T) => void;
  placeholder?: string;
  compact?: boolean;
  placement?: Placement;
  className?: string;
  ariaLabel?: string;
}

export function CaelestiaSelect<T extends string = string>({
  value,
  options,
  onChange,
  placeholder = "Seleccionar…",
  compact = false,
  placement = "bottom-start",
  className = "",
  ariaLabel
}: CaelestiaSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const selectedIndex = useMemo(
    () => options.findIndex((o) => o.value === value),
    [options, value]
  );
  const selected = selectedIndex >= 0 ? options[selectedIndex] : null;

  const { refs, floatingStyles, context } = useFloating({
    open,
    onOpenChange: setOpen,
    placement,
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(6),
      flip({ padding: 12 }),
      shift({ padding: 12 }),
      size({
        padding: 12,
        apply({ rects, availableHeight, elements }) {
          Object.assign(elements.floating.style, {
            minWidth: `${Math.max(148, Math.round(rects.reference.width))}px`,
            maxHeight: `${Math.max(120, Math.min(280, Math.round(availableHeight - 8)))}px`
          });
        }
      })
    ]
  });

  useEffect(() => {
    if (!open) return;
    setActiveIdx(selectedIndex >= 0 ? selectedIndex : 0);

    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (menuRef.current?.contains(target) || triggerRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIdx((i) => (i + 1) % options.length);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIdx((i) => (i - 1 + options.length) % options.length);
      } else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        const opt = options[activeIdx];
        if (opt) {
          onChange(opt.value);
          setOpen(false);
          triggerRef.current?.focus();
        }
      }
    };

    window.addEventListener("mousedown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("mousedown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open, options, activeIdx, selectedIndex, onChange]);

  const resolvedPlacement = context.placement;
  const slideY = resolvedPlacement.startsWith("top") ? 6 : -6;

  return (
    <>
      <motion.button
        ref={(node) => {
          triggerRef.current = node;
          refs.setReference(node);
        }}
        whileTap={{ scale: 0.97 }}
        transition={M3_SPRING_FAST}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={() => setOpen((v) => !v)}
        className={`flex w-full items-center justify-between gap-2 rounded-full text-left font-medium transition-colors outline-none ${
          compact ? "h-7 px-2.5 text-[10.5px]" : "h-9 px-3.5 text-[11.5px]"
        } ${
          open
            ? "bg-[var(--cs-secondary-container)] text-[var(--cs-on-secondary)]"
            : "bg-[var(--cs-shell)] text-[var(--cs-ink)] hover:bg-[var(--cs-surface-high)]"
        } ${className}`}
      >
        <span className="truncate">{selected ? selected.label : placeholder}</span>
        <ChevronDown
          className={`shrink-0 transition-transform duration-200 ${
            compact ? "h-3 w-3" : "h-3.5 w-3.5"
          } ${open ? "rotate-180 text-[var(--cs-primary)]" : "text-[var(--cs-ink-2)]"}`}
        />
      </motion.button>

      <FloatingPortal id="cs-portal-root">
        <AnimatePresence>
          {open && (
            <div
              ref={(node) => {
                menuRef.current = node;
                refs.setFloating(node);
              }}
              style={floatingStyles}
              className="z-[140] flex flex-col"
            >
              <motion.div
                role="listbox"
                initial={{ opacity: 0, scale: 0.95, y: slideY }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: slideY }}
                transition={M3_SPRING_FAST}
                className="os-squircle flex max-h-full flex-col gap-0.5 overflow-y-auto rounded-[22px] bg-[var(--cs-surface-high)] p-1.5"
              >
                {options.map((opt, idx) => {
                  const isSelected = opt.value === value;
                  const isHighlighted = idx === activeIdx;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onMouseEnter={() => setActiveIdx(idx)}
                      onClick={() => {
                        onChange(opt.value);
                        setOpen(false);
                      }}
                      className={`os-squircle flex w-full items-center justify-between gap-2.5 rounded-[12px] px-3 py-1.5 text-left transition-colors ${
                        compact ? "text-[11px]" : "text-[11.5px]"
                      } ${
                        isSelected
                          ? "bg-[var(--cs-secondary-container)] font-semibold text-[var(--cs-on-secondary)]"
                          : isHighlighted
                            ? "bg-[var(--cs-surface-highest)] font-medium text-[var(--cs-ink)]"
                            : "font-medium text-[var(--cs-ink)] hover:bg-[var(--cs-surface-highest)]"
                      }`}
                    >
                      <span className="min-w-0 truncate">
                        <span>{opt.label}</span>
                        {opt.hint && (
                          <span
                            className={`ml-1.5 text-[10px] font-normal ${
                              isSelected ? "opacity-80" : "text-[var(--cs-ink-3)]"
                            }`}
                          >
                            {opt.hint}
                          </span>
                        )}
                      </span>
                      {isSelected && (
                        <Check className="h-3.5 w-3.5 shrink-0 text-[var(--cs-primary)]" />
                      )}
                    </button>
                  );
                })}
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </FloatingPortal>
    </>
  );
}
