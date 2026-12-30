# Trust ledger: what is actually known

Purpose: keep apart what the owner has **reviewed or tested**, what the owner has only **agreed to in principle**, and what Claude **verified** vs **took from an agent report**. Update it at every checkpoint. Bottom line first.

**Bottom line (2026-12-24):** The complete version (v1.0) is built, and **nobody has played it**. The owner has played v0.9 only: one whole game with real Spotify on the laptop, one phone and three bots, "really fun and worked". Everything after v0.9 was checked by Claude with made-up music, pretend phones and a pretend Spotify. Never tried by anyone: several real people, a real TV, the new sounds, listening on a real iPhone or Android, losing the real speaker or login, and the internet. The owner has not read the research files, PROJECT.md, REQUIREMENTS.md or the Spotify email draft in detail.

## Owner: decided, reviewed, tested

| Item | Status | Notes |
|---|---|---|
| Premium host, prompt → pick → vote, public repo | Decided | Answered directly |
| D1 Spotify first, private, also ask Spotify | Decided | Based on Claude's summary of the policy risk |
| D2 Spike matah before fork vs fresh | Decided | |
| JINX duplicates, public ballots, 8-player cap, captions, auto clip start | Decided | |
| D4 player-prompts mode: heavy vote for the prompt's author, no self-votes | Decided, in v1 (GAME-08, Phase 7) | Author's vote weight TBD (start 2×); whether author picks for own prompt still open |
| Hands-on only for testing and critiquing; Claude makes technical calls | Decided (2026-12-23) | Target date December 25 |
| Decision 001: build fresh, copy matah parts | **Claude decided, owner has not read it** | Reversible |
| Lobby on phones (#15) | **Used by owner** in a real game | One phone; model and browser not recorded |
| Real Spotify sound in Chrome on the laptop (#25) | **Tested by owner**: "sound works!" | Login, search, clips and the browser speaker |
| Whole game in "We write our own" mode | **Played by owner** with 3 bots, to the winner | "Was really fun and worked." Asked for: matching bar, shorter waits, an over-the-top Jackbox feel, hearing your song before submitting |
| Clip length of 35 s | **Owner skipped every clip timed**, after 11 to 16 s | All 9 clips timed from start to end. Worked out from the code: only the VIP or a failure ends a clip early, and none failed. Playing with bots, so real people may differ |
| Try all pick methods in a bake-off | Decided | Wants to feel which "vibe" is best |
| GSD settings (interactive, fine, all agents, adaptive) | Decided | |
| REQUIREMENTS.md ("looks right") | **Agreed, not read thoroughly** | 45 v1 items (Claude earlier said 49 by mistake); revisit at phase-1 discussion |
| ROADMAP.md (10 phases) | Approved from Claude's summary table | Owner has not read ROADMAP.md itself |
| PROJECT.md, SOP, CLAUDE.md, RISKS.md | **Not reviewed** | |
| Spotify approval email draft | **Not reviewed** | Owner sends it; must read first |
| Research files 01–06 | **Not reviewed** | Claude summarized them in chat |
| Full game on fake music (#20) | Replaced by the real game above | |
| House rules Claude chose: 3 rounds + final (2 + final for 6 or more), +250 sweep, +50 for guessing the author, author's vote counts 2, author also picks a song | **Claude decided** | Easy to change after a play test |
| 225 house prompts (150 family, 75 spicy) | **Not reviewed** | Written by an agent; samples in PR #21 |

## Claude: verified vs reported

| Claim | Confidence | Basis |
|---|---|---|
| Spotify policy III.2 "Do not create a game, including trivia quizzes", effective 7 Jan 2027 | **Verified** | Live policy page fetched and quoted in this session |
| III.7 (no overlapping audio), III.10 (personal, non-commercial) | **Verified** | Same fetch |
| Personal tier: owner + 5 allowlisted users, owner Premium | Reported (2 agents agree) | Not checked against the dashboard; spike will confirm |
| Refresh tokens expire 6 months after authorization | Reported (1 agent) | Spike to confirm |
| Search capped at 10 results/request | Reported (3 agents agree) | Spike to confirm |
| Spotify queue can't be edited; play(uri, position_ms) works | Reported, matches Claude's own knowledge | Spike to confirm |
| Android share target from the Spotify app works for a PWA | **Claude's reasoning, unverified** | Bake-off must test on a real Android phone |
| iOS clipboard detection of copied links | **Claude's reasoning, unverified** | iOS shows a paste prompt; bake-off must test |
| `IACBI/matah` quality claims | Reported (1 agent read the code) | Spike D2 will check |
| Fly.io cost ~$1/mo | Reported (1 agent) | |
| Tool versions (Playwright 1.66, Vitest 5, MSW 3) | Reported, secondary sources | Check before pinning |
| No known enforcement against small private games | Reported (1 agent); absence of evidence | Not proof |
| Prior art (07): Whose Jam, Spotixit, Aux Riot run the same loop | **Verified** (repo READMEs and auxwars.org pages read directly) | Code not read; Aux Battles unverified (403) |
| iTunes previews could let phones preview songs | Idea only, **unverified**; possible policy III.5 conflict | |
| Whose Jam runs locally (Docker/Colima, http://127.0.0.1:4000 and LAN :4000) | **Verified** (HTTP 200 + host screen loaded in browser) | Spotify keys not yet added by owner; gameplay not yet tried |
| Whose Jam bug: LAN phones forced to https (README says LAN works) | **Verified** (curl 301 → https); patched in local copy only | Lesson for Tracklash: test the phone-on-LAN path in CI/UAT |
| matah tests pass (unit 133, integration 48, client 166) | Reported by study agent (ran them on Node 22; matah wants 24) | Decision 001 on branch `docs/13-fork-or-fresh`, owner not yet reviewed |
| Lobby: code, QR, join, VIP, audience, 120 s seat hold | **Verified** by 16 unit/socket tests and 3 Playwright runs with emulated phones | A real iPhone/Android locking its screen is still untested |
| Full game rules, both modes | **Verified** by unit tests, including 400 random games, and by whole games over real sockets | Fun and pacing are unknown until people play |
| TV and phone screens, 3 and 8 players, long titles | **Verified** in Playwright, and Claude looked at the screenshots | Emulated phones, one TV size per test |
| Bots play a game | **Verified** once against a running server | |
| Spotify adapter: login, search, play, pause | Reported by an agent; 55 tests against a fake Spotify | Ran a real game on 2026-12-23 |
| Real Spotify in the game (#25): login, search, clips, host-only access | **Verified** against a pretend Spotify only | Then **confirmed in a real game** |
| Spotify accepts the redirect on port 8888 | **Confirmed**: the owner logged in | Issue #11 told the owner to register it; not seen in the dashboard since |
| Host controls (#27) | **Verified** by unit, socket and browser tests | **Not tested by owner.** Claude chose the rules: "don't wait" needs half the players done; two failed songs in a row pause the show |
| Long prompts fit the TV | **Verified** at 90 characters. The first version overflowed; CI caught it, Claude's local run had not | |
| Sound effects never play over a song (#29) | **Verified** in a browser test that listens for every note, and that fails when the quiet time is removed | Assumes Spotify stops within 3 s of being told to; real speakers not tried |
| Host captions (45 lines) and the effects themselves | Claude wrote them; **owner has not seen or heard them** | Taste call |
| Pick by pasted link (#31): songs, share messages, podcasts, playlists, other services, unplayable songs | **Verified** against a pretend Spotify and in a browser test | **Not tried on a real phone.** Real `spotify.link` short links are untested |
| The Paste button shows only on HTTPS | **Claude's knowledge of browser rules**; seen working on 127.0.0.1 only | On home Wi-Fi people paste with the phone keyboard |
| A game survives a crash (#33): room, seats, picks and scores come back, and the song stops | **Verified** by killing the real server process in a browser test, and with a pretend Spotify | Not tried with real Spotify or real phones. CI caught a lost pick that local runs had missed; fixed |
| The TV's screen stays on during a game | The request to the browser is **verified**; the screen actually staying on is **assumed** | A closed lid still puts the laptop to sleep |
| Known limit: if the game is down for over 10 minutes (say, the laptop slept right after a crash), the rooms are gone | **Seen** in a trial run | Keep the laptop open and plugged in |
| Whole games survive chaos (#35) | **Verified**: 1,000 of 1,000 random games reached a winner with no secrets leaked and no overlapping songs; planted bugs were caught | Pretend phones and pretend music |
| Leaving for the Spotify app no longer costs a player their round (#35) | **Verified** in a browser test that cuts the phone's connection | How fast a real iPhone drops the connection is **assumed** (reviewer's and Claude's knowledge) |
| Spotify fixes (#35): retry a failed stop, wait for a new speaker, accept a swapped song id, give clips their full length | **Verified** against a pretend Spotify only | Real delays and swaps are unmeasured |
| Spotify no longer reliably reports swapped songs (`linked_from`) | Reported by the review agent from Spotify's changelog; the docs disagree with each other | Not checked by Claude |
| First-timers understand the game (#37) | The texts show up and fit: **verified** in browser tests. Whether they are clear: **unknown** until somebody new plays | Claude wrote them; owner has not read them |
| Game length of about 15 minutes, 20 at most | **Worked out** from the timers | Never timed with people |
| Real start delay: 0.6 to 1.0 s | **Measured** on 9 clips of the real game (laptop, Chrome), including the game's own check that the song plays | One game, one network |
| Clips keep their length despite the delay | **Seen**: the clip timer moved by the delay on all 9 clips | Every clip was skipped, so no clip was seen running to its end |
| The bar emptied before the song ended (#41) | **Reproduced**: after 3.1 s of song the bar said 6.2 s. Fixed, with a browser test that failed before | Not confirmed by the owner yet. The song may still run a moment past the bar on speakers other than the TV's browser |
| Shorter waits (#41) | **Claude chose the numbers** | Prompt 4 s, song card 2 s, reveal 3 s (last 5), scores 5, pause after the last player 1; skip works after 3 s of a song |
| Party-game vault, `docs/game-vault/` (#42) | **Reported by an agent**; Claude checked the links and read the map and the plan, not every source | Nobody watched footage or played those games. Every animation timing is inferred |
| Big moments (#42): round card, stamps, hidden name, takeover, "that was you", score race | **Verified** in browser tests and looked at by Claude in screenshots | Whether they are fun, and how the new sounds sound, is **unknown** until the owner plays |
| Hear your song on the phone (v0.13) | The choice, the slider and the start on the TV: **verified** in a browser test. Spotify's real player loads at phone size: **seen** by Claude, without a login | Sound on a real phone, and what the silent switch does, are **unknown** |
| Opening acts, crowd buttons, podium, pokeable lobby (v0.14) | **Verified** in browser tests and looked at in screenshots | Fun is **unknown** |
| Ready to go online (v0.15) | Host password, limits and the public health check: **verified** by tests; Claude read the security code. The container ran on this Mac: **reported by an agent** | Fly.io, and a Spotify login on a public address, were never tried |
| Who picked it? and Head to head (v0.16) | Rules **verified** with random games, and played in browser tests | Points and times are **Claude's choice**. Nobody has played them |
| The game picks itself up (v0.17) | **Verified**: a browser test reloads the TV mid-song and logs Spotify out; 300 random games lose their speaker and login | A pretend Spotify only. How fast a real speaker is noticed is **unknown** |
| Review of v0.13 to v0.17 | An agent found nine problems and reproduced six; Claude checked the code and fixed all nine, seven of them with tests that failed before | Online attacks and the phone screens were only read, not tried |
| All four games reach a winner | **Seen** by Claude in films of whole games (30 still pictures each), three automatic phones, made-up music, songs cut short | That found four more flaws, all fixed. Nobody has judged the pace |
| Demo with bots, lobby theme and tunes (#65) | **Verified** in browser tests; the container ran on this Mac | The owner opened it and gave feedback on the lobby. No full demo game confirmed by the owner. How the music sounds: **no verdict yet** |
| Typed-in timers, rounds, Lobby music and Sound effects as separate switches, bots managed on the phone (#66) | **Owner asked for all of these** after using the demo; the result is **verified** in tests, **not yet seen by the owner** | |
| Five color sets (#63) | Contrast **verified** by a test; lobbies looked at by Claude | Taste is the owner's call. Claude has not looked at every game screen in every set |
| 144 more prompts: Movie night, Throwback, Love and heartbreak, Total chaos | Claude wrote them; **owner has not read them** | |
| Demo online (https://tracklash-demo.fly.dev) | **Verified**: a whole game on the public address with two separate browsers and three bots; visitor addresses are real and can't be faked with a header | Emulated phones; no real person has played it there yet. |
| Every host brings their own Spotify (#69). Replaces the host password | **Verified** with pretend accounts: two games play different songs at once, one account in two browsers takes turns, uninvited accounts are refused, logins survive a restart. An independent review by an agent found 8 bugs, 7 of them reproduced; Claude fixed them and added tests | **Owner-tested on 2026-12-29:** a real login on the public address opened a room; the server log agrees. They also heard the songs there and finished a whole game with real songs (Claude saw the winner screen). Still unknown: two real accounts at once. That Spotify answers 403 to people not on the list comes from its documentation and forums, not from a try |
| Skip votes, eight reactions, explicit songs on by default (#71). Asked for by the owner after the first online game with real people | **Verified** by Claude with pretend phones: rules, counts on the TV and phones, all checks. **Untested** by the owner, and no explicit song has been played through real Spotify by Claude |
| Bonus prompts while waiting (#73). The owner's idea; the details (10 points a like, 50 a round at most, no names until the scoreboard) are Claude's proposal, approved by the owner | **Verified** by Claude with pretend phones and pretend music. **Untested** by the owner. **Assumed**: people find it fun, and the extra searches stay within Spotify's limits |
| The TV plays exactly the part the phone shows, with a wider handle and one-second buttons (#76) | **Verified** by Claude with pretend music at three song lengths, and by dragging in a phone-sized browser. **Untested**: a finger on a real iPhone or Android phone, and real Spotify. The owner reported the problem without saying which part of it bothered them |
| Shorter songs: 20 seconds on Auto, 15 with more than four players, 12 in the final and duels, 30 at most (#80) | The owner asked for a lower maximum. The numbers are Claude's, based on 9 songs the owner skipped after 11 to 16 seconds. **Verified** by tests. **Untested** by the owner |
| Player emblems: 12 original music characters, one per player, chosen in the lobby (#62) | The owner asked for them and said yes to Claude drawing the first set, then asked for Boom without glasses and two faces on Chaca. **Verified** by tests and screenshots. The rest of the drawings and the feature are **untested** by the owner |
| Boom without extra eyes, and the winner's character on the TRACKLASH! screen, and no overlap in the TV lobby on small screens (#87) | The owner asked for the first. The second is how Claude understood "I don't see the icon on the track lash thing". The third: "both the TV and icons are overlapping", which Claude could only reproduce with the TV page on a phone or in a small window. The owner keeps the characters for now, but may take them out. **Verified** by tests and screenshots |
| Clip slider and start (#76, second round in #87) | The owner on the real site: "the clipping of the songs is not working". **Cause proven by the real server's log on 2026-12-30:** Spotify ignored the start position 10 times in about 4 minutes and began near the top. v1.2.2 asks it to jump. Whether the owner heard the right part is not known yet. The three things fixed: the bar only moved from the yellow part on iPhones (assumed, no Safari here), nobody checked where Spotify really started, and pages kept open through an update ran the old game. **Verified** by tests with a pretend Spotify. **Untested** with real Spotify and in Safari |
| Every jump is checked and tried twice (#90) | Claude's follow-up. **Verified** with a pretend Spotify. **Untested** with real Spotify |
| Start your song at a lyric (#78) | The owner asked for it. **Verified** by tests with made-up lyrics, and LRCLIB had timed lyrics for 8 of 8 well-known songs. **Untested:** whether the times fit what Spotify plays, less known songs, a real phone |
| Saved songs, only on your own phone (#75) | The owner asked to save songs. Keeping them on the phone is Claude's choice. **Verified** by tests on made-up music. **Untested** by the owner, and with real Spotify links |
| Save buttons in tonight's songs, and a TV page that survives blocked storage (#85) | Claude's idea, not asked for. **Verified** by tests. **Untested** by the owner |
| Autofill: your name and recent searches (#79) | The owner asked for autofill. What it fills in is Claude's choice. **Verified** by tests. **Untested** by the owner |
| The Spotify version online (private) | **Verified**: it runs, wakes by itself, and refuses to open rooms without Spotify | The owner's login and sound work there, and a game and the login came back after a real restart. The owner also finished a whole game there |
| Fly without a card stops every machine after 5 minutes, also mid-game | **Seen** three times in Fly's own logs on 2026-12-29, and in its documentation | Claude had called the demo ready to share before knowing this. Long games there are unproven until a machine runs past 5 minutes |
