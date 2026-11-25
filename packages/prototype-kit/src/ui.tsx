import React, { useState, useRef } from "react";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { cva, type VariantProps } from "class-variance-authority";
import { motion } from "motion/react";
import { Toaster, toast } from "sonner";
import { Drawer as VaulDrawer } from "vaul";
import { Command } from "cmdk";
import * as RadixDialog from "@radix-ui/react-dialog";
import * as RadixTabs from "@radix-ui/react-tabs";
import * as RadixTooltip from "@radix-ui/react-tooltip";
import { Slot } from "@radix-ui/react-slot";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export { Toaster, toast, VaulDrawer, Command, RadixDialog, RadixTabs, RadixTooltip, Slot };

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 min-h-[44px] px-4 cursor-pointer",
  {
    variants: {
      variant: {
        default: "bg-neutral-900 text-white hover:bg-neutral-800 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200",
        outline: "border border-current/20 bg-transparent hover:bg-current/5",
        ghost: "bg-transparent hover:bg-current/10",
        subtle: "bg-current/10 hover:bg-current/15"
      },
      size: {
        sm: "min-h-[38px] px-3 text-xs",
        md: "min-h-[44px] px-4 text-sm",
        lg: "min-h-[48px] px-6 text-base"
      }
    },
    defaultVariants: {
      variant: "default",
      size: "md"
    }
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return <Comp ref={ref} className={cn(buttonVariants({ variant, size, className }))} {...props} />;
  }
);
Button.displayName = "Button";

export interface MorphingTabItem {
  id: string;
  label: string;
}

export function MorphingTabs({
  items,
  activeId,
  onChange,
  className,
  pillClassName,
  layoutId = "rq-morphing-tab"
}: {
  items: MorphingTabItem[];
  activeId: string;
  onChange: (id: string) => void;
  className?: string;
  pillClassName?: string;
  layoutId?: string;
}) {
  return (
    <div className={cn("inline-flex items-center gap-1 p-1 rounded-xl bg-current/5", className)} role="tablist">
      {items.map((item) => {
        const isActive = item.id === activeId;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(item.id)}
            className={cn(
              "relative min-h-[40px] px-4 py-1.5 text-sm font-medium rounded-lg transition-colors cursor-pointer",
              isActive ? "text-inherit" : "opacity-65 hover:opacity-100"
            )}
          >
            {isActive && (
              <motion.span
                layoutId={layoutId}
                transition={{ type: "spring", stiffness: 420, damping: 34 }}
                className={cn("absolute inset-0 rounded-lg bg-current/12 -z-0", pillClassName)}
              />
            )}
            <span className="relative z-10">{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function SpotlightCard({
  children,
  className,
  spotlightColor = "oklch(0.85 0.08 164 / 0.12)"
}: {
  children: React.ReactNode;
  className?: string;
  spotlightColor?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: 0, y: 0, active: false });

  return (
    <div
      ref={ref}
      onMouseMove={(e) => {
        if (!ref.current) return;
        const rect = ref.current.getBoundingClientRect();
        setPos({ x: e.clientX - rect.left, y: e.clientY - rect.top, active: true });
      }}
      onMouseLeave={() => setPos((p) => ({ ...p, active: false }))}
      className={cn("relative overflow-hidden", className)}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 transition-opacity duration-300"
        style={{
          opacity: pos.active ? 1 : 0,
          background: `radial-gradient(380px circle at ${pos.x}px ${pos.y}px, ${spotlightColor}, transparent 75%)`
        }}
      />
      <div className="relative z-10">{children}</div>
    </div>
  );
}

export function TextReveal({
  children,
  className,
  delay = 0
}: {
  children: React.ReactNode;
  className?: string;
  delay?: number;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.36, delay, ease: [0.22, 1, 0.36, 1] }}
      className={className}
    >
      {children}
    </motion.div>
  );
}
