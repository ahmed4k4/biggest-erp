"use client";

import { useRef, useState, type ElementType, type ReactNode } from "react";
import { cn } from "../lib/cn";
import { usePointerFine, useReducedMotion } from "./useMotion";

export type MagneticProps = {
  children: ReactNode;
  as?: ElementType;
  /** Maximum pull in px toward the pointer. */
  strength?: number;
  className?: string;
};

/**
 * <Magnetic> — the element leans toward the pointer.
 *
 * Strictly a desktop affordance: it requires `(hover: hover) and (pointer: fine)`
 * and is completely disabled under prefers-reduced-motion. On touch there is no
 * cursor to lean toward, so the element stays still and the handler is never
 * attached — no wasted listeners on mobile.
 *
 * Wraps a single child; the child should be an interactive element so the
 * magnetic pull reinforces a real hit target rather than inventing one.
 */
export function Magnetic({ children, as: Comp = "span", strength = 10, className }: MagneticProps) {
  const enabled = usePointerFine();
  const reduced = useReducedMotion();
  const ref = useRef<HTMLElement>(null);
  const [offset, setOffset] = useState({ x: 0, y: 0 });

  const active = enabled && !reduced;

  return (
    <Comp
      ref={ref}
      className={cn("inline-block will-change-transform", className)}
      style={{
        transform: active
          ? `translate3d(${offset.x.toFixed(2)}px, ${offset.y.toFixed(2)}px, 0)`
          : undefined,
        transition: active ? "transform 250ms cubic-bezier(0.16,1,0.3,1)" : undefined,
      }}
      onPointerMove={
        active
          ? (event: React.PointerEvent<HTMLElement>) => {
              const el = event.currentTarget;
              const rect = el.getBoundingClientRect();
              const relX = (event.clientX - rect.left) / rect.width - 0.5;
              const relY = (event.clientY - rect.top) / rect.height - 0.5;
              setOffset({ x: relX * strength * 2, y: relY * strength * 2 });
            }
          : undefined
      }
      onPointerLeave={active ? () => setOffset({ x: 0, y: 0 }) : undefined}
    >
      {children}
    </Comp>
  );
}
