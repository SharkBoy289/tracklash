import type { RoomView } from "@tracklash/protocol";
import { SaveButton } from "./SavedSongs.tsx";
import { SongLink } from "./SongLink.tsx";

/** Every song of the game, on each phone, to keep the good ones. */
export function Tonight({ songs }: { songs: NonNullable<RoomView["tonight"]> }) {
  if (!songs.length) return null;
  return (
    <section className="tonight">
      <h2>Tonight's songs</h2>
      <ul>
        {songs.map((s, i) => <li key={i}><SongLink song={s} note={`${s.pickedBy}'s pick`} /><SaveButton song={s} /></li>)}
      </ul>
    </section>
  );
}
