import type { RevealCard, RoomView } from "@tracklash/protocol";
import { Confetti } from "./Confetti.tsx";
import { captionFor } from "./show.ts";
import { pointsAt } from "./sounds.ts";
import { Art, Countdown, Progress } from "./Countdown.tsx";

const MEDALS = ["", "🥇", "🥈", "🥉"];

function Seats({ view }: { view: RoomView }) {
  return (
    <ul className="chips">
      {view.players.map((p, i) => !p.removed && (
        <li key={p.id} className={`chip c${i} ${p.done ? "done" : ""} ${p.connected ? "" : "away"}`}>{p.done && "✓ "}{p.name}</li>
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

function Reveal({ view }: { view: RoomView }) {
  const reveal = view.reveal!;
  if (reveal.kind === "no_picks") return <div className="stage"><h1 className="headline">Nobody? Really?</h1><p className="big">No songs, no points. On we go.</p></div>;
  const card = reveal.cards.at(-1)!;
  return (
    <div className="stage" key={reveal.cards.length}>
      <div className="reveal-card" data-testid="reveal-card">
        <Art url={card.artUrl} />
        <div>
          <h1>{card.title}</h1>
          <p className="big">{card.artist}</p>
          <p className="picker">picked by <b>{card.pickedBy}</b></p>
          {reveal.kind === "walkover" ? <p>The only song in. Wins by default.</p> : <Votes card={card} />}
          <p className="points" style={{ animationDelay: `${pointsAt(card.votes.length)}s` }}>+{card.points}{card.sweep && <span className="sweep">TRACKLASH!</span>}</p>
        </div>
      </div>
      {reveal.author && (
        <p className="big">{reveal.author.name} wrote that prompt. {reveal.author.guessedBy.length ? `${reveal.author.guessedBy.join(", ")} knew it (+50)` : "Nobody guessed it."}</p>
      )}
    </div>
  );
}

function Board({ view }: { view: RoomView }) {
  const rows = view.players.map((p, i) => ({ ...p, seat: i })).sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  return (
    <ol className={`board ${rows.length > 4 ? "wide" : ""}`} data-testid="scores">
      {rows.map((p) => <li key={p.id} className={`c${p.seat}`}><span>{p.name}</span><b>{p.score}</b></li>)}
    </ol>
  );
}

export function TvGame({ view, endsAt }: { view: RoomView; endsAt: number | null }) {
  const { round, phase, playing } = view;
  const vip = view.players.find((p) => p.isVip)?.name ?? "the VIP";
  const caption = captionFor(view);
  const waiting = view.players.filter((p) => p.connected && !p.done);
  const callout = waiting.length > 0 && waiting.length <= 2 ? `Waiting for ${waiting.map((p) => p.name).join(" and ")}` : "";

  if (phase === "winner") {
    const names = view.champions ?? [];
    return (
      <main className="tv game over">
        {names.length > 0 && <Confetti />}
        <div className="stage">
          <p className="big">{names.length > 1 ? "It's a tie!" : names.length ? "Tonight's winner" : "Nobody scored a single point"}</p>
          <h1 className="headline champ" data-testid="champion">{names.length ? names.join(" & ") : "Wow."}</h1>
          {caption && <p className="caption">{caption}</p>}
          <Board view={view} />
        </div>
      </main>
    );
  }
  return (
    <main className="tv game">
      <header>
        <span>{round ? `${round.final ? "Final round" : `Round ${round.number} of ${round.total}`}${round.multiplier > 1 ? ` · points ×${round.multiplier}` : ""}` : "Your prompts"}</span>
        <span className="mini-code">{view.code}</span>
        {["write", "pick", "vote"].includes(phase) && <Countdown endsAt={endsAt} />}
      </header>

      {phase === "write" && <div className="stage"><h1 className="headline">Write a prompt</h1><p className="big">Your friends have to answer it with a song.</p></div>}
      {(phase === "prompt" || phase === "pick") && (
        <div className="stage">
          {round!.byPlayer && <p className="big">One of you wrote this…</p>}
          <h1 className={`prompt ${round!.text.length > 64 ? "longest" : round!.text.length > 36 ? "long" : ""}`} data-testid="prompt">{round!.text}</h1>
          {phase === "pick" && <p className="big">Find a song on your phone</p>}
        </div>
      )}
      {phase === "listen" && playing && (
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
        </div>
      )}
      {phase === "vote" && (
        <div className="stage">
          <p className="small-prompt">{round!.text}</p>
          <h1 className="headline small">{round!.final ? "Rank your top three" : "Which song fits best?"}</h1>
          <ul className="ballot">{view.songs!.map((s, i) => <li key={i}><Art url={s.artUrl} /><span><b>{s.title}</b>{s.artist}</span></li>)}</ul>
        </div>
      )}
      {phase === "reveal" && <Reveal view={view} />}
      {phase === "scores" && <div className="stage"><h1 className="headline small">Scores</h1><Board view={view} /></div>}

      {view.paused && (
        <div className="hold" role="status">
          <p className="headline">{view.paused === "music" ? "No sound" : view.paused === "restart" ? "We're back" : "Paused"}</p>
          <p className="big">{view.paused === "music" ? `Songs aren't playing. Check the speaker, then ${vip} taps Continue.` : view.paused === "restart" ? `Nothing is lost. ${vip} taps Continue when everyone is here.` : `${vip} can continue from their phone`}</p>
        </div>
      )}
      <footer>
        {["write", "pick", "vote"].includes(phase) && <><Seats view={view} /><span>{callout}</span></>}
        {caption && <p className="caption" key={caption}>{caption}</p>}
      </footer>
    </main>
  );
}
