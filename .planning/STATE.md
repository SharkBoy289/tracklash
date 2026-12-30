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
**Current focus:** What the owner notices in real games online

## Current Position

Phase: 10 of 10 in code. Phases 5 (online) and 6 (Connect for regulars) are partly open, see below
Plan: none. The work was done ticket by ticket, not with GSD plans
Status: **v1.0 is built (2026-12-24); the owner is trying it and the demo since 2026-12-29 and sends feedback.** They played online with real people on 2026-12-29 ("it was really fun")
Last activity: 2026-12-29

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

Last session: 2026-12-24. The owner asked for the whole game to be built that day, with Claude testing each step and every version kept and logged.

**Newest version: v1.3.1** (released 2026-12-30, after v1.2.2 and v1.3.0 the same day, all approved by the owner). The owner wants three-part numbers. `VERSIONS.md` lists all versions, what each added, and what the owner said about it. The owner approved the release: everything is merged into `main` through PR #81, with a merge commit so the version tags stay in its history. New work starts from `main`.

**Waiting on the owner:**
1. Play again with friends and try the skip votes, the new reactions and explicit songs (#71). The first online game with real people was on 2026-12-29: "it was really fun."
2. Try the demo on a real phone.
3. Try what no real game has tested yet: bonus prompts, the slider, shorter songs.
4. Send the approval request to Spotify (#14).
5. A second host with their own Spotify at the same time (add them under User Management first).

**Open, and why:**
- Connect for regulars (PICK-04): needs the game online and names on the Spotify app's list.
- Error reporting with Sentry (OPS-02): needs an account.
- Checks against the real Spotify (TEST-05): would use the owner's account.
- The nightly AI explorer (TEST-06): not needed for a game night.
- The phone party (TEST-07).

**Next for Claude:** whatever the test finds. Start from the owner's notes, not from new features.

**To run it:** `cd ~/Development/Repos/tracklash-versions/v1.0 && pnpm try v1.0 --spotify`, then http://127.0.0.1:3400/tv in Chrome, never the browser inside the Claude app. The Spotify login in the main checkout's `.data/` is reused. The main checkout may still be on an older branch without `pnpm try`.
Do not run browser tests while the owner is playing: the same Mac plays the music.

**2026-12-29, after v1.0 (open PRs, no version tag yet):** speaker screen (#60), public demo with bots and original music (#65), typed-in timers and clearer sound and bot controls (#67), color themes and four more prompt packs (#63).
**The demo is online since 2026-12-29: https://demo.tracklash.party** (Fly.io app `tracklash-demo`, the owner's account, deployed from PR #70). Update it with `fly deploy --config fly.demo.toml --ha=false`. Restarts end open demo games. The owner also approved the Spotify version online for their own parties. It runs under an address kept out of this public repo; the owner has it. **Owner-tested there on 2026-12-29:** Spotify login, sound, and a whole game with bots. Since #69 every host connects their own Spotify and there is no host password. Fly's 5-minute limit ended once the owner added a card: both servers ran past 6 minutes (Claude checked). Also owner-tested: a game with real people online ("really fun"). Not tested: two real accounts at once.
**Online now, on both sites: v1.3.1.** The owner reported on v1.2 that clipping did not work. The server's log then showed why: Spotify ignores the start position and begins near the top. v1.2.2 makes it jump, #90 checks that it did. Untested by the owner: those fixes, lyric search (#78), bonus prompts, the slider fix, shorter songs (v1.1), player characters (#62), saved songs (#75) and autofill (#79). Of the characters they have only seen the drawings. An update can close open rooms, so only do it when `/healthz` says `"busy":false`.
**Waiting for a decision by the owner:** side bets (#64, maybe replaced by #73), and what they meant by "Dusty" in the notes on the characters (#62).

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
