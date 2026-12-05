/**
 * Where a signed-in operator may be sent next.
 *
 * ## Why this is its own module
 *
 * `?next=` is attacker-controllable the moment a link is shared, and the login form
 * would happily forward a signed-in operator wherever it pointed. Keeping the rule in
 * a plain function (no React, no Next router) means it can be tested directly and
 * imported by the page without dragging the client runtime into the test.
 *
 * ## The rule
 *
 * Only a **path on this origin** is allowed. Anything else becomes `/`. This is
 * deliberately not "repair the URL": guessing what an attacker meant is how open
 * redirects survive review. `//evil.example` is rejected explicitly because browsers
 * treat a protocol-relative URL as absolute, which is the classic bypass of a naive
 * `startsWith("/")` check.
 */
export function safeNext(raw: string | null): string {
  if (!raw) return "/";
  const value = raw.trim();
  if (!value.startsWith("/")) return "/";
  if (value.startsWith("//")) return "/";
  if (value.includes("://")) return "/";
  return value;
}
