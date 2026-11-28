"use client";

import * as AccordionPrimitive from "@radix-ui/react-accordion";
import type { ReactNode } from "react";
import { cn } from "../lib/cn";
import { Plus } from "../icons";

export type AccordionItemData = {
  value: string;
  question: ReactNode;
  answer: ReactNode;
};

type SharedProps = {
  items: readonly AccordionItemData[];
  className?: string;
};

/**
 * Accordion — FAQ / product details.
 *
 * The public API is a discriminated union rather than a `multiple` boolean,
 * because Radix's own types are a union: `type="single"` requires a `string`
 * default and `type="multiple"` requires an array. Exposing the boolean and
 * casting the default (`as never`) hid that mismatch from the compiler while
 * making the component's contract unclear at every call site.
 *
 *   <Accordion items={…} />                          // one panel at a time
 *   <Accordion items={…} multiple defaultValues={[…]} />  // several open
 */
export type AccordionProps =
  | (SharedProps & { multiple?: false; defaultValue?: string })
  | (SharedProps & { multiple: true; defaultValues?: string[] });

export function Accordion(props: AccordionProps) {
  const { items, className } = props;

  return props.multiple ? (
    <AccordionPrimitive.Root
      type="multiple"
      defaultValue={props.defaultValues}
      className={cn("divide-y divide-border border-y border-border", className)}
    >
      <Items items={items} />
    </AccordionPrimitive.Root>
  ) : (
    <AccordionPrimitive.Root
      type="single"
      collapsible
      defaultValue={props.defaultValue}
      className={cn("divide-y divide-border border-y border-border", className)}
    >
      <Items items={items} />
    </AccordionPrimitive.Root>
  );
}

function Items({ items }: { items: readonly AccordionItemData[] }) {
  return (
    <>
      {items.map((item) => (
        <AccordionPrimitive.Item key={item.value} value={item.value} className="group">
          <AccordionPrimitive.Header>
            <AccordionPrimitive.Trigger
              className={cn(
                "flex w-full items-center justify-between gap-4 py-4 text-start",
                "text-body font-medium text-fg",
                "hover:text-accent",
                "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
              )}
            >
              <span>{item.question}</span>
              <Plus
                aria-hidden="true"
                className="size-4 shrink-0 text-muted transition-transform duration-2 ease-out-quint group-data-[state=open]:rotate-45"
              />
            </AccordionPrimitive.Trigger>
          </AccordionPrimitive.Header>
          <AccordionPrimitive.Content className="overflow-hidden data-[state=open]:animate-[fade-in_.2s_var(--ease-out)]">
            <div className="pb-5 pe-8 text-small text-muted">{item.answer}</div>
          </AccordionPrimitive.Content>
        </AccordionPrimitive.Item>
      ))}
    </>
  );
}
