import { useState } from "react";
import { api, ApiError, type LoggedInUser, type StatusPayload } from "@/lib/api";
import { StatusPill } from "../components/StatusPill";

/**
 * Offline sign-in.
 *
 * The PIN is checked **on this machine**, against the local `users` row, by the same
 * PBKDF2 the API uses (see `main/pin.ts`). No network call is made — a branch with
 * no internet still has to open its till, and a login that waited on the server
 * would make the whole offline promise false at the first door.
 */
export function LoginScreen({
  onSignedIn,
  status,
}: {
  onSignedIn: (user: LoggedInUser) => void;
  status: StatusPayload | null;
}) {
  const [phone, setPhone] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const { user } = await api.login(phone.trim(), pin);
      onSignedIn(user);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not sign in.");
      setPin("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login">
      <form className="login__card" onSubmit={submit}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <strong style={{ fontSize: 20 }}>BIGGEST</strong>
          <StatusPill status={status} />
        </div>
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>
          {status?.identity
            ? `${status.identity.branchCode} · ${status.identity.deviceLabel}`
            : "This till is not set up yet."}
        </p>

        <div className="field">
          <label htmlFor="phone">Phone</label>
          <input
            id="phone"
            autoFocus
            inputMode="tel"
            autoComplete="off"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="+201000000000"
          />
        </div>

        <div className="field">
          <label htmlFor="pin">PIN</label>
          <input
            id="pin"
            className="pin-input"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            placeholder="••••"
            maxLength={8}
          />
        </div>

        {error ? (
          <div className="alert" role="alert" data-testid="login-error">
            {error}
          </div>
        ) : null}

        <button
          className="btn"
          type="submit"
          disabled={busy || !phone || !pin}
          data-testid="login-submit"
        >
          {busy ? "Checking…" : "Sign in"}
        </button>

        <p className="muted" style={{ margin: 0, fontSize: 11 }}>
          Works without internet. Sales queue and sync automatically.
        </p>
      </form>
    </div>
  );
}
