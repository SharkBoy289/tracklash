---
gsd_state_version: '1.0'
status: executing
progress:
  total_phases: 10
  completed_phases: 0
  total_plans: 0
  completed_plans: 0
  percent: 0
---

# Project State

## Project Reference

See: .planning/PROJECT.md (updated 2026-12-19)

**Core value:** A full game night with 4–8 friends runs start to finish without breaking, and every player's pick actually plays on the host's speakers.
**Current focus:** Phase 4: real Spotify in the game, target December 25

## Current Position

Phase: 3 of 10 (full game on fake music), with Phase 2 built and the Phase 1 owner items open
Plan: 0 of TBD in current phase
Status: The owner played the first whole game with real Spotify on 2026-12-23 (one phone, three bots). Next: a game with several real people, on the TV
Last activity: 2026-12-23. Earlier: 2026-12-19 (roadmap created: 10 phases, 45/45 v1 requirements mapped; 2026-12-20 GAME-08 added → 46)

Progress: [░░░░░░░░░░] 0%

## Performance Metrics

**Velocity:**
- Total plans completed: 0
- Average duration: -
- Total execution time: 0.0 hours

**By Phase:**

| Phase | Plans | Total | Avg/Plan |
|-------|-------|-------|----------|
| - | - | - | - |

**Recent Trend:**
- Last 5 plans: -
- Trend: -

*Updated after each plan completion*

## Accumulated Context

### Decisions

Decisions are logged in the PROJECT.md Key Decisions table.
Recent decisions affecting current work:

- Init: Spotify first, private and non-commercial; the owner asks Spotify for approval in parallel (PROC-01, Phase 1)
- Init: Players pick with no login (search, share links); Connect for regulars (up to 5 allowlisted) is one bake-off candidate
- Roadmap: Phase 1 spike decides fork `IACBI/matah` vs build fresh before any foundation code
- Roadmap: Deploy (Phase 5) comes before the picking bake-off (Phase 6): clipboard paste, the Android share target and the player Spotify login need a fixed HTTPS address
- Roadmap: Seat-preserving reconnect (ROOM-05) is built into the lobby (Phase 2), not added later, so phones that lock during UAT don't lose their seat

### Pending Todos

None yet.

### Blockers/Concerns

- Phase 1: The owner must create the Spotify developer app (Personal tier, on the Premium account) and have the Client ID ready. The spike and the approval request both need it.
- Phase 6: The Personal tier allows the owner + 5 users. Connect for regulars (PICK-04) uses those slots, and any live-contract test account (TEST-05) counts too.
- PROJECT.md "Out of Scope (v1)" lists "Player Spotify logins / OAuth", which conflicts with PICK-04 (optional login for up to 5 regulars). REQUIREMENTS.md only rules out *mandatory* login. The PROJECT.md wording needs reconciling.
- R1: Spotify policy III.2 (no games) is an accepted risk; enforcement targets the Client ID.

## Deferred Items

Items acknowledged and carried forward from previous milestone close:

| Category | Item | Status | Deferred At |
|----------|------|--------|-------------|
| *(none)* | | | |

## Session Continuity

Last session: 2026-12-23. The owner is switching Claude accounts and will continue testing later.
**Newest version: `feat/42-over-the-top` (PR #45).** It contains every earlier PR (#16 to #44). None are merged; merging is the owner's call.

**Waiting on the owner: play #45 with real Spotify.** Nobody has played it yet. Questions:
1. Do the bar and the music end together when a song plays to its end?
2. Which big moment is funny, and which is annoying by round 4?
3. Is any screen too fast to read?
4. Are the sound effects any good? Claude cannot hear them.

**Next for Claude:** #43, hearing your song on your phone before submitting. The research and the plan are in the issue. Then the rest of `docs/game-vault/polish-plan.md`.

**To run it on the owner's Mac** (main checkout, `~/Development/Repos/tracklash`):
- `PORT=3200 pnpm play`, then http://127.0.0.1:3200/tv in Chrome, never the browser inside the Claude app. The Spotify login is saved in `.data/`, so it needs no new login.
- "Address already in use" means the game is already running. Just open the page.
- Fake friends, after the owner's phone has joined: `TRACKLASH_URL=http://127.0.0.1:3200 pnpm bots CODE 3`.
- Port 3100 may still run an early version. It is not the one to test.
- Do not run browser tests while the owner is playing: the same Mac plays the music.

**Ends with the old session:** the hourly work loop, and possibly the running game.

## GitHub issue map (2026-12-19)
Epics: P1 #1 · P2 #2 · P3 #3 · P4 #4 · P5 #5 · P6 #6 · P7 #10 · P8 #7 · P9 #8 · P10 #9 (P7 was created later after an API error, so numbers are out of order).
Phase 1 tickets: #11 owner creates the Spotify dev app (blocks #12) · #12 playback spike · #13 matah fork-or-fresh · #14 owner sends the approval request.
#15 lobby on phones.

**2026-12-23:** The owner wants to be hands-on only for testing. Claude makes technical decisions and records them. Target: playable by December 25.
Waiting on the owner: sending the approval request (#14). The Spotify app (#11) exists and is connected, so that issue can be closed.
Built, in open PRs stacked on #16: prompt packs (#21), scripts (#22), Spotify adapter (#23), full game (#20).
Real Spotify is wired into the server and the TV page (#25). The owner played a whole game with it on 2026-12-23.
Host controls from Phase 8 are built (#27): pause, don't wait, remove a player, end the game, and stop when the sound breaks.
Party feel from Phase 9 is built (#29): host captions, sound effects, reveal and winner moments, play again with the same players.
Picking by pasted Spotify link from Phase 6 is built (#31). The rest of the bake-off (Android share, Connect for regulars) needs a public HTTPS address first.
A game survives a server crash or restart (#33): rooms are saved in `.data/rooms-<port>.json`, and `pnpm play` starts itself again after a crash. This also covers part of Phase 5 (a deploy never wipes a game).
Hardening (#35): a fresh review found nine problems, all fixed. `CHAOS=1000 pnpm test chaos` plays that many games where phones drop, players get removed, music fails and the server crashes.
Jackbox feel (#42): items 1 to 6 and 9 of `docs/game-vault/polish-plan.md` are built, and part of 8. Next from that plan: 7 (one card for all zero-vote songs), 10 (emoji during songs), 11 (podium), 12 (pokeable lobby).
First-timers (#37): phones explain the game in the lobby, round one's captions teach the rules, and `docs/game-night.md` is the host's one-page guide.
