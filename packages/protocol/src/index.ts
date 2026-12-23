import { z } from "zod";
import type { Phase, Role, RoomError } from "@tracklash/core";

export const roomCode = z.string().trim().toUpperCase().regex(/^[A-Z]{4}$/);
const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

export const joinRequest = z.object({ code: roomCode, name: z.string().max(200) });
export const resumeRequest = z.object({ code: roomCode, token });

export const MAX_NAME_LENGTH = 12;

export type ErrorCode = RoomError | "bad_request" | "room_not_found" | "session_expired" | "slow_down" | "server_full";
export type Ack<T> = (reply: { ok: true; data: T } | { ok: false; error: ErrorCode }) => void;

export interface Session {
  code: string;
  token: string;
}

export interface RoomView {
  code: string;
  phase: Phase;
  players: { id: string; name: string; isVip: boolean; connected: boolean }[];
  audienceCount: number;
  minPlayers: number;
  maxPlayers: number;
  canStart: boolean;
  /** Only sent to phones. */
  you?: { id: string; name: string; role: Role; isVip: boolean };
}

export interface ClientEvents {
  "tv:create": (ack: Ack<Session>) => void;
  "tv:resume": (req: z.input<typeof resumeRequest>, ack: Ack<Session>) => void;
  "player:join": (req: z.input<typeof joinRequest>, ack: Ack<Session>) => void;
  "player:resume": (req: z.input<typeof resumeRequest>, ack: Ack<Session>) => void;
  "player:start": (ack: Ack<null>) => void;
}

export interface ServerEvents {
  snapshot: (view: RoomView) => void;
  /** Another tab or phone took over this seat. */
  replaced: () => void;
  /** The seat or the room is gone. */
  ended: () => void;
}
