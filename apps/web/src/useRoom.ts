import type { ClientEvents, Reply, RoomView, ServerEvents, Session } from "@tracklash/protocol";
import { useCallback, useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import { outdated } from "./fresh.ts";
import { loadSession, saveSession } from "./session.ts";

export type RoomSocket = Socket<ServerEvents, ClientEvents>;
const TIMEOUT_MS = 5000;
/** A phone that just woke up often starts on a dead connection. The default would wait 20 seconds before trying again. */
const CONNECT_MS = 4000;

/** One live connection that reclaims its seat after every drop. */
export function useRoom(kind: "tv" | "player", wantedCode = "") {
  const key = `tracklash:${kind}`;
  // Scanning the code of another room means joining that one. The old seat is only forgotten once the new join works.
  const [saved] = useState(() => {
    const found = loadSession(key);
    return found && wantedCode && found.code !== wantedCode ? null : found;
  });
  const session = useRef<Session | null>(saved);
  const [socket] = useState<RoomSocket>(() => io({ autoConnect: false, transports: ["websocket", "polling"], reconnectionDelayMax: 2000, timeout: CONNECT_MS }));
  const [connected, setConnected] = useState(false);
  const [view, setView] = useState<RoomView | null>(null);
  /** When the current phase ends, on this device's own clock. */
  const [endsAt, setEndsAt] = useState<number | null>(null);
  /** True until we know whether a saved seat is still good. */
  const [resuming, setResuming] = useState(saved !== null);
  const [status, setStatus] = useState<"live" | "replaced" | "removed" | "ended">("live");

  const remember = useCallback((next: Session | null) => {
    session.current = next;
    saveSession(key, next);
  }, [key]);

  useEffect(() => {
    let retry: ReturnType<typeof setTimeout> | undefined;
    const resume = async () => {
      const saved = session.current;
      if (!saved) return setResuming(false);
      try {
        const reply: Reply<Session> = await socket.timeout(TIMEOUT_MS).emitWithAck(`${kind}:resume`, saved);
        if (reply.ok) return setResuming(false);
        if (reply.error === "slow_down") throw new Error("slow_down");
        remember(null);
        setView(null);
        setResuming(false);
      } catch {
        retry = setTimeout(() => socket.connected && void resume(), 1500);
      }
    };
    socket.auth = (give) => give(session.current ? { kind, ...session.current } : {});
    let before = false;
    const onConnect = () => {
      setConnected(true);
      // An update cuts every connection. Phones keep their seat through a reload. A TV with a room would lose its sound until somebody clicks, so it waits.
      if (before && (kind === "player" || !session.current)) void outdated().then((old) => old && location.reload());
      before = true;
      void resume();
    };
    const onSnapshot = (next: RoomView) => {
      setView(next);
      setEndsAt(next.endsInMs === null ? null : performance.now() + next.endsInMs);
    };
    const onDisconnect = () => setConnected(false);
    const onReplaced = () => {
      setStatus("replaced");
      socket.disconnect();
    };
    const onEnded = () => {
      remember(null);
      setStatus("ended");
    };
    const onRemoved = () => {
      remember(null);
      setStatus("removed");
    };
    // Phones freeze sockets while locked. Reconnect the moment the screen is back.
    const onVisible = () => {
      if (document.visibilityState === "visible" && !socket.connected && socket.active) socket.connect();
    };
    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("snapshot", onSnapshot);
    socket.on("replaced", onReplaced);
    socket.on("removed", onRemoved);
    socket.on("ended", onEnded);
    document.addEventListener("visibilitychange", onVisible);
    socket.connect();
    return () => {
      clearTimeout(retry);
      document.removeEventListener("visibilitychange", onVisible);
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.off("snapshot", onSnapshot);
      socket.off("replaced", onReplaced);
      socket.off("removed", onRemoved);
      socket.off("ended", onEnded);
      socket.disconnect();
    };
  }, [socket, kind, remember]);

  const theme = view?.settings.theme ?? "party";
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    // The browser's own bars around the page.
    document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content = getComputedStyle(root).getPropertyValue("--ink").trim();
  }, [theme]);

  return { socket, connected, view, endsAt, resuming, status, remember };
}

/** Turns a lost reply into an ordinary error the screen can show. */
export async function ask<T>(request: Promise<Reply<T>>): Promise<Reply<T> | { ok: false; error: "offline" }> {
  try {
    return await request;
  } catch {
    return { ok: false, error: "offline" };
  }
}
