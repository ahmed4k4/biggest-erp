import { useCallback, useEffect, useMemo, useState } from "react";
import {
  api,
  ApiError,
  money,
  type CatalogItem,
  type LoggedInUser,
  type SaleResult,
  type StatusPayload,
} from "@/lib/api";
import { useCart } from "@/store/cart";
import { useScanner } from "@/lib/useScanner";
import { StatusPill } from "../components/StatusPill";

/**
 * The till.
 *
 * Layout is a deliberate left-to-right flow: scan/search → pick → cart → pay. The
 * cart rail is fixed width and the page never scrolls, so the total and the pay
 * button are always in the same place — a cashier looking at a customer must not
 * have to hunt for them.
 *
 * ## What "sale" means here
 *
 * `POST /api/sales` writes a local transaction (header, lines, ledger, outbox) and
 * returns the invoice number. It does **not** wait for the server: the sale is
 * complete the moment the local commit returns, and the sync loop takes it from
 * there. That is the whole product decision of Phase 8 (D-78).
 */
export function PosScreen({
  user,
  status,
  onStatusChange,
  onOpenSettings,
  onSignOut,
}: {
  user: LoggedInUser;
  status: StatusPayload | null;
  onStatusChange: () => void;
  onOpenSettings: () => void;
  onSignOut: () => void;
}) {
  const cart = useCart();
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [paying, setPaying] = useState(false);
  const [receipt, setReceipt] = useState<SaleResult | null>(null);

  const load = useCallback(async (q?: string) => {
    try {
      const { items: rows } = await api.catalog(q);
      setItems(rows);
      setError(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not read the local catalogue.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Typing in the search box filters after a short pause. A scanner presses Enter
  // and goes through `onScan` instead, which is an exact code lookup — the two
  // paths are separate on purpose, so a partial name never matches a sale.
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      void load();
      return;
    }
    const timer = setTimeout(() => void load(trimmed), 200);
    return () => clearTimeout(timer);
  }, [query, load]);

  const onScan = useCallback(
    async (code: string) => {
      try {
        const { item } = await api.scan(code);
        const result = cart.add(item);
        if (!result.ok) setNotice(result.reason ?? null);
        else setNotice(null);
        // A scanned code is done: clear the box so the next scan starts empty.
        setQuery("");
      } catch {
        setNotice(`No product for "${code}" in this branch.`);
      }
    },
    [cart],
  );

  const scanner = useScanner({ onScan });

  const subtotal = cart.subtotal();
  const lineCount = cart.count();

  async function pay(method: "CASH" | "CARD") {
    setPaying(true);
    setError(null);
    try {
      const { sale } = await api.createSale({
        cashierId: user.id,
        customerId: null,
        paymentMethod: method,
        lines: cart.lines.map((l) => ({
          variantId: l.variantId,
          qty: l.qty,
          unitPrice: l.unitPrice,
        })),
      });
      setReceipt(sale);
      cart.clear();
      // Printing is best-effort: a printer that is off must never void a paid sale.
      void api.printReceipt(sale.saleId).catch(() => {});
      void onStatusChange();
    } catch (e) {
      if (e instanceof ApiError) {
        setError(e.code === "INSUFFICIENT_STOCK" ? `${e.message} Refreshing stock…` : e.message);
        if (e.code === "INSUFFICIENT_STOCK" || e.code === "UNKNOWN_VARIANT") void load();
      } else {
        setError("The sale could not be recorded.");
      }
    } finally {
      setPaying(false);
    }
  }

  const grouped = useMemo(() => items, [items]);

  if (receipt) {
    return (
      <SaleComplete
        receipt={receipt}
        onNext={() => {
          setReceipt(null);
          void load();
        }}
      />
    );
  }

  return (
    <div className="till">
      <header className="till__header">
        <strong>BIGGEST</strong>
        <span className="muted" style={{ fontSize: 13 }}>
          {status?.identity?.branchCode ?? "—"} · {status?.identity?.deviceLabel ?? "—"}
        </span>
        <StatusPill status={status} />
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 12 }}>
          <span className="muted" style={{ fontSize: 13 }}>
            {user.fullNameEn || user.fullNameAr}
          </span>
          <button
            className="btn btn--ghost"
            onClick={onOpenSettings}
            style={{ padding: "6px 12px" }}
            data-testid="open-settings"
            title="Printer, scanner and tax settings"
          >
            Hardware
          </button>
          <button className="btn btn--ghost" onClick={onSignOut} style={{ padding: "6px 12px" }}>
            Sign out
          </button>
        </div>
      </header>

      <div className="till__body">
        <section className="till__catalog" aria-label="Catalogue">
          <input
            ref={scanner.inputRef}
            className="scan-input"
            placeholder="Scan a barcode or search by name / code…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              // Esc from a partial search returns to the full grid.
              if (e.key === "Escape") {
                setQuery("");
                return;
              }
              scanner.handleKeyDown(e);
            }}
            data-testid="scan-input"
            aria-label="Scan or search"
          />

          {error ? (
            <div className="alert" role="alert" data-testid="pos-error">
              {error}
            </div>
          ) : null}
          {notice ? (
            <div className="alert" role="status" data-testid="pos-notice">
              {notice}
            </div>
          ) : null}

          <div className="till__grid" data-testid="product-grid">
            {loading ? (
              <p className="muted">Loading the local catalogue…</p>
            ) : grouped.length === 0 ? (
              <p className="muted">
                {query
                  ? `Nothing matches "${query}".`
                  : "This branch has no catalogue yet. Connect once and run a sync."}
              </p>
            ) : (
              grouped.map((item) => (
                <button
                  key={item.variantId}
                  className="card"
                  disabled={item.stock <= 0}
                  onClick={() => {
                    const result = cart.add(item);
                    if (!result.ok) setNotice(result.reason ?? null);
                    else setNotice(null);
                  }}
                  data-testid="product-card"
                  title={`${item.nameEn} · ${item.sizeName} · ${item.colorName}`}
                >
                  <div className="card__image">
                    {item.imageKey ? (
                      // A URL or a cached file path; `next/image` is not used here
                      // because this is a plain Vite app, not Next.
                      <img src={item.imageKey} alt={item.nameEn} loading="lazy" />
                    ) : (
                      item.sizeName || item.modelCode
                    )}
                  </div>
                  <div className="card__meta">
                    <span className="card__name">{item.nameEn}</span>
                    <span className="card__sub">
                      <span>
                        {item.sizeName} · {item.colorName}
                      </span>
                      <span>{item.stock > 0 ? item.stock : "0"}</span>
                    </span>
                    <span className="card__price">{money(item.salePrice)}</span>
                  </div>
                </button>
              ))
            )}
          </div>
        </section>

        <aside className="till__cart" aria-label="Cart">
          <div className="cart__lines" data-testid="cart-lines">
            {cart.lines.length === 0 ? (
              <p className="muted" style={{ padding: 8 }}>
                Scan something to start a sale.
              </p>
            ) : (
              cart.lines.map((line) => (
                <div className="cart__line" key={line.variantId} data-testid="cart-line">
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 14 }}>{line.nameEn}</div>
                    <div className="muted" style={{ fontSize: 11 }}>
                      {line.sku} · {line.sizeName}/{line.colorName}
                    </div>
                  </div>
                  <div style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                    {money(line.unitPrice * line.qty)}
                  </div>
                  <div className="cart__qty">
                    <button
                      onClick={() => cart.decrement(line.variantId)}
                      aria-label={`Decrease ${line.nameEn}`}
                    >
                      −
                    </button>
                    <span data-testid="line-qty" style={{ minWidth: 20, textAlign: "center" }}>
                      {line.qty}
                    </span>
                    <button
                      onClick={() => cart.increment(line.variantId)}
                      aria-label={`Increase ${line.nameEn}`}
                    >
                      +
                    </button>
                  </div>
                  <button
                    className="btn btn--ghost"
                    style={{ padding: "2px 8px", fontSize: 11 }}
                    onClick={() => cart.remove(line.variantId)}
                  >
                    Remove
                  </button>
                </div>
              ))
            )}
          </div>

          <div className="cart__footer">
            <div className="total-row">
              <span className="muted">Items</span>
              <span>{lineCount}</span>
            </div>
            <div className="total-row total-row--grand">
              <span>Total</span>
              <span data-testid="cart-total">{money(subtotal)}</span>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <button
                className="btn btn--pay"
                disabled={cart.lines.length === 0 || paying}
                onClick={() => void pay("CASH")}
                data-testid="pay-cash"
              >
                {paying ? "…" : "Cash"}
              </button>
              <button
                className="btn btn--pay btn--ghost"
                disabled={cart.lines.length === 0 || paying}
                onClick={() => void pay("CARD")}
                data-testid="pay-card"
              >
                Card
              </button>
            </div>
            <button
              className="btn btn--ghost"
              disabled={cart.lines.length === 0}
              onClick={() => cart.clear()}
              style={{ width: "100%" }}
            >
              Clear sale
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
}

/** The moment after payment: one obvious next action. */
function SaleComplete({ receipt, onNext }: { receipt: SaleResult; onNext: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter") onNext();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onNext]);

  return (
    <div className="login">
      <div className="login__card" style={{ textAlign: "center" }}>
        <p className="muted" style={{ margin: 0 }}>
          Sale recorded
        </p>
        <h1 style={{ margin: "4px 0 0", fontSize: 40 }} data-testid="sale-total">
          {money(receipt.total)}
        </h1>
        <p
          style={{ margin: 0, fontFamily: "ui-monospace, monospace" }}
          data-testid="invoice-number"
        >
          {receipt.invoiceNumber}
        </p>
        {receipt.changeDue > 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            Change due {money(receipt.changeDue)}
          </p>
        ) : null}
        <button className="btn" onClick={onNext} autoFocus data-testid="next-sale">
          Next sale
        </button>
      </div>
    </div>
  );
}
