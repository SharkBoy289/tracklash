import type { Emblem as EmblemId, RoomView } from "@tracklash/protocol";
import "./emblem.css";

const NAMES: Record<EmblemId, string> = {
  boombox: "Boom, hip-hop", boot: "Dusty, country", guitar: "Riff, rock", disco: "Glitz, disco", sax: "Blue, jazz", robot: "Beep, electronic",
  maracas: "Chaca, Latin", mic: "Diva, pop", violin: "Maestro, classical", mohawk: "Spike, punk", cassette: "Rewind, the 80s", sun: "Irie, reggae",
};

/** Always next to the name, so it has no text of its own. */
export const Emblem = ({ of }: { of: { emblem: EmblemId | null } | undefined }) =>
  of?.emblem ? <img className="emblem" src={`/emblems/${of.emblem}.svg`} alt="" draggable={false} /> : null;

/** In the lobby, on every player's phone. */
export function EmblemPicker({ view, me, onPick }: { view: RoomView; me: string; onPick: (emblem: EmblemId) => void }) {
  return (
    <section className="emblems">
      <h2>Who are you tonight?</h2>
      <div>
        {(Object.keys(NAMES) as EmblemId[]).map((id) => {
          const owner = view.players.find((p) => p.emblem === id);
          const mine = owner?.id === me;
          return (
            <button key={id} type="button" aria-label={NAMES[id]} aria-pressed={mine} disabled={owner !== undefined && !mine && !owner.bot} onClick={() => !mine && onPick(id)}>
              <img src={`/emblems/${id}.svg`} alt="" draggable={false} />
            </button>
          );
        })}
      </div>
    </section>
  );
}
