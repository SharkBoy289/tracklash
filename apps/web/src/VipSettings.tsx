import { DEFAULT_SETTINGS, LIMITS, PACKS, THEMES, type RoomView } from "@tracklash/protocol";
import { useEffect, useRef, useState } from "react";
import { PACK_NAMES } from "./show.ts";

type Settings = RoomView["settings"];

type Setting = keyof typeof LIMITS;

/** A number people can type, with buttons for small steps. An empty box means "the game decides", where that is allowed. */
function NumberBox({ label, setting, step, from, value, onChange }: { label: string; setting: Setting; step: number; from?: number; value: number | null; onChange: (n: number | null) => void }) {
  const [min, max] = LIMITS[setting];
  const [draft, setDraft] = useState<string | null>(null);
  const clamp = (n: number) => Math.min(max, Math.max(min, Math.round(n)));
  const save = (text: string) => {
    setDraft(null);
    const next = text.trim() === "" ? (from === undefined ? value : null) : clamp(Number(text));
    if (next !== value) onChange(next);
  };
  const now = draft ? clamp(Number(draft)) : value;
  const move = (by: number) => {
    setDraft(null);
    onChange(now === null ? from! : clamp(now + by));
  };
  return (
    <div className="number" role="group" aria-label={label}>
      <div className="number-head">
        <label htmlFor={`set-${setting}`}>{label}</label>
        {from !== undefined && value !== null && <button type="button" className="auto" aria-label={`${label}: automatic`} onClick={() => onChange(null)}>Auto</button>}
      </div>
      <div className="stepper">
        <button type="button" aria-label={`Less: ${label}`} disabled={now !== null && now <= min} onClick={() => move(-step)}>−</button>
        <input id={`set-${setting}`} inputMode="numeric" autoComplete="off" maxLength={3} placeholder="Auto" value={draft ?? value ?? ""}
          onFocus={(e) => e.target.select()} onChange={(e) => setDraft(e.target.value.replace(/\D/g, ""))}
          onBlur={() => draft !== null && save(draft)} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
        <button type="button" aria-label={`More: ${label}`} disabled={now !== null && now >= max} onClick={() => move(step)}>+</button>
      </div>
    </div>
  );
}
const THEME_NAMES: Record<Settings["theme"], string> = { party: "Party", neon: "Neon", jungle: "Jungle", sunset: "Sunset", vinyl: "Vinyl" };

export function VipSettings({ view, onChange }: { view: RoomView; onChange: (s: Settings) => void }) {
  // Changes show at once, and the next message from the server confirms them.
  const [s, setS] = useState(view.settings);
  // Two quick changes: the second must not undo the first while the server's answer is on its way.
  const latest = useRef(s);
  useEffect(() => {
    latest.current = view.settings;
    setS(view.settings);
  }, [view.settings]);
  const send = (next: Settings) => {
    latest.current = next;
    setS(next);
    onChange(next);
  };
  const set = (change: Partial<Settings>) => send({ ...latest.current, ...change });
  const usual = { ...DEFAULT_SETTINGS, mode: s.mode, pack: s.pack, theme: s.theme };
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
          {PACKS.map((p) => <option key={p} value={p}>{PACK_NAMES[p]}</option>)}
        </select>
      </label>
      <div className="pair">
        <NumberBox label="Song seconds" setting="clipSeconds" step={5} from={20} value={s.clipSeconds} onChange={(clipSeconds) => set({ clipSeconds })} />
        <NumberBox label="Pick seconds" setting="pickSeconds" step={15} value={s.pickSeconds} onChange={(n) => set({ pickSeconds: n! })} />
      </div>
      <fieldset className="themes">
        <legend>Colors</legend>
        {THEMES.map((t) => (
          <label key={t} data-theme={t} title={THEME_NAMES[t]}>
            <input type="radio" name="theme" aria-label={THEME_NAMES[t]} checked={s.theme === t} onChange={() => set({ theme: t })} />
          </label>
        ))}
      </fieldset>
      <details className="advanced">
        <summary>Advanced</summary>
        <div>
          <div className="pair">
            <NumberBox label="Vote seconds" setting="voteSeconds" step={5} value={s.voteSeconds} onChange={(n) => set({ voteSeconds: n! })} />
            {s.mode === "player_prompts" && <NumberBox label="Write seconds" setting="writeSeconds" step={15} value={s.writeSeconds} onChange={(n) => set({ writeSeconds: n! })} />}
            {(s.mode === "classic" || s.mode === "who") && <NumberBox label="Rounds" setting="rounds" step={1} from={4} value={s.rounds} onChange={(rounds) => set({ rounds })} />}
          </div>
          <label className="check"><input type="checkbox" checked={s.explicit} onChange={(e) => set({ explicit: e.target.checked })} /> Allow explicit songs</label>
          <label className="check"><input type="checkbox" checked={s.slowScreens} onChange={(e) => set({ slowScreens: e.target.checked })} /> Keep each TV screen up longer</label>
          <label className="check"><input type="checkbox" checked={s.effects} onChange={(e) => set({ effects: e.target.checked })} /> Sound effects (chimes, drumrolls, countdown)</label>
          <p className="fine">On Auto, songs play 20 seconds, or 15 with more than four players. The final and Head to head play shorter clips. Everybody finished? Then the game moves on early.</p>
          <button type="button" className="quiet" disabled={!changed} onClick={() => send(usual)}>Back to normal</button>
        </div>
      </details>
    </div>
  );
}
