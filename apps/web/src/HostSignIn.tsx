import type { HostAccessStatus } from "@tracklash/protocol";
import { useEffect, useState, type FormEvent } from "react";

const OPEN_KEY = "tracklash:open-room";
/** True once, right after signing in: whoever typed the password came to open a room. */
export function justSignedIn() {
  const yes = sessionStorage.getItem(OPEN_KEY) !== null;
  sessionStorage.removeItem(OPEN_KEY);
  return yes;
}

/** Set when the game is on the internet and this screen hasn't signed in yet. */
export function useHostAccess(): HostAccessStatus | null {
  const [status, setStatus] = useState<HostAccessStatus | null>(null);
  useEffect(() => {
    fetch("/api/host/session", { cache: "no-store" }).then(async (reply) => reply.ok && setStatus(await reply.json()), () => {});
  }, []);
  return status?.needed && !status.signedIn ? status : null;
}

export function HostSignIn({ ready }: { ready: boolean }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const reply = await fetch("/api/host/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password }) }).catch(() => null);
    // The live connection was made before signing in, so it has to start again to count as the host's.
    if (reply?.ok) {
      sessionStorage.setItem(OPEN_KEY, "1");
      return location.reload();
    }
    const answer = await reply?.json().catch(() => null);
    setError(answer?.error ?? "Can't reach the game. Try again.");
    setPassword("");
    setBusy(false);
  };
  return (
    <main className="tv center">
      <h1 className="logo">TRACK<b>LASH</b></h1>
      {ready ? (
        <form className="sign-in" onSubmit={submit}>
          {/* Password managers want a name to go with the password. */}
          <input type="text" name="username" autoComplete="username" value="host" readOnly hidden />
          <label>Host password
            <input type="password" name="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required autoFocus />
          </label>
          <button className="cta" disabled={busy}>{busy ? "Checking…" : "Sign in"}</button>
          {error && <p role="alert" className="error">{error}</p>}
        </form>
      ) : <p className="big">This server has no host password yet, so nobody can open a room.</p>}
      <p>Here to play? <a href="/">Join with the code on the host's TV</a></p>
    </main>
  );
}
