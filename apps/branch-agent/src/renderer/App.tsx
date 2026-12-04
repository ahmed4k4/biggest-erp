import { useCallback, useEffect, useState } from "react";
import { api, type LoggedInUser, type StatusPayload } from "@/lib/api";
import { LoginScreen } from "./screens/LoginScreen";
import { PosScreen } from "./screens/PosScreen";

/**
 * The app shell: sign in, then sell.
 *
 * The session is held in memory only. A POS that remembered a cashier across a
 * restart would let the next person on the till sell under someone else's name —
 * and attribution is exactly what the invoice and the attendance log rest on. A
 * re-login takes two seconds; a wrong name on a receipt is permanent.
 *
 * The status bar polls every 10 s: the sync loop runs in the main process every
 * 30 s, and the UI should notice a change well before the next cycle.
 */
export function App() {
  const [user, setUser] = useState<LoggedInUser | null>(null);
  const [status, setStatus] = useState<StatusPayload | null>(null);

  const refreshStatus = useCallback(async () => {
    try {
      setStatus(await api.status());
    } catch {
      // The local server is the process hosting this window; if it is down the
      // window is already broken. Keep the last known status instead of blanking it.
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
    const timer = setInterval(() => void refreshStatus(), 10_000);
    return () => clearInterval(timer);
  }, [refreshStatus]);

  if (!user) {
    return <LoginScreen onSignedIn={setUser} status={status} />;
  }

  return (
    <PosScreen
      user={user}
      status={status}
      onStatusChange={refreshStatus}
      onSignOut={() => setUser(null)}
    />
  );
}
