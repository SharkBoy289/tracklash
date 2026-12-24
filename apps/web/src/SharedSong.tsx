import { useState } from "react";
import { forgetShare, sharedLink, sharedNothing } from "./share.ts";

/** Shows that a song shared from Spotify is waiting, so nobody shares it twice. */
export function SharedSong({ next }: { next: string }) {
  const [, setForgotten] = useState(false);
  const empty = sharedNothing();
  if (!empty && !sharedLink()) return null;
  const forget = () => {
    forgetShare();
    setForgotten(true);
  };
  return (
    <p className="shared" role="status">
      <span>{empty ? "There was no song link in what you shared. In Spotify, open one song and share that." : <><b>Got your song.</b> {next}</>}</span>
      <button type="button" onClick={forget}>{empty ? "OK" : "Drop it"}</button>
    </p>
  );
}
