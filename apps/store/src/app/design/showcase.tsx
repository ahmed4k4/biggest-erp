"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Accordion,
  Avatar,
  AvatarGroup,
  Badge,
  Breadcrumbs,
  Button,
  Card,
  CardBody,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Checkbox,
  Chip,
  CommandPalette,
  CountUp,
  Dialog,
  Divider,
  Drawer,
  EmptyState,
  ErrorState,
  IconButton,
  Input,
  Magnetic,
  Marquee,
  Pagination,
  Popover,
  Progress,
  RadioGroup,
  Reveal,
  Select,
  Sheet,
  Skeleton,
  SkeletonText,
  Spinner,
  Stagger,
  Stat,
  Surface,
  Switch,
  TabPanel,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  TableWrapper,
  Tabs,
  Textarea,
  ToastProvider,
  Tooltip,
  useToast,
  ArrowRight,
  Bag,
  Info,
  Moon,
  Search,
  Sun,
  Wordmark,
  cn,
  type CommandItem,
} from "@biggest/ui";
import { formatNumber, useLocale, useT } from "@biggest/i18n";
import { Money } from "@/components/money";

/* --------------------------------------------------------------------------
 * Showcase furniture
 * ------------------------------------------------------------------------*/

function Section({
  id,
  kicker,
  title,
  children,
}: {
  id: string;
  kicker: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="scroll-mt-24 border-t border-border py-12"
    >
      <div className="mb-8 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <p dir="ltr" className="font-mono text-caption leading-none tracking-wide-label text-muted">
          {kicker}
        </p>
        <h2
          id={`${id}-title`}
          className="text-h2 font-semibold leading-tight tracking-tight text-fg"
        >
          {title}
        </h2>
      </div>
      <div className="flex flex-col gap-8">{children}</div>
    </section>
  );
}

function Row({
  label,
  children,
  note,
}: {
  label: string;
  children: React.ReactNode;
  note?: string;
}) {
  const { locale } = useLocale();
  // Latin chrome inside an RTL document must be direction-isolated, or a
  // sentence-final period is treated as neutral and painted at the start of
  // the wrapped line (".directly in components" instead of "…in components.").
  const labelDir = /[\u0600-\u06FF]/.test(label) ? undefined : "ltr";

  return (
    <div className="flex flex-col gap-3 lg:flex-row lg:gap-8">
      <div className="shrink-0 lg:w-48">
        <p dir={labelDir} className="text-caption font-medium tracking-label text-muted">
          {label}
        </p>
        {note ? (
          <p
            dir={locale === "ar" ? undefined : "ltr"}
            className="mt-1 text-caption leading-relaxed text-faint"
          >
            {note}
          </p>
        ) : null}
      </div>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3">{children}</div>
    </div>
  );
}

function Panel({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <Surface tone="base" className={cn("bg-hatch p-4", className)}>
      {children}
    </Surface>
  );
}

/**
 * Ltr — isolates a Latin run inside an RTL document.
 *
 * This is the fix for the whole class of "the period is on the wrong end" bugs
 * on this page: neutral characters at the edge of a bidi paragraph take the
 * paragraph direction, so a Latin sentence ending in "." inside `dir="rtl"`
 * paints that period at the *start* of the line. Wrapping the run restores LTR
 * ordering without changing the surrounding layout.
 */
function Ltr({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <span dir="ltr" className={cn("inline-block text-start", className)}>
      {children}
    </span>
  );
}

/** Toggle for the "theme sandbox" — flips a subtree to the inverse theme. */
function useThemeSandbox() {
  const [dark, setDark] = useState(false);
  return { dark, setDark };
}

/**
 * Swatch — a token chip with a legible caption.
 *
 * The caption colour is NOT guessed from the token name (that produced
 * white-on-white for `--surface`, which is white in the light theme). Instead
 * the swatch reads its own resolved background from the DOM and picks ink or
 * paper by relative luminance — the same maths a contrast checker uses. State
 * is kept per swatch so light and dark themes both stay legible.
 *
 * The label sits in the chip; the token name is repeated below it in `text-muted`
 * so the chip itself can stay purely decorative if the contrast is tight.
 */
function Swatch({ name, value, fg }: { name: string; value: string; fg?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [label, setLabel] = useState<"ink" | "paper">("ink");

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const measure = () => {
      const rgb = getComputedStyle(el).backgroundColor;
      const match = rgb.match(/rgba?\(([^)]+)\)/);
      const raw = match?.[1];
      if (!raw) return;
      const parts = raw.split(",").map((p) => parseFloat(p.trim()));
      const r = parts[0] ?? 0;
      const g = parts[1] ?? 0;
      const b = parts[2] ?? 0;
      const channel = (c: number) => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      const lum = 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
      // 0.36 is the crossover where paper labels beat ink labels.
      setLabel(lum > 0.36 ? "ink" : "paper");
    };

    measure();
    const observer = new MutationObserver(measure);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    return () => observer.disconnect();
  }, [value]);

  return (
    <div className="min-w-0">
      <div
        ref={ref}
        className="flex h-16 items-end justify-start rounded-(--radius-ui-sm) border border-border p-2 text-start"
        style={{ backgroundColor: `var(${value})` }}
      >
        <span
          dir="ltr"
          className={cn(
            "whitespace-nowrap font-mono text-[11px] font-medium",
            // Both choices are AA against their own swatch by construction.
            fg ? undefined : label === "ink" ? "text-ink-950" : "text-paper",
          )}
          style={fg ? { color: `var(${fg})` } : undefined}
        >
          {name}
        </span>
      </div>
      <p dir="ltr" className="mt-1.5 truncate font-mono text-[10px] text-muted">
        {value}
      </p>
    </div>
  );
}

/* --------------------------------------------------------------------------
 * Page
 * ------------------------------------------------------------------------*/

export function DesignShowcase() {
  const t = useT();
  const { locale, dir } = useLocale();
  const { dark: sandboxDark, setDark: setSandboxDark } = useThemeSandbox();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [page, setPage] = useState(2);
  const [tab, setTab] = useState("overview");
  const [chips, setChips] = useState<string[]>(["بدل", "قمصان"]);
  const [switchOn, setSwitchOn] = useState(true);
  const [checkbox, setCheckbox] = useState<boolean | "indeterminate">("indeterminate");

  const commands: CommandItem[] = [
    {
      id: "sales",
      label: t.admin.sales,
      group: t.admin.console,
      hint: "↵",
      onSelect: () => setPaletteOpen(false),
    },
    {
      id: "inventory",
      label: t.admin.inventory,
      group: t.admin.console,
      hint: "↵",
      onSelect: () => setPaletteOpen(false),
    },
    {
      id: "branches",
      label: t.admin.branches,
      group: t.admin.console,
      hint: "↵",
      onSelect: () => setPaletteOpen(false),
    },
    { id: "design", label: t.nav.design, group: t.nav.shop, onSelect: () => setPaletteOpen(false) },
  ];

  const products = [
    { name: "Two-Button Wool Suit", sku: "BG-SUIT-01", price: 8950, stock: 12, status: "active" },
    { name: "Oxford Shirt", sku: "BG-SHRT-03", price: 1250, stock: 48, status: "active" },
    { name: "Cotton Twill Overshirt", sku: "BG-OVR-02", price: 2950, stock: 4, status: "low" },
    { name: "Cashmere Scarf", sku: "BG-SCRF-07", price: 2250, stock: 0, status: "out" },
  ] as const;

  return (
    <div className="min-h-dvh">
      {/* ------------------------------------------------------------------
          Header
      ------------------------------------------------------------------- */}
      <header className="sticky top-0 z-30 border-b border-border bg-bg/95 backdrop-blur">
        <div className="container-page flex h-16 items-center justify-between gap-2 sm:gap-4">
          <div className="flex min-w-0 items-center gap-2 sm:gap-4">
            <Link
              href="/"
              aria-label="BIGGEST"
              className="inline-flex min-h-11 items-center focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
            >
              <Wordmark size="sm" withMark={false} withTagline={false} className="items-start" />
            </Link>
            <Divider orientation="vertical" className="hidden h-6 sm:block" />
            <p className="hidden truncate text-small font-medium text-fg sm:block">
              {t.design.title}
            </p>
            <Badge tone="outline" size="sm" className="tnum hidden md:inline-flex">
              v0.1.0
            </Badge>
          </div>
          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            {/* Latin letters must name the Latin face explicitly. The badge sits
                inside an Arabic paragraph, so it inherits the Arabic stack
                (IBM Plex Sans Arabic), which has no Latin glyphs at this weight
                — the browser then substitutes a fallback and "RTL" renders with
                the wrong letterforms. */}
            <Badge tone="signal" size="sm" className="hidden lg:inline-flex">
              <span dir="ltr" className="font-sans tracking-wide">
                {dir === "rtl" ? "RTL" : "LTR"}
              </span>
              <span aria-hidden="true">·</span>
              <span>{locale === "ar" ? "عربي" : "English"}</span>
            </Badge>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setSandboxDark(!sandboxDark)}
              aria-label={sandboxDark ? "Light sample" : "Dark sample"}
            >
              {sandboxDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
              <span className="hidden sm:inline">
                <Ltr>{sandboxDark ? "Light sample" : "Dark sample"}</Ltr>
              </span>
            </Button>
            <Button size="sm" variant="outline" asChild>
              <Link href="/">
                {locale === "ar" ? "المتجر" : "Store"}
                <ArrowRight className="size-3.5" />
              </Link>
            </Button>
          </div>
        </div>
      </header>

      <main id="main" className="container-page pb-24">
        {/* Intro */}
        <div className="grid gap-6 py-12 lg:grid-cols-12 lg:py-16">
          <div className="lg:col-span-7">
            <p className="text-caption font-medium uppercase tracking-wide-label text-muted">
              Design system · 0.1.0
            </p>
            <h1 className="mt-3 text-h1 font-semibold tracking-tight text-fg">{t.design.title}</h1>
            <p className="mt-4 max-w-2xl text-body-lg text-muted">{t.design.lede}</p>
          </div>
          <div className="lg:col-span-5">
            <Panel>
              <p className="text-caption font-medium uppercase tracking-label text-muted">
                {locale === "ar" ? "قواعد ثابتة" : "The non-negotiables"}
              </p>
              <ul className="mt-3 space-y-2 text-small text-fg">
                <li className="flex gap-2">
                  <span aria-hidden="true" className="mt-2 size-1 shrink-0 bg-accent" />
                  {locale === "ar"
                    ? "لا ظلال ناعمة، لا تدرجات. الفصل بالمسطرة واللون."
                    : "No soft shadows, no gradients. Separation by hairline and tone."}
                </li>
                <li className="flex gap-2">
                  <span aria-hidden="true" className="mt-2 size-1 shrink-0 bg-accent" />
                  {locale === "ar"
                    ? "مساحة لمس ٤٤px، وحلقة تركيز واضحة دائماً."
                    : "44px targets, and a focus ring that is never removed."}
                </li>
                <li className="flex gap-2">
                  <span aria-hidden="true" className="mt-2 size-1 shrink-0 bg-accent" />
                  {locale === "ar"
                    ? "العربية بلا تباعد حروف، وارتفاع سطر ١٫٧+."
                    : "Arabic never gets letter-spacing, and always ≥1.7 line-height."}
                </li>
                <li className="flex gap-2">
                  <span aria-hidden="true" className="mt-2 size-1 shrink-0 bg-accent" />
                  {locale === "ar"
                    ? "الأرقام تبقى LTR داخل النص العربي."
                    : "Numbers stay LTR inside Arabic text."}
                </li>
              </ul>
            </Panel>
          </div>
        </div>

        {/* ----------------------------------------------------------------
            FOUNDATIONS
        ----------------------------------------------------------------- */}
        <Section id="foundation" kicker="01" title={t.design.sections.foundation}>
          <Row label="Primitives" note="Raw brand values. Never used directly in components.">
            <div className="grid w-full grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-7">
              <Swatch name="ink-950" value="--ink-950" fg="--paper" />
              <Swatch name="ink-900" value="--ink-900" fg="--paper" />
              <Swatch name="ink-800" value="--ink-800" fg="--paper" />
              <Swatch name="line" value="--line" fg="--paper" />
              <Swatch name="sand" value="--sand" fg="--ink-950" />
              <Swatch name="paper" value="--paper" fg="--ink-950" />
              <Swatch name="flame" value="--flame" fg="--ink-950" />
              <Swatch name="acid" value="--acid" fg="--ink-950" />
              <Swatch name="success" value="--success" fg="--ink-950" />
              <Swatch name="warning" value="--warning" fg="--ink-950" />
              <Swatch name="danger" value="--danger" fg="--ink-950" />
              <Swatch name="info" value="--info" fg="--ink-950" />
              <Swatch name="surface" value="--surface" />
              <Swatch name="surface-muted" value="--surface-muted" />
            </div>
          </Row>

          <Row label="Semantic" note="What components consume. These flip with the theme.">
            <div className="grid w-full grid-cols-2 gap-3 sm:grid-cols-4">
              <Swatch name="bg" value="--bg" />
              <Swatch name="surface" value="--surface" />
              <Swatch name="text" value="--text" />
              <Swatch name="text-muted" value="--text-muted" />
              <Swatch name="border" value="--border" />
              <Swatch name="accent" value="--accent" fg="--ink-950" />
              <Swatch name="signal" value="--signal" fg="--ink-950" />
              <Swatch name="on-accent" value="--on-accent" />
            </div>
          </Row>

          <Row label="Type scale" note="Latin tracking applies to Latin only.">
            <div className="w-full space-y-4">
              <p className="text-display font-display uppercase text-fg">BIGGEST</p>
              <p className="text-h1 font-semibold tracking-tight text-fg">
                {locale === "ar" ? "نظرة عامة على التشغيل" : "Operations overview"}
              </p>
              <p className="text-h2 font-semibold text-fg">
                {locale === "ar" ? "تسوّق حسب القسم" : "Shop by category"}
              </p>
              <p className="text-h3 font-semibold text-fg">
                {locale === "ar" ? "بدلة رجلين صوف إيطالي" : "Two-Button Wool Suit"}
              </p>
              <p className="text-body text-fg">
                {locale === "ar"
                  ? "صوف من بييلا، مقصوص ليناسب مناخ مصر. خزانة كاملة في تسع قطع، تُقاس مرة واحدة وتُرتدى لسنوات."
                  : "Wool from Biella, cut for the Egyptian climate. A wardrobe in nine pieces, measured once and worn for years."}
              </p>
              <p className="text-small text-muted">
                {locale === "ar" ? "ملاحظة صغيرة تحت الحقل" : "A small note beneath the field"}
              </p>
              <p className="text-caption uppercase tracking-kicker text-faint">
                {locale === "ar" ? "تسمية صغيرة" : "Micro label"}
              </p>
            </div>
          </Row>

          <Row label="Radii & motion" note="Store = sharp, admin = softer (--radius-ui).">
            <div className="flex flex-wrap items-end gap-3">
              {[
                { label: "sm 4", cls: "rounded-(--r-sm)" },
                { label: "md 10", cls: "rounded-(--r-md)" },
                { label: "lg 18", cls: "rounded-(--r-lg)" },
                { label: "full", cls: "rounded-full" },
                { label: "ui", cls: "rounded-(--radius-ui)" },
              ].map((item) => (
                <div key={item.label} className="text-center">
                  <div
                    className={cn(
                      "size-14 border border-border-strong bg-surface-muted sm:size-16",
                      item.cls,
                    )}
                  />
                  <p className="mt-1.5 font-mono text-[10px] text-muted">{item.label}</p>
                </div>
              ))}
            </div>
            <div className="ms-auto flex items-center gap-2">
              <Badge tone="outline">150</Badge>
              <Badge tone="outline">250</Badge>
              <Badge tone="outline">450</Badge>
              <Badge tone="outline">700</Badge>
            </div>
          </Row>

          {/* Theme sandbox: inverse subtree */}
          <Row label="Dark sample" note="Tokens flip inside a themed subtree.">
            <div
              data-theme={sandboxDark ? "dark" : "light"}
              data-surface="admin"
              className="w-full rounded-(--radius-ui) border border-border bg-bg p-5 text-fg"
            >
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-caption uppercase tracking-label text-muted">
                    Inverse surface
                  </p>
                  <p className="mt-1 text-h3 font-semibold">Monochrome Brutalist Luxury</p>
                  <p className="mt-1 text-small text-muted">
                    {locale === "ar"
                      ? "نفس المكوّنات، نفس القواعد، تباين AA في المظهرين."
                      : "Same components, same rules, AA contrast in both themes."}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone="accent">accent</Badge>
                  <Badge tone="success">{t.admin.statusCompleted}</Badge>
                  <Badge tone="warning">{t.admin.statusPending}</Badge>
                  <Badge tone="danger">{t.admin.statusVoid}</Badge>
                </div>
              </div>
            </div>
          </Row>
        </Section>

        {/* ----------------------------------------------------------------
            ACTIONS
        ----------------------------------------------------------------- */}
        <Section id="actions" kicker="02" title={t.design.sections.actions}>
          <Row label="Variants">
            <Button variant="solid">
              <Ltr>Solid</Ltr>
            </Button>
            <Button variant="accent">
              <Ltr>Accent</Ltr>
            </Button>
            <Button variant="signal">
              <Ltr>Signal</Ltr>
            </Button>
            <Button variant="outline">
              <Ltr>Outline</Ltr>
            </Button>
            <Button variant="ghost">
              <Ltr>Ghost</Ltr>
            </Button>
            <Button variant="quiet">
              <Ltr>Quiet</Ltr>
            </Button>
            <Button variant="danger">
              <Ltr>Danger</Ltr>
            </Button>
            <Button variant="link">
              <Ltr>Link</Ltr>
            </Button>
          </Row>
          <Row label="Sizes" note="All ≥44px tall.">
            <Button size="sm">
              <Ltr>Small</Ltr>
            </Button>
            <Button size="md">
              <Ltr>Medium</Ltr>
            </Button>
            <Button size="lg">
              <Ltr>Large</Ltr>
            </Button>
            <IconButton label="Search">
              <Search className="size-5" />
            </IconButton>
            <IconButton label="Bag" variant="outline">
              <Bag className="size-5" />
            </IconButton>
            <IconButton label="Info" variant="solid">
              <Info className="size-5" />
            </IconButton>
          </Row>
          <Row label="States">
            <Button loading>
              <Ltr>Loading</Ltr>
            </Button>
            <Button disabled>
              <Ltr>Disabled</Ltr>
            </Button>
            <Button variant="outline" asChild>
              <a href="#actions">
                With icon
                <ArrowRight className="size-4" />
              </a>
            </Button>
            <Magnetic strength={8}>
              <Button variant="accent">Magnetic (desktop)</Button>
            </Magnetic>
          </Row>
          <Row label="Chip & badge">
            {["بدل", "قمصان", "جاكيتات"].map((label) => (
              <Chip
                key={label}
                selected={chips.includes(label)}
                onClick={() =>
                  setChips((prev) =>
                    prev.includes(label) ? prev.filter((c) => c !== label) : [...prev, label],
                  )
                }
              >
                {label}
              </Chip>
            ))}
            <Chip onRemove={() => setChips([])} removeLabel={t.common.close}>
              {locale === "ar" ? "قابل للإزالة" : "Removable"}
            </Chip>
          </Row>
        </Section>

        {/* ----------------------------------------------------------------
            INPUTS
        ----------------------------------------------------------------- */}
        <Section id="inputs" kicker="03" title={t.design.sections.inputs}>
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="flex flex-col gap-4">
              <Input
                label={locale === "ar" ? "البريد الإلكتروني" : "Email"}
                type="email"
                placeholder="name@biggest.example"
                hint={locale === "ar" ? "سنستخدمه لتأكيد الطلب." : "Used to confirm the order."}
              />
              <Input
                label={locale === "ar" ? "كود المنتج" : "Product SKU"}
                defaultValue="BG-SUIT-01"
                dir="ltr"
                numeric
              />
              <Input
                label={locale === "ar" ? "هدية" : "Gift wrap"}
                placeholder="—"
                optionalLabel={t.common.optional}
              />
              <Input
                label={locale === "ar" ? "الهاتف" : "Phone"}
                defaultValue="0100 000 0000"
                error={locale === "ar" ? "رقم غير صالح" : "That number is not valid"}
              />
            </div>
            <div className="flex flex-col gap-4">
              <Textarea
                label={locale === "ar" ? "ملاحظات" : "Notes"}
                placeholder={locale === "ar" ? "أي تعليمات للخياط…" : "Any tailoring instructions…"}
              />
              <Select
                label={locale === "ar" ? "الفرع" : "Branch"}
                options={[
                  {
                    value: "tahrir",
                    label: locale === "ar" ? "التحرير — القاهرة" : "Tahrir — Cairo",
                  },
                  {
                    value: "giza",
                    label: locale === "ar" ? "الميراث — الجيزة" : "El Miraath — Giza",
                  },
                  {
                    value: "alex",
                    label:
                      locale === "ar" ? "سان ستيفانو — الإسكندرية" : "San Stefano — Alexandria",
                  },
                ]}
                placeholder={locale === "ar" ? "اختر فرعاً" : "Choose a branch"}
              />
              <Divider label={locale === "ar" ? "اختيارات" : "Preferences"} />
              <Checkbox
                checked={checkbox}
                onCheckedChange={setCheckbox}
                label={locale === "ar" ? "أرسل لي كل تشكيلة" : "Tell me about every drop"}
                description={
                  locale === "ar" ? "بريد واحد شهرياً، لا أكثر." : "One e-mail a month, no more."
                }
              />
              <Switch
                checked={switchOn}
                onCheckedChange={setSwitchOn}
                label={locale === "ar" ? "المزامنة التلقائية" : "Auto-sync"}
                description={locale === "ar" ? "كل ٦٠ ثانية" : "Every 60 seconds"}
              />
              <RadioGroup
                label={locale === "ar" ? "طريقة الاستلام" : "Fulfilment"}
                name="fulfilment"
                defaultValue="pickup"
                options={[
                  {
                    value: "pickup",
                    label: locale === "ar" ? "استلام من الفرع" : "Collect in branch",
                  },
                  {
                    value: "delivery",
                    label: locale === "ar" ? "توصيل" : "Delivery",
                    description: locale === "ar" ? "٢–٤ أيام عمل" : "2–4 working days",
                  },
                ]}
              />
            </div>
          </div>
        </Section>

        {/* ----------------------------------------------------------------
            DISPLAY
        ----------------------------------------------------------------- */}
        <Section id="display" kicker="04" title={t.design.sections.display}>
          <Row label="Badges">
            <Badge>{t.admin.statusCompleted}</Badge>
            <Badge tone="accent">accent</Badge>
            <Badge tone="signal">signal</Badge>
            <Badge tone="success">success</Badge>
            <Badge tone="warning">warning</Badge>
            <Badge tone="danger">danger</Badge>
            <Badge tone="info">info</Badge>
            <Badge tone="outline">outline</Badge>
          </Row>

          <Row label="Cards">
            <div className="grid w-full gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Card>
                <CardHeader>
                  <div>
                    <CardTitle>Card title</CardTitle>
                    <CardDescription>A supporting line that explains the card.</CardDescription>
                  </div>
                  <Badge tone="outline" size="sm">
                    New
                  </Badge>
                </CardHeader>
                <CardBody>
                  <p className="text-small text-muted">
                    Cards have no shadow: tone plus hairline is the elevation model.
                  </p>
                </CardBody>
                <CardFooter>
                  <span className="text-caption text-muted">Updated 19:42</span>
                  <Button size="sm" variant="outline">
                    Open
                  </Button>
                </CardFooter>
              </Card>

              <Card>
                <CardBody className="flex flex-col gap-3">
                  <p className="text-caption uppercase tracking-label text-muted">Progress</p>
                  <Progress
                    label={locale === "ar" ? "اكتمال الموسم" : "Season complete"}
                    value={68}
                    showValue
                  />
                  <Progress
                    label={locale === "ar" ? "غير محدد" : "Indeterminate"}
                    size="sm"
                    tone="accent"
                  />
                  <Divider />
                  <p className="text-caption uppercase tracking-label text-muted">Avatars</p>
                  <div className="flex items-center gap-3">
                    <Avatar name="Ahmed Mostafa" size="md" status="online" />
                    <Avatar name="سارة عبد الله" size="md" />
                    <AvatarGroup
                      people={[
                        { name: "Ahmed Mostafa" },
                        { name: "Mona Farid" },
                        { name: "كريم عز" },
                        { name: "Hoda Nabil" },
                        { name: "Youssef Ali" },
                      ]}
                      max={3}
                    />
                  </div>
                </CardBody>
              </Card>

              <Card>
                <CardBody className="flex flex-col gap-3">
                  <p className="text-caption uppercase tracking-label text-muted">KPI</p>
                  <Stat
                    label={t.admin.kpiRevenue}
                    value={<Money amount={248400} locale={locale} />}
                    delta={0.128}
                    deltaLabel={t.admin.kpiRevenueDelta}
                    className="border-0 p-0"
                  />
                </CardBody>
              </Card>
            </div>
          </Row>

          <Row label="CountUp" note="Animates once, in view.">
            <p className="text-h1 font-semibold tnum text-fg">
              <CountUp value={248400} format={(n) => formatNumber(Math.round(n), locale)} />
            </p>
          </Row>
        </Section>

        {/* ----------------------------------------------------------------
            LAYOUT & NAVIGATION
        ----------------------------------------------------------------- */}
        <Section id="layout" kicker="05" title={t.design.sections.layout}>
          <Row label="Breadcrumbs" note="Flows inline-start → end (right → left in AR).">
            <Breadcrumbs
              label={t.admin.console}
              items={[
                { label: t.admin.console, href: "#layout" },
                { label: t.admin.inventory, href: "#layout" },
                { label: locale === "ar" ? "بدل رجالي" : "Tailoring" },
              ]}
            />
          </Row>

          <Row label="Tabs">
            <div className="w-full">
              <Tabs
                label="Example tabs"
                value={tab}
                onValueChange={setTab}
                items={[
                  { value: "overview", label: locale === "ar" ? "نظرة عامة" : "Overview" },
                  { value: "stock", label: locale === "ar" ? "المخزون" : "Stock", badge: "14" },
                  { value: "history", label: locale === "ar" ? "السجل" : "History" },
                ]}
              >
                <TabPanel value="overview">
                  <p className="text-small text-muted">
                    Underline variant. Arrow keys move between tabs.
                  </p>
                </TabPanel>
                <TabPanel value="stock">
                  <p className="text-small text-muted">14 items are below their reorder point.</p>
                </TabPanel>
                <TabPanel value="history">
                  <p className="text-small text-muted">Every stock movement is append-only.</p>
                </TabPanel>
              </Tabs>
            </div>
          </Row>

          <Row label="Accordion">
            <div className="w-full">
              <Accordion
                multiple
                defaultValues={["a"]}
                items={[
                  {
                    value: "a",
                    question: locale === "ar" ? "ما مدة التوصيل؟" : "How long is delivery?",
                    answer:
                      locale === "ar"
                        ? "٢–٤ أيام عمل داخل القاهرة والجيزة، وحتى ٦ أيام للمحافظات."
                        : "2–4 working days inside Cairo and Giza, up to 6 days elsewhere.",
                  },
                  {
                    value: "b",
                    question:
                      locale === "ar" ? "هل يمكن استبدال المقاس؟" : "Can I exchange a size?",
                    answer:
                      locale === "ar"
                        ? "نعم، خلال ١٤ يوماً من الاستلام مع الفاتورة."
                        : "Yes, within 14 days of receipt with the receipt.",
                  },
                ]}
              />
            </div>
          </Row>

          <Row label="Pagination">
            <Pagination
              page={page}
              pageCount={12}
              onPageChange={setPage}
              labels={{
                page: t.common.page,
                of: t.common.of,
                previous: t.common.previous,
                next: t.common.next,
              }}
            />
          </Row>

          <Row label="Marquee">
            <Marquee
              speed={26}
              label={t.store.announcement}
              className="w-full border-y border-border py-2"
            >
              <span className="flex items-center gap-4 whitespace-nowrap px-4 text-caption uppercase tracking-label">
                <span className="size-1.5 bg-accent" aria-hidden="true" />
                {t.store.announcement}
                <span className="text-faint">·</span>
                {t.store.announcementSecondary}
                <span className="text-faint">·</span>
              </span>
            </Marquee>
          </Row>
        </Section>

        {/* ----------------------------------------------------------------
            DATA
        ----------------------------------------------------------------- */}
        <Section id="data" kicker="06" title={t.design.sections.data}>
          <TableWrapper label="Example table">
            <Table>
              <TableCaption>Example product table</TableCaption>
              <TableHead>
                <TableRow>
                  <TableHeaderCell>{locale === "ar" ? "المنتج" : "Product"}</TableHeaderCell>
                  <TableHeaderCell>{locale === "ar" ? "الكود" : "SKU"}</TableHeaderCell>
                  <TableHeaderCell numeric>{locale === "ar" ? "السعر" : "Price"}</TableHeaderCell>
                  <TableHeaderCell numeric>{locale === "ar" ? "المخزون" : "Stock"}</TableHeaderCell>
                  <TableHeaderCell>{locale === "ar" ? "الحالة" : "Status"}</TableHeaderCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {products.map((product) => (
                  <TableRow key={product.sku}>
                    <TableCell className="font-medium">{product.name}</TableCell>
                    <TableCell>
                      <span className="tnum font-mono text-caption text-muted">{product.sku}</span>
                    </TableCell>
                    <TableCell numeric>
                      <Money amount={product.price} locale={locale} />
                    </TableCell>
                    <TableCell numeric>{product.stock}</TableCell>
                    <TableCell>
                      <Badge
                        tone={
                          product.status === "active"
                            ? "success"
                            : product.status === "low"
                              ? "warning"
                              : "danger"
                        }
                      >
                        {product.status === "active"
                          ? locale === "ar"
                            ? "متاح"
                            : "Active"
                          : product.status === "low"
                            ? locale === "ar"
                              ? "كمية محدودة"
                              : "Low"
                            : t.store.productSoldOut}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableWrapper>

          <Row label="Skeletons" note="Reserve the final box — no CLS.">
            <div className="w-full max-w-md space-y-3">
              <div className="flex items-center gap-3">
                <Skeleton shape="circle" className="size-10" />
                <div className="flex-1 space-y-2">
                  <Skeleton shape="text" className="w-1/2" />
                  <Skeleton shape="text" className="w-1/3" />
                </div>
              </div>
              <SkeletonText lines={3} />
              <Skeleton className="h-24 w-full" />
            </div>
            <Spinner label={t.common.loading} />
            <Spinner size="lg" />
          </Row>
        </Section>

        {/* ----------------------------------------------------------------
            FEEDBACK
        ----------------------------------------------------------------- */}
        <Section id="feedback" kicker="07" title={t.design.sections.feedback}>
          <div className="grid gap-4 lg:grid-cols-2">
            <EmptyState
              title={t.states.emptyTitle}
              description={t.states.emptyBody}
              icon={<Info className="size-5" />}
              action={<Button size="sm">{t.common.retry}</Button>}
              secondaryAction={
                <Button size="sm" variant="ghost">
                  {t.common.all}
                </Button>
              }
            />
            <ErrorState
              title={t.states.errorTitle}
              description={t.states.errorBody}
              detail="GET /v1/reports/summary → 504 gateway_timeout"
              action={<Button size="sm">{t.common.retry}</Button>}
            />
          </div>

          <ToastDemo />

          <Row label="Overlays" note="Focus-trapped, Escape to close, RTL-anchored.">
            <Button variant="outline" onClick={() => setDialogOpen(true)}>
              Dialog
            </Button>
            <Button variant="outline" onClick={() => setDrawerOpen(true)}>
              Drawer
            </Button>
            <Button variant="outline" onClick={() => setSheetOpen(true)}>
              Sheet
            </Button>
            <Button variant="outline" onClick={() => setPaletteOpen(true)}>
              Command palette
            </Button>

            <Tooltip content={locale === "ar" ? "تلميح قصير ومفيد" : "A short, useful hint"}>
              <Button variant="ghost">Tooltip</Button>
            </Tooltip>

            <Popover
              trigger={<Button variant="outline">Popover</Button>}
              ariaLabel="Popover example"
            >
              <p className="text-small font-medium text-fg">Filters</p>
              <p className="mt-1 text-caption text-muted">
                Non-modal panel. Click outside or press Escape.
              </p>
              <div className="mt-3 flex gap-2">
                <Chip selected>Wool</Chip>
                <Chip>Cotton</Chip>
              </div>
            </Popover>

            <Dialog
              open={dialogOpen}
              onOpenChange={setDialogOpen}
              title={locale === "ar" ? "تأكيد الحذف" : "Confirm removal"}
              description={
                locale === "ar"
                  ? "لا يمكن التراجع عن هذا الإجراء."
                  : "This action cannot be undone."
              }
              closeLabel={t.common.close}
              footer={
                <>
                  <Button variant="ghost" onClick={() => setDialogOpen(false)}>
                    {t.common.cancel}
                  </Button>
                  <Button variant="danger" onClick={() => setDialogOpen(false)}>
                    {t.common.confirm}
                  </Button>
                </>
              }
            >
              <p className="text-small text-muted">
                {locale === "ar"
                  ? "سيتم أرشفة الصنف من كل الفروع."
                  : "The item will be archived across every branch."}
              </p>
            </Dialog>

            <Drawer
              open={drawerOpen}
              onOpenChange={setDrawerOpen}
              title={locale === "ar" ? "تصفية" : "Filters"}
              side="start"
              closeLabel={t.common.close}
              footer={
                <Button block onClick={() => setDrawerOpen(false)}>
                  {t.common.confirm}
                </Button>
              }
            >
              <div className="flex flex-col gap-4">
                <Checkbox label={locale === "ar" ? "بدل" : "Tailoring"} />
                <Checkbox label={locale === "ar" ? "قمصان" : "Shirts"} />
                <Checkbox label={locale === "ar" ? "جاكيتات" : "Outerwear"} />
              </div>
            </Drawer>

            <Sheet
              open={sheetOpen}
              onOpenChange={setSheetOpen}
              title={locale === "ar" ? "إجراءات سريعة" : "Quick actions"}
              closeLabel={t.common.close}
            >
              <div className="flex flex-col gap-2">
                <Button variant="outline" block>
                  {locale === "ar" ? "تحويل مخزون" : "Transfer stock"}
                </Button>
                <Button variant="outline" block>
                  {locale === "ar" ? "طباعة ملصقات" : "Print labels"}
                </Button>
              </div>
            </Sheet>

            <CommandPalette
              open={paletteOpen}
              onOpenChange={setPaletteOpen}
              items={commands}
              label={t.admin.console}
              placeholder={t.common.searchPlaceholder}
              emptyLabel={t.states.emptyTitle}
            />
          </Row>
        </Section>

        {/* ----------------------------------------------------------------
            MOTION
        ----------------------------------------------------------------- */}
        <Section id="motion" kicker="08" title={t.design.sections.motion}>
          <p className="max-w-2xl text-small text-muted">
            {locale === "ar"
              ? "كل الحركات تحترم تفضيل تقليل الحركة، و<Magnetic> معطّل على اللمس."
              : "Every motion respects prefers-reduced-motion, and <Magnetic> is disabled on touch."}
          </p>
          <Stagger className="grid gap-3 sm:grid-cols-3">
            {[1, 2, 3].map((n) => (
              <Reveal key={n}>
                <Surface className="p-5">
                  <p className="text-caption uppercase tracking-label text-muted">Reveal {n}</p>
                  <p className="mt-1 text-h3 font-semibold text-fg">Staggered</p>
                </Surface>
              </Reveal>
            ))}
          </Stagger>
        </Section>
      </main>

      <footer className="border-t border-border">
        <div className="container-page flex flex-wrap items-center justify-between gap-3 py-6 text-caption text-muted">
          <p>BIGGEST design system · tokens → primitives → motion</p>
          <p className="font-mono" dir="ltr">
            packages/ui · @biggest/config
          </p>
        </div>
      </footer>
    </div>
  );
}

/* --------------------------------------------------------------------------
 * Toast demo — needs the provider, so it is isolated from the page component
 * to keep the showcase's hook usage simple.
 * ------------------------------------------------------------------------*/
function ToastDemo() {
  const { toast } = useToast();
  const { locale } = useLocale();

  return (
    <Row label="Toasts" note="Polite live region, always dismissible.">
      <Button
        variant="outline"
        onClick={() =>
          toast({
            title: locale === "ar" ? "تم حفظ التغييرات" : "Changes saved",
            description:
              locale === "ar"
                ? "المخزون محدّث في كل الفروع."
                : "Stock updated across all branches.",
            tone: "success",
          })
        }
      >
        Success
      </Button>
      <Button
        variant="outline"
        onClick={() =>
          toast({
            title: locale === "ar" ? "فشل الاتصال" : "Connection failed",
            description:
              locale === "ar" ? "سنعيد المحاولة تلقائياً." : "We'll retry automatically.",
            tone: "danger",
            action: { label: locale === "ar" ? "أعد الآن" : "Retry now", onClick: () => undefined },
          })
        }
      >
        Error
      </Button>
      <Button
        variant="outline"
        onClick={() =>
          toast({
            title: locale === "ar" ? "٣ أصناف قاربت على النفاد" : "3 items are running low",
            tone: "warning",
          })
        }
      >
        Warning
      </Button>
    </Row>
  );
}

/** The page wraps the showcase in the providers it needs. */
export function DesignShowcasePage() {
  return (
    <ToastProvider>
      <DesignShowcase />
    </ToastProvider>
  );
}
