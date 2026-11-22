import type { Transition } from "motion/react";

/**
 * Material 3 Expressive / Caelestia Shell spring physics presets.
 */
export const M3_SPRING_SPATIAL: Transition = {
  type: "spring",
  stiffness: 440,
  damping: 30,
  mass: 0.85
};

export const M3_SPRING_FAST: Transition = {
  type: "spring",
  stiffness: 560,
  damping: 34,
  mass: 0.72
};

export const M3_SPRING_SLOW: Transition = {
  type: "spring",
  stiffness: 300,
  damping: 28,
  mass: 0.95
};

/**
 * Vertical drawer open/close springs (Caelestia / Quickshell feel):
 * crisp vertical glide without negative-height stutter on close.
 */
export const M3_DRAWER_OPEN: Transition = {
  type: "spring",
  stiffness: 420,
  damping: 34,
  mass: 0.85
};

export const M3_DRAWER_CLOSE: Transition = {
  type: "spring",
  stiffness: 500,
  damping: 40,
  mass: 0.8
};

export const M3_EASE_EFFECTS: Transition = {
  duration: 0.18,
  ease: [0.2, 0, 0, 1]
};
