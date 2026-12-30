import { REACTIONS, type Reaction } from "@tracklash/protocol";
import { useEffect, useRef, useState } from "react";
import type { RoomSocket } from "./useRoom.ts";

const FACES = { fire: "🔥", love: "❤️", dance: "💃", clap: "👏", laugh: "😂", shock: "😱", cry: "😭", sleep: "😴" } as const;
const FLIGHT_MS = 1_400, MAX_FLYING = 24;

/** Taps from the phones float up the TV while a song plays. No names and no counts, so they can't decide the vote. */
export function Crowd({ socket }: { socket: RoomSocket }) {
  const [flying, setFlying] = useState<{ key: number; face: string; left: number }[]>([]);
  const [loud, setLoud] = useState(false);
  const next = useRef(0);
  useEffect(() => {
    const timers = new Set<ReturnType<typeof setTimeout>>();
    let recent: number[] = [];
    const later = (ms: number, run: () => void) => {
      const timer = setTimeout(() => { timers.delete(timer); run(); }, ms);
      timers.add(timer);
    };
    const show = ({ kind }: Reaction) => {
      if (kind === "poke") return;
      const key = next.current++;
      setFlying((all) => [...all.slice(1 - MAX_FLYING), { key, face: FACES[kind], left: 4 + ((key * 37) % 92) }]);
      later(FLIGHT_MS, () => setFlying((all) => all.filter((f) => f.key !== key)));
      const now = performance.now();
      recent = [...recent.filter((t) => now - t < 1_000), now];
      if (recent.length >= 10) {
        setLoud(true);
        recent = [];
        later(400, () => setLoud(false));
      }
    };
    socket.on("reaction", show);
    return () => {
      socket.off("reaction", show);
      timers.forEach(clearTimeout);
    };
  }, [socket]);
  return <div className={`crowd-air ${loud ? "loud" : ""}`} aria-hidden="true">{flying.map((f) => <i key={f.key} style={{ left: `${f.left}%` }}>{f.face}</i>)}</div>;
}

export function CrowdButtons({ socket }: { socket: RoomSocket }) {
  return (
    <div className="crowd-buttons">
      <p>Make some noise. Quietly.</p>
      {REACTIONS.map((kind) => kind !== "poke" && (
        <button key={kind} aria-label={kind} onClick={() => socket.volatile.emit("player:react", { kind })}>{FACES[kind]}</button>
      ))}
    </div>
  );
}

export function PokeButton({ socket }: { socket: RoomSocket }) {
  return <button className="poke" onClick={() => { navigator.vibrate?.(15); socket.volatile.emit("player:react", { kind: "poke" }); }}>Poke the TV</button>;
}

/** Hops the seats that were poked. Three at once make the whole lobby jump. Works on the page directly, so quick taps never wait for a redraw. */
export function usePokes(socket: RoomSocket, sound: (seat: number | "all") => void) {
  const play = useRef(sound);
  useEffect(() => { play.current = sound; });
  useEffect(() => {
    let recent: { seat: number; at: number }[] = [];
    const hop = (el: Element) => {
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      el.animate([{ transform: "none" }, { transform: "translateY(-14px) scale(1.04, 0.98)" }, { transform: "scale(1.03, 0.92)" }, { transform: "none" }], { duration: 300, easing: "ease-out" });
    };
    const poke = ({ kind, seat }: Reaction) => {
      if (kind !== "poke" || seat === null) return;
      const seats = document.querySelectorAll("[data-testid=seat]");
      const at = performance.now();
      recent = [...recent.filter((p) => at - p.at < 500 && p.seat !== seat), { seat, at }];
      if (recent.length >= 3) {
        recent = [];
        seats.forEach(hop);
        return play.current("all");
      }
      const el = seats[seat];
      if (el) hop(el);
      play.current(seat);
    };
    socket.on("reaction", poke);
    return () => void socket.off("reaction", poke);
  }, [socket]);
}
