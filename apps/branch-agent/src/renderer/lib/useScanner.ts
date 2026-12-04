import { useCallback, useEffect, useRef } from "react";

/**
 * A scanner is a keyboard (spec §7.1).
 *
 * A USB barcode scanner types the code and presses Enter; nothing distinguishes it
 * from a fast human except *speed*. So this hook does two things at once:
 *
 *   1. **Keeps a ref on the input**, so the code is captured wherever the cashier is
 *      typing — the scanner does not "click" first.
 *   2. **Treats Enter as the delimiter**, firing `onScan` with the accumulated text
 *      and clearing it. That is the whole protocol.
 *
 * The minimum-length guard matters: a cashier tapping Enter in an empty box must not
 * fire a lookup for `""`, and a stray Enter mid-typing must not search a half code.
 */

export interface ScannerOptions {
  /** Called with the code when Enter is pressed and it is long enough. */
  onScan: (code: string) => void;
  /** Ignore a scan shorter than this (a stray keystroke, not a code). */
  minLength?: number;
}

export function useScanner({ onScan, minLength = 3 }: ScannerOptions) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  /**
   * Read the code from the EVENT, not from React state.
   *
   * A controlled input and a scanner hook that each keep their own copy of the text
   * fight over it: the first `onChange` clears the hook's state and every later Enter
   * sees `""`. Reading `event.currentTarget.value` means there is exactly one copy of
   * what was typed — the input's own — and Enter always sees the whole code.
   */
  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      const code = event.currentTarget.value.trim();
      if (code.length >= minLength) onScan(code);
    },
    [onScan, minLength],
  );

  /** Return focus to the scanner box after a click elsewhere, unless a field is focused. */
  const refocus = useCallback(() => {
    const active = document.activeElement;
    const isField =
      active instanceof HTMLInputElement ||
      active instanceof HTMLTextAreaElement ||
      active instanceof HTMLSelectElement;
    if (!isField) inputRef.current?.focus();
  }, []);

  useEffect(() => {
    // Focus on mount: the till opens ready to scan.
    inputRef.current?.focus();
    const onClick = () => refocus();
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [refocus]);

  return { handleKeyDown, inputRef };
}
