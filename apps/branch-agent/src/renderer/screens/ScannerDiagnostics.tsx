import { useCallback, useState } from "react";
import { api } from "@/lib/api";
import { verdictFor, type ScanVerdict } from "@/lib/scanVerdict";

/** The marker an `Enter` terminator leaves in the visible log, so it is obvious on screen. */
const ENTER = "↵";

export function ScannerDiagnostics() {
  const [log, setLog] = useState("");
  const [verdict, setVerdict] = useState<ScanVerdict>({ kind: "idle" });
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  const onChange = useCallback((value: string) => {
    // Every keystroke is shown, plus a visible marker for a terminator the scanner
    // typed into the value (some models send CR/LF into the field itself).
    setLog(value.replace(/\r/g, ENTER).replace(/\n/g, ENTER));
    setVerdict(verdictFor(value.replace(/[\r\n]/g, ""), null));
  }, []);

  const submit = useCallback(async (raw: string) => {
    const code = raw.replace(/[\r\n]/g, "").trim();
    if (!code) return;
    setChecking(true);
    setError(null);
    try {
      const res = await api.diagnosticsScan(code);
      setVerdict(
        verdictFor(code, { found: res.found, ...(res.product ? { product: res.product } : {}) }),
      );
    } catch (e) {
      setVerdict({ kind: "idle" });
      setError(e instanceof Error ? e.message : "Lookup failed.");
    } finally {
      setChecking(false);
    }
  }, []);

  const mark =
    verdict.kind === "found"
      ? "✓"
      : verdict.kind === "not-found" || verdict.kind === "enter"
        ? "✕"
        : "…";

  return (
    <section className="diag">
      <header className="diag__head">
        <h2>Scanner</h2>
        <span className="muted">
          Scan a product, then check the result. A missing scanner suffix shows as &ldquo;no
          Enter&rdquo;.
        </span>
      </header>

      <label className="field">
        <span>Scan here</span>
        <input
          data-testid="scanner-input"
          value={log}
          placeholder="Scan a barcode or SKU…"
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void submit(e.currentTarget.value);
            }
          }}
          autoFocus
        />
      </label>

      <div className="diag__keystrokes" data-testid="scanner-log">
        {log || <span className="muted">Nothing scanned yet.</span>}
      </div>

      <p
        className={`diag__result ${verdict.kind === "found" ? "diag__result--ok" : verdict.kind === "idle" ? "" : "diag__result--bad"}`}
        data-testid="scanner-verdict"
        role="status"
      >
        <span style={{ fontSize: 20, marginRight: 6 }}>{mark}</span>
        {verdict.kind === "idle" && "Waiting for a scan."}
        {verdict.kind === "enter" &&
          "Code typed but no Enter — check the scanner's suffix setting."}
        {verdict.kind === "found" && `${verdict.name} — ${verdict.detail}`}
        {verdict.kind === "not-found" && `No product in this branch for "${verdict.code}".`}
        {error ? `${error}` : ""}
        {checking && verdict.kind !== "idle" ? " · checking…" : ""}
      </p>
    </section>
  );
}
