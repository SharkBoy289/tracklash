import { useEffect, useRef, useState } from "react";
import { Logo } from "./Logo.tsx";
import { saveSession } from "./session.ts";
import "./demo.css";

declare global {
  interface Window {
    /** Set by the TV page inside the demo. Called straight from the click, because browsers only allow sound then. */
    tracklashOpenRoom?: () => void;
  }
}
const TV_WIDTH = 1280;
const wide = () => innerWidth >= 900;

/** The TV and a phone next to each other, so one person with one screen can try the whole game. */
export function Demo() {
  const tv = useRef<HTMLIFrameElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [ready, setReady] = useState(false);
  const [started, setStarted] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  // Every visit is a new game.
  const [fresh] = useState(() => {
    saveSession("tracklash:tv", null);
    saveSession("tracklash:player", null);
    return true;
  });

  useEffect(() => {
    const watch = new ResizeObserver(([entry]) => setScale(entry!.contentRect.width / TV_WIDTH));
    watch.observe(box.current!);
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== location.origin || e.source !== tv.current?.contentWindow) return;
      if (e.data?.type === "tracklash:ready") setReady(true);
      if (e.data?.type === "tracklash:code") setCode(String(e.data.code));
    };
    addEventListener("message", onMessage);
    return () => {
      watch.disconnect();
      removeEventListener("message", onMessage);
    };
  }, []);

  const start = () => {
    setStarted(true);
    tv.current?.contentWindow?.tracklashOpenRoom?.();
  };

  return (
    <main className={`demo ${started ? "on" : ""}`}>
      <div className="demo-tv" ref={box}>
        {fresh && <iframe ref={tv} src="/tv?demo" title="The TV" allow="autoplay; screen-wake-lock" inert={!started} style={{ transform: `scale(${scale})` }} />}
      </div>
      <div className="demo-phone">
        {code && <iframe src={`/?code=${code}`} title="Your phone" allow="screen-wake-lock" />}
      </div>
      {started ? (
        <p className="demo-note">{wide() ? "Left is the TV, right is your phone." : "Top is the TV, below is your phone."} You can also scan the code with a real one.</p>
      ) : (
        <section className="demo-start">
          <Logo />
          <p className="big">Pick the perfect song. Win the room.</p>
          <p>A party game for 3 to 8 friends: one TV, everybody's phone, and a prompt like "a song for a breakup". Try it here against three bots.</p>
          <button className="cta" disabled={!ready} onClick={start}>{ready ? "Play the demo" : "Loading…"}</button>
          <p className="demo-small">Turn your sound on. The demo makes up its songs and its music. At a real party, the songs play from the host's Spotify.</p>
          <p className="demo-small"><a href="https://github.com/SharkBoy289/tracklash">How it's built</a> · Not affiliated with Spotify</p>
        </section>
      )}
    </main>
  );
}
