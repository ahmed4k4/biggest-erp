"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { readSession, type Session } from "./api";

/**
 * The guard every page behind the login goes through.
 *
 * ## Why this is client-side
 *
 * The admin is `output: "export"`: there is no server to run middleware on, and a
 * prerendered page cannot know a cookie that only exists in the browser. So the
 * guard runs in the browser — and is therefore **not** the security boundary.
 *
 * The boundary is the API: every route the admin calls is behind `requireAuth` plus
 * a permission check, so a user who defeated this guard would land on empty screens
 * and 401s, not on data. This component exists so a person is not shown a blank
 * dashboard, which is a usability problem, not a security one.
 *
 * ## Why `checked` is a separate flag
 *
 * Reading `localStorage` during render would make the server-rendered HTML disagree
 * with the browser's (hydration mismatch). The first pass therefore renders a
 * neutral frame, and only after mount does it decide between "redirect" and "show".
 */

export function useAuthGuard(): { ready: boolean; session: Session | null } {
  const router = useRouter();
  const pathname = usePathname();
  const [state, setState] = useState<{ ready: boolean; session: Session | null }>({
    ready: false,
    session: null,
  });

  useEffect(() => {
    const session = readSession();
    if (!session) {
      const next = encodeURIComponent(pathname || "/");
      router.replace(`/login/?next=${next}`);
      setState({ ready: true, session: null });
      return;
    }
    setState({ ready: true, session });
  }, [router, pathname]);

  return state;
}

/** Sign the operator out locally and go to the login screen. */
export function signOut(router: { replace: (href: string) => void }): void {
  // `import` inside the handler keeps `api.ts` out of the login page's chunk.
  void import("./api").then(({ clearSession }) => {
    clearSession();
    router.replace("/login/");
  });
}
