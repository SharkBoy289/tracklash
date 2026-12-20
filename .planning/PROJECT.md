# Tracklash

## What This Is

A Jackbox-style party game for game nights at home. The host's TV shows the game, and friends join on their phones with a room code. A prompt appears ("a song for a breakup"), each player picks a song (often straight from their own Spotify: their history, liked songs, "oh, I just listened to one like this"), the songs play on the host's speakers through one always-connected Spotify Premium account, and everyone votes for the best fit.

## Core Value

A full game night with 4–8 friends runs start to finish without breaking, and every player's pick actually plays on the host's speakers.

## Requirements

### Validated

(None yet; ship to validate)

### Active

- [ ] Room flow like Jackbox: the TV shows a 4-letter code and a QR code; phones join without any account; the first player is VIP and presses "Everybody's In"; late joiners become the audience
- [ ] Players pick songs **from their own Spotify app with no login**: Share → Copy link → paste (and the Android share sheet → game, where supported). The server resolves the track through the host account
- [ ] In-game search as a second way to pick (server proxies Spotify search with the host token)
- [ ] One pick per player per round: an explicit "Lock it in"; the first locked pick counts and later ones are ignored
- [ ] Duplicate song → "JINX!", the second player picks again (the rejected pick doesn't count)
- [ ] Server-owned queue: plays one clip at a time on the host device (`play` with uri, position_ms, device_id → pause on a timer); never uses Spotify's queue
- [ ] Clip auto-start at about 30% of the track (clamped 0:30–1:15), with clip length set by player count
- [ ] Voting: no self-votes; **public ballots** shown at the reveal; scoring ×1/×2/×3 by round; a TRACKLASH! sweep bonus; final round ranked 3/2/1
- [ ] Phases with server deadlines, auto-advance when everyone has acted, and extended-timers mode
- [ ] Seamless reconnect for locked or refreshed phones (seat hold); the game pauses if the host screen or Spotify device drops
- [ ] Host Spotify connection: one-time OAuth (PKCE), encrypted refresh-token store, a warning before the 6-month expiry, a reconnect QR
- [ ] Prompt packs (family and spicy), captions-only narration on the TV
- [ ] Hosted always-on (Fly.io), and a full test pyramid: unit, integration, Playwright with TV + phones, bots, owner UAT

### Out of Scope (v1)

- Mandatory player Spotify logins: the point is zero signup. Share links give access to personal history without logging in. (Optional "Connect for regulars", up to 5 allowlisted friends, is in scope as PICK-04.)
- Players hearing previews on their phones: Spotify removed `preview_url`
- A picker start-time slider: deferred to v1.1
- Other music providers (YouTube, Apple Music, Manual DJ): the interfaces exist from day one, implementations come post-v1
- More than 8 players: extra people join as audience
- A voice narrator: captions only (also avoids audio over Spotify, policy III.7)
- Commercial or public-venue use: Spotify policy III.10
- Additional game modes (Clash, Who Picked It?, Drop the Needle): v1.1+

## Context

- Research: `.planning/research/01–06` + `SUMMARY.md`; risks: `.planning/RISKS.md`.
- **Spotify policy III.2 bans games** (policy effective 7 Jan 2027). The enforcement target is the **developer app (Client ID)**, which Spotify can revoke. Player accounts and the host's listening account are not what gets banned. No case was found of Spotify revoking a small private, non-commercial game. The owner will also **ask Spotify** for approval, and builds regardless.
- Only one Spotify account is involved: the host's Premium account, which also owns the free developer app registration. Players need nothing.
- Possible base code: `IACBI/matah` (MIT, TS + Socket.IO, Quiplash loop). The spike decides whether to fork or build fresh.
- The repo is public, and work continues across Claude sessions and accounts through GitHub Issues (`docs/SOP-tickets.md`) and `.planning/STATE.md`.

## Constraints

- **Music**: Spotify Web API, Personal tier, owner Premium. Search returns at most 10 results/request; refresh tokens expire 6 months after authorization.
- **Playback device**: a laptop running Chrome on HDMI (Web Playback SDK) or a Spotify Connect device; smart-TV browsers are unreliable.
- **Stack**: TypeScript pnpm monorepo, Fastify + Socket.IO, React + Vite, zod, Vitest, Playwright.
- **Budget**: hobby, about $1–5/mo.
- **Security**: public repo, no secrets in git, encrypted token store, gitleaks in CI.
- **Testing**: automated tests never touch the real Spotify account (FakeSpotify); the owner does UAT on every testable step.

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| Spotify first, private non-commercial, ask Spotify in parallel | Owner wants Spotify for personal libraries; enforcement risk is to the Client ID only | — Pending |
| Players pick via share links, no player login | Zero signup, access to their own history and likes, no 5-user cap | — Pending |
| Server-owned queue, one clip at a time | Spotify queue can't be edited; enforces first-pick-counts | — Pending |
| Server-authoritative pure reducer; phones render state | Jackbox pattern; testable; TV refresh-safe | — Pending |
| Spike `IACBI/matah` before fork vs fresh | Promising but single-author | — Pending |
| JINX on duplicates; public ballots; 8-player cap; captions only; auto clip start | Owner choices 2026-12-19 | — Pending |
| Fly.io hosting | Always-on WebSockets for about $1/mo | — Pending |

## Evolution

This document evolves at phase transitions and milestone boundaries.

**After each phase transition** (via `/gsd-transition`):
1. Requirements invalidated? → Move to Out of Scope with reason
2. Requirements validated? → Move to Validated with phase reference
3. New requirements emerged? → Add to Active
4. Decisions to log? → Add to Key Decisions
5. "What This Is" still accurate? → Update if drifted

**After each milestone** (via `/gsd-complete-milestone`):
1. Full review of all sections
2. Core Value check: still the right priority?
3. Audit Out of Scope: reasons still valid?
4. Update Context with current state

---
*Last updated: 2026-12-19 after initialization*
