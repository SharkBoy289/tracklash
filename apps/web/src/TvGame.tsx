import type { RevealCard, RoomView } from "@tracklash/protocol";
import { useEffect, useState, type ReactNode } from "react";
import { Board } from "./Board.tsx";
import { Art, Countdown, Progress, useSecondsLeft } from "./Countdown.tsx";
import { AllIn, RoundCard, Takeover, Words } from "./Moments.tsx";
import { DuelCard, Verdict } from "./Modes.tsx";
import { Podium } from "./Podium.tsx";
import { soundPaused } from "./recovery.ts";
import { Emblem } from "./Emblem.tsx";
import { captionFor, chips, everyoneIn, openers } from "./show.ts";
import { nameAt, OPENER_NAMES_AT, pointsAt } from "./sounds.ts";

const MEDALS = ["", "🥇", "🥈", "🥉"];

function Seats({ view, hurry }: { view: RoomView; hurry: boolean }) {
  return (
    <ul className="chips">
      {view.players.map((p, i) => !p.removed && (
        <li key={p.id} className={`chip c${i} ${p.done ? "done" : ""} ${p.connected ? "" : "away"} ${hurry && !p.done ? "nervous" : ""}`}>{p.done && "✓ "}<Emblem of={p} />{p.name}</li>
      ))}
    </ul>
  );
}

function Votes({ card }: { card: RevealCard }) {
  return (
    <p className="votes">
      {card.votes.map((v, i) => <span key={v.name} style={{ animationDelay: `${0.3 + i * 0.15}s` }}>{MEDALS[card.votes.some((x) => x.rank > 1) ? v.rank : 0]}{v.name}{v.double && " ×2"}</span>)}
      {card.audienceRank !== null && <span style={{ animationDelay: `${0.3 + card.votes.length * 0.15}s` }}>👥 Audience</span>}
    </p>
  );
}

function Author({ view, at }: { view: RoomView; at: number }) {
  const author = view.reveal!.author;
  if (!author) return null;
  return <p className="big author" style={{ animationDelay: `${at}s` }}>{author.name} wrote that prompt. {author.guessedBy.length ? `${author.guessedBy.join(", ")} knew it (+50)` : "Nobody guessed it."}</p>;
}

/** Songs nobody voted for, all on one card, so it stays quick and kind. */
function OpeningActs({ view, cards }: { view: RoomView; cards: RevealCard[] }) {
  return (
    <div className="stage" data-testid="opening-acts">
      <h1 className="headline small">{view.reveal!.hidden ? "The opening acts" : "Nobody voted"}</h1>
      <ul className="openers">
        {cards.map((c, i) => (
          <li key={i} style={{ animationDelay: `${i * 0.08}s` }}>
            <Art url={c.artUrl} />
            <b>{c.title}</b>
            <span className={`chip done c${view.players.findIndex((p) => p.name === c.pickedBy)}`} style={{ animationDelay: `${OPENER_NAMES_AT}s` }}><Emblem of={view.players.find((p) => p.name === c.pickedBy)} />{c.pickedBy}</span>
          </li>
        ))}
      </ul>
      <Author view={view} at={2.4} />
      <svg className="tumbleweed" viewBox="-50 -50 100 100" aria-hidden="true">
        {[0, 25, 50, 75, 100, 125, 150].map((r) => <ellipse key={r} rx="46" ry={18 + (r % 4) * 9} transform={`rotate(${r}) translate(${(r % 3) * 3 - 3} 0)`} />)}
      </svg>
    </div>
  );
}

function Reveal({ view }: { view: RoomView }) {
  const reveal = view.reveal!;
  if (reveal.kind === "no_picks") return <div className="stage"><h1 className="headline">Nobody? Really?</h1><p className="big">No songs, no points. On we go.</p></div>;
  const group = openers(view);
  if (group) return <OpeningActs view={view} cards={group} />;
  const card = reveal.cards.at(-1)!;
  const seat = view.players.findIndex((p) => p.name === card.pickedBy);
  return (
    <div className="stage" key={reveal.cards.length}>
      <div className="reveal-card" data-testid="reveal-card">
        <Art url={card.artUrl} />
        <div>
          <h1>{card.title}</h1>
          <p className="big">{card.artist}</p>
          <p className="picker">picked by <b className={`c${seat}`}><span style={{ animationDelay: `${nameAt(chips(card))}s` }}><Emblem of={view.players[seat]} />{card.pickedBy}</span><i style={{ animationDelay: `${nameAt(chips(card))}s` }} /></b></p>
          {reveal.kind === "walkover" ? <p>The only song in. Wins by default.</p> : card.fooled ? <Verdict card={card} /> : <Votes card={card} />}
          <p className="points" style={{ animationDelay: `${pointsAt(chips(card))}s` }}>+{card.points}{card.sweep && <span className="sweep">{card.fooled ? "FOOLED!" : <><i>TRAC</i>KLASH!</>}</span>}</p>
        </div>
      </div>
      <Author view={view} at={pointsAt(chips(card)) + (card.sweep ? 2.7 : 1.6)} />
    </div>
  );
}

/** `next` holds the buttons for after the game. */
export function TvGame({ view, endsAt, next }: { view: RoomView; endsAt: number | null; next?: ReactNode }) {
  const { round, phase, playing, players } = view;
  const left = useSecondsLeft(["write", "pick", "vote"].includes(phase) ? endsAt : null);
  const hurry = left !== null && left <= 10;
  // Remembers the last scoreboard, so the next one can show who overtook whom.
  const [lastBoard, setLastBoard] = useState<Record<string, number> | null>(null);
  useEffect(() => {
    if (phase !== "scores") return;
    return () => setLastBoard(Object.fromEntries(players.map((p) => [p.id, p.score ?? 0])));
  }, [phase, players]);
  const clash = view.settings.mode === "clash" && !round?.final;
  const duelIntro = view.duel && playing?.stage === "card" && playing.number === 1;
  const vip = view.players.find((p) => p.isVip)?.name ?? "the VIP";
  const caption = captionFor(view);
  const waiting = view.players.filter((p) => !p.removed && !p.done);
  const callout = view.duel || waiting.length === 0 || waiting.length > 2 ? ""
    : waiting.every((p) => !p.connected) ? `Waiting for ${waiting.map((p) => `${p.name}'s phone`).join(" and ")}`
    : hurry ? `${waiting.map((p) => p.name).join(" and ")}, no pressure. Some pressure.`
    : `Waiting for ${waiting.map((p) => p.name).join(" and ")}`;

  if (phase === "winner") return <Podium view={view}>{next}</Podium>;
  return (
    <main className="tv game">
      <header>
        <span>{round ? `${round.final ? "Final round" : `Round ${round.number} of ${round.total}`}${round.multiplier > 1 ? ` · points ×${round.multiplier}` : ""}${view.duel ? ` · duel ${view.duel.number} of ${view.duel.total}` : ""}` : "Your prompts"}</span>
        <span className="mini-code">{view.code}</span>
        {["write", "pick", "vote"].includes(phase) && <Countdown endsAt={endsAt} />}
      </header>

      {phase === "write" && <div className="stage"><h1 className="headline">Write a prompt</h1><p className="big">Your friends have to answer it with a song.</p></div>}
      {(phase === "prompt" || phase === "pick") && (
        <div className="stage">
          {round!.byPlayer && <p className="big">One of you wrote this…</p>}
          <h1 className={`prompt ${round!.text.length > 64 ? "longest" : round!.text.length > 36 ? "long" : ""}`} data-testid="prompt">{phase === "prompt" ? <Words text={round!.text} /> : round!.text}</h1>
          {phase === "pick" && <p className="big">{clash ? "Your prompts are on your phone" : "Find a song on your phone"}</p>}
        </div>
      )}
      {phase === "listen" && playing && duelIntro && <DuelCard key={view.duel!.number} view={view} />}
      {phase === "listen" && playing && !duelIntro && (
        <div className="stage">
          <p className="small-prompt">{round!.text}</p>
          <div className="now" key={playing.number}>
            <Art url={playing.artUrl} spin={playing.stage === "clip" && !view.paused} />
            <div>
              <p>Song {playing.number} of {playing.total}</p>
              <h1>{playing.title}</h1>
              <p className="big">{playing.artist}</p>
            </div>
          </div>
          {playing.stage === "clip" ? <Progress endsAt={endsAt} totalMs={view.phaseMs} /> : <div className="progress" />}
          <p className="skip-count" data-testid="skip-count">{playing.stage === "clip" && playing.skip.votes > 0 && `Skip this song? ${playing.skip.votes} of ${playing.skip.needed} votes`}</p>
        </div>
      )}
      {phase === "vote" && (
        <div className="stage">
          <p className="small-prompt">{round!.text}</p>
          <h1 className="headline small">{view.settings.mode === "who" ? "Who picked what?" : view.duel ? "Which one wins?" : round!.final ? "Rank your top three" : "Which song fits best?"}</h1>
          <ul className="ballot">{view.songs!.map((s, i) => <li key={i}><Art url={s.artUrl} /><span><b>{s.title}</b>{s.artist}</span></li>)}</ul>
        </div>
      )}
      {phase === "reveal" && <Reveal view={view} />}
      {phase === "scores" && <div className="stage"><h1 className="headline small">Scores</h1><Board view={view} before={round!.number === 1 ? {} : lastBoard} />
        {view.favorite && <p className="favorite" data-testid="favorite"><small>Bonus favorite: {view.favorite.text}</small><b>{view.favorite.title}</b> picked by {view.favorite.pickedBy} · {view.favorite.likes} ❤️</p>}
      </div>}
      {phase === "prompt" && <RoundCard key={round!.number} round={round!} mode={view.settings.mode} />}
      {everyoneIn(view) && !view.paused && <AllIn voting={phase === "vote"} />}
      {phase === "reveal" && view.reveal!.cards.at(-1)?.sweep && <Takeover card={view.reveal!.cards.at(-1)!} by={view.players.find((p) => p.name === view.reveal!.cards.at(-1)!.pickedBy)} />}

      {view.paused && !soundPaused(view) && (
        <div className="hold" role="status">
          <p className="headline">{view.paused === "music" ? "No sound" : view.paused === "restart" ? "We're back" : "Paused"}</p>
          <p className="big">{view.paused === "music" ? `Songs aren't playing. Check the speaker, then ${vip} taps Continue.` : view.paused === "restart" ? `Nothing is lost. ${vip} taps Continue when everyone is here.` : `${vip} can continue from their phone`}</p>
        </div>
      )}
      <footer>
        {["write", "pick", "vote"].includes(phase) && <><Seats view={view} hurry={hurry} /><span>{callout}</span></>}
        {caption && <p className="caption" key={caption} style={phase === "reveal" && view.reveal?.cards.length ? { animationDelay: `${(openers(view) ? OPENER_NAMES_AT : nameAt(chips(view.reveal.cards.at(-1)!))) + 0.35}s` } : undefined}>{caption}</p>}
      </footer>
    </main>
  );
}
