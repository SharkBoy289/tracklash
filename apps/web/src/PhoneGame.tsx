import type { Reply, RoomView, SearchHit } from "@tracklash/protocol";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Art, Countdown } from "./Countdown.tsx";
import { CrowdButtons } from "./Crowd.tsx";
import { CHAMPION_AT, chips, openers } from "./show.ts";
import { Tonight } from "./Tonight.tsx";
import { nameAt, OPENER_NAMES_AT } from "./sounds.ts";
import { HostControls } from "./HostControls.tsx";
import { errorText } from "./messages.ts";
import { Suspects } from "./Modes.tsx";
import { Preview, StartSlider } from "./Preview.tsx";
import { forgetShare, sharedLink } from "./share.ts";
import { pausedText, soundPaused } from "./recovery.ts";
import { useDemo } from "./useTunes.ts";
import { ask, type RoomSocket } from "./useRoom.ts";

export type Run = (request: Promise<unknown>) => Promise<boolean>;
const MEDALS = ["🥇", "🥈", "🥉"];

function Write({ view, socket, run }: { view: RoomView; socket: RoomSocket; run: Run }) {
  const wrote = view.you!.wrote;
  const [text, setText] = useState(wrote ?? "");
  const [editing, setEditing] = useState(wrote === null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (await run(socket.timeout(5000).emitWithAck("player:write", { text }))) setEditing(false);
  };
  if (!editing) return <><h1>Got it!</h1><p className="big">"{wrote}"</p><button className="quiet" onClick={() => setEditing(true)}>Change it</button></>;
  return (
    <form onSubmit={submit}>
      <label>Write a prompt your friends answer with a song
        <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={90} rows={3} required placeholder="The song for walking into the wrong classroom" />
      </label>
      <p>When yours comes up, your vote counts double.</p>
      <button className="cta">Send it</button>
    </form>
  );
}

const isLink = (text: string) => /https?:\/\/|\bspotify:[a-z]+:/i.test(text);

/** Phones may throw the page away while somebody listens in the Spotify app, so the song they were on is kept. */
function useDraft(key: string) {
  const [song, setSong] = useState<SearchHit | null>(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem("tracklash:draft") ?? "null") as { key: string; song: SearchHit } | null;
      return saved?.key === key ? saved.song : null;
    } catch {
      return null;
    }
  });
  const keep = useCallback((next: SearchHit | null) => {
    setSong(next);
    try {
      sessionStorage.setItem("tracklash:draft", JSON.stringify({ key, song: next }));
    } catch { /* Private browsing: it just isn't kept. */ }
  }, [key]);
  return [song, keep] as const;
}

function PickSong({ socket, run, draftKey, duel }: { socket: RoomSocket; run: Run; draftKey: string; duel?: number }) {
  const demo = useDemo();
  const [query, setQuery] = useState(() => sharedLink() ?? "");
  useEffect(forgetShare, []);
  const [result, setResult] = useState<{ query: string; hits: SearchHit[]; problem: string | null } | null>(null);
  const [chosen, setChosen] = useDraft(draftKey);
  /** Null until the slider moves, so the game can fit the start to the clip. */
  const [start, setStart] = useState<{ uri: string; ms: number } | null>(null);
  const startMs = start && start.uri === chosen?.uri ? start.ms : null;
  const [busy, setBusy] = useState(false);
  const latest = useRef(0);
  /** Coming back from the Spotify app reconnects. Ask again, because the first try may have gone nowhere. */
  const [visits, setVisits] = useState(0);
  useEffect(() => {
    const again = () => setVisits((n) => n + 1);
    socket.on("connect", again);
    return () => void socket.off("connect", again);
  }, [socket]);
  /** Only on HTTPS. On home Wi-Fi people use the keyboard's own paste. */
  const canPaste = typeof navigator.clipboard?.readText === "function";

  useEffect(() => {
    const q = query.trim();
    const mine = ++latest.current;
    if (q.length < 2) return;
    const timer = setTimeout(async () => {
      const reply = await ask<SearchHit[]>(socket.timeout(8000).emitWithAck("player:search", { query: q }));
      if (latest.current !== mine) return;
      const only = reply.ok ? reply.data[0] : undefined;
      // A pasted link means exactly one song, so there is nothing to choose from.
      if (only?.allowed && isLink(q)) {
        setQuery("");
        return setChosen(only);
      }
      setResult({ query: q, hits: reply.ok ? reply.data : [], problem: reply.ok ? null : errorText[reply.error] });
    }, isLink(q) ? 0 : 400);
    return () => clearTimeout(timer);
  }, [query, socket, visits, setChosen]);

  if (chosen) {
    const lock = async () => {
      setBusy(true);
      if (!(await run(socket.timeout(8000).emitWithAck("player:pick", { uri: chosen.uri, ...(startMs !== null && { startMs }), duel })))) setChosen(null);
      setBusy(false);
    };
    return (
      <div className="confirm">
        <Art url={chosen.artUrl} />
        <h2>{chosen.title}</h2>
        <p>{chosen.artist}</p>
        <Preview uri={chosen.uri} />
        <StartSlider song={chosen} value={startMs ?? chosen.startMs} onChange={(ms) => setStart({ uri: chosen.uri, ms })} />
        <button className="cta" disabled={busy} onClick={lock}>Lock it in</button>
        <button className="quiet" disabled={busy} onClick={() => setChosen(null)}>Back to search</button>
        <p>You can't change it after this.</p>
      </div>
    );
  }
  // Never show results for an older search: they would sit right under a tapping thumb.
  const typed = query.trim();
  const shown = typed.length >= 2 && result?.query === typed ? result : null;
  return (
    <div className="search">
      <input type="search" aria-label="Search for a song" placeholder={demo ? "Type any song title" : "Song, artist or link"} value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" autoCorrect="off" enterKeyHint="search" />
      {canPaste && !typed && !demo && <button className="quiet" onClick={() => navigator.clipboard.readText().then(setQuery, () => {})}>Paste a Spotify link</button>}
      {!typed && <p>{demo ? "Make one up! The demo invents the song, and a tune to go with it." : "Got the song open in Spotify? Tap Share, then Copy link, and paste it here."}</p>}
      {shown?.problem && <p role="alert" className="error">{shown.problem}</p>}
      {typed.length >= 2 && !shown && <p>{isLink(typed) ? "Opening the link…" : "Searching…"}</p>}
      {shown?.hits.length === 0 && !shown.problem && <p>No songs found. Try fewer words.</p>}
      <ul>
        {shown?.hits.map((t) => (
          <li key={t.uri}>
            <button disabled={!t.allowed} onClick={() => setChosen(t)}>
              <Art url={t.artUrl} />
              <span><b>{t.title}</b>{t.artist}{t.explicit && <em> Explicit{!t.allowed && ", turned off by the host"}</em>}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Ballot({ view, socket, run }: { view: RoomView; socket: RoomSocket; run: Run }) {
  const you = view.you!;
  const ranked = view.round!.final;
  const [chosen, setChosen] = useState(you.ballot);
  const tap = async (song: number) => {
    const next = !ranked ? [song] : chosen.includes(song) ? chosen.filter((s) => s !== song) : [...chosen, song].slice(0, you.ballotSize);
    setChosen(next);
    if (next.length && !(await run(socket.timeout(5000).emitWithAck("player:vote", { songs: next })))) setChosen(you.ballot);
  };
  return (
    <>
      <h2>{ranked ? `Tap your top ${you.ballotSize}, best first` : "Which fits best?"}</h2>
      <ul className="choices">
        {view.songs!.map((s, i) => {
          const at = chosen.indexOf(i);
          const mine = i === you.mySong;
          return (
            <li key={i}>
              <button aria-pressed={at >= 0} disabled={mine} onClick={() => tap(i)}>
                <Art url={s.artUrl} />
                <span><b>{s.title}</b>{mine ? "Your pick" : s.artist}</span>
                {at >= 0 && <strong>{ranked ? MEDALS[at] : "✓"}</strong>}
              </button>
            </li>
          );
        })}
      </ul>
      {you.canGuess && (
        <fieldset>
          <legend>Who wrote this prompt?</legend>
          <div className="suspects">
            {view.players.map((p, i) => p.id !== you.id && (
              <button key={p.id} className={`chip c${i}`} aria-pressed={you.guess === p.id} onClick={() => run(socket.timeout(5000).emitWithAck("player:guess", { authorId: p.id }))}>
                {you.guess === p.id && "✓ "}{p.name}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      {!you.canGuess && view.round!.byPlayer && you.role === "player" && <p>You wrote this one, so your vote counts double. Act natural.</p>}
    </>
  );
}

/** Your own card gets a moment on your phone, just after your name lands on the TV. */
function MyReveal({ view }: { view: RoomView }) {
  const { reveal, players, you } = view;
  const group = openers(view);
  const card = group ? group.find((c) => c.pickedBy === you!.name) : reveal?.cards.at(-1);
  const mine = card !== undefined && you!.role === "player" && card.pickedBy === you!.name;
  const at = group ? OPENER_NAMES_AT : card ? nameAt(chips(card)) : 0;
  useEffect(() => {
    if (!mine) return;
    const timer = setTimeout(() => navigator.vibrate?.(60), at * 1000);
    return () => clearTimeout(timer);
  }, [mine, at]);
  const caught = card?.fooled && card.votes.some((v) => v.name === you!.name);
  if (caught) return <p className="big yours-line" style={{ animationDelay: `${at}s` }}>You knew it! +{100 * view.round!.multiplier}</p>;
  if (card?.fooled?.includes(you!.name)) return <p className="big yours-line" style={{ animationDelay: `${at}s` }}>They got you.</p>;
  if (!mine) return null;
  const voters = card.votes.map((v) => v.name);
  const line = reveal!.kind === "walkover" ? "The only song in. That counts." : card.fooled ? (card.sweep ? "You fooled everybody." : card.fooled.length ? `You fooled ${card.fooled.join(", ")}.` : voters.length ? "Everybody knew." : "Nobody even tried.") : card.sweep ? "Everyone. Literally everyone." : card.points === 0 ? "The TV loved it." : voters.length ? `Thank ${voters.join(", ")}.` : "The audience is with you.";
  return (
    <div className={`yours c${players.findIndex((p) => p.id === you!.id)}`} data-testid="yours" style={{ animationDelay: `${at}s` }}>
      <p className="big">That was you.</p>
      <p className="score">+{card.points}</p>
      <p>{line}</p>
    </div>
  );
}

/** Everybody has one vote. The song ends when more than half want that. */
function SkipVote({ view, onSkip }: { view: RoomView; onSkip: () => void }) {
  const { votes, needed } = view.playing!.skip;
  return (
    <div className="skip-vote">
      <button className="quiet" disabled={view.you!.skipped} aria-describedby="skip-count" onClick={onSkip}>{view.you!.skipped ? "You voted to skip ✓" : "Vote to skip"}</button>
      <p id="skip-count" role="status">{votes ? `${votes} of ${needed} votes` : needed === 1 ? "Takes 1 vote" : `Takes ${needed} votes`}</p>
    </div>
  );
}

export function PhoneGame({ view, endsAt, socket }: { view: RoomView; endsAt: number | null; socket: RoomSocket }) {
  const [error, setError] = useState<string | null>(null);
  const you = view.you!;
  const { phase, round } = view;
  const player = you.role === "player";
  useEffect(() => setError(null), [phase, round?.number]);

  const run: Run = async (request) => {
    setError(null);
    const reply = await ask(request as Promise<Reply<unknown>>);
    if (!reply.ok) setError(errorText[reply.error]);
    return reply.ok;
  };
  /** Straight into a new game. If somebody left and there are too few players, it stops in the lobby. */
  const replay = async () => {
    if (await run(socket.timeout(5000).emitWithAck("player:again"))) await run(socket.timeout(5000).emitWithAck("player:start"));
  };
  const vipButton = (label: string, event: "player:next" | "player:again", cls = "quiet") =>
    you.isVip && !view.paused && <button className={cls} onClick={() => run(socket.timeout(5000).emitWithAck(event))}>{label}</button>;
  const myScore = view.players.find((p) => p.id === you.id)?.score ?? 0;
  const task = you.tasks?.find((t) => !t.locked);
  const rank = view.players.filter((p) => (p.score ?? 0) > myScore).length + 1;

  return (
    <>
      <header>
        <span>{you.name}{!player && " · audience"}</span>
        {["write", "pick", "vote"].includes(phase) && <Countdown endsAt={endsAt} />}
      </header>
      {view.paused && (
        <p className="paused" role="status">{pausedText(view)}{!you.isVip && !soundPaused(view) && ` ${view.players.find((p) => p.isVip)?.name} can continue.`}</p>
      )}
      {round && !(view.settings.mode === "clash" && !round.final && ["prompt", "pick"].includes(phase)) && ["prompt", "pick", "listen", "vote"].includes(phase) && <p className="phone-prompt">{round.text}</p>}
      {/* Above the content: on a phone, the bottom of the page is under the keyboard. */}
      {error && <p role="alert" className="error">{error}</p>}

      {phase === "write" && (player ? <Write view={view} socket={socket} run={run} /> : <p className="big">The players are writing prompts.</p>)}
      {phase === "prompt" && <p className="big">{view.settings.mode === "clash" && !round!.final ? "Two prompts are coming. Look here, not at the TV." : "Get ready to pick a song…"}</p>}
      {phase === "pick" && (!player ? <p className="big">{view.settings.mode === "who" ? "The players are picking. Then try to guess who picked what." : "The players are picking. You vote next."}</p>
        : you.tasks ? (task
          ? <><p>Prompt {you.tasks.indexOf(task) + 1} of {you.tasks.length}. {you.tasks.indexOf(task) ? "A new rival for this one." : "One rival got the same prompt."}</p><p className="phone-prompt">{task.text}</p><PickSong key={`${round!.number} ${task.duel}`} draftKey={`${view.code} ${round!.number} ${task.text}`} duel={task.duel} socket={socket} run={run} /></>
          : <div className="confirm"><h2>Locked in ✓</h2>{you.tasks.map((t) => <p key={t.duel}><b>{t.locked!.title}</b><br />{t.text}</p>)}</div>)
        : you.locked ? <div className="confirm"><Art url={you.locked.artUrl} /><h2>Locked in ✓</h2><p>{you.locked.title}</p><p>{you.locked.artist}</p></div>
        : <PickSong key={round!.number} draftKey={`${view.code} ${round!.number} ${round!.text}`} socket={socket} run={run} />)}
      {phase === "listen" && <><h1>Listen up</h1><p className="big">Song {view.playing!.number} of {view.playing!.total}: {view.playing!.title}</p>{view.playing!.stage === "clip" && !view.paused && <><CrowdButtons socket={socket} /><SkipVote view={view} onSkip={() => run(socket.timeout(5000).emitWithAck("player:skip"))} /></>}{vipButton("Skip now, as the host", "player:next")}</>}
      {phase === "vote" && (view.settings.mode === "who"
        ? (player ? <Suspects view={view} socket={socket} run={run} /> : <p className="big">The players are locking in their guesses. Say yours out loud.</p>)
        : view.duel && you.mySong !== null ? <><h1>You're up</h1><p className="big">The others are choosing between you and your rival. Look innocent.</p></>
        : <Ballot key={`${round!.number} ${view.duel?.number}`} view={view} socket={socket} run={run} />)}
      {phase === "reveal" && <><h1>Look at the TV</h1><MyReveal key={view.reveal?.cards.length} view={view} />{vipButton("Next", "player:next")}</>}
      {phase === "scores" && <>{player && <><h1>{view.players.find((p) => p.id === you.id)?.score} points</h1><p className="big">You're #{rank}</p></>}{vipButton("Next round", "player:next")}</>}
      {you.isVip && phase !== "winner" && <HostControls view={view} socket={socket} />}
      {phase === "winner" && (
        <>
          <div className="late" style={{ animationDelay: `${CHAMPION_AT}s` }}><h1>{view.champions?.includes(you.name) ? "You won!" : "Good game"}</h1></div>
          {player && <p className="big">{view.players.find((p) => p.id === you.id)?.score} points</p>}
          {you.isVip ? <><button className="cta" onClick={replay}>Same players, go again</button>{vipButton("Back to the lobby", "player:again")}</> : <p>The VIP can start another game.</p>}
          <Tonight songs={view.tonight ?? []} />
        </>
      )}
    </>
  );
}
