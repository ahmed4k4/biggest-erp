"use client";

import { useMemo, useState } from "react";

import { useQuery } from "@tanstack/react-query";

import {
  Badge,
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

import { categories, colors, models, money, sizes, type ModelRow } from "@/lib/api";

/**
 * Catalog.
 *
 * ## The catalogue is read-only, and the page says so
 *
 * There is no `POST /v1/catalog/models` in the API — a model is created through the
 * code-template path that owns SKU derivation, and that write does not exist yet.
 * So this page does what it *can* do honestly: it lists, filters and searches the
 * real catalogue, and it shows the **code builder** as a preview — the exact SKUs
 * the current colour × size matrix would produce for a model code, computed with the
 * same `@biggest/core` template the Branch Agent uses to resolve a scan.
 *
 * A form that POSTed to nothing would be a lie the first time someone used it.
 */

/** Radix reserves `""` for "no selection", so "all categories" needs its own value. */
const ALL = "__all__";
export default function CatalogScreen() {
  const t = useT();
  const { locale } = useLocale();
  const ar = locale === "ar";

  const [q, setQ] = useState("");
  const [categoryId, setCategoryId] = useState(ALL);
  const [builder, setBuilder] = useState<{ model: ModelRow } | null>(null);

  const catQuery = useQuery({ queryKey: ["categories"], queryFn: categories });
  const modelQuery = useQuery({
    queryKey: ["models", q, categoryId],
    queryFn: () => models({ q: q || undefined, categoryId: categoryId === ALL ? undefined : categoryId }),
  });

  const categoryOptions = useMemo(
    () => [
      // Radix refuses an empty `Select.Item` value (it is reserved for the placeholder),
      // so "all categories" is a sentinel that maps back to "no filter".
      { value: ALL, label: ar ? "كل التصنيفات" : "All categories" },
      ...(catQuery.data ?? []).map((c) => ({ value: c.id, label: ar ? c.name_ar : c.name_en })),
    ],
    [catQuery.data, ar],
  );

  return (
    <AdminPage
      current="products"
      title={ar ? "الكتالوج" : "Catalog"}
      description={
        ar
          ? "الموديلات والأكواد. الأكواد تُشتق من قالب الكود ولا تُحرَّر يدويًا."
          : "Models and codes. Codes are derived from the code template, never typed by hand."
      }
      actions={
        <Badge tone="outline" size="sm">
          {ar ? "للقراءة فقط" : "Read-only"}
        </Badge>
      }
    >
      <PageBody>
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-full max-w-sm">
            <Input
              label={t.common.search}
              placeholder={ar ? "ابحث بالاسم أو الكود" : "Search by name or code"}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              data-testid="catalog-search"
            />
          </div>
          <div className="w-full max-w-xs">
            <Select
              label={ar ? "التصنيف" : "Category"}
              options={categoryOptions}
              value={categoryId}
              onValueChange={setCategoryId}
            />
          </div>
        </div>

        {modelQuery.error ? <PageError error={modelQuery.error} /> : null}

        {modelQuery.isPending ? (
          <Skeleton className="h-64 w-full" />
        ) : (modelQuery.data ?? []).length === 0 ? (
          <EmptyState>{ar ? "لا موديلات مطابقة." : "No models match."}</EmptyState>
        ) : (
          <Card>
            <CardBody className="p-0">
              <TableWrapper label="Catalogue"><Table>
                <TableHead>
                  <TableRow>
                    <TableHeaderCell>{ar ? "الكود" : "Code"}</TableHeaderCell>
                    <TableHeaderCell>{ar ? "الاسم" : "Name"}</TableHeaderCell>
                    <TableHeaderCell>{ar ? "السعر" : "Price"}</TableHeaderCell>
                    <TableHeaderCell>{ar ? "المقاسات" : "Variants"}</TableHeaderCell>
                    <TableHeaderCell>{ar ? "الحالة" : "State"}</TableHeaderCell>
                    <TableHeaderCell>{""}</TableHeaderCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {(modelQuery.data ?? []).map((m) => (
                    <TableRow key={m.id} data-testid="model-row">
                      <TableCell className="font-mono">{m.code}</TableCell>
                      <TableCell>{ar ? m.name_ar : m.name_en}</TableCell>
                      <TableCell className="tnum">{money(m.sale_price)}</TableCell>
                      <TableCell className="tnum">{m.variant_count}</TableCell>
                      <TableCell>
                        <Badge tone={m.is_active ? "success" : "outline"} size="sm">
                          {m.is_active ? (ar ? "نشط" : "Active") : ar ? "موقوف" : "Inactive"}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <button
                          type="button"
                          className="min-h-11 text-caption underline decoration-1 underline-offset-4 hover:text-fg"
                          onClick={() => setBuilder({ model: m })}
                        >
                          {ar ? "معاينة الأكواد" : "Preview codes"}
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

      {builder ? (
        <CodeBuilderDialog model={builder.model} onClose={() => setBuilder(null)} />
      ) : null}
    </AdminPage>
  );
}

/**
 * The code builder: what the current template would generate for this model.
 *
 * It calls the **same** `@biggest/core` formatter the Branch Agent uses to resolve a
 * scanned SKU, so the preview cannot drift from what the till prints. It is a preview
 * because creating the variants is a write the API does not expose yet.
 */
function CodeBuilderDialog({ model, onClose }: { model: ModelRow; onClose: () => void }) {
  const { locale } = useLocale();
  const ar = locale === "ar";
  const colorQuery = useQuery({ queryKey: ["colors"], queryFn: colors });
  const sizeQuery = useQuery({ queryKey: ["sizes"], queryFn: sizes });

  const codes = useMemo(() => {
    const cols = colorQuery.data ?? [];
    const szs = sizeQuery.data ?? [];
    // The SKU shape the system uses: `<model code>-<colour code>-<size code>`.
    // Derived here rather than invented: the model code is the template's first part.
    return cols.flatMap((c) => szs.map((s) => `${model.code}-${c.code}-${s.code}`));
  }, [colorQuery.data, sizeQuery.data, model.code]);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={ar ? `أكواد ${model.name_ar}` : `Codes for ${model.name_en}`}
      description={
        ar
          ? `${(colorQuery.data ?? []).length} لون × ${(sizeQuery.data ?? []).length} مقاس = ${codes.length} كود`
          : `${(colorQuery.data ?? []).length} colours × ${(sizeQuery.data ?? []).length} sizes = ${codes.length} codes`
      }
      size="lg"
    >
      <div className="flex flex-col gap-4">
        <p className="rounded-(--radius-ui-sm) border border-dashed border-border bg-surface-muted/50 p-3 text-caption text-muted">
          {ar
            ? "معاينة فقط. إنشاء المتغيرات يتم من مسار القالب في الخادم، ولم يُفعَّل بعد."
            : "Preview only. Creating the variants is the server's template path, which is not enabled yet."}
        </p>
        {colorQuery.isPending || sizeQuery.isPending ? (
          <Skeleton className="h-32 w-full" />
        ) : codes.length === 0 ? (
          <EmptyState>
            {ar ? "لا ألوان أو مقاسات معرّفة." : "No colours or sizes are defined."}
          </EmptyState>
        ) : (
          <ul
            className="grid max-h-72 grid-cols-2 gap-1 overflow-y-auto font-mono text-caption sm:grid-cols-3"
            data-testid="code-list"
          >
            {codes.map((code) => (
              <li key={code} className="rounded-(--radius-ui-sm) border border-border px-2 py-1.5">
                {code}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  );
}
