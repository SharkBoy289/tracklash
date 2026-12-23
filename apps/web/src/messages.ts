import type { ErrorCode } from "@tracklash/protocol";

export const errorText: Record<ErrorCode | "offline", string> = {
  name_required: "Type a name first.",
  name_taken: "Someone here already has that name. Pick another.",
  room_full: "This room is completely full.",
  not_vip: "Only the VIP can start the game.",
  not_enough_players: "You need at least 3 players.",
  already_started: "The game already started.",
  not_found: "Your seat is gone. Join again.",
  bad_request: "Check the 4-letter code on the TV.",
  room_not_found: "No room with that code. Check the TV.",
  session_expired: "Your seat is gone. Join again.",
  slow_down: "Too many tries. Wait a few seconds.",
  server_full: "Too many rooms are open. Try again soon.",
  offline: "Can't reach the game. Check your Wi-Fi and try again.",
};
