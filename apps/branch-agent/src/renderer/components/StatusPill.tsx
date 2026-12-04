import type { StatusPayload } from "@/lib/api";

/**
 * Online / offline, and how much is waiting.
 *
 * "Offline" is not an error state at a till — it is Tuesday. The pill says so
 * calmly, and the pending count is the only number that matters: once it drops to
 * zero, everything the branch sold exists on the server too.
 */
export function StatusPill({ status }: { status: StatusPayload | null }) {
  if (!status) {
    return (
      <span className="pill">
        <span className="pill__dot" />
        Connecting
      </span>
    );
  }

  const online = status.online;
  const waiting = status.pending;
  const label = online ? "Online" : "Offline";

  return (
    <span className={`pill ${online ? "pill--online" : "pill--offline"}`} data-testid="status-pill">
      <span className="pill__dot" />
      {label}
      {waiting > 0 ? ` · ${waiting} to sync` : ""}
      {status.failed > 0 ? ` · ${status.failed} failed` : ""}
    </span>
  );
}
