import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles.css";

/**
 * The renderer entry.
 *
 * `data-theme="dark"` is set on `<html>` before React mounts: a POS runs in a lit
 * shop, and a white flash on every start is both ugly and hard on the eyes at night.
 * The design-system tokens (packages/ui) key off this attribute, so the whole UI —
 * including primitives imported from the package — renders in the dark palette.
 */
document.documentElement.setAttribute("data-theme", "dark");

const root = document.getElementById("root");
if (!root) throw new Error("#root is missing from index.html");

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
