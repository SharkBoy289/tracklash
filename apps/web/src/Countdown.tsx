import { useEffect, useState } from "react";

export function useSecondsLeft(endsAt: number | null): number | null {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    if (endsAt === null) return;
    const timer = setInterval(() => setNow(performance.now()), 200);
    return () => clearInterval(timer);
  }, [endsAt]);
  if (endsAt === null) return null;
  return Math.max(0, Math.ceil((endsAt - now) / 1000));
}
export function Countdown({ endsAt }: { endsAt: number | null }) {
  const left = useSecondsLeft(endsAt);
  if (left === null) return null;
  return <span className={`countdown ${left <= 10 ? "hurry" : ""}`} role="timer" aria-label={`${left} seconds left`}><span key={left} className={left <= 5 ? "beat-pop" : ""}>{left}</span></span>;
}

/** Drains over the phase. The key restarts it for every new song or step. */
export function Progress({ endsAt, totalMs }: { endsAt: number | null; totalMs: number | null }) {
  if (endsAt === null || !totalMs) return null;
  return <div className="progress"><Drain key={Math.round(endsAt / 500)} endsAt={endsAt} totalMs={totalMs} /></div>;
}
/** The head start is worked out once. Changing it on a running animation would push the bar ahead of the song. */
function Drain({ endsAt, totalMs }: { endsAt: number; totalMs: number }) {
  const [style] = useState(() => ({ animationDuration: `${totalMs}ms`, animationDelay: `-${Math.max(0, totalMs - (endsAt - performance.now()))}ms` }));
  return <i style={style} />;
}

/** Cover art, or a drawn record when the service has none. */
export function Art({ url, spin }: { url: string | null; spin?: boolean }) {
  return url ? <img className="art" src={url} alt="" /> : <div className={`art record ${spin ? "spin" : ""}`} aria-hidden="true" />;
}
