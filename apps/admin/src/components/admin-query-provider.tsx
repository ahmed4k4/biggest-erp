"use client";

import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * React Query, configured for an admin console.
 *
 * - `retry: 0` on a 4xx: a 401 or a 403 will not get better by asking again, and a
 *   retry loop on an expired session just delays the login redirect.
 * - `staleTime: 15s`: a manager refreshes a dashboard they just loaded; without it
 *   every focus would re-fetch a figure that has not moved.
 * - A client is created per mount, not at module scope: a module-level client in a
 *   static export would be shared across renders in dev and leak stale data between
 *   operators who sign in and out of the same tab.
 */
export function AdminQueryProvider({ children }: { children: React.ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 15_000,
            refetchOnWindowFocus: false,
            retry: (failureCount, error) => {
              const status = (error as { status?: number }).status ?? 0;
              if (status >= 400 && status < 500) return false;
              return failureCount < 2;
            },
          },
        },
      }),
  );

  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
