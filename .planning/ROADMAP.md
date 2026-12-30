# Roadmap: Tracklash

## Overview

Tracklash goes from "will Spotify even let us do this" to a game night that runs without breaking. Phase 1 kills the biggest risks before any product code: a real clip playing mid-song on the TV speakers, the fork-or-fresh call on `IACBI/matah`, and the approval request to Spotify. Phases 2–4 build a thin vertical game: friends join a room, play a whole skeleton game on fake music, then hear their real picks on the host speakers. Phase 5 puts it online at a fixed HTTPS address, which the picking bake-off in Phase 6 needs (clipboard paste, the Android share target and the player Spotify login all require one). Phases 7–9 complete the rules, recovery and Jackbox feel, and Phase 10 proves it with a real phone party. Test layers grow with each phase instead of arriving at the end, and the owner runs UAT at the end of every phase.

## Phases

**Phase Numbering:**
- Integer phases (1, 2, 3): Planned milestone work
- Decimal phases (2.1, 2.2): Urgent insertions (marked with INSERTED)

Decimal phases appear between their surrounding integers in numeric order.

- [ ] **Phase 1: Risk Spikes & Spotify Ask** - Real clip plays mid-song on the TV speakers; fork-or-fresh decided; approval request sent
- [ ] **Phase 2: Lobby on Phones** - Monorepo + CI; TV shows code and QR; phones join with no account and keep their seat
- [ ] **Phase 3: Skeleton Game on Fake Music** - Whole prompt → pick → listen → vote game end to end on FakeSpotify
- [ ] **Phase 4: Real Spotify on the Host Speakers** - Host account connected once; every locked pick plays as a real clip on the chosen device
- [ ] **Phase 5: Live on the Internet** - Always-on at a custom HTTPS domain on Fly.io, monitored, never wiped mid-game by a deploy
- [ ] **Phase 6: Picking Bake-off** - Pick from your own Spotify (paste link, Android share, Connect for regulars), then choose the default
- [ ] **Phase 7: Full Game Rules & Reveal** - Real round structure, JINX, scoring, public-ballot reveal, winner; bots fill the room
- [ ] **Phase 8: Recovery & Host Controls** - Speaker lost, token expiry and reconnect QR, kick, same/new players
- [ ] **Phase 9: Jackbox Feel** - TV readable from the couch with show-like animation; one-handed phones; packs and captions
- [ ] **Phase 10: Game Night Ready** - Phone party with real friends passes; AI-maintained regression tests and nightly explorer

### How testing grows

| Phase | Test layers added (see `research/04-testing-strategy.md`) |
|-------|-----------------------------------------------------------|
| 2 | L0 static checks + gitleaks in CI, L2 protocol contracts, L3 socket integration with N clients and a fake clock |
| 3 | L1 reducer unit + property tests, L7 Playwright (1 TV + N phones, test-only clock hook) |
| 4 | L5 Spotify adapter tests on recorded fixtures, L6 live contract suite (nightly read-only, playback manual), fake Web Playback SDK stub |
| 5 | Post-deploy smoke check, `/healthz` uptime monitor |
| 6 | E2E flows for paste and share-target picks; link-parsing fixtures |
| 7 | L4 seeded bots + invariant checker (PR fuzz, nightly soak, `pnpm bots fill`) |
| 8 | FakeSpotify fault injection for speaker loss and token expiry; reconnect and kick E2E |
| 9 | L8 visual baselines for the TV and phone screens |
| 10 | L10 Playwright agents from markdown plans (assertion guard) + nightly Claude explorer; L11 phone party |

Owner UAT (L11) closes every phase via `/gsd-verify-work`.

## Phase Details

### Phase 1: Risk Spikes & Spotify Ask
**Goal**: Before any product code, the owner knows a real song clip can start mid-song and stop on time on the TV speakers, has decided whether to fork `IACBI/matah` or build fresh, and has sent Spotify the approval request
**Mode:** mvp
**Depends on**: Nothing (first phase)
**Requirements**: PROC-01
**Success Criteria** (what must be TRUE):
  1. The owner hears a real song start about 30% of the way in on the TV speakers and stop after the set number of seconds. A throwaway spike script triggers it on laptop Chrome over HDMI (Web Playback SDK) and on at least one Spotify Connect device
  2. The spike notes record a measured result for each open question in `research/01-spotify-api.md`: play with `position_ms`, pause, device transfer, start latency and offset accuracy, no radio/autoplay after a pause, the device staying listed with the tab in the background, a search burst, and `invalid_grant` handling
  3. A decision record says "fork `IACBI/matah`" or "build fresh", based on reading its code and running its tests, and the owner has approved it
  4. The owner has reviewed `docs/spotify-approval-request.md`, filled in the Client ID and sent it to Spotify, and the send date is logged in STATE.md
**UAT**: The owner listens to the spike clip on the TV and a Connect speaker, reads the spike notes and the fork-or-fresh decision record and approves or changes the decision, then sends the Spotify request.
**Plans**: TBD

### Phase 2: Lobby on Phones
**Goal**: Friends can join a room from their phones with no account and keep their seat, on a codebase where every PR is checked automatically
**Mode:** mvp
**Depends on**: Phase 1 (the fork-or-fresh decision sets the code base)
**Requirements**: FND-01, FND-02, FND-03, ROOM-01, ROOM-02, ROOM-03, ROOM-04, ROOM-05, TEST-02
**Success Criteria** (what must be TRUE):
  1. Opening the TV page shows a 4-letter room code (never a rude word) and a QR code, and scanning the QR on a phone opens the join form with the code filled in
  2. A friend joins from their phone browser with only the code and a name, with no account, and their name appears on the TV within about a second
  3. The first player is VIP and gets an "Everybody's In" button that only works once 3+ players have joined. A 9th phone, or anyone joining after the start, lands in the audience
  4. A player who locks their phone or refreshes the page comes back to the same seat without retyping anything (seat held for 120 s)
  5. Every PR runs `pnpm verify` (lint, typecheck, tests including multi-phone socket tests on a fake clock) plus gitleaks in GitHub Actions. `SPOTIFY=fake pnpm dev` starts the whole app with no Spotify account at all
**UAT**: The owner opens the TV page on the laptop, joins with their own phone via the QR code, adds two more players from laptop browser tabs, starts from the VIP phone, joins one more tab after the start (audience), locks the phone for 30 s and checks it returns to the same seat, then opens a small PR and sees CI go green.
**Plans**: TBD
**UI hint**: yes

### Phase 3: Skeleton Game on Fake Music
**Goal**: A group can play a whole prompt → pick → listen → vote game from the TV and their phones, with fake music standing in for Spotify
**Mode:** mvp
**Depends on**: Phase 2
**Requirements**: PICK-01, PICK-06, PLAY-01, GAME-02, GAME-03, TEST-01, TEST-03
**Success Criteria** (what must be TRUE):
  1. After "Everybody's In", the TV shows a prompt and a countdown, and every phone shows the same time left (within a second)
  2. Each player searches for a song on their phone, sees title, artist, cover art and an explicit tag, and taps "Lock it in". A second lock-in from the same player is refused and the phone stays on "Locked in"
  3. The TV plays the locked songs one at a time ("Now playing" with progress), then opens voting. Nobody can vote for their own song, players who didn't pick can still vote, and the audience counts as one combined voter
  4. Each phase ends early once everyone has acted and otherwise at its deadline, and turning on extended timers makes every phase longer
  5. CI runs reducer unit and property tests plus a Playwright test in which 1 TV and 3 phones play a whole game against FakeSpotify. The test clock hook refuses to start in production
**UAT**: With `SPOTIFY=fake pnpm dev`, the owner plays a whole skeleton game on the TV, their phone and two tabs: search and lock in (and try to lock twice), watch the songs play in turn, vote (and try to vote for their own song), let one phase run out the clock, and replay with extended timers on.
**Plans**: TBD
**UI hint**: yes

### Phase 4: Real Spotify on the Host Speakers
**Goal**: The game plays every locked pick as a real clip on the host's speakers, through the owner's one connected Premium account
**Mode:** mvp
**Depends on**: Phase 3 (and the Phase 1 spike findings)
**Requirements**: HOST-01, HOST-02, PLAY-02, PLAY-03, TEST-05
**Success Criteria** (what must be TRUE):
  1. The owner connects their Spotify Premium account once from the admin page, and it is still connected after a server restart. The token is stored encrypted and never appears in git or logs
  2. The host chooses where music plays, either the TV/laptop page itself (Web Playback SDK) or any Spotify Connect device, and one "Sound on" tap is enough to start
  3. In a game, players' searches return real Spotify songs, and each locked pick plays on the host speakers starting about 30% in (between 0:30 and 1:15, or from 0:00 for short songs), for 35/25/20 s depending on player count, then pauses
  4. Clips never overlap or play out of order, even when phases change quickly. Nothing is added to the host's Spotify queue, and no radio or autoplay song follows a clip
  5. The real-Spotify contract suite runs read-only every night, and its playback part runs only when the owner starts it by hand. Regular CI never touches the real account
**UAT**: The owner connects Spotify on the admin page, restarts the server and checks it is still connected, picks the laptop as the device and taps "Sound on", plays a round with real searches and checks that each clip starts mid-song and stops on time, opens the Spotify app to confirm the queue is untouched, switches to a Connect speaker, and runs the manual playback suite once.
**Plans**: TBD
**UI hint**: yes

### Phase 5: Live on the Internet
**Goal**: The game runs always-on at its own HTTPS address, deploys itself from GitHub, reports its own health, and is never wiped mid-game by a deploy
**Mode:** mvp
**Depends on**: Phase 4 (health checks include Spotify token health)
**Requirements**: OPS-01, OPS-02, OPS-03
**Success Criteria** (what must be TRUE):
  1. Friends open the game at the custom domain over HTTPS from Wi-Fi or cellular. Merging to `main` deploys it to Fly.io automatically, and every secret lives in Fly secrets, not the repo
  2. The host Spotify connection survives a redeploy (the encrypted token sits on the Fly volume)
  3. A server error shows up in Sentry tagged with room and phase, logs are JSON, and `/healthz` reports server and Spotify-token health to an uptime check that alerts when either fails
  4. A deploy started while a game is running waits until no rooms are active, so a game in progress is never wiped
**UAT**: The owner merges a small change and watches it go live, joins from a phone on cellular, connects Spotify on the production domain and redeploys to confirm it stays connected, triggers a test error and finds it in Sentry, then starts a deploy mid-game and confirms the game finishes first.
**Plans**: TBD

### Phase 6: Picking Bake-off
**Goal**: Players can pick songs straight from their own Spotify in every candidate way, and the owner chooses which way the pick screen leads with
**Mode:** mvp
**Depends on**: Phase 5 (clipboard paste, the share target and the player Spotify login need the fixed HTTPS address)
**Requirements**: PICK-02, PICK-03, PICK-04, PICK-05, PICK-08
**Success Criteria** (what must be TRUE):
  1. A player copies a song link in their own Spotify app (Share → Copy link), switches back to the game, and the pick screen offers that song ready to lock in (paste button, or clipboard check on focus)
  2. On Android, Spotify → Share → Tracklash opens the pick screen with the song already filled in
  3. Up to 5 allowlisted regulars can link their Spotify once and browse their Recent, Liked, Top and Playlists inside the game, and their phone remembers the link next game
  4. Sharing or pasting a podcast, episode or unplayable track shows a clear "songs only" or "can't play this one" message instead of locking it in
  5. The owner has tried every method in real rounds on iPhone and Android, a written scorecard compares them, and the pick screen shows the methods in the chosen default order
**UAT**: The owner and at least one friend play rounds using each method on iPhone and Android (search, copy-link paste, Android share sheet, Connect for regulars browsing Recent/Liked), try pasting a podcast link, fill in the bake-off scorecard (speed, ease, vibe), and set the default order.
**Plans**: TBD
**UI hint**: yes

### Phase 7: Full Game Rules & Reveal
**Goal**: A game plays by the real rules (round count, JINX, multipliers, the final, the public-ballot reveal, a winner), and the owner can test a full room alone with bots
**Mode:** mvp
**Depends on**: Phase 3 (game core) and Phase 4 (real track metadata for JINX matching)
**Requirements**: GAME-01, GAME-04, GAME-05, GAME-06, GAME-08, PICK-07, TEST-04
**Success Criteria** (what must be TRUE):
  1. A game runs 3 rounds + a final with 3–5 players, or 2 rounds + a final with 6–8, and no prompt repeats within a game
  2. When two players pick the same song (matched across releases by ISRC or normalised title + artist), the second sees "JINX!" and picks again, and the rejected pick does not use up their one pick
  3. The reveal goes from fewest to most votes, flipping each song to show who picked it and who voted for it. Scores use 100 per vote × the round multiplier, the TRACKLASH! sweep bonus, and ranked 3/2/1 voting in the final, with tie-breakers
  4. The game ends on a winner screen, and odd rounds never stall: no picks skips the round, a lone song wins by walkover, and nobody voting moves on
  5. In player-prompts mode, each player's prompts come up in the game, the room guesses whose prompt each was, the author's vote counts heaviest, and no one can vote for their own song
  6. The owner runs `pnpm bots fill CODE --n 5` and plays a full 6-player game alone, and CI fuzzes seeded bot games on every PR (with a longer nightly soak) with no invariant violations
**UAT**: The owner fills a room with `pnpm bots fill` and plays a 6-player game (2 + final) and a 4-player game (3 + final), deliberately picks a song a bot already locked to trigger JINX, watches the reveal show voters' names, checks the final-round ranked vote and the winner screen, and plays one round where nobody picks. Then plays a player-prompts game: writes a prompt, sees it come up, checks the whose-prompt guess and that the author's vote counted heavier in the scores.
**Plans**: TBD
**UI hint**: yes

### Phase 8: Recovery & Host Controls
**Goal**: When something goes wrong mid-night (the speaker drops, the Spotify token expires, a player misbehaves), the game pauses or recovers instead of ending, and the host can run it back
**Mode:** mvp
**Depends on**: Phase 7
**Requirements**: ROOM-06, HOST-03, HOST-04
**Success Criteria** (what must be TRUE):
  1. If the speaker drops mid-game (Spotify app closed, TV tab closed, device asleep), the game pauses on a "speaker lost" screen and resumes from the current song once the device is back
  2. The admin page shows when the Spotify connection expires and warns 14 days ahead. If Spotify rejects the token, the TV shows a reconnect QR and the owner reconnects from their phone without restarting anything
  3. The VIP or host can kick a player, the kicked phone is told it was removed, and the game stops waiting for that player
  4. After the winner screen, the VIP picks "Same players" to start a new game with everyone still seated, or "New players" to reopen the lobby
**UAT**: The owner closes the Spotify device mid-clip and reopens it, revokes the app in Spotify account settings to force the reconnect QR and reconnects from their phone, kicks a tab player, then runs both "Same players" and "New players".
**Plans**: TBD
**UI hint**: yes

### Phase 9: Jackbox Feel
**Goal**: The TV reads from across the room and feels like a Jackbox show, and the phone is a calm, one-handed controller
**Mode:** mvp
**Depends on**: Phase 8
**Requirements**: UI-01, UI-02, GAME-07, PLAY-04
**Success Criteria** (what must be TRUE):
  1. From the couch (about 3 m away), everyone can read the prompt, timer, song cards and scores on the TV, and transitions and the reveal are animated like a show
  2. Each phone shows only what matters in the current phase, works one-handed, and stays awake for the whole game
  3. The VIP chooses the Family or Spicy prompt pack before starting, and the TV shows the host's lines as captions with no voice
  4. Sound effects play only between clips and never over a song
**UAT**: The owner plays a full game on the real TV from the couch and rates readability and feel, uses the phone one-handed and checks it never sleeps, plays one Family and one Spicy game, and listens for any sound over a song.
**Plans**: TBD
**UI hint**: yes

### Phase 10: Game Night Ready
**Goal**: A real game night with 4–8 friends on their own phones runs start to finish without breaking, and regressions get caught automatically from then on
**Mode:** mvp
**Depends on**: Phase 9
**Requirements**: TEST-06, TEST-07
**Success Criteria** (what must be TRUE):
  1. A phone party of 4–8 friends on real iPhones and Androids (at least one on cellular) plays three full games on the live site (warm-up, chaos cards, just play), and every locked pick plays on the host speakers
  2. After the party there are zero open `uat` + `blocker` issues, and every phase has a UAT record whose failures link to issues
  3. Key flows have markdown test plans, Playwright agents generate the tests from them, and CI blocks any healer change to an assertion without owner approval
  4. A nightly Claude explorer plays the app with bots against a rotating charter and files `ai-found` issues the owner can triage
**UAT**: The phone party itself (about 45 minutes, three games, a short feedback form from every friend), followed by triaging one night's `ai-found` issues.
**Plans**: TBD

## Progress

**Execution Order:**
Phases execute in numeric order: 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8 → 9 → 10

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 1. Risk Spikes & Spotify Ask | no GSD plans | Spike answered by the real game; approval request not sent (#14) | - |
| 2. Lobby on Phones | no GSD plans | Built, used by the owner | - |
| 3. Skeleton Game on Fake Music | no GSD plans | Built, used by the owner | - |
| 4. Real Spotify on the Host Speakers | no GSD plans | Built, used by the owner on the laptop | - |
| 5. Live on the Internet | no GSD plans | Prepared, not deployed | - |
| 6. Picking Bake-off | no GSD plans | Search, links and Android share built; Connect for regulars open | - |
| 7. Full Game Rules & Reveal | no GSD plans | Built, waiting for the owner | - |
| 8. Recovery & Host Controls | no GSD plans | Built, waiting for the owner | - |
| 9. Jackbox Feel | no GSD plans | Built, waiting for the owner | - |
| 10. Game Night Ready | no GSD plans | Open: the party with real friends | - |
