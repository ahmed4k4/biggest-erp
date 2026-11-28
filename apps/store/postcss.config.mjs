/**
 * PostCSS lives in the app (not the repo root) so each Next app owns its own
 * Tailwind pipeline — required for a monorepo with more than one app.
 */
const config = {
  plugins: {
    "@tailwindcss/postcss": {},
  },
};

export default config;
