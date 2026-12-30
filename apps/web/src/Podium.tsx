import type { RoomView } from "@tracklash/protocol";
import type { ReactNode } from "react";
import { Confetti } from "./Confetti.tsx";
import { captionFor, CHAMPION_AT } from "./show.ts";
import { Art } from "./Countdown.tsx";
import { Emblem } from "./Emblem.tsx";

/** One song most people loved, and one nobody voted for. Both get a moment. */
export function awards(tonight: NonNullable<RoomView["tonight"]>, mode: RoomView["settings"]["mode"] = "classic") {
  const played = tonight.filter((s) => !s.failed);
  if (mode === "who") {
    const most = (key: "votes" | "fooled") => played.reduce<(typeof played)[number] | null>((best, s) => (s[key] > (best?.[key] ?? 0) ? s : best), null);
    return { favorite: most("fooled"), bravest: most("votes") };
  }
  const favorite = played.reduce<(typeof played)[number] | null>((best, s) => (s.votes > (best?.votes ?? 0) ? s : best), null);
  const bravest = played.findLast((s) => s.votes === 0 && s.points === 0) ?? null;
  return { favorite, bravest };
}

/** Champions first, then everybody else by score. People who tie share a step. */
export function steps(view: RoomView) {
  const winners = view.champions ?? [];
  const rest = view.players.map((p, seat) => ({ ...p, seat, score: p.score ?? 0 }));
  const first = rest.filter((p) => winners.includes(p.name));
  const others = rest.filter((p) => !winners.includes(p.name)).sort((a, b) => b.score - a.score);
  const groups = first.length ? [first] : [];
  for (const p of others) {
    const last = groups.at(-1);
    if (last && last !== first && last[0]!.score === p.score) last.push(p);
    else groups.push([p]);
  }
  return groups;
}

export function Podium({ view, children }: { view: RoomView; children?: ReactNode }) {
  const names = view.champions ?? [];
  const tiebreak = names.length === 1 && (view.players.filter((p) => p.score === view.players.find((x) => x.name === names[0])?.score).length > 1);
  const caption = tiebreak ? "Same score. It came down to the tiebreaker." : captionFor(view);
  const { favorite, bravest } = awards(view.tonight ?? [], view.settings.mode);
  const titles = view.settings.mode === "who" ? ["Best disguise", "Open book"] : ["Crowd favorite", "Bravest pick"];
  const all = steps(view);
  // A step has room for two names. Bigger ties, and people without points, are listed below instead.
  const fits = all.findIndex((g, i) => i > 0 && (i > 2 || g.length > 2 || g[0]!.score === 0));
  const top = names.length ? all.slice(0, fits < 0 ? all.length : fits) : [];
  const below = all.slice(top.length).flat();
  const at = (s: number) => ({ animationDelay: `${s}s` });
  // Middle step for the winner, second on the left, third on the right, like a real podium.
  const order = [1, 0, 2].filter((i) => top[i]);
  return (
    <main className="tv game over">
      {names.length > 0 && <div className="late" style={at(CHAMPION_AT)}><Confetti /></div>}
      <div className="stage podium-stage">
        {names.length > 0 && <p className="big drumroll" style={at(CHAMPION_AT)}>And tonight's winner is…</p>}
        <div className="late slam-in" style={at(CHAMPION_AT)}>
          <p className="big">{names.length > 1 ? "It's a tie!" : names.length ? "Tonight's winner" : "Nobody scored a single point"}</p>
          <h1 className="headline champ" data-testid="champion">{names.length ? names.join(" & ") : "Wow."}</h1>
          {caption && <p className="caption">{caption}</p>}
        </div>
        <ol className="podium" data-testid="podium">
          {order.map((i) => (
            <li key={i} className={`step step${i + 1} ${top[i]!.length > 1 ? "shared" : ""}`} style={at(i === 0 ? CHAMPION_AT : i === 1 ? 1.3 : 0.5)}>
              {top[i]!.length < 3 && top[i]!.map((p) => <span key={p.id} className={`chip c${p.seat}`}><Emblem of={p} />{p.name}</span>)}
              <b>{top[i]![0]!.score}</b>
            </li>
          ))}
        </ol>
        {below.length > 0 && <p className="below late" style={at(4)}>{below.map((p) => (p.score ? `${p.name} ${p.score}` : p.name)).join("  ·  ")}</p>}
        <div className="awards">
          {([[titles[0], favorite, 5], [titles[1], bravest, 6.5]] as const).map(([title, song, when]) => song && (
            <div key={title} className="award late slam-in" style={at(when)}>
              <Art url={song.artUrl} />
              <p><small>{title}</small><b>{song.title}</b>{song.pickedBy}</p>
            </div>
          ))}
        </div>
        {children && <div className="next-game late" style={at(7)}>{children}</div>}
      </div>
    </main>
  );
}
