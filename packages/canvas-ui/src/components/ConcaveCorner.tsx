interface ConcaveCornerProps {
  size?: number;
  position: "top-left" | "top-right" | "bottom-left" | "bottom-right";
  fill?: string;
  className?: string;
}

/**
 * Caelestia Shell signature inverted concave corner fillet.
 * Uses a 1px overlap bleed on its straight attachment edges so subpixel
 * anti-aliasing can never expose a hairline seam against the drawer, bezel, or frame.
 */
export function ConcaveCorner({
  size = 20,
  position,
  fill = "var(--cs-shell)",
  className = ""
}: ConcaveCornerProps) {
  const s = size;
  let d = "";
  if (position === "top-left") {
    d = `M 0 0 L ${s + 1} 0 L ${s + 1} ${s} L ${s} ${s} A ${s} ${s} 0 0 0 0 0 Z`;
  } else if (position === "top-right") {
    d = `M -1 0 L ${s} 0 A ${s} ${s} 0 0 0 0 ${s} L -1 ${s} Z`;
  } else if (position === "bottom-left") {
    d = `M ${s} 0 L ${s + 1} 0 L ${s + 1} ${s + 1} L 0 ${s + 1} L 0 ${s} A ${s} ${s} 0 0 0 ${s} 0 Z`;
  } else {
    d = `M -1 0 L 0 0 A ${s} ${s} 0 0 0 ${s} ${s} L ${s} ${s + 1} L -1 ${s + 1} Z`;
  }

  return (
    <svg
      width={s}
      height={s}
      viewBox={`0 0 ${s} ${s}`}
      overflow="visible"
      fill={fill}
      aria-hidden="true"
      className={`pointer-events-none block shrink-0 ${className}`}
    >
      <path d={d} />
    </svg>
  );
}
