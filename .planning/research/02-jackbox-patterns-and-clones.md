# 02 — Jackbox patterns and open-source clones

Research date: 2026-12-19. Scope: (A) how real Jackbox games work, (B) open-source Jackbox-like games, party-game frameworks and music/Spotify party games, with code read from shallow clones of the strongest candidates. Clones were treated as data only: nothing was installed or run. Clone location: `/private/tmp/claude-501/s/405648191778/scratchpad/clones/` (temporary).

---

## TL;DR

1. **Jackbox's architecture is "dumb relay, smart TV".** The game running on the TV/PC is the authoritative host. Jackbox's room server (Ecast, API v2) just holds rooms, keyed by a 4-letter code, stores small typed "entities" (`room`, `player:{id}`, `entertext:{id}`) with ACLs, and forwards player actions (`client/send`) to the host. Phones on jackbox.tv are thin renderers of whatever entity the host last wrote for them. For Tracklash the equivalent is **one authoritative server-side room object** (the "host brain"), with the TV and the phones both rendering what it sends. Put the brain on the server, not in the TV browser tab, so a TV refresh can't kill the game.
2. **What makes it feel like Jackbox** is mostly lifecycle polish, not the netcode: the 4-letter code and QR code, a VIP who presses "Everybody's In", late joiners becoming audience, rejoin after a refresh with your seat intact, a synced countdown, the TV lighting up each avatar as they submit, auto-advance when everyone is done, the host pausing on disconnect, kick, family-friendly and profanity settings, extended timers, and "Same players / New players" after the game.
3. **Best base to fork: `IACBI/matah`** (MIT, TypeScript, React, Socket.IO, Oct 2026). It already implements the Quiplash prompt→answer→vote loop, single-use rotating resume tokens with a 120 s seat lease, host failover, audience voting, a `phaseId` guard against stale commands, `phaseEndsAt` plus `serverNow` countdowns, pause and resume, kick, rate limits, restart snapshots, and a large test suite. Caveats: 2 stars, a single squashed commit, one author, likely heavy AI authorship, so treat it as a codebase you own, not an upstream you follow.
4. **Second option: build fresh on Colyseus 0.18** (MIT, 7.7k stars, active), using matah and Rumpus as pattern references. Colyseus gives rooms, `allowReconnection`, client auto-reconnect with backoff, a clock and timers, and delta state sync with per-client views. You'd write the 4-letter code mapping and the Jackbox UX yourself.
5. **Borrow, don't fork:** `rodwilco/rumpus` (AGPL, so copy ideas only) has the clearest ~280-line Quiplash state machine. `mholzi/beatify` (MIT) is the only mature music party game with a TV plus phones; copy its "Sound on" tap gate, its playback-confirmation and late-start guard, and its playback-failure → pause handling. `tannerkrewson/drawphone` (MIT) has a clean reducer-style `GameDefinition` and a vacated-seat rejoin (`formerId`).
6. **Ignore:** HappyFunTimes (dead since 2020), boardgame.io (turn-based, poor fit for simultaneous phases plus a TV view), Rune (games must run inside the Rune mobile app), Playroom Kit (closed-source hosted SDK), PartyKit (good hosting primitive, not a game base), Hitster Online (Rust, GPL, YouTube downloading), quiplash-clone repos (stale, 2018–2023).
7. **Blocking risk, not a code issue:** the Spotify Developer Policy says "Do not create a game, including trivia quizzes" (developer.spotify.com/policy.md, effective 7 Jan 2027; the older 15 May 2025 version says the same). Spotify staff on the community forum say Spotify content in game features isn't allowed without written approval. `Kal-Elx/marenero`, the closest existing concept ("everyone queues Spotify songs, then guess who"), pivoted to a non-game "helper" for exactly this reason. A public GitHub repo with a Spotify game in it is visible. This needs a decision (see the Spotify research doc, ask Spotify for approval, or design around it) before Phase 1.

---

## Part A — How Jackbox does it

### A.1 Architecture (from reverse-engineering sources)

Primary sources: `teej/quiparena/docs/ecast-protocol.md` (a careful, cited write-up that cross-checks the public Quiplash 3 controller bundle against 12 independent clients and servers), and `InvoxiPlayGames/johnbox/johnbox.js` (a 509-line private Ecast server, AGPL, read in full).

```text
 TV / PC / console game (Unity-ish native app)   <- AUTHORITATIVE: rules, timers, scoring, audio
          │  wss  role=host  host-token=…
          ▼
 Ecast room server  (ecast.jackboxgames.com, API v2)   <- relay + entity store + ACLs + presence
          │  wss  role=player | role=audience | moderator
          ▼
 jackbox.tv controller (one web app per game, served by branch)  <- thin renderer of entities
```

- **Room lookup:** `GET https://ecast.jackboxgames.com/api/v2/rooms/{CODE}` returns `{ok, body:{appTag, host, audienceHost, locked, full, maxPlayers, minPlayers, audienceEnabled, moderationEnabled, passwordRequired, twitchLocked, locale, controllerBranch}}`. The phone uses `body.host`, which is a different shard from the directory host. Takeaway: put a cheap "does this room exist / is it full / locked / password" check before the join screen, so the phone can say "Room is full — join as audience?" before opening a socket.
- **Socket:** `wss://{host}/api/v2/rooms/{CODE}/play?role=player&name=…&format=json&user-id={stable UUID}` with subprotocol `ecast-v0`. The audience uses `/api/v2/audience/{CODE}/play`.
- **Welcome frame** (`client/welcome`): `{id, name, secret, deviceId, reconnect, entities, here, profile}`. `entities` is an ACL-filtered snapshot of everything this client may see. The client applies it, then applies deltas.
- **Envelopes:** client→server `{seq, opcode, params}`; server→client `{pc, opcode, result}`; a reply adds `re: seq` with opcode `ok` or `error`. `pc` is a server stream cursor.
- **Entities, the key idea:** the host creates typed entities (`object`, `text`, `number`, `doodle`, `text-map` CRDT in Party Pack 10) with an ACL (`*`, `role:player`, `id:{n}`). Shared state lives in `room`. Each phone's private state lives in `player:{id}`, e.g. `{state:"EnterSingleText", prompt, textKey, maxLength, entryId}`. Players write answers directly to their writable `text` entity (`text/update`) and send intents (`client/send {action:"choose", choice}`) to the host. johnbox shows the server only checks ACLs and forwards. It has no game logic (`johnbox.js:169-292`, `338-442`).
- **Phones are state-driven, not event-driven.** The controller picks its screen purely from the merged `room` + `player:{id}` objects (`Lobby`, `EnterSingleText`, `MakeSingleChoice`, `Logo`…). A reconnecting phone just receives the latest objects and renders the right screen. Nothing is replayed.
- **Idempotency:** `entryId` and `choiceId` identify each prompt or vote. "Done" is shown when the host writes `entry`/`chosen` back into the player object. There is no separate "you're done" message.
- **Audience:** a separate endpoint and role. Votes are aggregated server-side with `audience/count-group/increment {name, vote, times}`, so 10,000 audience members never produce 10,000 host messages. The host reads the totals.
- **Server-side text filter:** the host opcode `text/filter` sends text to Ecast for banned-content checks (stubbed in johnbox, `johnbox.js:286`).
- **Keepalive:** WebSocket ping/pong frames (jonahbox pings every 5 s); no app-level heartbeat.
- **Reconnect (client):** the controller persists `id:role:secret`. It auto-reconnects only on abnormal close (1006), with a 1.0–1.5 s randomized start that doubles up to a 13 s cap, about 5 attempts. On reconnect it sends `?id=&secret=&device-id=&user-id=` and gets `reconnect:true` plus a fresh full snapshot. Jackbox support's user-facing advice is "refresh, then tap Reconnect": the controller shows a Reconnect button when it finds a stored session for that code.
- **Host disconnect:** since Party Pack 9 the game pauses for up to 5 minutes if the host's connection drops ("Easy Host Reconnects").
- **Music sync (Party Pack 10, Dodo Re Mi):** the TV plays the audio. Each player taps when they hear the music start, to calibrate per-device latency. A pause or disconnect stops the song and everyone counts in again. Tuning values come from a remote config file downloaded at launch.

### A.2 Feature checklist: what makes it feel like Jackbox

Sources: Jackbox blog posts (Party Pack 8 and 9 feature posts, the Party Pack 10 engineering post, streaming safety), Jackbox support, and the reverse-engineered controller behaviour above. ✅ = required for Tracklash v1, ➕ = nice-to-have, ⏭ = later.

**Joining and lobby**
- ✅ 4-letter uppercase room code shown huge on the TV; the phone URL is short (`jackbox.tv` → `tracklash.<domain>`). Generate from an alphabet without confusable letters and block offensive 4-letter words.
- ✅ QR code on the TV that opens the join page with the code pre-filled (Party Pack 9+).
- ✅ Name entry (max ~12–16 chars), then pick an avatar or character from a list showing which ones are already taken.
- ✅ **VIP** = first player to join. Only the VIP's phone shows "Everybody's In" (wire action `start`), and it's enabled only when `minPlayers` is met. If the VIP leaves or is kicked, the next player becomes VIP. ➕ Setting: "start from TV only".
- ✅ Player cap (Jackbox: usually 8; settable "max players"). After the cap is reached, or once the game has started, new joiners become **audience**.
- ✅ Room locks once the game starts (`room/lock`); new joins become audience, and players already in can still rejoin.
- ➕ Room password and "hide room code" for streamers.
- ✅ TV lobby shows the avatars arriving, with sound stings. Phones show "Waiting for VIP to start" or the VIP button.

**Round loop (prompt → pick → vote, the Quiplash shape)**
- ✅ TV shows the prompt and a big countdown. Phones show the prompt and an input, for Tracklash a song search and pick.
- ✅ Each submission is acknowledged at once on the phone ("Done! Look at the TV"). The TV lights up that player's avatar. No answer content is revealed until the reveal phase.
- ✅ Auto-advance early when every connected player has submitted. Otherwise the timer ends the phase.
- ✅ Timeout fallback: Quiplash auto-fills a "safety quip". The Tracklash equivalent is a "no pick" (skip) or a random track from a safety pool, scored at zero.
- ✅ Voting: each phone gets only the options it may vote on (never its own). Options are anonymous until results. Audience votes are aggregated and capped in weight.
- ✅ Reveal and results on the TV: who submitted what, vote counts, points, a running scoreboard. Final scoreboard, then "Same players" (`PostGame_Continue`) or "New players" (`PostGame_NewGame`) on the VIP's phone.
- ✅ Synced countdown: the server sends an absolute deadline plus a server-time sample. Clients render it locally (no per-second broadcasts).
- ➕ Increasing stakes in later rounds (Quiplash doubles points in round 2, and the final round differs).

**Resilience**
- ✅ Rejoin after a phone lock, refresh or network change, with name, score, avatar, half-typed input and vote kept. Use a stable per-browser id plus a server-issued secret stored on the device (Jackbox: `id:role:secret`), with a "Reconnect" button on the join screen when a stored session for that code exists.
- ✅ Seat held for a grace period (Jackbox's exact value is unknown; matah uses 120 s), then the player is dropped. The phase then re-checks "everyone done?".
- ✅ TV/host disconnect pauses the game (Jackbox: up to 5 min) rather than ending it. In Tracklash the brain is on the server, so a TV refresh just re-attaches.
- ✅ Phone screen wake lock while in a room, plus re-attach on `visibilitychange`.

**Moderation and safety**
- ✅ Family-friendly setting (filters *built-in* prompts only, not user content). For Tracklash: hide songs Spotify marks explicit (`explicit: true`) and use a clean prompt pack.
- ✅ Profanity filter setting (None / Moderate / Strict) on user text (names, and any free text).
- ✅ Kick (lobby and mid-game, from the VIP, host or moderator). Kicked players can't rejoin that room.
- ➕ Moderator role (mod.jackbox.tv): approve or reject each submission before it reaches the TV. Built for streamers. For a song game: approve each track before it plays.
- ⏭ Twitch login requirement, streamer mode.

**Settings and accessibility**
- ✅ Extended timers / no timers, skip tutorial, volume (music / sound effects / host).
- ➕ Subtitles, reduced motion, US-centric content filter.
- **Max players:** ~8 per game (some titles 10–16), plus up to 10,000 audience.

### A.3 What not to copy from Jackbox
- The **host-in-a-native-app** design. Jackbox needs it because the game is a boxed product on consoles. For a web game, a server-authoritative room is simpler and survives TV refreshes.
- Ecast's generic entity and ACL layer. It's a general platform for 50+ games. Tracklash needs one game, so typed per-role view functions (`hostView()`, `playerView(id)`) give the same "each phone sees only its own state" property with far less machinery. Copy the *idea* (state-driven screens, private per-player objects, idempotent ids), not the opcode zoo.

---

## Part B — Candidates

### B.1 Comparison table

| # | Project | What it is | Lang / stack | License | Stars | Last commit | Reconnect | Tests | Verdict |
|---|---|---|---|---|---|---|---|---|---|
| 1 | **IACBI/matah** | Jackbox-style game (Quiplash, Trivia, Bluff), TV + phones | TS, React, Socket.IO, Node | MIT | 2 | 2026-10-22 (1 squashed commit) | **Yes**: single-use rotating resume token, 120 s lease, host failover, restart snapshot | **Extensive** (unit, integration, client, browser, load) | **Reuse as base** (fork and own it) |
| 2 | **colyseus/colyseus** | Authoritative multiplayer room framework | TS, Node | MIT | 7.7k | 2026-12-12 | **Yes**: `allowReconnection(client, s)`, `onDrop` and `onReconnect`, SDK auto-reconnect with backoff and a message buffer | Large (158 test files) | **Reuse as framework** (the alternative to forking matah) |
| 3 | rodwilco/rumpus | Self-hosted Jackbox-style platform: 4 games | JS, Express, Socket.IO | **AGPL-3.0** | 17 | 2026-07-10 (1 commit) | **No** (README says a refresh drops you) | 1 e2e script | **Borrow patterns** (ideas only, because of AGPL) |
| 4 | mholzi/beatify | Music quiz party game, TV + phones, Spotify via speakers | Python (Home Assistant), JS | MIT | 245 | 2026-12-20 | Yes (rejoin and reconnect handlers, grace period) | 291 test files | **Borrow patterns** (music playback) |
| 5 | tannerkrewson/drawphone | Telephone-with-pictures party game | TS/JS, now runs on the "Nova" (rocketcrab) host | MIT | 294 | 2026-11-26 | Via Nova. Game keeps vacated seats (`formerId`) | vitest + Playwright | **Borrow patterns** (reducer `GameDefinition`) |
| 6 | InvoxiPlayGames/johnbox | Private Ecast server (Jackbox protocol) | JS | AGPL-3.0 | 99 | 2024-05-23 | Stubbed (fixed secret) | None | Reference only (Part A) |
| 7 | teej/quiparena `docs/ecast-protocol.md` | Cited Ecast v2 protocol write-up | Markdown | None stated | 0 | 2026-09 | n/a | n/a | Reference only (Part A) |
| 8 | Kal-Elx/marenero | "Everyone queues Spotify bangers, then guess who" → pivoted to a non-game helper | Dart/Flutter, Firebase | Unlicense | 0 | 2022-01-15 | Firestore | None | **Ignore code. Heed its Spotify-terms lesson** |
| 9 | Timtam/hitster | Web Hitster (music timeline) | Rust server, React | GPL-3.0 | 58 | 2026-05 | n/a | Some | Ignore (YouTube download, GPL, not Spotify) |
| 10 | boardgameio/boardgame.io | Turn-based game state framework (phases, stages, moves) | TS | MIT | 12.5k | 2026-10 push | Yes (built in) | Yes | Ignore as base. Its phases/stages model is a fine mental model |
| 11 | partykit/partykit, cloudflare/partykit (PartyServer) | Durable Object rooms and WebSockets on Cloudflare | TS | MIT / ISC | 5.8k / 1.3k | 2026-10 / 2026-08 | `partysocket` auto-reconnect | Yes | Hosting option, not a game base |
| 12 | Playroom Kit | Hosted multiplayer SDK with a "stream mode" (TV + phone controllers) | JS/React/Unity SDK | Closed core | n/a | n/a | Hosted | n/a | Ignore (closed, hosted, lock-in) |
| 13 | rune/rune | SDK for games inside the Rune mobile app | TS | MIT SDK | 437 | 2026-11 | Hosted | n/a | Ignore (must ship inside the Rune app) |
| 14 | greggman/HappyFunTimes | Original open-source "phones as controllers" system | JS | BSD-3 | 397 | 2020-04 | Basic | Little | Ignore (unmaintained) |
| 15 | khayyamsaleem/quiplash-clone, hunter-atk/Quiplash-Clone, simondiep/quiplash-js | Quiplash clones | JS | mostly none | 6–16 | 2018–2023 | No | No | Ignore (stale, no license) |
| 16 | sonq, Guessync, Levyks/SongQuiz, melodyquest, songle | Spotify song-guessing games | TS/JS | mixed | 0–3 | 2024–2026 | Minimal | Minimal | Ignore (toy-sized, and the same Spotify-terms exposure) |

(Stars and dates from the GitHub API on 2026-12-19. "Last commit" is HEAD of the default branch in the shallow clone where cloned.)

### B.2 Per-repo code findings (cloned and read)

#### 1. IACBI/matah — reuse as base
Clone: `clones/matah`. 37k lines including lockfile; server about 4k lines of TS.
- **Structure:** npm workspaces `shared/` (protocol types), `server/` (Express + Socket.IO + engines), `client/` (React + Vite). `docs/ARCHITECTURE.md` (418 lines) and `SECURITY.md` are unusually thorough.
- **Room model:** `server/src/room.ts` (1,282 lines) has the `Room` class: members (host, players, audience), `phase`, `phaseId`, `phaseEndsAt`, session secrets, engine. The registry is in-memory, one process ("deploy exactly one instance"). Optional snapshot to file or Redis every 15 s and on SIGTERM.
- **Protocol:** typed Socket.IO contracts in `shared/src/index.ts:203-320`. Client→server: `room:create|join|rejoin|leave`, `game:start|next|restart|rematch|end|pause|resume`, and gameplay events. Every control command carries `phaseId` and uses an ack callback returning `ApiResult<T>` with typed `ApiErrorCode`s. Server→client: one `room:state` (full `RoomState`, lines 155-201), plus a private per-player `PlayerAssignment`, `room:kicked`, `room:session-replaced`, `room:server-restarting`. **Full-state broadcasts coalesced on a microtask** (one `room:state` per tick), and `flush()` runs before the ack so a client never gets an ack for a state it hasn't seen.
- **Phases:** `GamePhase = lobby | answering | voting | results | scoreboard | gameover` (`shared/src/index.ts:9`). Engines (`server/src/engines/quiplash.ts`, 673 lines) drive transitions through a narrow `EngineContext` (`server/src/engine.ts:18`): `setPhase(phase, seconds, onTimeout)`, `sendAssignment`, `award`, `toScoreboard`, `connectedPlayers()`. It's a state machine in practice, implemented as callbacks rather than a transition table. Timers use `setTimeout` plus a monotonic deadline (`room.ts:997-1010`). Pause stores the remaining ms. On restart each engine's `timeoutHandler()` re-arms the timer.
- **Reconnect:** `room.ts:254-330`. A 32-byte token is issued on join and only its SHA-256 is stored. `rejoin()` checks it with `timingSafeEqual`, **rotates** it, rebinds the socket and kicks the stale socket (`session-replaced`). A disconnect holds the seat 120 s (`DEFAULT_MEMBER_EXPIRY_MS`). The host has a 10 s grace, then the first connected player becomes a controller with limited capabilities (no kick). Socket.IO connection-state recovery is enabled. The client keeps the session in `sessionStorage` (`client/src/App.tsx:59-94`) and saves answer drafts so half-typed text survives. `useWakeLock.ts` re-requests the screen lock on `visibilitychange`. `useCountdown.ts` corrects for clock offset with `serverNow`.
- **Jackbox parity:** QR join, audience (max 20) with vote-weight cap, kick, move player to and from audience, pause, skip, end, custom prompt packs, reactions, i18n (14 languages), anonymous shuffled vote options, authorship revealed after voting.
- **Tests:** `tests/unit/*` (quiplash-engine, scoring, room-flow, controller recovery, persistence…), `tests/integration/*` (socket-security, rate limits, persistence, restart), and `client/src/__tests__/*` (reconnectRejoin, playerScreenPhases…). CI workflow present. A coverage gate requires 93% of lines.
- **Quality:** high. Strict TS, sanitization (NFC, bidi strip), origin checks, CSP, per-IP limits.
- **Gaps for Tracklash:** 5-letter codes (Jackbox uses 4; it's one constant). `sessionStorage` (Jackbox effectively uses persistent storage; switch to `localStorage` keyed by room code so a killed iOS tab can still rejoin). No VIP-starts-from-phone (the TV host starts; easy to add a `start` capability for the first player). No music, Spotify, OAuth or audio sync. Single-process only.
- **Risk:** 2 stars, 1 squashed commit, one author. Nobody else is maintaining it. Forking means owning about 10k lines of someone else's code, though it's well documented and tested.

#### 2. colyseus/colyseus 0.18 — reuse as framework (alternative path)
Clone: `clones/colyseus`. A monorepo (`packages/core`, `sdk`, `presence`, `drivers`, `transport`, `testing`, `monitor`, `admin`…).
- **Room model:** subclass `Room` (`packages/core/src/Room.ts`, 2,655 lines) with hooks `onCreate`, `onAuth`, `onJoin`, `onDrop` (new in 0.18), `onReconnect`, `onLeave`, `onDispose`, plus `maxClients`, `lock()`/`unlock()`, `setPrivate`, `setMetadata`, `autoDispose`. `roomId` can be overridden in `onCreate` (lines 667-684), which is how you'd make the room id the 4-letter code. A matchmaker plus Redis presence and driver allow multiple processes.
- **State and protocol:** `@colyseus/schema` binary delta patches at `patchRate`, with `StateView` for per-client visibility (hiding other players' picks). Messages via `onMessage(type, validator?, handler)`. The SDK gives typed rooms.
- **Reconnect:** `allowReconnection(client, seconds | "manual")` (Room.ts:2053-2100) reserves the seat for the issued token only. The SDK (`packages/sdk/src/Reconnection.ts`) auto-reconnects transport drops with exponential backoff (100 ms→5 s, 15 retries) and buffers up to 10 outgoing messages. A full page reload needs the app to save `room.reconnectionToken` and call `client.reconnect(token)`.
- **Timers:** `this.clock` (`setTimeout`/`setInterval` tied to the room, disposed with it). There's no phase state machine; you write it.
- **Tests and quality:** mature, widely used, commercial backing (Colyseus Cloud), MIT.
- **Gaps:** none of the Jackbox UX exists. The binary schema state adds a learning curve and a codegen step for typed clients. For an 8-player, low-rate game, plain JSON snapshots (matah-style) are simpler to debug.

#### 3. rodwilco/rumpus — borrow patterns (AGPL: ideas only, no code)
Clone: `clones/rumpus`. About 1.8k lines of JS. `server.js` (254 lines) plus one module per game in `games/`.
- **Room model:** `rooms: Map<code, {code, hostSocket, players: Map, game, closed}>`. 4-letter A–Z code via `crypto.randomInt`, with a collision retry (`server.js:43-52`). 8-player cap, nickname uniqueness, join refused once a game is running.
- **Protocol:** Socket.IO events `host:createRoom|startGame|kickPlayer`, `player:joinRoom|submit`, one server→client `room:stateUpdate`. `broadcast()` (`server.js:64-91`) sends the host `hostGameState()` and each player a personalized `playerView(id)`, so phones never see others' in-progress input. This is the cleanest illustration of the pattern in any repo here.
- **State machine:** `games/quiplash.js` (281 lines): `answering → voting → results → (next round | gameover)`, guarded by `if (this.phase !== …) return`. A single `setTimer(ms, fn)` stores `endsAt` for clients. Phases finish early when everyone has acted. `onPlayerLeft` re-checks completion. Self-votes are blocked and own answers filtered server-side.
- **Gaps:** no reconnect (a refresh drops you), the host disconnecting closes the room, no audience, in-memory only.
- **Tests:** `test/e2e.js` runs all four games with simulated socket clients. Worth copying as an approach.

#### 4. mholzi/beatify — borrow music-playback patterns
Clone: `clones/beatify`. A large Home Assistant integration (26k lines of Python in `custom_components/beatify`).
- **Phases:** `GamePhase = LOBBY | PLAYING | REVEAL | END | PAUSED` with an explicit transition table `_VALID_PHASE_TRANSITIONS` (`game/state.py:103-160`). It logs illegal edges rather than raising. Copy the table idea and make it enforcing in Tracklash.
- **Playback strategies:** `services/playback/{music_assistant,sonos,alexa,browser,previews}.py`. Lessons:
  - `browser.py`: the TV page registers as the `"tv"` playback role. A page must **tap "Sound on"** to claim the role, because browsers block autoplay. The server sends `{type:"browser_audio", action:"play", url, id, position}` and the page **reports back** that playback started. Tracklash needs exactly this with the Spotify Web Playback SDK on the TV: an explicit user gesture, a single active player, and confirmation before the round timer starts.
  - `late_start_guard.py`: an explicit state machine (`IDLE → STARTING → CONFIRMED → CORRECTING`, `GAME_OVER`) to stop a late Spotify start, delayed by rate-limit backoff, from hijacking the speaker mid-round or after the game. Tracklash should guard `play` calls with a round/track id the same way.
  - A playback failure pauses the game instead of advancing (`LOBBY → PAUSED` edge, with comments referencing their issues).
- **Reconnect:** `server/websocket.py` has `reconnect` and `rejoin` handlers. A disconnected player stays `connected=false` during a grace period.
- **Tests:** 291 test files (unit, integration, UI). Active (commit 2026-12-20). MIT.
- **Not reusable as code:** Python, coupled to Home Assistant.

#### 5. tannerkrewson/drawphone — borrow the reducer shape
Clone: `clones/drawphone`. It has migrated off its own Socket.IO server to the "Nova" party host (rocketcrab). The game is now a pure definition.
- `shared/nova.ts` defines `GameDefinition<State> = { maxPlayers, createInitialState(ctx), actions: Record<name, (state, ctx, payload) => void>, playerJoined, playerLeft }`. `shared/game.ts` (311 lines) implements `phase: "lobby" | "round" | "results"`. Actions throw on illegal moves ("Only the party leader can do that."). `leader(context)` is the VIP check.
- **Rejoin:** when a player leaves mid-round their seat keeps `formerId`. `playerJoined` re-seats a returning player into their old seat. The leader can `replace` a seat with a waiting player or `skip` it.
- **Takeaway:** write Tracklash's game rules as a pure `(state, action, ctx) → state` module with no I/O. It's easy to unit-test and transport-agnostic, so it works under Socket.IO, Colyseus or a Durable Object.

#### 6–7. johnbox and quiparena — Jackbox protocol references
Used in Part A. johnbox's one-file server makes the relay design concrete: the host connection writes entities and ACLs, the server forwards filtered entities to players, and player updates go back to the host. It confirms the server holds no game logic.

#### 8. Kal-Elx/marenero — closest product concept, read for the warning
Flutter + Firestore + Spotify Web API. The README explains the pivot: Spotify's developer terms forbid games, so the app only collects everyone's songs and pushes a shuffled queue to the host's Spotify, and the guessing happens offline. This is the most important single finding for Tracklash's product risk.

### B.3 Not cloned (judged from metadata, docs or partial reads)
- **boardgame.io:** strong `phases`, `turn.stages` and `moves` model, but built for turn order. Simultaneous "everyone picks" phases plus a non-player TV view fight the model.
- **PartyKit / PartyServer:** each room is a Durable Object (`idFromName(code)` gives free 4-letter-code routing). Alarms make timers survive hibernation, and `partysocket` handles client reconnects. A good **hosting** fit; see the hosting research doc. Not a game framework.
- **Playroom Kit:** "stream mode" is literally TV plus phone controllers, but the core SDK is closed and hosted.
- **Rune:** games must ship inside the Rune iOS/Android app. That isn't a TV-plus-browser experience.

---

## Build vs reuse recommendation

**Recommended: fork `IACBI/matah` into the Tracklash repo as the starting skeleton** (MIT allows it; keep the copyright notice). Then:
1. Strip the Trivia and Bluff engines and the extra content packs. Keep `room.ts`, the socket layer, rate limiting, persistence, the client shell, `useCountdown`, `useWakeLock`, the reconnect flow and the tests.
2. Write a `tracklash` engine against `EngineContext`: `lobby → prompt/picking (song search + pick) → playback (each pick plays N seconds on the TV) → voting → results → … → scoreboard`.
3. Change the room code to 4 letters with a blocklist. Move the session to `localStorage`. Add the VIP (first player) `start` capability so the game starts from a phone, Jackbox-style.
4. Add the Spotify layer (OAuth with PKCE for the host, Web Playback SDK on the TV, search proxied through the server), with beatify-style "Sound on" gating and playback confirmation.

Why not from scratch: matah already solves the hardest 40% (reconnect, host failover, stale-command guards, timers with pause and restart, abuse limits) with tests. Reproducing that to the same quality is weeks of work.

**Fallback: build on Colyseus** if (a) you want to scale past one process, or (b) inheriting a single-author codebase feels too risky after a closer review. Port matah's patterns (resume token rotation, `phaseId`, `phaseEndsAt`/`serverNow`, capability gates) onto a Colyseus `Room`. Expect about 1–2 extra weeks.

**Do not** build on Rumpus (AGPL would force the whole Tracklash server under AGPL, and it lacks reconnect), boardgame.io, Rune or Playroom.

**Before any of this:** settle the Spotify terms question (TL;DR #7). Options include requesting written approval from Spotify, a "personal/non-commercial among friends" stance accepted as a known risk, or a fallback audio source. That decision belongs in the Spotify research doc and the roadmap.

---

## Patterns to copy

### 1. Phase state machine (server-authoritative)
```ts
type Phase = "lobby" | "prompt" | "picking" | "playback" | "voting" | "results" | "scoreboard";
const NEXT: Record<Phase, Phase[]> = {          // beatify-style explicit table, but enforcing
  lobby: ["prompt"], prompt: ["picking"], picking: ["playback"],
  playback: ["voting"], voting: ["results"], results: ["prompt", "scoreboard"], scoreboard: ["lobby"],
};
// matah-style setPhase: clears timer, bumps phaseId, arms deadline, schedules ONE coalesced broadcast
setPhase(next, seconds, onTimeout) { assert(NEXT[this.phase].includes(next)); ... this.phaseId++; this.phaseEndsAt = now + ms; }
```
- One chokepoint (`setPhase`) for every transition. Every phase has a timeout handler. "Everyone done" triggers an early transition (Rumpus `handleSubmit`, matah engines). Disconnects and kicks re-check completion (Rumpus `onPlayerLeft`).
- Pause stores `remainingMs` and the callback. Resume re-arms it (matah).
- Game rules live in a pure, I/O-free reducer module (drawphone `GameDefinition`). Unit-test it with a fake clock (matah `EngineContext`).
- Playback is its own sub-state machine with track/round ids (beatify `LateStartGuard`). A playback failure means pause, not skip.

### 2. Protocol
- **Commands up, snapshots down.** Clients send intents (`pick {trackId, phaseId}`, `vote {optionId, phaseId}`) with an ack callback returning `{ok:true}` or `{ok:false, code}`. The server sends full, role-filtered state: `hostView()` to the TV, `playerView(id)` to each phone (Rumpus `broadcast`, matah `room:state` + `PlayerAssignment`, Jackbox `room` + `player:{id}`).
- **Phones choose their screen from state alone** (`phase` + `you.submitted`). Never from event history. This is what makes reconnect trivial.
- **`phaseId` on every command.** The server rejects stale ones (`stale_phase`), so a double-tap or a late packet can't vote in the next round (matah).
- **Idempotency ids** per prompt and vote (Jackbox `entryId`/`choiceId`): a resent pick replaces or no-ops, it never double-counts.
- **Deadline, not ticks:** `phaseEndsAt` plus `serverNow` on every snapshot. Clients compute the offset and count down locally (matah `useCountdown.ts`).
- **Coalesce broadcasts** to one per tick, and flush before the ack (matah).
- **Anonymity:** vote options get random ids in shuffled order, own option excluded server-side. Authors are revealed only in results (matah, Rumpus).
- **Audience** votes are aggregated server-side and weight-capped (Jackbox count-groups, matah bloc cap).
- Use typed shared contracts (`shared/` package with `ClientToServerEvents` and `ServerToClientEvents`).

### 3. Reconnect
- On join the server returns `{playerId, resumeToken}`. Store `{code, playerId, token}` in **localStorage** under `tracklash:session:{CODE}`, plus a stable device id.
- On load, if a stored session matches the code, show **"Reconnect as NAME"** (Jackbox UX) or auto-rejoin. The server verifies the token (hash stored, constant-time compare), **rotates** it, rebinds the socket, and tells any older socket `session-replaced` (matah `room.ts:254-330`).
- Disconnect holds the seat for a grace lease (start at 120 s; Jackbox's exact value isn't public) while showing the player as offline on the TV. When the lease expires, remove the player and re-check phase completion.
- Socket client: auto-reconnect only on abnormal close, with jittered exponential backoff (Jackbox: 1–1.5 s doubling to a 13 s cap; Colyseus: 100 ms→5 s, 15 tries). Re-attach on `visibilitychange` when a locked phone wakes. Hold a screen wake lock during play.
- Keep drafts (search text, tentative pick) client-side so they survive a refresh (matah drafts).
- **TV/host:** the TV is just another client with a host token. Its disconnect pauses the game (Jackbox: 5 min) and doesn't end it. Optional matah-style failover lets the VIP's phone get limited controls.
- Rejoining after the room locks: allowed for existing seats (by token). New people become audience.
- Never log tokens or put them in URLs.

---

## Sources
- Ecast v2 protocol write-up: https://github.com/teej/quiparena/blob/main/docs/ecast-protocol.md (cites the jackbox.tv Quiplash 3 controller bundle, JackboxGPT3, rolando, johnbox, jonahbox, and others)
- johnbox private Ecast server: https://github.com/InvoxiPlayGames/johnbox
- jonahbox (Rust Ecast server): https://github.com/StratusFearMe21/jonahbox
- jackbox_scanner (room lookup): https://github.com/kklash/jackbox_scanner
- Jackbox: Party Pack 9 features (kick, VIP succession, host reconnect, QR, passwords, filters): https://www.jackboxgames.com/the-ability-to-kick-players-and-other-new-features-coming-to-party-pack-9/
- Jackbox: Party Pack 8 streaming, moderation and accessibility: https://jackboxgames.com/streaming-moderation-accessibility-features-jackbox-party-pack-eight
- Jackbox: Party Pack 10 engineering (music sync, remote config, text-map CRDT): https://jackboxgames.com/blog/behind-the-scenes-of-pp10-engineering
- Jackbox: Safety and moderation for streaming: https://www.jackboxgames.com/safety-and-moderation-streaming-jackbox-games
- Jackbox support, moderation: https://support.jackboxgames.com/hc/en-us/articles/15794773430295-How-does-Moderation-work (returned 403 to automated fetch; summarized via search snippets)
- Wikipedia, The Jackbox Party Pack: https://en.wikipedia.org/wiki/The_Jackbox_Party_Pack
- Spotify Developer Policy: https://developer.spotify.com/policy.md and https://developer.spotify.com/policy/
- Spotify community staff on games: https://community.spotify.com/t5/Spotify-for-Developers/What-is-the-reason-for-not-allowing-games-and-quizzes/m-p/6219736/highlight/true
- Repos: https://github.com/IACBI/matah · https://github.com/colyseus/colyseus · https://github.com/rodwilco/rumpus · https://github.com/mholzi/beatify · https://github.com/tannerkrewson/drawphone · https://github.com/Kal-Elx/marenero · https://github.com/Timtam/hitster · https://github.com/boardgameio/boardgame.io · https://github.com/partykit/partykit · https://github.com/cloudflare/partykit · https://github.com/rune/rune · https://github.com/greggman/HappyFunTimes · https://github.com/khayyamsaleem/quiplash-clone · https://github.com/yanniz0r/sonq · https://github.com/sreeja-code-dev/Guessync
- Playroom Kit stream mode docs: https://playroom-docs.vercel.app/components/stream
