import type { RoomView, SongCard } from "@tracklash/protocol";
import { Art } from "./Countdown.tsx";

/** Opens the song in Spotify. The demo's made-up songs have no page there, so they are only text. */
export function SongLink({ song, note }: { song: SongCard & { uri: string }; note?: string }) {
  const id = /^spotify:track:(\w{22})$/.exec(song.uri)?.[1];
  const text = <><Art url={song.artUrl} /><span><b>{song.title}</b>{song.artist}{note && <small>{note}</small>}</span></>;
  return id ? <a href={`https://open.spotify.com/track/${id}`} target="_blank" rel="noreferrer">{text}</a> : <div>{text}</div>;
}

/** Every song of the game, on each phone, to keep the good ones. */
export function Tonight({ songs }: { songs: NonNullable<RoomView["tonight"]> }) {
  if (!songs.length) return null;
  return (
    <section className="tonight">
      <h2>Tonight's songs</h2>
      <ul>
        {songs.map((s, i) => <li key={i}><SongLink song={s} note={`${s.pickedBy}'s pick`} /></li>)}
      </ul>
    </section>
  );
}
