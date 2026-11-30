import { baseConfig } from "@biggest/config/eslint/base";

/**
 * Wrangler writes a bundled copy of the Worker into `.wrangler/tmp/` on every
 * `wrangler dev` run. Those files are generated, machine-formatted, and not ours
 * — linting them produced a red `pnpm lint` for code nobody wrote. They are
 * ignored here (and git-ignored), so lint only ever looks at source we own.
 */
export default [{ ignores: [".wrangler/**", "coverage/**"] }, ...baseConfig];
