import { DEFAULT_SETTINGS, type RoomView } from "@tracklash/protocol";
import { useEffect, useRef } from "react";
import { duration } from "./show.ts";

type Settings = RoomView["settings"];

function Choice({ label, value, options, name, onChange }: { label: string; value: number | null; options: (number | null)[]; name: (n: number | null) => string; onChange: (n: number | null) => void }) {
  return (
    <label>{label}
      <select value={value ?? ""} onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}>
        {options.map((o) => <option key={o} value={o ?? ""}>{name(o)}</option>)}
      </select>
    </label>
  );
}
const seconds = (n: number | null) => duration(n!);

export function VipSettings({ view, onChange }: { view: RoomView; onChange: (s: Settings) => void }) {
  const s = view.settings;
  // Two quick changes: the second must not undo the first while the server's answer is on its way.
  const latest = useRef(s);
  useEffect(() => {
    latest.current = s;
  }, [s]);
  const send = (next: Settings) => {
    latest.current = next;
    onChange(next);
  };
  const set = (change: Partial<Settings>) => send({ ...latest.current, ...change });
  const usual = { ...DEFAULT_SETTINGS, mode: s.mode, pack: s.pack };
  const changed = (Object.keys(usual) as (keyof Settings)[]).some((k) => s[k] !== usual[k]);
  return (
    <div className="settings">
      <label>Game
        <select value={s.mode} onChange={(e) => set({ mode: e.target.value as Settings["mode"] })}>
          <option value="classic">Classic: best song wins</option>
          <option value="player_prompts">We write the prompts</option>
          <option value="who">Who picked it?</option>
          <option value="clash">Head to head</option>
        </select>
      </label>
      <label>Prompts and songs
        <select value={s.pack} onChange={(e) => set({ pack: e.target.value as Settings["pack"] })}>
          <option value="family">Family</option>
          <option value="spicy">Spicy (18+)</option>
        </select>
      </label>
      <div className="pair">
        <Choice label="Song length" value={s.clipSeconds} options={[null, 10, 15, 20, 25, 30, 45, 60]} name={(n) => (n === null ? "Automatic" : seconds(n))} onChange={(clipSeconds) => set({ clipSeconds })} />
        <Choice label="Time to pick" value={s.pickSeconds} options={[30, 45, 60, 75, 90, 120, 180, 300]} name={seconds} onChange={(n) => set({ pickSeconds: n! })} />
      </div>
      <details className="advanced">
        <summary>Advanced</summary>
        <div>
          <div className="pair">
            <Choice label="Time to vote" value={s.voteSeconds} options={[10, 15, 20, 30, 45, 60, 90, 120]} name={seconds} onChange={(n) => set({ voteSeconds: n! })} />
            {s.mode === "player_prompts" && <Choice label="Time to write" value={s.writeSeconds} options={[30, 60, 90, 120, 180, 300]} name={seconds} onChange={(n) => set({ writeSeconds: n! })} />}
            {(s.mode === "classic" || s.mode === "who") && <Choice label="Rounds" value={s.rounds} options={[null, 2, 3, 4, 5, 6, 7, 8]} name={(n) => (n === null ? "Automatic" : String(n))} onChange={(rounds) => set({ rounds })} />}
          </div>
          <label className="check"><input type="checkbox" checked={s.slowScreens} onChange={(e) => set({ slowScreens: e.target.checked })} /> Keep each TV screen up longer</label>
          <label className="check"><input type="checkbox" checked={s.effects} onChange={(e) => set({ effects: e.target.checked })} /> Sound effects (chimes, drumrolls, countdown)</label>
          <p className="fine">Automatic songs play 20 to 35 seconds, shorter with more players. The final and Head to head play shorter clips. Everybody finished? Then the game moves on early.</p>
          <button type="button" className="quiet" disabled={!changed} onClick={() => send(usual)}>Back to normal</button>
        </div>
      </details>
    </div>
  );
}
