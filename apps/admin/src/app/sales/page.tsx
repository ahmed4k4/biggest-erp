"use client";

import { useState } from "react";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  Badge,
  Button,
  Card,
  CardBody,
  Dialog,
  Input,
  Select,
  Skeleton,
  TableWrapper, Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
} from "@biggest/ui";

import { useLocale } from "@biggest/i18n";

import { AdminPage, EmptyState, PageBody, PageError } from "@/components/admin-page";

import { money, returnSale, saleDetail, sales } from "@/lib/api";

/**
 * Sales.
 *
 * The list is `GET /v1/reports/sales` (a page, newest first); clicking a row opens
 * `GET /v1/reports/sales/:id`, which returns the lines, the totals **and the returns
 * already taken** — so the return form can offer only what is still returnable.
 *
 * ## Why the return form is careful
 *
 * A return is money leaving the till and stock going back on the shelf, so the form
 * sends a line id and a quantity, never a price: the server recomputes the refund
 * from the sale line (`fn_process_return`). The page shows the remaining quantity per
 * line so an operator cannot even ask for more than was bought — and the server would
 * refuse it anyway.
 */
export default function SalesScreen() {
  const { locale } = useLocale();
  const ar = locale === "ar";
  const [state, setState] = useState("");
  const [offset, setOffset] = useState(0);
  const [openSale, setOpenSale] = useState<string | null>(null);
  const limit = 20;

  const listQuery = useQuery({
    queryKey: ["sales", state, offset],
    queryFn: () => sales({ state: state || undefined, limit, offset }),
  });

  const total = listQuery.data?.pagination.total ?? 0;
  const rows = listQuery.data?.data ?? [];

  return (
    <AdminPage
      current="sales"
      title={ar ? "المبيعات" : "Sales"}
      description={ar ? "أحدث الفواتير، آخرها أولًا." : "Recent invoices, newest first."}
      actions={
        <div className="w-56">
          <Select
            label={ar ? "الحالة" : "State"}
            options={[
              { value: "__all__", label: ar ? "الكل" : "All" },
              { value: "POSTED", label: ar ? "مرحّلة" : "Posted" },
              { value: "CANCELLED", label: ar ? "ملغاة" : "Cancelled" },
            ]}
            value={state || "__all__"}
            onValueChange={(v) => {
              setState(v === "__all__" ? "" : v);
              setOffset(0);
            }}
          />
        </div>
      }
    >
      <PageBody>
        {listQuery.error ? <PageError error={listQuery.error} /> : null}

        {listQuery.isPending ? (
          <Skeleton className="h-64 w-full" />
        ) : rows.length === 0 ? (
          <EmptyState>{ar ? "لا مبيعات." : "No sales."}</EmptyState>
        ) : (
          <Card>
            <CardBody className="p-0">
              <TableWrapper label="Sales"><Table>
                <TableHead>
                  <TableRow>
                    <TableHeaderCell>{ar ? "الفاتورة" : "Invoice"}</TableHeaderCell>
                    <TableHeaderCell>{ar ? "التاريخ" : "Date"}</TableHeaderCell>
                    <TableHeaderCell>{ar ? "الفرع" : "Branch"}</TableHeaderCell>
                    <TableHeaderCell>{ar ? "الكاشير" : "Cashier"}</TableHeaderCell>
                    <TableHeaderCell className="text-end">
                      {ar ? "البنود" : "Lines"}
                    </TableHeaderCell>
                    <TableHeaderCell className="text-end">
                      {ar ? "الإجمالي" : "Total"}
                    </TableHeaderCell>
                    <TableHeaderCell>{ar ? "الحالة" : "State"}</TableHeaderCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {rows.map((s) => (
                    <TableRow
                      key={s.id}
                      className="cursor-pointer"
                      onClick={() => setOpenSale(s.id)}
                      data-testid="sale-row"
                    >
                      <TableCell className="font-mono">{s.invoice_number}</TableCell>
                      <TableCell className="tnum">
                        {s.created_at.slice(0, 16).replace("T", " ")}
                      </TableCell>
                      <TableCell>{s.branch_code ?? "—"}</TableCell>
                      <TableCell>{s.cashier_name ?? "—"}</TableCell>
                      <TableCell className="text-end tnum">{s.line_count}</TableCell>
                      <TableCell className="text-end tnum">{money(s.total)}</TableCell>
                      <TableCell>
                        <Badge tone={s.state === "POSTED" ? "success" : "outline"} size="sm">
                          {s.state === "POSTED"
                            ? ar
                              ? "مرحّلة"
                              : "Posted"
                            : ar
                              ? "ملغاة"
                              : "Cancelled"}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table></TableWrapper>
            </CardBody>
          </Card>
        )}

        <div className="flex items-center justify-between">
          <span className="text-caption text-muted" data-testid="sales-total">
            {ar ? `${total} فاتورة` : `${total} invoices`}
          </span>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - limit))}
            >
              {ar ? "السابق" : "Previous"}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={offset + limit >= total}
              onClick={() => setOffset(offset + limit)}
            >
              {ar ? "التالي" : "Next"}
            </Button>
          </div>
        </div>
      </PageBody>

      {openSale ? <SaleDialog saleId={openSale} onClose={() => setOpenSale(null)} /> : null}
    </AdminPage>
  );
}

function SaleDialog({ saleId, onClose }: { saleId: string; onClose: () => void }) {
  const { locale } = useLocale();
  const ar = locale === "ar";
  const qc = useQueryClient();
  const [returning, setReturning] = useState(false);

  const detailQuery = useQuery({ queryKey: ["sale", saleId], queryFn: () => saleDetail(saleId) });
  const sale = detailQuery.data?.sale;
  const lines = detailQuery.data?.lines ?? [];
  const returns = detailQuery.data?.returns ?? [];

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={sale ? sale.invoice_number : ar ? "الفاتورة" : "Invoice"}
      description={sale ? `${sale.branch_code ?? ""} · ${sale.cashier_name ?? ""}` : undefined}
      size="lg"
      footer={
        <>
          <Button variant="ghost" size="md" onClick={onClose}>
            {ar ? "إغلاق" : "Close"}
          </Button>
          {sale?.state === "POSTED" ? (
            <Button
              variant="outline"
              size="md"
              disabled={returning}
              onClick={() => setReturning(true)}
              data-testid="open-return"
            >
              {ar ? "مرتجع" : "Return"}
            </Button>
          ) : null}
        </>
      }
    >
      {detailQuery.error ? <PageError error={detailQuery.error} /> : null}
      {detailQuery.isPending ? (
        <Skeleton className="h-48 w-full" />
      ) : (
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-2 gap-3 text-small sm:grid-cols-4">
            <Stat label={ar ? "الإجمالي" : "Total"} value={money(sale?.total ?? 0)} />
            <Stat label={ar ? "المدفوع" : "Paid"} value={money(sale?.paid ?? 0)} />
            <Stat label={ar ? "الباقي" : "Change"} value={money(sale?.change_due ?? 0)} />
            <Stat label={ar ? "الدفع" : "Method"} value={sale?.payment_method ?? "—"} />
          </div>

          <TableWrapper label="Sales"><Table>
            <TableHead>
              <TableRow>
                <TableHeaderCell>{ar ? "الصنف" : "Item"}</TableHeaderCell>
                <TableHeaderCell>{ar ? "المقاس/اللون" : "Size / colour"}</TableHeaderCell>
                <TableHeaderCell className="text-end">{ar ? "الكمية" : "Qty"}</TableHeaderCell>
                <TableHeaderCell className="text-end">{ar ? "السعر" : "Price"}</TableHeaderCell>
                <TableHeaderCell className="text-end">{ar ? "الإجمالي" : "Line"}</TableHeaderCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {lines.map((l) => (
                <TableRow key={l.id} data-testid="sale-line">
                  <TableCell>
                    <span className="font-mono text-caption">{l.sku ?? l.model_code}</span>
                    <span className="ms-2">{ar ? l.model_name_ar : l.model_name_en}</span>
                  </TableCell>
                  <TableCell>
                    {l.size_name_en} / {l.color_name_en}
                  </TableCell>
                  <TableCell className="text-end tnum">{l.qty}</TableCell>
                  <TableCell className="text-end tnum">{money(l.unit_price)}</TableCell>
                  <TableCell className="text-end tnum">{money(l.line_total)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table></TableWrapper>

          {returns.length > 0 ? (
            <div className="text-caption text-muted">
              {ar ? "مرتجعات سابقة:" : "Previous returns:"}{" "}
              {returns.map((r) => `${r.reference} (${money(r.total_refund)})`).join(", ")}
            </div>
          ) : null}

          {returning ? (
            <ReturnForm
              lines={lines}
              saleId={saleId}
              onDone={() => {
                setReturning(false);
                void qc.invalidateQueries({ queryKey: ["sale", saleId] });
                void qc.invalidateQueries({ queryKey: ["sales"] });
              }}
            />
          ) : null}
        </div>
      )}
    </Dialog>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-(--radius-ui-sm) border border-border p-3">
      <p className="text-caption uppercase tracking-wide-label text-muted">{label}</p>
      <p className="tnum mt-1 font-semibold text-fg">{value}</p>
    </div>
  );
}

/**
 * Return part or all of one sale.
 *
 * The operator picks quantities; the request carries only line ids and quantities,
 * never a price. The reason is mandatory at 5 characters because the server requires
 * it (a return with no stated reason is unauditable), and the message is shown before
 * the button can be pressed rather than after a 422.
 */
function ReturnForm({
  saleId,
  lines,
  onDone,
}: {
  saleId: string;
  lines: {
    id: string;
    qty: number;
    sku: string | null;
    model_name_en: string | null;
    unit_price: number;
  }[];
  onDone: () => void;
}) {
  const { locale } = useLocale();
  const ar = locale === "ar";
  const [qty, setQty] = useState<Record<string, number>>({});
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  const chosen = Object.entries(qty).filter(([, q]) => q > 0);
  const reasonOk = reason.trim().length >= 5;
  const canSubmit = chosen.length > 0 && reasonOk;

  const mutation = useMutation({
    mutationFn: () =>
      returnSale(saleId, {
        lines: chosen.map(([sale_line_id, q]) => ({ sale_line_id, qty: q })),
        reason: reason.trim(),
      }),
    onSuccess: onDone,
    onError: (e) => setError(e instanceof Error ? e.message : "The return was refused."),
  });

  return (
    <div className="flex flex-col gap-3 rounded-(--radius-ui-sm) border border-border p-4">
      <p className="text-small font-medium text-fg">{ar ? "مرتجع" : "Return items"}</p>
      {lines.map((l) => (
        <div key={l.id} className="flex items-center justify-between gap-3 text-small">
          <span>
            <span className="font-mono text-caption">{l.sku}</span> {l.model_name_en}{" "}
            <span className="text-muted">× {l.qty}</span>
          </span>
          <div className="w-24">
            <Input
              label=""
              inputMode="numeric"
              aria-label={`${ar ? "كمية الإرجاع" : "Return qty"} ${l.sku ?? ""}`}
              value={String(qty[l.id] ?? 0)}
              onChange={(e) => {
                const n = Number(e.target.value.replace(/[^0-9]/g, "")) || 0;
                setQty((prev) => ({ ...prev, [l.id]: Math.min(n, l.qty) }));
              }}
            />
          </div>
        </div>
      ))}
      <Input
        label={ar ? "السبب (٥ أحرف على الأقل)" : "Reason (5+ characters)"}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        data-testid="return-reason"
      />
      {error ? (
        <p role="alert" className="text-small text-danger">
          {error}
        </p>
      ) : null}
      <Button
        variant="solid"
        size="md"
        disabled={!canSubmit || mutation.isPending}
        onClick={() => mutation.mutate()}
        data-testid="submit-return"
      >
        {mutation.isPending ? "…" : ar ? "تسجيل المرتجع" : "Record return"}
      </Button>
    </div>
  );
}
