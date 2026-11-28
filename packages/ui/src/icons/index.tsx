import type { SVGProps } from "react";

/**
 * Icon set — hand-drawn 24px stroke icons, no emoji, no icon-font payload.
 *
 * Every icon accepts className so callers can size with utilities
 * (`size-4`). `aria-hidden` is set by default: icons are decoration, the
 * accessible name belongs on the control (`aria-label` / visible text).
 *
 * Directional icons (chevrons, arrows) carry `icon-directional`, which the
 * preset mirrors in RTL via `[dir="rtl"] .icon-directional { scaleX(-1) }`.
 * Symmetric icons (check, plus, search) deliberately do NOT — mirroring them
 * is what makes RTL UIs look broken.
 */
export type IconProps = SVGProps<SVGSVGElement> & { title?: string };

function base(props: IconProps) {
  const { title, ...rest } = props;
  return {
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.75,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    width: 20,
    height: 20,
    focusable: false,
    ...(title ? { role: "img", "aria-label": title } : { "aria-hidden": true }),
    ...rest,
  };
}

export function ChevronRight(props: IconProps) {
  return (
    <svg
      {...base(props)}
      className={["icon-directional", props.className].filter(Boolean).join(" ")}
    >
      <path d="m9 5 7 7-7 7" />
    </svg>
  );
}

export function ChevronLeft(props: IconProps) {
  return (
    <svg
      {...base(props)}
      className={["icon-directional", props.className].filter(Boolean).join(" ")}
    >
      <path d="m15 5-7 7 7 7" />
    </svg>
  );
}

export function ChevronDown(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="m5 9 7 7 7-7" />
    </svg>
  );
}

export function ArrowRight(props: IconProps) {
  return (
    <svg
      {...base(props)}
      className={["icon-directional", props.className].filter(Boolean).join(" ")}
    >
      <path d="M4 12h15M13 6l6 6-6 6" />
    </svg>
  );
}

export function Check(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="m4 12.5 5 5L20 6.5" />
    </svg>
  );
}

export function Plus(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function Minus(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M5 12h14" />
    </svg>
  );
}

export function X(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  );
}

export function Search(props: IconProps) {
  return (
    <svg {...base(props)}>
      <circle cx="11" cy="11" r="7" />
      <path d="m16.5 16.5 4 4" />
    </svg>
  );
}

export function Menu(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M3 7h18M3 12h18M3 17h18" />
    </svg>
  );
}

export function Bag(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M5 8h14l-1 12H6L5 8Z" />
      <path d="M9 8V6a3 3 0 0 1 6 0v2" />
    </svg>
  );
}

export function Sun(props: IconProps) {
  return (
    <svg {...base(props)}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </svg>
  );
}

export function Moon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z" />
    </svg>
  );
}

export function Globe(props: IconProps) {
  return (
    <svg {...base(props)}>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.5 2.6 2.5 15.4 0 18-2.5-2.6-2.5-15.4 0-18Z" />
    </svg>
  );
}

export function Alert(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M12 3 2.5 20h19L12 3Z" />
      <path d="M12 9v5M12 17.2v.1" />
    </svg>
  );
}

export function Info(props: IconProps) {
  return (
    <svg {...base(props)}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5M12 7.8v.1" />
    </svg>
  );
}

export function Spark(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18" />
    </svg>
  );
}

/** Bull-horn "V" monogram above the wordmark (brand mark). */
export function HornMark(props: IconProps) {
  return (
    <svg {...base(props)} strokeWidth={2.25}>
      <path d="M3 4c0 7 4 11 9 11s9-4 9-11" />
      <path d="M3 4 8 6M21 4l-5 2" />
      <path d="M12 15v5" />
    </svg>
  );
}

export function TrendUp(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M3 17 10 10l4 4 7-7" />
      <path d="M14 7h7v7" />
    </svg>
  );
}

export function TrendDown(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M3 7 10 14l4-4 7 7" />
      <path d="M14 17h7v-7" />
    </svg>
  );
}
