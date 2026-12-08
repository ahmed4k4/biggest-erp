import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { PrinterDiagnostics } from "./PrinterDiagnostics";
import { ScannerDiagnostics } from "./ScannerDiagnostics";

/**
 * Hardware & settings, the screen a technician opens on a till they are installing
 * (D-86).
 *
 * ## Why it sits behind a sign-in and a mode switch
 *
 * It is not a checkout screen. A cashier must not reach it by mis-tapping, so it
 * opens from the till header, and it is read-only except for the ETA toggle —
 * which is off by default and says plainly that nothing is sent yet.
 *
 * ## The ETA section is deliberately blunt
 *
 * "Stub — nothing is sent to the tax authority in this version." A shop that
 * believes its invoices are filed when they are not is the worst outcome this
 * screen can cause, so the caveat is the headline, not a footnote.
 */
export function SettingsScreen({ onBack }: { onBack: () => void }) {
  const [eta, setEta] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setEta((await api.etaSetting()).enabled);
    } catch {
      setError("Could not read the ETA setting.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function toggle(next: boolean) {
    setSaving(true);
    setError(null);
    try {
      const res = await api.setEta(next);
      setEta(res.enabled);
    } catch {
      setError("The setting could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="till">
      <header className="till__header">
        <strong>BIGGEST</strong>
        <span className="muted" style={{ fontSize: 13 }}>
          Hardware diagnostics &amp; settings
        </span>
        <button
          className="btn btn--ghost"
          style={{ marginLeft: "auto", padding: "6px 12px" }}
          onClick={onBack}
          data-testid="settings-back"
        >
          Back to the till
        </button>
      </header>

      <div className="diag__page">
        <PrinterDiagnostics />
        <ScannerDiagnostics />

        <section className="diag">
          <header className="diag__head">
            <h2>Egyptian Tax Authority</h2>
            <span className="muted">
              Stub — nothing is sent to the tax authority in this version.
            </span>
          </header>
          <label className="diag__toggle">
            <input
              type="checkbox"
              checked={eta === true}
              disabled={eta === null || saving}
              onChange={(e) => void toggle(e.target.checked)}
              data-testid="eta-toggle"
            />
            <span>
              Attach an ETA document to each sale
              <br />
              <span className="muted">
                The payload is written locally and logged; no network call is made.
              </span>
            </span>
          </label>
          {error ? (
            <div className="alert" role="alert">
              {error}
            </div>
          ) : null}
        </section>
      </div>
    </div>
  );
}
