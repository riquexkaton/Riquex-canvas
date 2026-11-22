import { useRef, useState, type ReactNode } from "react";
import {
  arrow,
  autoUpdate,
  flip,
  FloatingArrow,
  FloatingPortal,
  offset,
  shift,
  useDismiss,
  useFloating,
  useFocus,
  useHover,
  useInteractions,
  useRole,
  type Placement
} from "@floating-ui/react";
import { AnimatePresence, motion } from "motion/react";
import { M3_SPRING_FAST } from "../lib/motion";

interface TooltipProps {
  label: string;
  description?: string;
  shortcut?: string;
  placement?: Placement;
  children: ReactNode;
}

export function Tooltip({
  label,
  description,
  shortcut,
  placement = "right",
  children
}: TooltipProps) {
  const [open, setOpen] = useState(false);
  const arrowRef = useRef<SVGSVGElement>(null);

  const { refs, floatingStyles, context } = useFloating({
    open,
    onOpenChange: setOpen,
    placement,
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(12),
      flip({ padding: 12 }),
      shift({ padding: 12 }),
      arrow({ element: arrowRef, padding: 18 })
    ]
  });

  const hover = useHover(context, {
    delay: { open: 160, close: 0 },
    move: false
  });
  const focus = useFocus(context);
  const dismiss = useDismiss(context);
  const role = useRole(context, { role: "tooltip" });

  const { getReferenceProps, getFloatingProps } = useInteractions([hover, focus, dismiss, role]);

  const resolvedPlacement = context.placement;
  const slideOffset = resolvedPlacement.startsWith("right")
    ? { x: -6, y: 0 }
    : resolvedPlacement.startsWith("left")
      ? { x: 6, y: 0 }
      : resolvedPlacement.startsWith("bottom")
        ? { x: 0, y: -6 }
        : { x: 0, y: 6 };

  return (
    <>
      <span
        ref={refs.setReference}
        {...getReferenceProps()}
        className="inline-flex items-center justify-center"
      >
        {children}
      </span>

      <FloatingPortal id="cs-portal-root">
        <AnimatePresence>
          {open && (
            <div
              ref={refs.setFloating}
              style={floatingStyles}
              {...getFloatingProps()}
              className="pointer-events-none z-[130]"
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.92, ...slideOffset }}
                animate={{ opacity: 1, scale: 1, x: 0, y: 0 }}
                exit={{ opacity: 0, scale: 0.94, ...slideOffset }}
                transition={M3_SPRING_FAST}
                className="relative"
              >
                <FloatingArrow
                  ref={arrowRef}
                  context={context}
                  width={14}
                  height={8}
                  tipRadius={2.5}
                  fill="var(--cs-surface-high)"
                />

                <div
                  className={`os-squircle w-max max-w-[244px] bg-[var(--cs-surface-high)] text-[var(--cs-ink)] shadow-[0_10px_28px_rgba(0,0,0,0.4)] ${
                    description ? "rounded-[22px] px-4 py-3" : "rounded-[16px] px-3.5 py-2"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2.5">
                    <span className="text-[12px] font-medium leading-tight tracking-[-0.01em] text-[var(--cs-ink)]">
                      {label}
                    </span>
                    {shortcut && (
                      <kbd className="rounded-[7px] bg-[var(--cs-shell)] px-1.5 py-0.5 font-mono text-[9.5px] font-medium text-[var(--cs-primary)]">
                        {shortcut}
                      </kbd>
                    )}
                  </div>
                  {description && (
                    <p className="mt-1 text-[10.5px] leading-[1.45] text-[var(--cs-ink-2)]">
                      {description}
                    </p>
                  )}
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </FloatingPortal>
    </>
  );
}
