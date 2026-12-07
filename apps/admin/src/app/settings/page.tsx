"use client";

import { useState } from "react";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { Badge, Button, Card, CardBody, CardHeader, CardTitle, Input, Skeleton } from "@biggest/ui";

import { useLocale } from "@biggest/i18n";

import { AdminPage, EmptyState, PageBody, PageError } from "@/components/admin-page";

import { settings, updateSetting, type SettingRow } from "@/lib/api";

/**
 * Settings.
 *
 * ## The levels are the API's, not this page's
 *
 * Each setting carries a `level` (`FREE` / `NEEDS_GRANT` / `OWNER_ONLY`). The API
 * both hides the ones a role may not read and refuses a write that needs a grant the
 * caller does not hold (D-55). This page renders that decision and never re-implements
 * it: an editable-looking field that then 403s would be worse than no field.
 *
 * ## Versions, not edits
 *
 * A change appends a version with an effective date; the history is never rewritten.
 * The card footer says so, because "edited" and "superseded as of now" are different
 * promises to a shop that needs to explain a price from last month.
 */
export default function SettingsScreen() {
  const { locale } = useLocale();
  const ar = locale === "ar";
  const query = useQuery({ queryKey: ["settings"], queryFn: settings });

  const groups = new Map<string, SettingRow[]>();
  for (const row of query.data ?? []) {
    const list = groups.get(row.group_key) ?? [];
    list.push(row);
    groups.set(row.group_key, list);
  }

  return (
    <AdminPage
      current="settings"
      title={ar ? "الإعدادات" : "Settings"}
      description={
        ar
          ? "القيم الحالية لكل مفتاح تراه حسب دورك. كل تغيير يُضاف كنسخة جديدة."
          : "Current value of every key your role may see. Each change is a new version."
      }
    >
      <PageBody>
        {query.error ? <PageError error={query.error} /> : null}

        {query.isPending ? (
          <Skeleton className="h-64 w-full" />
        ) : groups.size === 0 ? (
          <EmptyState>
            {ar ? "لا إعدادات متاحة لدورك." : "No settings are visible to your role."}
          </EmptyState>
        ) : (
          [...groups.entries()].map(([group, rows]) => (
            <Card key={group}>
              <CardHeader>
                <CardTitle>{group}</CardTitle>
                <span className="text-caption text-muted">{rows.length}</span>
              </CardHeader>
              <CardBody className="flex flex-col divide-y divide-border p-0">
                {rows.map((row) => (
                  <SettingLine key={row.key} row={row} />
                ))}
              </CardBody>
            </Card>
          ))
        )}
      </PageBody>
    </AdminPage>
  );
}

/**
 * One setting: its value, its control level, and an editor.
 *
 * A value is a JSON document on the server (`settings_versions.payload`). The input
 * shows it as JSON text and the save sends `JSON.parse` of that text — refusing to
 * parse locally with a message rather than sending a string that the server would
 * reject after a round trip.
 */
function SettingLine({ row }: { row: SettingRow }) {
  const { locale } = useLocale();
  const ar = locale === "ar";
  const qc = useQueryClient();
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const current =
    row.current_value === null || row.current_value === undefined
      ? "—"
      : JSON.stringify(row.current_value);

  const mutation = useMutation({
    mutationFn: (value: unknown) => updateSetting(row.key, value),
    onSuccess: () => {
      setDraft(null);
      setError(null);
      void qc.invalidateQueries({ queryKey: ["settings"] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "The setting was refused."),
  });

  function save() {
    if (draft === null) return;
    try {
      mutation.mutate(JSON.parse(draft));
    } catch {
      setError(ar ? "القيمة ليست JSON صالحًا." : "The value is not valid JSON.");
    }
  }

  return (
    <div className="flex flex-col gap-2 p-4" data-testid="setting-row">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-small font-medium text-fg">{ar ? row.label_ar : row.label_en}</p>
          <p className="font-mono text-caption text-faint" dir="ltr">
            {row.key}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge
            tone={
              row.level === "OWNER_ONLY"
                ? "warning"
                : row.level === "NEEDS_GRANT"
                  ? "outline"
                  : "neutral"
            }
            size="sm"
          >
            {row.level}
          </Badge>
          <span className="font-mono text-caption text-muted" dir="ltr">
            v{row.current_version ?? 0}
          </span>
        </div>
      </div>

      {row.description_en ? (
        <p className="text-caption text-muted">{ar ? row.description_ar : row.description_en}</p>
      ) : null}

      {draft === null ? (
        <div className="flex items-center justify-between gap-3">
          <code
            className="truncate rounded-(--radius-ui-sm) bg-surface-muted px-2 py-1 text-caption"
            dir="ltr"
          >
            {current}
          </code>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setDraft(current === "—" ? "" : current)}
          >
            {ar ? "تعديل" : "Edit"}
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <Input
            label={ar ? "القيمة (JSON)" : "Value (JSON)"}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            className="font-mono"
            dir="ltr"
            data-testid="setting-input"
          />
          {error ? (
            <p role="alert" className="text-caption text-danger">
              {error}
            </p>
          ) : null}
          <div className="flex gap-2">
            <Button
              variant="solid"
              size="sm"
              disabled={mutation.isPending}
              onClick={save}
              data-testid="setting-save"
            >
              {mutation.isPending ? "…" : ar ? "حفظ كنسخة جديدة" : "Save as new version"}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setDraft(null);
                setError(null);
              }}
            >
              {ar ? "إلغاء" : "Cancel"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
