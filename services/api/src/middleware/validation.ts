import type { Context } from "hono";
import { problem } from "../lib/errors";

/** The subset of zod v4's `$ZodError` the hook reads (shape differs by version). */
interface IssuesHolder {
  issues: { path: PropertyKey[]; message: string }[];
}

/**
 * One validation failure shape for every route (D-51).
 *
 * `@hono/zod-validator` has its own default response; this hook replaces it so
 * a validation error is the same RFC 7807 document as every other error, with
 * `errors[]` naming the exact fields.
 *
 * The context is generic on purpose: `zValidator` infers its own `Env` type from
 * the route it is attached to, and a hook typed to one specific `AppEnv` is not
 * assignable to all of them.
 */
export function validationHook(
  result: { success: boolean; error?: unknown },
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Hono's own Hook signature is generic
  c: Context<any, any, any>,
): Response | undefined {
  if (result.success) return undefined;

  const holder = result.error as IssuesHolder | undefined;
  const issues = holder?.issues ?? [];
  const instance = new URL(c.req.url).pathname;

  return c.json(
    problem(
      400,
      "VALIDATION_FAILED",
      "The request body or query did not match the schema.",
      instance,
      {
        errors: issues.map((issue) => ({
          path: issue.path.map(String).join(".") || "(root)",
          message: issue.message,
        })),
        type: "https://errors.biggest.app/validation",
      },
    ),
    400,
  ) as Response;
}
