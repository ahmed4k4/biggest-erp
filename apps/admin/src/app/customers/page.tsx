"use client";

import { useState } from "react";

import { useQuery } from "@tanstack/react-query";

import {
  Card,
  CardBody,
  Input,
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

import { customers } from "@/lib/api";

/**
 * Customers.
 *
 * The phone is **masked by the API** for roles that may not see it in full (D-54):
 * a cashier gets `****1234`. This page does not un-mask anything — it renders what
 * the API decided, so the privacy rule lives in one place and cannot be undone by a
 * client that forgets it.
 */
export default function CustomersScreen() {
  const t = useT();
  const { locale } = useLocale();
  const ar = locale === "ar";
  const [q, setQ] = useState("");

  const query = useQuery({ queryKey: ["customers", q], queryFn: () => customers(q || undefined) });

  return (
    <AdminPage
      current="staff"
      title={ar ? "العملاء" : "Customers"}
      description={
        ar
          ? "البحث بالهاتف أو الاسم. الهاتف يُقنَّع حسب دورك."
          : "Search by phone or name. The phone is masked according to your role."
      }
    >
      <PageBody>
        <div className="w-full max-w-sm">
          <Input
            label={t.common.search}
            placeholder={ar ? "الهاتف أو الاسم" : "Phone or name"}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            data-testid="customer-search"
          />
        </div>

        {query.error ? <PageError error={query.error} /> : null}

        {query.isPending ? (
          <Skeleton className="h-56 w-full" />
        ) : (query.data ?? []).length === 0 ? (
          <EmptyState>{ar ? "لا عملاء مطابقون." : "No customers match."}</EmptyState>
        ) : (
          <Card>
            <CardBody className="p-0">
              <TableWrapper label="Customers"><Table>
                <TableHead>
                  <TableRow>
                    <TableHeaderCell>{ar ? "الاسم" : "Name"}</TableHeaderCell>
                    <TableHeaderCell>{ar ? "الهاتف" : "Phone"}</TableHeaderCell>
                    <TableHeaderCell>{ar ? "أُضيف" : "Added"}</TableHeaderCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {(query.data ?? []).map((c) => (
                    <TableRow key={c.id} data-testid="customer-row">
                      <TableCell>
                        {ar ? c.full_name_ar : c.full_name_en || c.full_name_ar}
                      </TableCell>
                      <TableCell className="font-mono" dir="ltr">
                        {c.phone}
                      </TableCell>
                      <TableCell className="tnum">{c.created_at.slice(0, 10)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table></TableWrapper>
            </CardBody>
          </Card>
        )}
      </PageBody>
    </AdminPage>
  );
}
