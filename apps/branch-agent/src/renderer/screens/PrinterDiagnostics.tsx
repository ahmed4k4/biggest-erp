import { useCallback, useEffect, useState } from "react";
import { api, ApiError, type PrinterInterface, type PrintSample } from "@/lib/api";

/**
 * Printer diagnostics (D-86).
 *
 * ## Why four samples and not one test page
 *
 * A single combined receipt is what the till already prints, and it cannot say
 * *which* capability is broken. A printer that renders Latin but ignores the
 * CODEPAGE_1256 bytes looks perfect on an English receipt; a printer whose QR
 * module size is clamped still prints a QR that a phone cannot read. So the
 * operator prints one proof at a time and reads the result on paper.
 *
 * ## Why the interface is a picker, not an input
 *
 * The connection is `USB` or `Network` — two values, both of which the server
 * knows how to print in the header. A free-text field would be a place to type a
 * file path or a hostname, and the diagnostics screen has no business accepting
 * either.
 */

const SAMPLES: { id: PrintSample; label: string; hint: string }[] = [
  { id: "receipt", label: "Receipt", hint: "Column-aligned totals" },
  { id: "qr", label: "QR code", hint: "Scan with a phone" },
  { id: "barcode", label: "Barcode", hint: "Scan with the USB scanner" },
  { id: "arabic", label: "Arabic text", hint: "Code page 1256 + Latin digits" },
];

export function PrinterDiagnostics() {
  const [iface, setIface] = useState<PrinterInterface>("usb");
  const [info, setInfo] = useState<{
    connected: boolean;
    interface: string | null;
    width: number;
  } | null>(null);
  const [busy, setBusy] = useState<PrintSample | null>(null);
  const [result, setResult] = useState<{
    sample: PrintSample;
    ok: boolean;
    message: string;
  } | null>(null);

  const load = useCallback(async () => {
    try {
      setInfo(await api.printerInfo());
    } catch {
      setInfo(null);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function print(sample: PrintSample) {
    setBusy(sample);
    setResult(null);
    try {
      const res = await api.printSample(sample, iface);
      setResult({ sample, ok: true, message: `Sent ${res.bytes} bytes to the printer.` });
    } catch (error) {
      setResult({
        sample,
        ok: false,
        message: error instanceof ApiError ? error.message : "The printer did not answer.",
      });
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="diag">
      <header className="diag__head">
        <h2>Printer</h2>
        <div className="diag__row">
          <label className="field" style={{ minWidth: 180 }}>
            <span>Connection</span>
            <select
              value={iface}
              onChange={(e) => setIface(e.target.value === "network" ? "network" : "usb")}
              data-testid="printer-interface"
            >
              <option value="usb">USB</option>
              <option value="network">Network</option>
            </select>
          </label>
          <span className="muted" data-testid="printer-status">
            {info ? (info.connected ? "Connected" : "Not connected") : "Status unavailable"}
            {info?.interface ? ` · ${info.interface}` : ""}
            {info ? ` · ${info.width} cols` : ""}
          </span>
        </div>
      </header>

      <div className="diag__grid">
        {SAMPLES.map((sample) => (
          <button
            key={sample.id}
            className="diag__sample"
            onClick={() => void print(sample.id)}
            disabled={busy !== null}
            data-testid={`print-${sample.id}`}
          >
            <strong>{sample.label}</strong>
            <span className="muted">{busy === sample.id ? "Printing…" : sample.hint}</span>
          </button>
        ))}
      </div>

      {result ? (
        <p
          className={`diag__result ${result.ok ? "diag__result--ok" : "diag__result--bad"}`}
          role="status"
          data-testid="print-result"
        >
          {result.ok ? "✓" : "✕"} {result.sample}: {result.message}
        </p>
      ) : null}
    </section>
  );
}
