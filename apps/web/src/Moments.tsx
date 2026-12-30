import type { RevealCard, RoomView } from "@tracklash/protocol";
import { Confetti } from "./Confetti.tsx";
import { Emblem } from "./Emblem.tsx";
import { chips } from "./show.ts";
import { takeoverAt } from "./sounds.ts";

/** Full-screen beats that interrupt the show. They only decorate: everything they say is also on the screen below. */
export function RoundCard({ round, mode }: { round: NonNullable<RoomView["round"]>; mode: RoomView["settings"]["mode"] }) {
  return (
    <div className={`beat round-card ${round.final ? "last" : `c${(round.number - 1) % 8}`}`} data-testid="round-card" aria-hidden="true">
      <div>
        <p className="shout">{round.final ? "Last track" : `Round ${round.number}`}</p>
        {round.final ? <p className="under">Triple points.{mode !== "who" && " Rank your top three."}</p> : round.multiplier > 1 && <p className="under">{round.multiplier === 2 ? "Double" : "Triple"} points</p>}
        {!round.final && mode === "clash" && <p className="under">Head to head</p>}
      </div>
    </div>
  );
}

/** Drops the prompt in word by word, once the round card is out of the way. */
export function Words({ text }: { text: string }) {
  const words = text.split(/\s+/);
  const step = Math.min(90, 1_200 / words.length);
  return words.map((w, i) => <span key={i}><span className="word" style={{ animationDelay: `${1_150 + i * step}ms` }}>{w}</span> </span>);
}

export function AllIn({ voting }: { voting: boolean }) {
  return <div className="all-in" data-testid="all-in" role="status"><p className="shout">{voting ? "Votes are in" : "All in"}</p></div>;
}

export function Takeover({ card, by }: { card: RevealCard; by: RoomView["players"][number] | undefined }) {
  return (
    <div className="beat takeover" data-testid="takeover" aria-hidden="true" style={{ animationDelay: `${takeoverAt(chips(card))}s` }}>
      <Confetti />
      <div>
        <Emblem of={by} />
        <p className="shout" style={{ animationDelay: `${takeoverAt(chips(card))}s` }}>{card.fooled ? "Fooled!" : <>Trac<b>klash!</b></>}</p>
        <p className="under">{card.fooled ? "Nobody saw that coming." : "Every vote in the room. Bonus points."}</p>
      </div>
    </div>
  );
}
