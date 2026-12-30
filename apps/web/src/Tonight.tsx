import type { RoomView } from "@tracklash/protocol";
import { Art } from "./Countdown.tsx";

/** Every song of the game, on each phone, to keep the good ones. */
export function Tonight({ songs }: { songs: NonNullable<RoomView["tonight"]> }) {
  if (!songs.length) return null;
  return (
    <section className="tonight">
      <h2>Tonight's songs</h2>
      <ul>
        {songs.map((s, i) => {
          const id = /^spotify:track:(\w{22})$/.exec(s.uri)?.[1];
          const text = <><Art url={s.artUrl} /><span><b>{s.title}</b>{s.artist}<small>{s.pickedBy}'s pick</small></span></>;
          return <li key={i}>{id ? <a href={`https://open.spotify.com/track/${id}`} target="_blank" rel="noreferrer">{text}</a> : <div>{text}</div>}</li>;
        })}
      </ul>
    </section>
  );
}
