# Versions

Every step of the game, kept so you can play any of them again, or go back to a smaller one and build from there.

| I want to | Run this in the project folder |
|---|---|
| See the list | `pnpm try` |
| Play a version with made-up songs | `pnpm try v0.5` |
| Play it with my real Spotify (v0.3 or later) | `pnpm try v0.5 --spotify` (stop other games first) |
| Build on an old version | `pnpm try v0.5 --branch idea/my-idea` |
| Film a whole game of a version | `pnpm record v0.5` |

Each version runs on its own port, so several can be open at once: v0.5 is on 3305, v1.0 on 3400. The copies and films are next to this folder, in `tracklash-versions/`. The films are only on this Mac.

Songs in the films are cut to a few seconds. "Films" below means a whole game was played by three automatic phones, on made-up music.

## Log

Newest first. Since v1.2.1 there are three numbers: the last one goes up for fixes and small changes, the middle one for a new feature, the first one for a very different game. **Your verdict** is only what the owner said after playing. Everything else is "not played yet".

| Version | What it added | Link | Your verdict |
|---|---|---|---|
| **v1.3.1** Every jump is checked | Spotify often ignores where a song should start. The game now makes sure that the jump to your spot really happened, and tries twice. Not released yet | [90](https://github.com/SharkBoy289/tracklash/issues/90) | Not played yet |
| **v1.3.0** Start at a lyric | Search the words of your song and tap the line where the TV should start. Never in the public demo | [89](https://github.com/SharkBoy289/tracklash/pull/89) | Not played yet |
| **v1.2.2** Clipping and small screens | Tap anywhere on the bar, a check that Spotify starts where you chose, phones that reload after an update, nothing overlaps when the TV page is on a phone, Boom's speakers are its eyes, your character on TRACKLASH! | [88](https://github.com/SharkBoy289/tracklash/pull/88) | Not played yet |
| **v1.2.1** Save it later | Save buttons on tonight's songs at the end of a game | [86](https://github.com/SharkBoy289/tracklash/pull/86) | Saving works, once it was clear that you open the list later |
| **v1.2** Characters and saved songs | 12 music characters, one for every player, chosen in the lobby. Save songs you hear on your own phone. Your name and recent searches are filled in for you | [82](https://github.com/SharkBoy289/tracklash/pull/82), [83](https://github.com/SharkBoy289/tracklash/pull/83), [84](https://github.com/SharkBoy289/tracklash/pull/84) | Not played yet |
| **v1.1** Online, with friends | The version on both websites. A public demo with bots and original music, every host connects their own Spotify, color themes, more prompt packs, typed-in timers, everybody votes to skip, eight reactions, explicit songs, bonus prompts while you wait, the TV plays exactly the part you chose, and shorter songs | [81](https://github.com/SharkBoy289/tracklash/pull/81) | **"It was really fun"**, about the first game online with real people on 2026-12-29. That was before skip votes, new reactions, bonus prompts, the slider fix and shorter songs. Those are not played yet |
| **v1.0** The complete version | Everything above and below, after a fresh review (9 fixes) and four filmed games (4 fixes). Start with `docs/test-it.md` | [57](https://github.com/SharkBoy289/tracklash/issues/57) | Not played yet |
| **v0.17** Picks itself up | When the speaker or the Spotify login goes away, the game waits, says what to click, and goes on with the same song | [49](https://github.com/SharkBoy289/tracklash/issues/49) | Not played yet |
| **v0.16** Two more games | Who picked it? and Head to head, next to Classic and We write the prompts | [48](https://github.com/SharkBoy289/tracklash/issues/48) | Not played yet |
| **v0.15** Ready to go online | Host password, container, health checks and an Android share button. Nothing is online: see `docs/going-online.md` | [50](https://github.com/SharkBoy289/tracklash/issues/50) | Not played yet |
| **v0.14** The whole party | One card for songs without votes, 🔥😂😱 buttons during songs, poking the TV in the lobby, a podium with awards, tonight's songs on every phone | [47](https://github.com/SharkBoy289/tracklash/issues/47) | Not played yet |
| **v0.13** Hear your song | Listen on your phone before you lock it in, and slide to where the TV starts it | [43](https://github.com/SharkBoy289/tracklash/issues/43) | Not played yet |
| **v0.12** Over the top | Round cards, ALL IN, hidden names, TRACKLASH! takeover, "That was you", score race, the party-game vault | [45](https://github.com/SharkBoy289/tracklash/pull/45) | Not played yet |
| **v0.11** Bar in time, shorter waits | The bar matches the song, skip after 3 seconds, shorter pauses | [44](https://github.com/SharkBoy289/tracklash/pull/44) | Not played yet |
| **v0.10** Short clips | A setting for 15-second songs | [40](https://github.com/SharkBoy289/tracklash/pull/40) | Not played yet |
| **v0.9** First-timers get it | "How it works" on phones, lessons in round one, the host's guide | [38](https://github.com/SharkBoy289/tracklash/pull/38) | **"Was really fun and worked."** But: the song outlasts the bar, the waits are too long, it needs much more polish, and you want to hear your song before you submit |
| **v0.8** Nine game-night fixes | Leaving for the Spotify app no longer costs your turn, and eight more | [36](https://github.com/SharkBoy289/tracklash/pull/36) | Not played on its own |
| **v0.7** Survives a crash | The game comes back with the same room and scores | [34](https://github.com/SharkBoy289/tracklash/pull/34) | Not played on its own |
| **v0.6** Paste a Spotify link | Pick a song by pasting its link | [32](https://github.com/SharkBoy289/tracklash/pull/32) | Not played on its own |
| **v0.5** Captions, sounds, a winner | Host captions, sound effects, confetti, play again | [30](https://github.com/SharkBoy289/tracklash/pull/30) | Not played on its own |
| **v0.4** Host controls | Pause, don't wait, remove a player, end the game | [28](https://github.com/SharkBoy289/tracklash/pull/28) | Not played on its own |
| **v0.3** Real Spotify | Login, search and real songs through your account | [26](https://github.com/SharkBoy289/tracklash/pull/26) | Not played on its own |
| **v0.2** Whole game | Prompts, picking, voting, reveal, scores, both modes | [24](https://github.com/SharkBoy289/tracklash/pull/24) | Not played on its own |
| **v0.1** Lobby | Room codes, joining by QR code, seats | [16](https://github.com/SharkBoy289/tracklash/pull/16) | Not played on its own |

**If something feels overbuilt,** v0.9 is the version you said was fun. v0.2 is the smallest whole game.

## For Claude: adding a version

After a change ships and its checks pass: `git tag -a v0.13 -m "Short title"`, push the tag, add a row here, run `pnpm record v0.13`, and watch the film before saying it works.
