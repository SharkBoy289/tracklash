# Requirements: Tracklash

**Defined:** 2026-12-19
**Core Value:** A full game night with 4–8 friends runs start to finish without breaking, and every player's pick actually plays on the host's speakers.

## v1 Requirements

### Foundation (FND)
- [x] **FND-01**: pnpm TS monorepo (`apps/server`, `apps/web`, `packages/core`, `packages/protocol`) with one `pnpm verify` gate (lint, typecheck, test)
- [x] **FND-02**: CI on GitHub Actions runs `verify` and gitleaks on every PR
- [x] **FND-03**: Game core is a pure reducer with an injected clock, seeded RNG and a `MusicProvider` port; FakeSpotify implements the port

### Rooms & joining (ROOM)
- [ ] **ROOM-01**: The TV page creates a room and shows a 4-letter code (offensive-word filtered) plus a QR code
- [ ] **ROOM-02**: A player joins from a phone browser with code + name, with no account
- [ ] **ROOM-03**: The first player is VIP and can start the game ("Everybody's In") once 3+ players have joined
- [ ] **ROOM-04**: Max 8 players; extra and late joiners become audience
- [ ] **ROOM-05**: A player who locks their phone or refreshes rejoins their seat seamlessly (token; seat held 10 min in the lobby and all game long, VIP role moves on after 120 s)
- [ ] **ROOM-06**: The VIP/host can kick a player; "Same players / New players" after a game

### Host Spotify (HOST)
- [ ] **HOST-01**: The admin connects the host Spotify Premium account once (OAuth PKCE); the refresh token is stored encrypted and survives restarts
- [ ] **HOST-02**: The host chooses the playback device (Web Playback SDK on the TV/laptop page, or any Spotify Connect device), with a "Sound on" tap
- [ ] **HOST-03**: Shows the token expiry date and warns 14 days before the 6-month expiry; on `invalid_grant`, shows a reconnect QR
- [ ] **HOST-04**: If the device goes offline, the game pauses with a "speaker lost" screen and resumes when it's back

### Picking songs (PICK)
- [ ] **PICK-01**: In-game search on the phone (server-proxied, debounced, cached; shows title, artist, art, explicit flag)
- [ ] **PICK-02**: Paste/copy-link: the phone detects a Spotify track link (paste button / clipboard on focus) and resolves it to a track
- [ ] **PICK-03**: Android share target: Spotify app → Share → Tracklash opens the pick with the track pre-filled
- [ ] **PICK-04**: Connect for regulars: up to 5 allowlisted players can link their Spotify and browse Recent / Liked / Top / Playlists in-game; the link is remembered on the phone
- [ ] **PICK-05**: Picking bake-off: all pick methods prototyped and compared in owner UAT; the result sets the v1 default order
- [ ] **PICK-06**: Explicit "Lock it in"; the first locked pick counts, later ones are rejected by the server
- [ ] **PICK-07**: Duplicate song (ISRC or normalised title+artist) → "JINX!", the second player picks again without losing their pick
- [ ] **PICK-08**: Rejects non-tracks (podcasts/episodes) and unplayable tracks with a clear message

### Playback (PLAY)
- [ ] **PLAY-01**: The server owns the queue and plays one clip at a time on the host device (play uri + position_ms + device_id → pause on a timer); never uses Spotify's queue
- [ ] **PLAY-02**: Clip starts at about 30% of the track (clamped 0:30–1:15; 0:00 for short songs); clip length by player count (35/25/20 s, final 15 s)
- [ ] **PLAY-03**: Spotify commands are serialized per room and confirmed with a player-state read
- [ ] **PLAY-04**: No game audio over Spotify audio (SFX only between clips)

### Game loop (GAME)
- [ ] **GAME-01**: Rounds: 3 + final (3–5 players) or 2 + final (6–8 players); prompts drawn without repeats with type variety
- [ ] **GAME-02**: Phase deadlines come from the server; a synced countdown on all screens; auto-advance when everyone has acted; extended-timers option
- [ ] **GAME-03**: Voting: no self-vote (UI + server); non-pickers can vote; audience votes count as one combined voter
- [ ] **GAME-04**: Scoring: 100/vote × round multiplier (1/2/2/3); TRACKLASH! sweep bonus; final round ranked 3/2/1; tie-breakers
- [ ] **GAME-05**: Reveal from fewest to most votes, flipping to show the picker and **who voted for it** (public ballots)
- [ ] **GAME-06**: Winner screen; edge cases from `research/05-game-design.md` §4 handled (no picks → skip, lone song, nobody votes)
- [ ] **GAME-07**: Prompt packs (family / spicy, VIP chooses); captions-only narration on the TV
- [ ] **GAME-08**: Player-prompts mode (owner decision D4): players write prompts in the lobby; when one comes up, everyone picks and guesses whose prompt it is (bonus for a correct guess); everyone votes, the author's vote counts heaviest (weight set at playtest, start 2×), no self-votes; points split by weighted vote share

### UI (UI)
- [ ] **UI-01**: The TV UI reads from across the room and feels like Jackbox (animation, reveal moments)
- [ ] **UI-02**: The phone UI shows only what's relevant per phase, works one-handed, holds a screen wake lock

### Deploy & ops (OPS)
- [ ] **OPS-01**: Deployed to Fly.io from GitHub Actions; custom domain + TLS; secrets in Fly secrets
- [ ] **OPS-02**: Sentry errors, JSON logs, a `/healthz` uptime check that includes Spotify token health
- [ ] **OPS-03**: No deploy while rooms are active (drain check)

### Testing (TEST)
- [x] **TEST-01**: Unit + property tests for the core reducer (Vitest + fast-check)
- [x] **TEST-02**: Socket integration tests with N clients and a fake clock
- [x] **TEST-03**: Playwright E2E: 1 TV + N phone contexts play a full game against FakeSpotify (test-only clock hook, refused in prod)
- [ ] **TEST-04**: Seeded bots (Random/Greedy/Idle/Chaos/VIPLeaver) with an invariant checker: PR fuzz, nightly soak, and `pnpm bots fill CODE --n 5` for solo owner testing
- [ ] **TEST-05**: Real-Spotify contract suite (read-only nightly; playback manual only)
- [ ] **TEST-06**: AI regression: markdown test plans → Playwright generator/healer agents (assertion changes need approval); a nightly Claude explorer files `ai-found` issues
- [ ] **TEST-07**: An owner UAT checklist per phase + a "phone party" with real devices before v1

### Process (PROC)
- [ ] **PROC-01**: Draft a request to Spotify developer support asking for approval of the game (owner sends it)

## v2 Requirements
- **PICK-V2-01** (built early, v0.13): Picker chooses the clip start (slider, Intro/Auto/Custom)
- **PICK-V2-02**: Spotify Jam queue detection (if the spike proves it can be attributed to a player)
- **MODE-V2-01** (built early, v0.16): Clash head-to-head mode; **MODE-V2-02** (built early, v0.16): Who Picked It?; **MODE-V2-03**: Drop the Needle
- **PROV-V2-01**: YouTube provider; **PROV-V2-02**: Apple Music provider; **PROV-V2-03**: Manual DJ fallback
- **SOC-V2-01**: Save the night's songs as a playlist on the host account
- **OPS-V2-01**: Self-host guide so friends can run their own copy

## Out of Scope

| Feature | Reason |
|---------|--------|
| Mandatory player Spotify login | Personal-tier cap of 5 allowlisted users; zero-signup is the point |
| Song previews through the Spotify API | Removed for new apps. Phones use Spotify's own embedded player instead (v0.13) |
| More than 8 players | Round length; extras are audience |
| Voice narrator | Captions only; no audio over Spotify (III.7) |
| Commercial / venue use | Spotify policy III.10 |
| Audio analysis / chorus detection | Endpoint removed; policy III.13 |
| librespot / unofficial endpoints | Against the terms, fragile |

## Traceability

A box is ticked only when the owner has accepted it, or when it is purely technical and passes in CI.

| Requirement | Phase | Status |
|-------------|-------|--------|
| FND-01 | Phase 2 | Done (technical, passes in CI) |
| FND-02 | Phase 2 | Done (technical, passes in CI) |
| FND-03 | Phase 2 | Done (technical, passes in CI) |
| ROOM-01 | Phase 2 | Built, used by the owner on 23 Dec |
| ROOM-02 | Phase 2 | Built, used by the owner on 23 Dec |
| ROOM-03 | Phase 2 | Built, used by the owner on 23 Dec |
| ROOM-04 | Phase 2 | Built, waiting for the owner's test |
| ROOM-05 | Phase 2 | Built, waiting for the owner's test |
| ROOM-06 | Phase 8 | Built, waiting for the owner's test |
| HOST-01 | Phase 4 | Built, used by the owner on 23 Dec |
| HOST-02 | Phase 4 | Built, used by the owner on 23 Dec |
| HOST-03 | Phase 8 | Built with a button on the TV instead of a QR code, waiting for the owner's test |
| HOST-04 | Phase 8 | Built, waiting for the owner's test |
| PICK-01 | Phase 3 | Built, used by the owner on 23 Dec |
| PICK-02 | Phase 6 | Built, waiting for the owner's test |
| PICK-03 | Phase 6 | Built, but can only be tried once the game is online |
| PICK-04 | Phase 6 | **Open.** Needs the game online and up to 5 people on the Spotify app's list |
| PICK-05 | Phase 6 | **Open.** Search, pasted links and Android share are built; the comparison is the owner's to play |
| PICK-06 | Phase 3 | Built, used by the owner on 23 Dec |
| PICK-07 | Phase 7 | Built, waiting for the owner's test |
| PICK-08 | Phase 6 | Built, waiting for the owner's test |
| PLAY-01 | Phase 3 | Built, used by the owner on 23 Dec |
| PLAY-02 | Phase 4 | Built, waiting for the owner's test |
| PLAY-03 | Phase 4 | Built, waiting for the owner's test |
| PLAY-04 | Phase 9 | Built, waiting for the owner's test |
| GAME-01 | Phase 7 | Built, waiting for the owner's test |
| GAME-02 | Phase 3 | Built, waiting for the owner's test |
| GAME-03 | Phase 3 | Built, waiting for the owner's test |
| GAME-04 | Phase 7 | Built, waiting for the owner's test |
| GAME-05 | Phase 7 | Built, waiting for the owner's test |
| GAME-06 | Phase 7 | Built, waiting for the owner's test |
| GAME-07 | Phase 9 | Built, waiting for the owner's test |
| GAME-08 | Phase 7 | Built, used by the owner on 23 Dec |
| UI-01 | Phase 9 | Built, waiting for the owner's test |
| UI-02 | Phase 9 | Built, waiting for the owner's test |
| OPS-01 | Phase 5 | Prepared, **not deployed**. The owner decides (`docs/going-online.md`) |
| OPS-02 | Phase 5 | Logs and health check built. **Error reporting (Sentry) open**: needs an account |
| OPS-03 | Phase 5 | Built, not used yet: nothing is deployed |
| TEST-01 | Phase 3 | Done (technical, passes in CI) |
| TEST-02 | Phase 2 | Done (technical, passes in CI) |
| TEST-03 | Phase 3 | Done (technical, passes in CI) |
| TEST-04 | Phase 7 | Built. The nightly run starts once it is on `main` |
| TEST-05 | Phase 4 | **Open.** Would use the owner's real Spotify account |
| TEST-06 | Phase 10 | **Open.** Not needed for a game night |
| TEST-07 | Phase 10 | Checklist written (`docs/test-it.md`). **The phone party is open** |
| PROC-01 | Phase 1 | Drafted, **not sent**: the owner sends it (#14) |

**Coverage:** 46/46 v1 requirements mapped to exactly one phase. No orphans, no duplicates.

---
*Last updated: 2026-12-24, after v0.17*
