import type { Metadata } from "next";
import { DesignShowcasePage } from "./showcase";

export const metadata: Metadata = {
  title: "نظام التصميم",
  description:
    "نظام تصميم بيجست: كل المكوّنات الأساسية، في المظهرين، بالعربية والإنجليزية. العقد البصري للمراحل القادمة.",
  robots: { index: false, follow: false },
};

/**
 * Design-system showcase.
 *
 * This page is the *visual contract* for later phases: a new component is not
 * "done" until it appears here, in both themes and both directions. It is
 * excluded from search engines and linked from the store header.
 */
export default function DesignPage() {
  return <DesignShowcasePage />;
}
