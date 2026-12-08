"use client";

import { cn } from "@/lib/utils";
import { type CSSProperties, type ElementType, memo } from "react";

export type TextShimmerProps = {
  children: string;
  as?: ElementType;
  className?: string;
  duration?: number;
  spread?: number;
};

/**
 * Text swept by a light band while something runs. A CSS animation (`typing-shimmer`, index.css):
 * animated from JavaScript, it rewrote the element's style on every frame, and WebKit restyled the
 * whole page each time (the desktop app at 10 to 90 % CPU while a session ran, 2026-12-08).
 */
const ShimmerComponent = ({ children, as: Component = "p", className, duration = 2, spread = 2 }: TextShimmerProps) => (
  <Component
    className={cn(
      "relative inline-block bg-[length:250%_100%,auto] bg-clip-text text-transparent",
      "[--bg:linear-gradient(90deg,#0000_calc(50%-var(--spread)),var(--color-background),#0000_calc(50%+var(--spread)))] [background-repeat:no-repeat,padding-box]",
      className,
    )}
    style={
      {
        "--spread": `${(children?.length ?? 0) * spread}px`,
        backgroundImage: "var(--bg), linear-gradient(var(--color-muted-foreground), var(--color-muted-foreground))",
        animation: `typing-shimmer ${duration}s linear infinite`,
      } as CSSProperties
    }
  >
    {children}
  </Component>
);

export const Shimmer = memo(ShimmerComponent);
