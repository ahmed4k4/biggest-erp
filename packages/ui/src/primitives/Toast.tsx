"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { cn } from "../lib/cn";
import { Check, Info, X, Alert } from "../icons";

export type ToastTone = "neutral" | "success" | "danger" | "warning" | "info";

export type ToastItem = {
  id: string;
  title: string;
  description?: string;
  tone?: ToastTone;
  /** ms; default 5000. Errors default to 8000 because they need reading. */
  duration?: number;
  action?: { label: string; onClick: () => void };
};

type ToastContextValue = {
  toast: (item: Omit<ToastItem, "id">) => string;
  dismiss: (id: string) => void;
};

const ToastContext = createContext<ToastContextValue | null>(null);

const TONE_ICON: Record<ToastTone, ReactNode> = {
  neutral: null,
  success: <Check className="size-4" />,
  danger: <Alert className="size-4" />,
  warning: <Alert className="size-4" />,
  info: <Info className="size-4" />,
};

const TONE_BAR: Record<ToastTone, string> = {
  neutral: "bg-fg",
  success: "bg-success",
  danger: "bg-danger",
  warning: "bg-warning",
  info: "bg-info",
};

/**
 * Toaster + useToast().
 *
 * The live region is mounted once and *always present* (`aria-live="polite"`,
 * `role="status"`), which is what makes VoiceOver/NVDA announce toasts at all
 * — injecting the live region together with its content is a classic bug.
 * Dismiss buttons exist for everyone; timing is a convenience, not the only
 * way out (WCAG 2.2.1).
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: string) => {
    setItems((prev) => prev.filter((t) => t.id !== id));
    const timer = timers.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.current.delete(id);
    }
  }, []);

  const toast = useCallback(
    (item: Omit<ToastItem, "id">) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setItems((prev) => [...prev.slice(-3), { ...item, id }]);
      const duration = item.duration ?? (item.tone === "danger" ? 8000 : 5000);
      timers.current.set(
        id,
        setTimeout(() => dismiss(id), duration),
      );
      return id;
    },
    [dismiss],
  );

  useEffect(() => {
    const map = timers.current;
    return () => {
      map.forEach((t) => clearTimeout(t));
      map.clear();
    };
  }, []);

  const value = useMemo(() => ({ toast, dismiss }), [toast, dismiss]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        role="status"
        aria-live="polite"
        aria-atomic="false"
        className="pointer-events-none fixed inset-x-0 bottom-0 z-[100] flex flex-col items-center gap-2 p-4 sm:items-end"
      >
        {items.map((item) => {
          const tone = item.tone ?? "neutral";
          return (
            <div
              key={item.id}
              className={cn(
                "pointer-events-auto flex w-full max-w-sm items-start gap-3 border border-border bg-surface p-3 ps-4 text-fg",
                "rounded-(--radius-ui)",
                "shadow-[0_20px_60px_-24px_rgba(0,0,0,0.45)]",
                "animate-[pop_.2s_var(--ease-out)]",
              )}
            >
              <span
                className={cn(
                  "mt-1.5 h-[calc(100%-12px)] w-0.5 shrink-0 rounded-full",
                  TONE_BAR[tone],
                )}
                aria-hidden="true"
              />
              <span className="mt-0.5 shrink-0 text-muted">{TONE_ICON[tone]}</span>
              <div className="min-w-0 flex-1">
                <p className="text-small font-medium text-fg">{item.title}</p>
                {item.description ? (
                  <p className="mt-0.5 text-caption text-muted">{item.description}</p>
                ) : null}
                {item.action ? (
                  <button
                    type="button"
                    onClick={() => {
                      item.action?.onClick();
                      dismiss(item.id);
                    }}
                    className="mt-2 text-caption font-medium text-fg underline decoration-1 underline-offset-4 hover:decoration-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    {item.action.label}
                  </button>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => dismiss(item.id)}
                aria-label={`Dismiss: ${item.title}`}
                className="grid size-8 shrink-0 place-items-center rounded-(--radius-ui-sm) text-muted hover:bg-fg/8 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <X className="size-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast() must be used inside <ToastProvider>.");
  return ctx;
}
