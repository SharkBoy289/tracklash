import { useState } from "react";
import { Icon } from "./icons.tsx";
import { isSaved, savedSongs, saveSong, type Song } from "./saved.ts";
import { SongLink } from "./Tonight.tsx";
import "./saved.css";

/** The key makes the button look again when the next song comes. */
export const SaveButton = ({ song }: { song: Song }) => <Toggle key={song.uri} song={song} />;

function Toggle({ song }: { song: Song }) {
  const [on, setOn] = useState(() => isSaved(song));
  const tap = () => {
    saveSong(song, !on);
    setOn(!on);
  };
  return <button className={`save ${on ? "on" : ""}`} aria-label={`${on ? "Saved" : "Save"} ${song.title}`} onClick={tap}>{on ? "✓ Saved" : "+ Save"}</button>;
}

/** The songs on the TV right now, during the reveal. */
export function SaveRows({ songs }: { songs: Song[] }) {
  return <ul className="save-rows">{songs.map((s) => <li key={s.uri}><span><b>{s.title}</b>{s.artist}</span><SaveButton song={s} /></li>)}</ul>;
}

/** Everything saved on this phone, folded away. */
export function SavedSongs() {
  const [songs, setSongs] = useState(savedSongs);
  if (!songs.length) return null;
  const remove = (song: Song) => {
    saveSong(song, false);
    setSongs(savedSongs());
  };
  return (
    <details className="controls saved">
      <summary>Your saved songs ({songs.length})</summary>
      <ul>
        {songs.map((s) => (
          <li key={s.uri}>
            <SongLink song={s} />
            <button aria-label={`Remove ${s.title}`} onClick={() => remove(s)}><Icon name="close" /></button>
          </li>
        ))}
      </ul>
    </details>
  );
}
