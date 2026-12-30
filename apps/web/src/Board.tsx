import type { RoomView } from "@tracklash/protocol";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Emblem } from "./Emblem.tsx";

const COUNT_FROM_MS = 900, COUNT_MS = 800, SWAP_MS = 1_800;

/** The scoreboard. Given the scores from before this round, it counts up and lets the rows overtake each other. */
export function Board({ view, before = null }: { view: RoomView; before?: Record<string, number> | null }) {
  const [start] = useState(() => (before && !matchMedia("(prefers-reduced-motion: reduce)").matches ? before : null));
  const [counted, setCounted] = useState(start ? 0 : 1);
  const [settled, setSettled] = useState(!start);
  const list = useRef<HTMLOListElement>(null);
  const places = useRef(new Map<string, DOMRect>());
  const rowsOnPage = () => [...(list.current?.children ?? [])] as HTMLElement[];

  useEffect(() => {
    if (!start) return;
    const began = performance.now();
    let frame = 0;
    const step = () => {
      const t = performance.now() - began;
      setCounted(Math.min(1, Math.max(0, (t - COUNT_FROM_MS) / COUNT_MS)));
      if (t < SWAP_MS) return void (frame = requestAnimationFrame(step));
      places.current = new Map(rowsOnPage().map((el) => [el.dataset.id!, el.getBoundingClientRect()]));
      setSettled(true);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [start]);

  useLayoutEffect(() => {
    if (!settled) return;
    for (const el of rowsOnPage()) {
      const from = places.current.get(el.dataset.id!);
      const to = el.getBoundingClientRect();
      if (from && (from.top !== to.top || from.left !== to.left)) {
        const climbs = from.left > to.left || (from.left === to.left && from.top > to.top);
        el.style.zIndex = climbs ? "1" : "0";
        el.animate([{ transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${climbs ? 1.06 : 1})` }, { transform: "none" }], { duration: 600, easing: "cubic-bezier(0.3, 1.3, 0.5, 1)" });
      }
    }
  }, [settled]);

  const rows = view.players.map((p, seat) => {
    const now = p.score ?? 0;
    const then = start ? (start[p.id] ?? 0) : now;
    return { ...p, seat, now, then };
  }).sort((a, b) => (settled ? b.now - a.now : b.then - a.then));
  const best = Math.max(0, ...rows.map((r) => r.now));
  return (
    <ol ref={list} className={`board ${rows.length > 4 ? "wide" : ""}`} data-testid="scores">
      {rows.map((p) => (
        <li key={p.id} data-id={p.id} className={`c${p.seat}`}>
          <span>{settled && best > 0 && p.now === best && "👑 "}<Emblem of={p} />{p.name}</span>
          {start && p.now > p.then && <i className="gain">+{p.now - p.then}</i>}
          <b>{Math.round(p.then + (p.now - p.then) * counted)}</b>
        </li>
      ))}
    </ol>
  );
}
