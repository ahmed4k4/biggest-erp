"use client";

import { useEffect, useMemo, useState } from "react";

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

import { useLocale, useT } from "@biggest/i18n";

import { AdminPage, EmptyState, PageBody, PageError } from "@/components/admin-page";

import { createTransfer, branches, inventory, warehouses } from "@/lib/api";

/**
 * Inventory.
 *
 * ## The stock figure is the ledger's
 *
 * `GET /v1/reports/inventory` returns `sum(qty)` per variant for one warehouse, from
 * `fn_report_inventory` (0036). A variant with no movement is a row at 0, not a
 * missing row: "this branch has none" and "this branch does not carry it" are
 * different answers and the screen must be able to give the first.
 *
 * ## What can be written
 *
 * Transfers exist (`POST /v1/transfers`, DRAFT) and are offered here. Receiving stock
 * through a *receipt document* does not have an endpoint yet, so the button is
 * disabled with the reason attached rather than opening a form that would fail.
 */

export default function InventoryScreen() {
  const t = useT();
  const { locale } = useLocale();
  const ar = locale === "ar";
  const qc = useQueryClient();

  const [branchId, setBranchId] = useState("");
  const [warehouseId, setWarehouseId] = useState("");
  const [q, setQ] = useState("");
  const [transfer, setTransfer] = useState<{ variantId: string; sku: string } | null>(null);

  const branchQuery = useQuery({ queryKey: ["branches"], queryFn: branches });
  const branchOptions = useMemo(
    () =>
      (branchQuery.data ?? []).map((b) => ({
        value: b.id,
        label: `${b.code} — ${ar ? b.name_ar : b.name_en}`,
      })),
    [branchQuery.data, ar],
  );

  // Default to a branch that can actually show stock.
  //
  // Branch order is by code, and a branch with no warehouse (a test fixture, or a
  // branch that has not been set up) would open the screen on an empty state — which
  // reads as a bug. So the first branch WITH a warehouse is chosen; the operator can
  // still pick any branch from the list.
  useEffect(() => {
    if (branchId || branchOptions.length === 0) return;
    let cancelled = false;
    void (async () => {
      for (const option of branchOptions) {
        const list = await warehouses(option.value).catch(() => []);
        if (cancelled) return;
        if (list.length > 0) {
          setBranchId(option.value);
          setWarehouseId(list[0]!.id);
          return;
        }
      }
      if (!cancelled) setBranchId(branchOptions[0]!.value);
    })();
    return () => {
      cancelled = true;
    };
  }, [branchId, branchOptions]);

  const warehouseQuery = useQuery({
    queryKey: ["warehouses", branchId],
    queryFn: () => warehouses(branchId),
    enabled: Boolean(branchId),
  });

  // A warehouse change is a different stock view; do not keep the old id.
  useEffect(() => {
    const list = warehouseQuery.data ?? [];
    if (!list.some((w) => w.id === warehouseId)) setWarehouseId(list[0]?.id ?? "");
  }, [warehouseQuery.data, warehouseId]);

  const stockQuery = useQuery({
    queryKey: ["inventory", warehouseId, q],
    queryFn: () => inventory(warehouseId, q || undefined),
    enabled: Boolean(warehouseId),
  });

  return (
    <AdminPage
      current="inventory"
      title={t.admin.inventory}
      description={
        ar
          ? "الرصيد لكل مقاس ولون في المخزن المختار."
          : "Stock per size and colour in the selected warehouse."
      }
    >
      <PageBody>
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-full max-w-xs">
            <Select
              label={ar ? "الفرع" : "Branch"}
              options={branchOptions.length ? branchOptions : [{ value: "__none__", label: "—" }]}
              value={branchId}
              onValueChange={setBranchId}
              data-testid="branch-select"
            />
          </div>
          <div className="w-full max-w-xs">
            <Select
              label={ar ? "المخزن" : "Warehouse"}
              options={(warehouseQuery.data ?? []).map((w) => ({
                value: w.id,
                label: `${w.code} (${w.kind})`,
              }))}
              value={warehouseId}
              onValueChange={setWarehouseId}
              data-testid="warehouse-select"
            />
          </div>
          <div className="w-full max-w-sm">
            <Input
              label={t.common.search}
              placeholder={ar ? "ابحث بالكود أو الاسم" : "Search code or name"}
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          <Button
            variant="outline"
            size="md"
            disabled
            title={ar ? "لا يوجد مسار لإدخال البضاعة بعد" : "No stock-receipt endpoint yet"}
          >
            {ar ? "إدخال بضاعة" : "Receive stock"}
          </Button>
        </div>

        {stockQuery.error ? <PageError error={stockQuery.error} /> : null}

        {!warehouseId ? (
          <EmptyState>{ar ? "اختر فرعًا أولًا." : "Select a branch first."}</EmptyState>
        ) : stockQuery.isPending ? (
          <Skeleton className="h-64 w-full" />
        ) : (stockQuery.data ?? []).length === 0 ? (
          <EmptyState>{ar ? "لا نتائج." : "Nothing matches."}</EmptyState>
        ) : (
          <Card>
            <CardBody className="p-0">
              <TableWrapper label="Inventory"><Table>
                <TableHead>
                  <TableRow>
                    <TableHeaderCell>{ar ? "الكود" : "SKU"}</TableHeaderCell>
                    <TableHeaderCell>{ar ? "الموديل" : "Model"}</TableHeaderCell>
                    <TableHeaderCell>{ar ? "المقاس" : "Size"}</TableHeaderCell>
                    <TableHeaderCell>{ar ? "اللون" : "Colour"}</TableHeaderCell>
                    <TableHeaderCell className="text-end">
                      {ar ? "الرصيد" : "On hand"}
                    </TableHeaderCell>
                    <TableHeaderCell>{""}</TableHeaderCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {(stockQuery.data ?? []).map((row) => (
                    <TableRow key={row.variant_id} data-testid="stock-row">
                      <TableCell className="font-mono">{row.sku}</TableCell>
                      <TableCell>{ar ? row.name_ar : row.name_en}</TableCell>
                      <TableCell>{row.size_name}</TableCell>
                      <TableCell>
                        <span className="inline-flex items-center gap-2">
                          <span
                            aria-hidden
                            className="inline-block size-3 rounded-full border border-border"
                            style={{ backgroundColor: row.color_hex }}
                          />
                          {row.color_name}
                        </span>
                      </TableCell>
                      <TableCell className="text-end tnum" data-testid="stock-qty">
                        <span className={row.low ? "font-semibold" : ""}>{row.on_hand}</span>
                        {row.low ? (
                          <Badge tone="outline" size="sm" className="ms-2">
                            {ar ? "منخفض" : "Low"}
                          </Badge>
                        ) : null}
                      </TableCell>
                      <TableCell>
                        <button
                          type="button"
                          className="min-h-11 text-caption underline decoration-1 underline-offset-4 hover:text-fg"
                          onClick={() => setTransfer({ variantId: row.variant_id, sku: row.sku })}
                        >
                          {ar ? "تحويل" : "Transfer"}
                        </button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table></TableWrapper>
            </CardBody>
          </Card>
        )}
      </PageBody>

      {transfer ? (
        <TransferDialog
          variant={transfer}
          fromBranchId={branchId}
          branches={branchQuery.data ?? []}
          onClose={() => setTransfer(null)}
          onDone={() => {
            setTransfer(null);
            // A DRAFT transfer has not moved stock yet, but the list is cheap to refresh.
            void qc.invalidateQueries({ queryKey: ["inventory"] });
          }}
        />
      ) : null}
    </AdminPage>
  );
}

/**
 * A transfer is a document, not a stock edit.
 *
 * `POST /v1/transfers` creates a DRAFT: the stock leaves the source only when the
 * document is approved and shipped (the Phase-3 state machine). The form says
 * "draft" so a manager is not surprised that nothing moved yet.
 */
function TransferDialog({
  variant,
  fromBranchId,
  branches: branchList,
  onClose,
  onDone,
}: {
  variant: { variantId: string; sku: string };
  fromBranchId: string;
  branches: { id: string; code: string; name_en: string; name_ar: string }[];
  onClose: () => void;
  onDone: () => void;
}) {
  const { locale } = useLocale();
  const ar = locale === "ar";
  const [toBranchId, setToBranchId] = useState("");
  const [qty, setQty] = useState("1");
  const [error, setError] = useState<string | null>(null);

  const fromWarehouseQuery = useQuery({
    queryKey: ["warehouses", fromBranchId],
    queryFn: () => warehouses(fromBranchId),
    enabled: Boolean(fromBranchId),
  });
  const toWarehouseQuery = useQuery({
    queryKey: ["warehouses", toBranchId],
    queryFn: () => warehouses(toBranchId),
    enabled: Boolean(toBranchId),
  });

  const mutation = useMutation({
    mutationFn: () =>
      createTransfer({
        sourceWarehouseId: fromWarehouseQuery.data?.[0]?.id ?? "",
        destinationWarehouseId: toWarehouseQuery.data?.[0]?.id ?? "",
        lines: [{ variant_id: variant.variantId, qty: Number(qty) }],
      }),
    onSuccess: onDone,
    onError: (e) => setError(e instanceof Error ? e.message : "The transfer could not be created."),
  });

  const canSubmit =
    Boolean(toBranchId) &&
    Number(qty) > 0 &&
    Boolean(fromWarehouseQuery.data?.[0]) &&
    Boolean(toWarehouseQuery.data?.[0]);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={ar ? "تحويل مخزون" : "Transfer stock"}
      description={`${variant.sku} · ${ar ? "مسودة" : "creates a DRAFT"}`}
      footer={
        <>
          <Button variant="ghost" size="md" onClick={onClose}>
            {ar ? "إلغاء" : "Cancel"}
          </Button>
          <Button
            variant="solid"
            size="md"
            disabled={!canSubmit || mutation.isPending}
            onClick={() => mutation.mutate()}
            data-testid="transfer-submit"
          >
            {mutation.isPending ? "…" : ar ? "إنشاء المسودة" : "Create draft"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Select
          label={ar ? "إلى فرع" : "To branch"}
          options={[
            { value: "__none__", label: "—" },
            ...branchList
              .filter((b) => b.id !== fromBranchId)
              .map((b) => ({ value: b.id, label: `${b.code} — ${ar ? b.name_ar : b.name_en}` })),
          ]}
          value={toBranchId}
          onValueChange={setToBranchId}
        />
        <Input
          label={ar ? "الكمية" : "Quantity"}
          inputMode="numeric"
          value={qty}
          onChange={(e) => setQty(e.target.value.replace(/[^0-9]/g, ""))}
        />
        {error ? (
          <p role="alert" className="text-small text-danger">
            {error}
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}
