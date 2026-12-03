/**
 * BIGGEST API Worker — entry point.
 *
 * The app itself lives in `app.ts` so the tests can `app.request()` it without a
 * runtime. This file is only the Cloudflare binding: secrets arrive from the
 * environment, and `wrangler dev` supplies them from `.dev.vars`.
 */
import { createApp } from "./app";
import { parseEnv, EnvError } from "./env";
import { logger } from "./lib/logger";

const app = createApp();

/**
 * The slice of `ExecutionContext` we use. Declared structurally so the test run
 * (Node) and the worker build agree without pulling in the Workers ambient types.
 */
interface WorkerExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

export default {
  async fetch(request: Request, env: Record<string, unknown>, ctx: WorkerExecutionContext) {
    // Fail fast and loudly on a bad environment rather than 500 per request.
    try {
      parseEnv(env);
    } catch (error) {
      if (error instanceof EnvError) {
        logger.error("api.env_invalid", { detail: error.message });
        return new Response(
          JSON.stringify({
            type: "https://errors.biggest.app/env-invalid",
            title: "Service Misconfigured",
            status: 500,
            detail: "The API environment is invalid. See server logs.",
          }),
          { status: 500, headers: { "Content-Type": "application/problem+json" } },
        );
      }
      throw error;
    }

    return app.fetch(request, env, ctx as never);
  },
};

export { app };
