# 08: Whose Jam study (2026-12-19, issue #13)

**What this is:** a read-through of [Deablr/whose-jam](https://github.com/Deablr/whose-jam), the closest existing product to Tracklash, described in our own words.

**License:** the repo has **no license** (all rights reserved). This file contains **no code, prompts or text copied from it**, only descriptions and file paths. Nothing from it may go into the Tracklash repo. A draft asking the author for a license is in `docs/whose-jam-license-request.md`.

**How it was studied:** a shallow clone of `main` at commit `0318193` (2026-11-19, "round intros, open head-to-head votes and a player cap", PR #19) at `/Users/sharkboy/Development/Repos/_reference/whose-jam`. The clone is shallow, so the commit history and number of contributors are unknown.

**Honesty labels used below:**
- **[read]**: verified by reading the code or docs at the path given.
- **[inferred]**: my conclusion from reading, not tested.
- **Not run:** Elixir isn't installed on this machine and the brief said not to run its install scripts, so **none of its tests or the app were run**.

---

## 1. Shape in one paragraph

Elixir/Phoenix 1.8 with LiveView as the whole web layer (no separate frontend, no custom WebSocket code). One laptop opens the **host screen** `/host/:code` (alias `/tv/:code`) on the TV. Phones open `/play/:code`. Each game is one in-memory process (a GenServer) registered under its room code. Every state change is broadcast to all screens, which simply render it. Postgres only stores the prompt pools. Players search the host's music service and submit a track. The TV plays each song, and the room votes on **who picked it** (Tracklash votes on **best fit**, which is a different game). A second mode, head to head, is a bracket where songs face off and the room votes in the open. Spotify Premium or YouTube supply the music. [read: `README.md`, `docs/prd.md`, `lib/whose_jam/game/server.ex` moduledoc]

Size [read, `wc -l`]: game server 2.6k lines, host LiveView 4.9k, player LiveView 4.1k, server tests 3.1k, total about 34k lines excluding vendored assets.

## 2. Room and host-screen lifecycle

- **Create:** the home page creates a game with one or more themes. The room code is 4 characters from an alphabet with no look-alikes (letters minus I, L and O, plus the digits 2–9). There's no offensive-word filter. [read: `lib/whose_jam/game/codes.ex`]
- **Host screen = TV = controls.** One page does both. Controls sit in a slim top bar that hides during play. **The host screen is not tied to any identity: any browser that knows the code can open it.** [read: `docs/prd.md` "Host screen architecture", `lib/whose_jam_web/live/host_live.ex` `mount/3` has no auth check]
- **The game lives while a host screen is attached.** Each host screen registers with the game process, which monitors it. When the last one closes, a 30 s grace starts. A refresh comes back within that time, but if nothing returns the game ends and every phone is told. While a host screen is away doing an OAuth sign-in, the grace stretches to the sign-in window (15 min), with at most 4 sign-ins tracked at once. [read: `server.ex` host-screen section and the `:DOWN` / `:host_gone` handlers, `lib/whose_jam_web/controllers/music_auth_controller.ex`]
- **Idle cleanup:** an abandoned lobby is closed after 1 h without activity. A finished game is closed after 5 min (10 min if a victory song plays). [read: `server.ex` constants and `:ttl_check`]
- **End:** the host presses Exit, the last host screen leaves, or the game sits idle. The server broadcasts a reason and stops, and all state is discarded. "Play again" resets to the lobby and seats audience members while seats are free. [read]
- **Phone hosts:** the host can let chosen players start the game from their phones (similar to our VIP). [read: `server.ex` `set_phone_host`]

## 3. Game phases and state

All state is a single struct in the game process [read: `server.ex` struct]. The phase machine:

- `lobby` → for each theme: `intro` (15 s how-to-play card, skippable) → `answering` (each player gets N prompts) → `playing`, which repeats one round per played song, each going `revealing` (the song plays with voting closed for a delay, default 10 s) → `voting` → `results` → … → `finished`.
- **Prompt assignment ("binning")** is a pure module. Each player gets N distinct prompts, and every prompt used gets at least two pickers, so "who picked it?" stays a real guess. Deterministic with a seed. [read: `lib/whose_jam/game/binning.ex`]
- **Not every song is played:** a random share (default 80 %) of submitted songs is played, to keep the night near a 20-minute target. [read: `lib/whose_jam/game/config.ex`]
- **Edits:** a player can change a pick until the answering phase ends. The phase ends early, after a short pause, once everyone has picked. [read: `play_live.ex` edit flow, `server.ex` `maybe_end_answering`]
- **Per-viewer views:** the shared view hides who picked the current song and everyone's pending picks and votes. Each phone additionally gets its own assignments, its own vote and "is this my song". The host view adds the music auth. [read: `server.ex` `public_view` / `host_view` / `player_view`]

## 4. Spotify integration

- **Two credentials** [read: `lib/whose_jam/music/providers/spotify.ex`, `lib/whose_jam/spotify/*.ex`]:
  - **Search** uses an app-level Client Credentials token held on the server. It never touches the host account and is cached until shortly before it expires. Results are limited to 8 per query.
  - **Playback** uses the host's account via the Authorization Code flow with a client secret (not PKCE). The scopes cover streaming, reading the profile and email, and reading and modifying playback.
- **Premium check:** right after the code exchange, the server reads the profile endpoint and checks whether the product is premium. The game refuses to start unless it is. [read: `spotify/auth.ex`, `providers/spotify.ex` `connect/1` and `eligible?/1`]
- **OAuth state:** the room code, provider and sign-in id are signed into the `state` parameter (15-minute max age). Every failure redirects back with a readable message, never a crash page. [read: `music_auth_controller.ex`]
- **Redirect trick:** over plain http the redirect is always `127.0.0.1:<port>`, because Spotify rejects `localhost` and non-loopback http. This works at a LAN party because the OAuth round trip happens on the laptop that runs the server. Behind TLS it's the public domain. [read: `README.md` "Spotify setup", controller `redirect_uri`]
- **Token storage:** tokens live **only in the game process's memory**, so **every new game needs a new OAuth**, and a server restart loses them. [read: `server.ex` moduledoc "nothing is persisted"; `music` field]
- **Refresh:** the host LiveView sets a timer to refresh 60 s before expiry (with a 30 s floor), then stores the new auth on the game. The refresh keeps the **old** refresh token and ignores any new one Spotify returns (the code's own doc says so). [read: `lib/whose_jam/music.ex` `refresh_if_due`, `spotify/auth.ex` `refresh/1`, `host_live.ex` "Playback token"]
- **Device:** the host page loads the Web Playback SDK and becomes a Spotify Connect device ("TV"). There's no choice of another Connect device. [read: `assets/js/hooks/music/spotify.js`]
- **How songs play:** the **browser** (not the server) sends the play command to the Web API with the device id, the track URI and a start position, using the host's access token. Playback is "declarative": the host page carries what should be playing now (provider, config with token, URI, round id, start offset, background flag), and a JS hook reconciles the real player toward it. A round id means a repeated song still restarts. In head to head each song resumes where it left off. [read: `assets/js/hooks/music/index.js` header, `host_live.ex` "Playback approach"]
- **Clips:** normal rounds play **from 0:00** and keep playing through voting and the reveal. Only head-to-head uses clips, 15 s long starting 15 s into the song. [read: `server.ex` `@vs_clip_s`, `@vs_start_s`, `host_live.ex` `start_ms`]
- **End-of-song detection** is a heuristic: the SDK doesn't report the end of a single track, so "paused at position 0 after having played" counts as the end. The page reports which URI ended, so late reports for an old song are ignored. [read: `spotify.js`, `server.ex` `song_ended` clauses]
- **Failure handling:** SDK errors (initialization/DRM, authentication, account, playback) become a visible banner with a specific human message (for example, DRM is unavailable on an http LAN IP or in embedded browsers). If the TV never reports the end, a **voting safety timer** (song length + 120 s) starts the countdown, so a dead player can't wedge the game. When the device drops, the hook holds playback and plays whatever is wanted when it comes back. [read: `providers/spotify.ex` `playback_error_message`, `server.ex` `voting_safety`, `index.js` header]
- **Background music:** a quiet looping track under the lobby and picking. If autoplay is blocked it starts on the first click. [read: `index.js`, `server.ex` `set_background`]
- **Save the night's playlist:** a separate one-off sign-in that only asks to create a public playlist. Its token is used once and dropped. [read: `spotify/auth.ex`, `spotify/playlists.ex`, controller]

## 5. YouTube provider

[read: `lib/whose_jam/music/providers/youtube.ex`, `lib/whose_jam/youtube/*.ex`, `assets/js/hooks/music/youtube.js`, README "YouTube setup"]
- Search goes through the YouTube Data API with a server-side API key (only embeddable music videos). The quota is about 100 searches a day, so YouTube rooms debounce longer (600 ms vs 300 ms) and the server enforces spacing.
- The host signs in with Google (only the `openid` scope; no tokens or identity are kept). This is mainly so the embedded player uses the browser's own YouTube session.
- Google has no API that reports Premium, so the game **asks the host** and shows an ads warning if they answer no. It never blocks the game.
- The video must be visible (YouTube terms), so it replaces the album art on the TV. The player refuses pages opened by IP address, so the app sends the host to `localhost` or the domain and warns when the page is on an IP.

## 6. Provider abstraction

A behaviour (interface) that every music service implements: identity, requirement text, connect kind (OAuth redirect or none), video or not, configured or not, search plus a debounce hint, URI and album-art validators, authorize URL, connect, eligibility, refresh, browser config, error-message mapping, an optional yes/no "account question" plus warning, a default background track, and optional playlist saving. A provider-neutral facade handles query normalization, the 5-minute search cache, song validation and token upkeep. In dev and test a **Mock provider** plays a small catalogue, including six real NoCopyrightSounds tracks if their audio is supplied, so a whole game can run without Spotify. [read: `lib/whose_jam/music/provider.ex`, `music.ex`, `music/cache.ex`, `providers/mock.ex`]

## 7. Audience

The first 8 joiners (host can set 2–12) are players. Later joiners, and anyone joining after the start, become audience: they vote and score for correct guesses but never submit and can't win the main board. Soft cap of about 20 with a friendly message. Audience votes never give "fooled" points. [read: `config.ex`, `scoring.ex`, `docs/prd.md` capacity section]

## 8. Reconnects

- **Seat token:** on join the server signs a token holding the room code, player id and role (4 h max age). Because LiveView can't set cookies, the phone briefly navigates to a claim URL that stores it in the session cookie. The phone **also** keeps it in `localStorage` per room code, so a closed tab or a lost cookie still gets its seat back. The home page offers saved seats ("back to your game"). [read: `lib/whose_jam_web/player_token.ex`, `player_session_controller.ex`, `assets/js/hooks/player.js` SeatKeeper/SeatFinder]
- **No rotation or revocation** of that token, and no "session replaced" handling for two devices on one seat. [read; inferred from the absence of rotation code in `player_token.ex` and `server.ex` `rejoin`]
- **Presence marks AFK:** when a phone drops, Phoenix Presence tells the game, which marks the player disconnected and re-checks "everyone done?" so nobody stalls the round. **No seat expiry:** a disconnected player keeps their seat indefinitely and their submitted songs stay in the game. [read: `lib/whose_jam_web/presence.ex`, `server.ex` `presence_diff`]
- **Remount = resync:** a reconnecting phone re-derives its whole screen from the current phase. Nothing depends on having seen an earlier event. [read: `play_live.ex` moduledoc]
- No pause feature (PRD: out of scope). No screen wake lock found (grep for "wake" found nothing). [read]

## 9. Timers

All timers are messages to the game process carrying the sub-round and round index. A timer that fires after the game has moved on matches nothing and is ignored (the same idea as matah's `phaseId`). Voting starts with **no deadline**: the countdown (default 60 s) starts at the first of a majority voting, the song ending, or the safety timer. Once everyone has voted it drops to 3 s (5 s if votes can be changed), and it never lengthens. Anyone who has voted can tap "one more second" to extend the song. Phones render deadlines from an epoch-ms attribute with a 250 ms tick. [read: `server.ex` moduledoc "Voting countdown", timer handlers, `player.js` Countdown]

Gap: clients count down against their own `Date.now()`, with no server-clock offset correction (matah corrects for it). [read: `player.js` Countdown; inferred impact]

## 10. Scoring

[read: `lib/whose_jam/game/scoring.ex`, `bracket.ex`, `awards.ex`, `config.ex`]
- Guess-who: +1 for a correct guess; the picker gets +1 per player fooled (audience doesn't count), +1 if their forecast of the room's most common wrong answer comes true, and +1 if the song "split the room" (some got it, some didn't). Each rule has a host toggle.
- Head to head: +1 per vote a song wins, votes for your own song don't count, and +2 for the champion.
- End-of-game awards (best bluff, sharpest, most fooled, slowest vote, quickest pick), with ties shared.
- All of these are pure modules with their own tests.

## 11. Prompts system

Prompts live in Postgres: a **theme** (name, description, an ordered list of question styles) has many **questions** (prompt text, style, an "example only" flag for lobby previews). Styles: guess who, guess the prompt, head to head (plus one reserved, unused style). Seeds are idempotent (each pool is deleted and reinserted by name) and run on every boot. Three pools ship. The host can queue several themes as separate rounds. No user-written prompts. [read: `lib/whose_jam/content/*.ex`, `priv/repo/seeds.exs` structure, `priv/repo/migrations/`]

## 12. Tests

[read; **not run**]
- About **470** `test "..."` cases (grep count across `test/`, including e2e).
- Pure-module tests (binning, scoring, config, bracket, awards, standings); the game server tested **through its public API**, not internal state (`test/whose_jam/game/server_test.exs`, 3.1k lines); one **provider contract test run against every enabled provider** (`test/whose_jam/music/provider_contract_test.exs`); OAuth controller flow tests with a stub provider.
- **Browser E2E** (`test/e2e/*`, PhoenixTest.Playwright): one TV plus 8 devices with real device profiles (iPhone, Pixel, tablets, laptops). Each screen flashes white at one shared instant so the per-device recordings line up into one combined video. The final scores are checked against a tally the test computes independently. A "rough night" test covers a wrong code, a changed pick, changed votes, a non-voter, a phone that drops and returns, a late audience joiner, a tie and Play again. Only the music is faked. It runs a throwaway Postgres container and takes about 7 minutes.
- **Deliberately untested:** LiveView unit tests, live Spotify/YouTube HTTP calls (manual playtesting only) and the Registry.
- Tooling: `mix precommit` (warnings as errors, format, Credo, Sobelow security scan, docs build, tests). There are four custom Credo checks, each written after a problem kept coming up in review (for example no sleeps in tests and no bare `{:ok, _} =` matches), and `REVIEW.md` tells AI agents how to review a PR.

## 13. Deployment

Multi-stage Docker release (Elixir 1.20.2 / OTP 28). docker-compose runs Postgres 16 plus the app, migrates and seeds on boot, and publishes no ports in the base file so it sits behind a proxy (Dokploy/Traefik), with a local override for ports. Config comes from env vars (`SECRET_KEY_BASE`, `PHX_HOST`, `PHX_SCHEME`, Spotify and YouTube credentials). Single node, no Redis. There is no Content-Security-Policy yet (the router says why). [read: `Dockerfile`, `docker-compose*.yml`, `config/runtime.exs`, `lib/whose_jam_web/router.ex`]

---

## 14. Ideas worth borrowing (ideas only, written fresh in TypeScript)

| # | Idea | Where seen | Tracklash req |
|---|---|---|---|
| B1 | The game outlives a TV refresh: monitor host-screen connections and allow a short grace, plus a **longer grace while the host is away on the Spotify OAuth page** | `server.ex` host section | HOST-01, HOST-04 |
| B2 | Keep the seat token in `localStorage` **per room code** as well as the session, and offer "back to your game" on the home page | `player.js` SeatKeeper/SeatFinder | ROOM-05 |
| B3 | Disconnects re-check "everyone done?" right away, and submitted picks survive a disconnect | `server.ex` `presence_diff` | GAME-02, ROOM-05 |
| B4 | Every timer carries its round identity, so a stale timer is a no-op | `server.ex` timer handlers | GAME-02 (with matah's `phaseId`) |
| B5 | A **safety timer** so the game can't wedge if playback never reports back | `server.ex` `voting_safety` | PLAY-03, HOST-04 |
| B6 | Countdown that starts on majority, collapses to a few seconds once everyone is in, and never lengthens | `server.ex` moduledoc | GAME-02 |
| B7 | **Declarative playback:** the server states "what should be playing now" (URI, round id, start offset); the TV-side player reconciles toward it and reports end/error tagged with the URI, so stale reports are dropped | `hooks/music/index.js`, `host_live.ex` | PLAY-01, PLAY-03 |
| B8 | When the device drops, hold playback and resume whatever is wanted when it's back | `hooks/music/index.js` | HOST-04 |
| B9 | Map each Web Playback SDK error to a specific fix (DRM/Widevine, http on a LAN IP, embedded browsers) | `providers/spotify.ex` | HOST-02 |
| B10 | Premium check via the profile's `product` right after OAuth; block start with a clear reason | `spotify/auth.ex` | HOST-01 |
| B11 | One provider **contract test** run against every provider, FakeSpotify included | `provider_contract_test.exs` | FND-03, TEST-05, PROV-V2-01 |
| B12 | A fake provider with a few **real Creative Commons tracks**, so E2E can play real audio without Spotify | `providers/mock.ex`, README | TEST-03 |
| B13 | Search hygiene: server-side only, short cache, per-connection spacing, only players who still need to pick may search, query length cap | `play_live.ex`, `music.ex` | PICK-01 |
| B14 | Validate track URIs and album-art URLs against the provider's known patterns before anything reaches the TV | `providers/spotify.ex` | PICK-06, PICK-08 |
| B15 | Unambiguous code alphabet (no I/L/O) | `game/codes.ex` | ROOM-01 (we add the word filter) |
| B16 | Pure, seeded modules for config, scoring and assignment, plus a **runtime estimator** that derives timings from player count | `game/config.ex`, `binning.ex` | FND-03, TEST-01, GAME-01 |
| B17 | E2E with real device profiles, a **synced flash so per-device videos line up**, scores checked against an independent tally, and a "rough night" chaos scenario | `test/e2e/*`, `test/support/e2e/*` | TEST-03, TEST-04, TEST-07 |
| B18 | Head-to-head bracket with **open ballots** where the leading song plays while votes come in | `game/bracket.ex`, `server.ex` vs section | MODE-V2-01, GAME-05 |
| B19 | End-of-game awards (quickest pick and so on) for the winner screen | `game/awards.ex` | GAME-06, UI-01 |
| B20 | Save the night's playlist with a **separate narrow-scope sign-in** whose token is thrown away | `spotify/playlists.ex` | SOC-V2-01 |
| B21 | Quiet lobby music that starts on the first tap when autoplay is blocked, which doubles as the "Sound on" gesture | `hooks/music/index.js` | HOST-02, PLAY-04 |
| B22 | Turn review comments that keep coming up into custom lint rules, and keep a `REVIEW.md` for AI reviewers | `credo/checks/*`, `REVIEW.md` | FND-02 |
| B23 | Removal is announced to the room first; the removed player's future songs and choices are dropped | `server.ex` `remove` | ROOM-06 |
| B24 | Loopback redirect (`127.0.0.1`) for local OAuth dev, and the domain behind TLS | README, controller | HOST-01, OPS-01 |

## 15. Mistakes or gaps to avoid

| # | Gap in Whose Jam | Evidence | What Tracklash does instead | Req |
|---|---|---|---|---|
| G1 | **Anyone with the room code can open the host screen**, get every host control (skip, remove players, settings) and receive the **host's Spotify access token** in the page's player config | [read] `host_live.ex` mount (no auth), `client_config/1` puts the access token in `data-config`; not exploited | The TV page holds a per-room **host secret**. Only that page gets a short-lived token for the SDK, and the refresh token never leaves the server | HOST-01, HOST-02, ROOM-06 |
| G2 | Tokens only in memory: **OAuth on every game**, lost on restart | [read] `server.ex` moduledoc | One-time OAuth, encrypted refresh-token store that survives restarts | HOST-01 |
| G3 | Refresh ignores a rotated refresh token | [read] `spotify/auth.ex` `refresh/1` doc | Always save a returned refresh token. Track the 6-month expiry | HOST-01, HOST-03 |
| G4 | Token refresh runs on a UI process's timer | [read] `host_live.ex` | The server owns token health; `/healthz` reports it | HOST-03, OPS-02 |
| G5 | The **browser** sends play commands, with no serialization or confirmation read; end-of-song is a heuristic | [read] `spotify.js` | The server sends `play` → confirms with a player-state read → pauses on its own timer | PLAY-01, PLAY-03 |
| G6 | Songs play from 0:00 (clips only in head to head) | [read] `host_live.ex` `start_ms` | Clip from about 30 % in, length set by player count | PLAY-02 |
| G7 | **No duplicate-song handling** | [read] grep for duplicate/same-song logic found none | JINX: the second picker picks again | PICK-07 |
| G8 | **Search is the only way to pick** (8 results); no link paste, share target or personal library | [read] `play_live.ex`, `client.ex` | Paste/share link, Connect for regulars, search | PICK-02, PICK-03, PICK-04 |
| G9 | No seat expiry, no pause; when the host leaves, the game ends after 30 s | [read] `presence.ex`, PRD out-of-scope | 120 s seat hold; pause on TV or speaker loss | ROOM-05, HOST-04 |
| G10 | Seat token isn't rotated or revocable (4 h); no "session replaced" | [read/inferred] `player_token.ex` | Rotate on every rejoin and notify the old socket (matah's pattern) | ROOM-05 |
| G11 | Countdown uses the phone's clock, with no server offset | [read] `player.js` | `phaseEndsAt` + `serverNow` offset (matah) | GAME-02 |
| G12 | No Content-Security-Policy | [read] `router.ex` comment | CSP that allows the SDK's origins from the start | OPS-01 |
| G13 | In-memory single node: a deploy kills live games | [read] PRD | Drain check before deploy | OPS-03 |
| G14 | Postgres needed only for seed prompts | [read] `content.ex`, compose | Prompt packs as versioned JSON in the repo | GAME-07 |
| G15 | Provider HTTP calls are never tested automatically | [read] README "Testing" | Read-only nightly contract suite against real Spotify | TEST-05 |
| G16 | No screen wake lock | [read] grep found none | Wake lock + re-attach on `visibilitychange` | UI-02 |

## 16. What this means for Tracklash

- Whose Jam proves the same architecture works for a game night: one server-side game brain per room, a TV page that's also a Spotify device, thin phones, a Premium check, an audience, and a provider interface with a mock. That de-risks our plan; it doesn't change it.
- Our differentiators still hold: picking from your **own** Spotify via links, **mid-song clips**, **best-fit** voting with public ballots, JINX, and a persistent host connection.
- Its weakest area is the one that matters most to us: **host-token handling and server-owned playback** (G1–G5). Design those from our own requirements, not from it.
