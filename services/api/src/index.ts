/**
 * BIGGEST API Worker — placeholder entry point.
 *
 * PHASE NOTE: this route surface is deliberately not mounted yet. It exists so
 * that `wrangler dev` has something to compile and so the contract in
 * @biggest/api-client has a matching implementation target.
 */
import { Hono } from "hono";

type Env = {
  ENVIRONMENT: string;
  API_VERSION: string;
};

const app = new Hono<{ Bindings: Env }>();

app.get("/health", (c) =>
  c.json({
    ok: true,
    service: "biggest-api",
    version: c.env.API_VERSION ?? "v1",
    environment: c.env.ENVIRONMENT ?? "development",
    // Honest about the phase: the API is a shell.
    implemented: false,
  }),
);

app.all("*", (c) =>
  c.json(
    {
      ok: false,
      error: {
        code: "not_implemented",
        message: "The BIGGEST API is not implemented yet. See docs/PROGRESS.md.",
      },
    },
    501,
  ),
);

export default app;
