import { Icon } from "./icons.tsx";
import { isSaved, saveSong, useSavedSongs, type Song } from "./saved.ts";
import { SongLink } from "./SongLink.tsx";
import "./saved.css";

export function SaveButton({ song }: { song: Song }) {
  const on = isSaved(song, useSavedSongs());
  return <button className={`save ${on ? "on" : ""}`} aria-label={`${on ? "Saved" : "Save"} ${song.title}`} onClick={() => saveSong(song, !on)}>{on ? "✓ Saved" : "+ Save"}</button>;
}

/** The songs on the TV right now, during the reveal. */
export function SaveRows({ songs }: { songs: Song[] }) {
  return <ul className="save-rows">{songs.map((s) => <li key={s.uri}><span><b>{s.title}</b>{s.artist}</span><SaveButton song={s} /></li>)}</ul>;
}

/** Everything saved on this phone, folded away. */
export function SavedSongs() {
  const songs = useSavedSongs();
  if (!songs.length) return null;
  return (
    <details className="controls saved">
      <summary>Your saved songs ({songs.length})</summary>
      <ul>
        {songs.map((s) => (
          <li key={s.uri}>
            <SongLink song={s} />
            <button aria-label={`Remove ${s.title}`} onClick={() => saveSong(s, false)}><Icon name="close" /></button>
          </li>
        ))}
      </ul>
    </details>
  );
}
