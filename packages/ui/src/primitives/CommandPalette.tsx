"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { VisuallyHidden } from "@radix-ui/react-visually-hidden";
import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "../lib/cn";
import { Search } from "../icons";

export type CommandItem = {
  id: string;
  label: string;
  group?: string;
  hint?: string;
  onSelect: () => void;
};

export type CommandPaletteProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: readonly CommandItem[];
  placeholder?: string;
  emptyLabel?: string;
  label?: string;
};

/**
 * CommandPalette shell — ⌘K / Ctrl-K surface.
 *
 * Implements the ARIA combobox/listbox pattern by hand: the input owns
 * `aria-activedescendant` (so focus stays in the field while the arrow keys
 * move the *virtual* highlight), and every option has a stable id.
 * Selection is committed with Enter, dismissed with Escape (Radix Dialog).
 */
export function CommandPalette({
  open,
  onOpenChange,
  items,
  placeholder = "Type a command…",
  emptyLabel = "No matches",
  label = "Command palette",
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        (item.group ?? "").toLowerCase().includes(q) ||
        (item.hint ?? "").toLowerCase().includes(q),
    );
  }, [items, query]);

  // Reset state each time the palette opens.
  useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIndex(0);
    }
  }, [open]);

  // Keep the virtual highlight in range as the list shrinks.
  useEffect(() => {
    setActiveIndex((i) => (i >= filtered.length ? 0 : i));
  }, [filtered.length]);

  // Scroll the active option into view.
  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  const activeId = filtered[activeIndex] ? `cmd-${filtered[activeIndex].id}` : undefined;

  function commit(index: number) {
    const item = filtered[index];
    if (!item) return;
    onOpenChange(false);
    item.onSelect();
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((i) => (filtered.length === 0 ? 0 : (i + 1) % filtered.length));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((i) =>
        filtered.length === 0 ? 0 : (i - 1 + filtered.length) % filtered.length,
      );
    } else if (event.key === "Home") {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setActiveIndex(Math.max(0, filtered.length - 1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      commit(activeIndex);
    }
  }

  // Group items for display while keeping a flat index for the active row.
  let flatIndex = -1;

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-ink-950/70 backdrop-blur-[2px] data-[state=open]:animate-[fade-in_.15s_var(--ease-out)]" />
        <DialogPrimitive.Content
          className={cn(
            "fixed start-1/2 top-[12vh] z-50 w-[calc(100vw-2rem)] max-w-xl -translate-x-1/2 rtl:translate-x-1/2",
            "overflow-hidden border border-border bg-surface text-fg",
            "rounded-(--radius-ui) shadow-[0_40px_100px_-40px_rgba(0,0,0,0.6)]",
            "data-[state=open]:animate-[pop_.18s_var(--ease-out)]",
          )}
        >
          <DialogPrimitive.Title asChild>
            <VisuallyHidden>{label}</VisuallyHidden>
          </DialogPrimitive.Title>
          <DialogPrimitive.Description asChild>
            <VisuallyHidden>{placeholder}</VisuallyHidden>
          </DialogPrimitive.Description>

          <div className="flex items-center gap-2 border-b border-border px-4">
            <Search className="size-4 shrink-0 text-muted" />
            <input
              autoFocus
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActiveIndex(0);
              }}
              onKeyDown={onKeyDown}
              placeholder={placeholder}
              role="combobox"
              aria-expanded="true"
              aria-controls="cmd-listbox"
              aria-autocomplete="list"
              aria-activedescendant={activeId}
              aria-label={label}
              className="h-14 w-full bg-transparent text-body text-fg outline-none placeholder:text-faint"
            />
          </div>

          <div
            ref={listRef}
            id="cmd-listbox"
            role="listbox"
            aria-label={label}
            className="max-h-[min(60vh,26rem)] overflow-y-auto p-2"
          >
            {filtered.length === 0 ? (
              <p className="px-3 py-8 text-center text-small text-muted">{emptyLabel}</p>
            ) : (
              filtered.map((item) => {
                flatIndex += 1;
                const index = flatIndex;
                const showGroup =
                  item.group && (index === 0 || filtered[index - 1]?.group !== item.group);

                return (
                  <div key={item.id}>
                    {showGroup ? (
                      <p className="px-3 pb-1 pt-3 text-caption font-medium uppercase tracking-wider text-muted">
                        {item.group}
                      </p>
                    ) : null}
                    <div
                      id={`cmd-${item.id}`}
                      role="option"
                      aria-selected={index === activeIndex}
                      data-index={index}
                      onMouseMove={() => setActiveIndex(index)}
                      onClick={() => commit(index)}
                      className={cn(
                        "flex cursor-pointer items-center justify-between gap-3 rounded-(--radius-ui-sm) px-3 py-2.5 text-small",
                        index === activeIndex ? "bg-fg text-bg" : "text-fg",
                      )}
                    >
                      <span className="truncate">{item.label}</span>
                      {item.hint ? (
                        <span
                          className={cn(
                            "shrink-0 font-mono text-caption",
                            index === activeIndex ? "text-bg/70" : "text-muted",
                          )}
                        >
                          {item.hint}
                        </span>
                      ) : null}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
