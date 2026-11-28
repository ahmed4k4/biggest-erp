"use client";

import { useEffect, useRef, useState } from "react";

/**
 * useReducedMotion — single source of truth for motion decisions in JS.
 *
 * CSS handles the declarative half (transitions/animations); this hook covers
 * the imperative half (rAF counters, pointer parallax, magnetic offsets) where
 * a media query alone cannot stop the work from being scheduled.
 */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(mq.matches);
    const onChange = (event: MediaQueryListEvent) => setReduced(event.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  return reduced;
}

/**
 * useInView — IntersectionObserver with a one-shot option.
 * Used by <Reveal>/<Stagger>/<CountUp> so below-the-fold work is skipped until
 * the element is actually near the viewport.
 */
export function useInView<T extends HTMLElement>(options?: {
  once?: boolean;
  rootMargin?: string;
  threshold?: number;
}) {
  const { once = true, rootMargin = "0px 0px -12% 0px", threshold = 0.15 } = options ?? {};
  const ref = useRef<T | null>(null);
  const [inView, setInView] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    // No IntersectionObserver (older engines / tests): show content immediately.
    if (typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry) return;
        if (entry.isIntersecting) {
          setInView(true);
          if (once) observer.disconnect();
        } else if (!once) {
          setInView(false);
        }
      },
      { rootMargin, threshold },
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [once, rootMargin, threshold]);

  return { ref, inView };
}

/**
 * usePointerFine — true only for devices with a precise pointer.
 * Magnetic hover and parallax are disabled on touch (where there is no hover)
 * and whenever the user asks for reduced motion.
 */
export function usePointerFine(): boolean {
  const reduced = useReducedMotion();
  const [fine, setFine] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(hover: hover) and (pointer: fine)");
    setFine(mq.matches);
    const onChange = (event: MediaQueryListEvent) => setFine(event.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  return fine && !reduced;
}
