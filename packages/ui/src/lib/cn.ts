import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/**
 * cn() — conditional class names + Tailwind conflict resolution.
 *
 * IMPORTANT: tailwind-merge ships with the *stock* Tailwind theme. Our design
 * system adds custom scales (colours like `bg`/`fg`/`signal`, sizes like
 * `text-body-lg`, radii like `rounded-ui`). Without teaching twMerge about
 * them it guesses wrong — e.g. it sees `text-bg` (a colour) and `text-body-lg`
 * (a size) as the same "text" group and silently drops one, which is exactly
 * how a solid button ended up ink-on-ink.
 *
 * Note the two different mechanisms used below:
 *   - `extend.theme.*` adds values to *existing* groups (colours, sizes…).
 *   - `override.classGroups` replaces the group map, which is the only way to
 *     introduce a genuinely new group.
 */
export const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      color: [
        "bg",
        "bg-elevated",
        "surface",
        "surface-muted",
        "fg",
        "muted",
        "faint",
        "border-base",
        "border-strong",
        "accent",
        "accent-quiet",
        "on-accent",
        "signal",
        "on-signal",
        "ring",
        "inverse-bg",
        "inverse-fg",
        "skeleton",
        "ink-950",
        "ink-900",
        "ink-800",
        "paper",
        "sand",
        "line",
        "flame",
        "acid",
        "success",
        "success-ink",
        "warning",
        "warning-ink",
        "danger",
        "danger-ink",
        "info",
        "info-ink",
        "on-flame",
        "on-acid",
        "current",
        "transparent",
        "inherit",
      ],
      text: ["display", "h1", "h2", "h3", "body", "body-lg", "small", "caption"],
      radius: ["ui", "ui-sm", "ui-md", "sm", "md", "lg", "full"],
      animate: ["marquee", "marquee-reverse", "shimmer", "spin-slow"],
    },
  },
  override: {
    classGroups: {
      /**
       * `bg-blueprint` and `bg-hatch` paint background-IMAGES. They must live
       * in a group of their own; otherwise twMerge reads `bg-blueprint` as a
       * `bg-<color>` utility and can drop it (or the colour beside it).
       */
      "bg-image": ["bg-blueprint", "bg-hatch"],
    },
  },
});

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
