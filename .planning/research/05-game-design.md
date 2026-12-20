# 05 — Game Design: Tracklash

**Date:** 2026-12-19
**Status:** Research and recommendation (input to requirements and roadmap)
**Scope:** Core game loop, MVP spec, prompts, later modes, edge cases, clip selection, phone and TV UX.

> **What the game is.** Tracklash is a Jackbox-style party game. A host screen sits on the TV, and players join on their phones with a room code. A prompt appears ("a song for a breakup"). Each player secretly searches for a song on their phone and locks one in. The songs play one by one as short clips through the host's Spotify Premium account. Everyone then votes for the best fit, and points are awarded.
>
> **Fixed rule from the owner:** if a player submits more than one song, only their first counts.

---

## 0. What we learned from existing games (research summary)

| Source | Lesson | How Tracklash uses it |
|---|---|---|
| **Quiplash (1, 2, 3)** | It has 2 normal rounds and then a final round with different rules. Points go up each round (round 2 is doubled), so the final can change the result. Quiplash 3's "Thriplash" final asks for three answers per prompt at triple value. Every round has two phases: answer entry, then voting. Votes are the points. | 2–3 normal rounds with a ×1/×2 multiplier, then a final round at ×3 with different rules. Write, then vote. Points come from votes. |
| **Quiplash audience** | Up to 10,000 audience members can vote and change the result, so a party with more than 8 people does not have to leave anyone out. | Audience play is designed now but ships after the MVP. In the MVP, a 9th phone joins as audience if that is enabled. |
| **"Jack Principles"** (Jackbox's internal design playbook) | It should feel like a real host is talking to the players. Give players one task at a time, so they always know what to do next. The timing should feel like a TV show. | A narrator voice in captions, one action per phone screen, and fixed phase timers with an early close. |
| **Jackbox director commentary** | "We set players up to be the stars of the show." The jokes come from the players. The game's job is to frame them and pay them off. | The reveal moment (who picked which song) is the payoff. The narrator reacts to what players did, and is not funny on its own. |
| **Trivia Murder Party** | The final round is a race, and earlier results only give a head start. Whoever reaches the exit wins, so trailing players stay hopeful. | A ×3 final round plus ranked voting keeps the result open. A full "race" final was not chosen, to keep the MVP small. |
| **Tee K.O.** | The final showdown decides the winner no matter what happened earlier. There is also a separate award ("Best Design"). | Players liked it, but it feels unfair. We keep cumulative scoring and add **end-of-game superlatives** (Best Pick, Most Chaotic Pick) as cheap fun that doesn't affect the winner. |
| **Fibbage** | Points come both from finding the truth and from fooling friends. Two ways to score means more interactions between players. | Used for the later "Who Picked It?" mode. |
| **Jackbox moderation** | It offers a family-friendly filter (game content only, not what users write), a profanity filter, extended timers as an accessibility option, and a moderator/VIP kick (added in Party Pack 9; kicked players cannot rejoin). | Family mode uses Spotify's `explicit` flag. Extended timers are a setting. The VIP (the host) can veto songs and kick players. |
| **Music League** | You get a themed prompt (for example "your walk-on song if you were a pro wrestler"), submit a Spotify link, and vote anonymously. Votes not cast by the deadline are lost. "Competitive mode" throws out upvotes on your own song. | Songs stay anonymous until after voting. Missed votes are lost with no further penalty. Self-votes are blocked at the source, not thrown out later. |
| **Hitster** | Short clips (Spotify Premium can play full tracks or 30-second previews; without Premium it's 20 seconds). Players place songs on a timeline. Up to 5 tokens act as a catch-up and risk system. | It confirms that 20–30 second clips are enough to recognise a song. A timeline mode is a possible later "Decade Draft" mode. |
| **Playlist Shuffle / "What Song..."** | Guess who added each song to a playlist, or answer prompts that tell the group's story through music. | Supports the "Who Picked It?" mode and the end-of-game playlist export. |

**Key constraints that came out of the research and the Spotify platform:**

1. **Nobody can hear songs on their phone before submitting.** Spotify no longer gives new apps 30-second preview URLs or the audio-analysis endpoint (both deprecated in Nov 2024). Players choose by title, artist and cover art, which is how people already choose songs. This drives the clip-selection design in section 5.
2. **Listening is the slowest phase.** With 8 players and 30-second clips, a round has 4 minutes of music. Clip length must get shorter as the player count goes up (section 1.4).
3. **Spotify Premium has no ads**, so mid-game ads are not a problem. A lapsed subscription is (section 4).

---

## 1. MVP game spec

### 1.1 Player counts

| Setting | Value | Why |
|---|---|---|
| Minimum players | **3** | With 2 players, each person can only vote for the other song, so the vote means nothing. |
| Recommended | **4–8** | |
| Maximum players | **8** (MVP) | Listening time grows with every player. 8 players × ~20 seconds is the most music per round that still feels quick. |
| Audience | Off in the MVP. Planned for v1.1, with a cap of 100 at first. | See section 3.4. |
| VIP | The first phone to join, or the host phone. | Starts the game, skips prompts, vetoes songs, kicks players, pauses. |

### 1.2 Game flow

```
LOBBY ──► ROUND 1 (×1) ──► ROUND 2 (×2) ──► [ROUND 3 (×2) if ≤5 players] ──► FINAL "LAST TRACK" (×3) ──► WINNER + SUPERLATIVES ──► PLAY AGAIN / SAME PLAYERS
```

- **3–5 players:** 3 normal rounds plus the final.
- **6–8 players:** 2 normal rounds plus the final, because each round takes longer.
- Target length: **15–25 minutes** per game. That is the length of a Jackbox game, and it gives the "one more game" feeling.

Each normal round has these phases:

```
PROMPT INTRO → PICK → (all locked or timer ends) → LISTEN (clip 1..N) → VOTE → REVEAL → SCOREBOARD
```

### 1.3 Phase timings

| Phase | Default | Extended timers | Early close | Notes |
|---|---|---|---|---|
| Lobby | Open-ended | — | VIP presses Start once 3 or more players have joined | Room code plus a QR code on the TV |
| Game intro (once) | 12 s | — | VIP can skip | Narrator explains the rules in 3 lines |
| Prompt intro | 5 s | — | — | The prompt animates in on the TV and appears on phones |
| **Pick** | **75 s** | 120 s | Ends 3 s after the last active player locks in | The countdown is shown on the TV and the phone. In the last 10 s, the TV calls out who hasn't locked in yet. |
| Listen: title card | 3 s per song | — | — | "Track 3 of 7", with title, artist and cover art |
| Listen: clip | Scales by player count (see 1.4) | Same | VIP can "next" after 10 s | Fades in and out |
| **Vote** | **20 s** | 40 s | Ends 2 s after everyone eligible has voted | Votes can be marked during listening (see section 6) |
| Reveal | ~4 s per song, plus 3 s for the winner | — | VIP can tap through | From fewest votes to most votes |
| Scoreboard | 8 s | — | VIP can skip | Animated reordering of the standings |
| Final round | Same as a normal round, but pick is 90 s and clips are fixed at 15 s | 135 s | Same | |
| Winner and superlatives | 20 s | — | — | Then "Play again / New players / Export playlist" |

### 1.4 Clip length by player count

| Players | Clip length | Music per round |
|---|---|---|
| 3–4 | 35 s | ≤ 2 min 20 s |
| 5–6 | 25 s | ≤ 2 min 30 s |
| 7–8 | 20 s | ≤ 2 min 40 s |
| Final (any count) | 15 s | ≤ 2 min |

The host can override this in settings with Short (15 s), Standard (auto) or Long (45 s).

**Estimated length of a round with 8 players:** 5 + 75 + 8×(3+20) + 20 + 35 + 8 ≈ **5.7 minutes**. With 3 rounds, about 19 minutes plus overhead. The guide is about 20–25 minutes for a game with 6–8 players.

### 1.5 Playback order

- Songs play in a **random order**, not the order they were submitted. Submission order would give away who answered fast and who got the "jinx".
- No-shows are dropped. The TV doesn't show an empty slot during listening; the narrator mentions them at the reveal.

### 1.6 Anonymity and reveal

- **Picker anonymity:** Nobody sees who picked a song until the reveal. The TV shows the song title, artist and cover art while it plays, because people need to know what they are hearing.
- **Vote anonymity:** Individual votes are revealed at the reveal ("Sam, Priya and Leo voted for this"), as Quiplash does, because it makes for better conversation. A **"Secret ballot"** setting hides who voted for what and only shows the totals.
- **Reveal order:** From fewest votes to most votes. Each card flips over to show the picker's name and avatar, the votes and the points. The top song comes last with a short "victory" replay of 5 seconds of its clip, if playback allows.

### 1.7 Voting rules

- Each eligible voter has **1 vote** in normal rounds.
- **Self-votes are not possible.** Your own song is shown greyed out on your phone with a "Your pick" tag, and the server rejects it too.
- **Players who didn't submit can still vote.** That keeps everyone in the game, and they have no conflict of interest.
- Voters can change their vote until the vote timer ends or everyone has voted. The last choice counts. This is not the "first submission counts" rule, which only applies to song picks.
- Not voting means your vote is lost. There is no penalty, as in Music League.
- Final round: each voter ranks their **top 3** songs: Gold (3), Silver (2), Bronze (1). If there are fewer than 3 options, they rank as many as there are.

### 1.8 Scoring formula

```
round_points(player) =
      100 × M × votes_received
    + SWEEP_BONUS (250 × M)  if the song got every vote cast by other people, at least 2 votes, and votes from at least 2 different people
    + 0 if no submission

final_points(player) =
      100 × 3 × (sum of ranked points received: Gold 3 / Silver 2 / Bronze 1)
    + SWEEP_BONUS (250 × 3)  if the song got Gold from every voter (at least 2)

M = 1 in round 1, 2 in rounds 2 and 3, 3 in the final
```

- **Why sweep bonus ("TRACKLASH!")?** Quiplash's "Quiplash!" bonus for getting every vote is one of its best moments. With 3 players, each voter only has one other song to choose from, so the minimum is 2 votes to stop 3-player games from handing out sweeps every round.
- **Ties within a round:** Tied songs get the same points. In the reveal they flip at the same time ("It's a tie!"), and no one is excluded.
- **Nobody voted (0 votes in total):** Nobody gets points. The narrator says something like "Silence. Not one vote. Brutal." The game continues.
- **Only one song was submitted:** It plays. There is no vote; the picker gets a walkover of **100 × M**, and the narrator says "Wins by default."
- **No songs were submitted:** The round is skipped. The narrator says something like "Nobody? Really?" and the multiplier still moves on.
- **Ties for the overall win** are broken in this order: (1) most points in the final round, (2) most total votes received in the game, (3) most sweeps. If they are still tied, there are **co-champions**: both names go on the winner screen, and nobody gets a "sudden death" round.

### 1.9 End of game

- **Winner screen:** The winner's song with the most votes of the game plays as a 10-second victory lap.
- **Superlatives** (no points, just fun):
  - Crowd Favourite: the song with the most votes in the whole game.
  - Most Chaotic: the song with the most even vote split, or a veto.
  - The Deep Cut: the least popular track by Spotify's `popularity` score, if the field is still available.
  - Speed Demon: the fastest average lock-in time.
  - Fashionably Late: locked in with less than 3 seconds left.
- **Playlist export** (optional, needs a playlist-write permission from the host): "Save tonight's Tracklash as a playlist" on the host's account.
- Options: **Play again with the same players** (keeps the lobby and resets scores) or **New lobby**.

### 1.10 Host narrator and commentary

- The MVP uses **on-screen captions** and does not use a voice. Lines are written templates triggered by events. Text-to-speech can come later, but it must **never talk over music**; it is only used in the gaps between phases.
- Each event has 3–5 variants, so lines don't repeat in a single game.
- Events that trigger lines: game start, the first jinx, everyone locked in early, someone timed out, a vetoed song, a sweep, a song with 0 votes, a tie, the leader changing, the last place player moving up, a song with unusual duration (over 8 minutes or under 30 seconds), an explicit track in Family mode, and a song from before 1970 by release year.
- Sample lines:
  - "Everyone locked in with 40 seconds left. Confident. Suspicious."
  - "Zero votes. The song was fine. The choice was not."
  - "TRACKLASH! Everyone agreed. That never happens."
  - "Someone picked a 23-minute prog epic. We'll be hearing twenty seconds of it."

---

## 2. Prompt design

### 2.1 Prompt types (mix them within each game)

| Type | Example | Why it works |
|---|---|---|
| **Scenario** | "The song playing as you walk into your own funeral" | Gives the most room for jokes and for sincere picks |
| **Character / role** | "A villain's entrance music" | Everyone can picture it |
| **Ironic mismatch** | "A song for a romantic dinner, but wrong" | Asks for a deliberately bad fit |
| **Personal** | "The song your parents would play to embarrass you" | Leads to conversation and stories |
| **Constraint** | "A song with a colour in the title" | A puzzle feel. Voters judge whether the constraint was met. **Max 1 per game** |
| **Mood / object** | "A song that sounds like the colour orange" | Abstract and surprising |

### 2.2 How prompts are chosen

1. **Packs:** `family` (default), `spicy` (18+, the host opts in), and `final` (prompts that work at higher stakes, tagged in each pack).
2. **Draw without replacement** from the chosen packs during a session. The host's browser remembers the last ~150 prompt IDs it showed (in local storage), so the same group doesn't see repeats from night to night.
3. **Balance by type:** at most 1 constraint prompt per game, and no two of the same type in a row.
4. **The final round** always draws from the `final` tag.
5. **Skip prompt:** The VIP can reroll once per round, but only in the first 5 seconds of the pick phase, before anyone has locked in.
6. **Later:** custom prompts written by the host (a "house pack"), and a "Player-written prompts" mode in which players write prompts for each other, which is a Quiplash 3 idea.

### 2.3 50 sample prompts

**Family pack (30)**

| # | Prompt | Tag |
|---|---|---|
| 1 | A song for a breakup | scenario |
| 2 | The song playing as you walk into your own funeral | scenario, final |
| 3 | A villain's entrance music | character |
| 4 | The theme song of your worst Monday | scenario |
| 5 | What a cat would listen to while knocking things off a table | character |
| 6 | The song that should play when the pizza arrives | scenario |
| 7 | Music for a dramatic slow-motion walk away from an explosion | scenario |
| 8 | A song your grandma secretly loves | personal |
| 9 | The perfect song for a montage of you learning to cook | scenario |
| 10 | Elevator music for an elevator that's on fire | mismatch |
| 11 | The song that plays when you finally find the TV remote | scenario |
| 12 | A song that sounds like the colour orange | mood |
| 13 | The national anthem of your group chat | personal, final |
| 14 | What a robot plays at its first party | character |
| 15 | The song for a 6am alarm you'd actually get up for | scenario |
| 16 | A lullaby, but wrong | mismatch |
| 17 | Walk-up music for a professional napper | character |
| 18 | The song stuck in a goldfish's head | character |
| 19 | The soundtrack to a very intense game of Monopoly | scenario |
| 20 | The song a dog thinks is about them | character |
| 21 | A song with a colour in the title | constraint |
| 22 | Music to play while assembling flat-pack furniture | scenario |
| 23 | The song playing in the background of your life right now | personal |
| 24 | The ending credits of this party | scenario, final |
| 25 | A song to calm down a toddler or a dragon | mismatch |
| 26 | The theme song for the friend who's always late | personal |
| 27 | What plays as you make a comeback in the last lap | scenario, final |
| 28 | The song for a road trip that has gone horribly wrong | scenario |
| 29 | A song from the year you were born (honour system) | constraint |
| 30 | The song aliens should hear first | scenario, final |

**Spicy pack (20)** — 18+, the host opts in. Explicit tracks are allowed.

| # | Prompt | Tag |
|---|---|---|
| 31 | The song playing in your ex's car right now | personal |
| 32 | What you play to get someone to leave your apartment | scenario |
| 33 | The worst possible first-dance song at a wedding | mismatch, final |
| 34 | The anthem of a terrible decision at 2am | scenario |
| 35 | A song for the walk of shame | scenario |
| 36 | The song that plays when your browser history is read out in court | scenario, final |
| 37 | What your landlord listens to while raising the rent | character |
| 38 | The song for texting "you up?" | scenario |
| 39 | Hold music for a breakup hotline | mismatch |
| 40 | The song for being caught in a lie | scenario |
| 41 | The song for the moment the group chat finds out | scenario |
| 42 | The soundtrack of a hangover | mood |
| 43 | A song a cult would use for recruiting | character |
| 44 | What plays at the HR meeting about you | scenario, final |
| 45 | Music for a funeral of someone you didn't like | mismatch |
| 46 | The song your therapist plays after your session | character |
| 47 | A song that's way too horny for a family dinner | mismatch |
| 48 | Your theme song in a reality TV villain edit | personal, final |
| 49 | What you'd play to make the date end faster | scenario |
| 50 | The last song you hear before you go to jail | scenario, final |

Prompts are stored as data (`id`, `text`, `pack`, `types[]`, `final: bool`, `rating`) so we can add packs without a code change.

---

## 3. Alternative and extra modes (after the MVP)

### 3.1 "Clash" — head-to-head (Quiplash format)
- Each prompt goes to exactly **2 players**, and each player gets 2 prompts per round. Everyone else votes on each pair.
- Two 15–20 second clips play back to back, followed by a quick 10-second vote. Points are `1000 × M × vote share`, plus a TRACKLASH bonus for a 100% share.
- **Why:** It's faster to listen to (only 2 songs per vote), there's more tension, and it works with big groups. **Cost:** each player picks 2 songs per round, so the pick phase is about 2× longer (120 s for 2 picks). The "first submission counts" rule applies to **each prompt**.
- This is the strongest candidate for v1.1.

### 3.2 "Who Picked It?" (Fibbage-style social deduction)
- The same prompt and pick flow as now, but during the vote everyone guesses **who** picked each song.
- **+100** for each correct guess. The picker gets **+50 for each player they fooled**, which is what makes Fibbage fun: points for knowing your friends and for misleading them.
- Best for groups who know each other well. It works as a **bonus round** that can be added to the end of a normal game.

### 3.3 "Drop the Needle" (the player chooses the moment)
- As in the main mode, but players also choose the **exact start time** (mm:ss) of their clip, and clips are 10 seconds long. A good pick can be about the lyric ("the line at 1:42 is the joke").
- Makes song knowledge a skill. Uses the UI from section 5 (Option C).

### 3.4 Audience play (v1.1, a feature rather than a mode)
- Phones that join a full or started room become audience members. They see the prompt and the songs, and they vote.
- The **audience counts as one combined extra voter**: the most popular song with the audience gets +1 vote, worth 100 × M. Even 50 audience members can't overpower the players, but they can still decide a close round, as in the Quiplash audience.

### 3.5 Other ideas
- **Decade Draft** (Hitster-style): the TV plays a song and players place its release year on a timeline. Uses the host's catalogue. This is a separate game more than a mode.
- **Theme night:** a host-written prompt list, plus "only 2000s songs" and similar constraints that the server checks against `album.release_date`.

---

## 4. Edge cases

Definitions: An **active player** is connected and not kicked. **Lock-in** is the first submission the server accepts. **VIP** is the host-privileged player.

| # | Case | What happens | Rule |
|---|---|---|---|
| 1 | **A player submits twice** (double tap, two tabs, a retry after a slow network, or a different song after locking) | The server accepts the first valid submission and ignores later ones. The phone switches to a "Locked in ✓" screen with no way to change it. Retries with the same request ID get the same result back. | **First accepted submission counts** (owner rule). It is first-write-wins on the server, keyed by `(roomId, roundId, playerId)`. The phone shows a confirm sheet ("Lock in *Song* — you can't change it") before submitting, to prevent mistakes. |
| 2 | Two submissions arrive at the same moment from two devices of the same player | The server processes them one at a time. The first one written wins. | Same as case 1. Server time is the authority, and the client's clock doesn't matter. |
| 3 | **Two players pick the same song** (the same Spotify track ID) | The second player sees **"JINX! Someone already picked that — choose another"** and must pick again. Their timer keeps running. | A rejected pick is not a "submission" and doesn't use up their one pick. It only reveals that *someone* chose that song, which is part of the fun. The narrator mentions the jinx at the reveal. |
| 4 | The same song from a different release (single, album, remaster or compilation, with different track IDs) | It is treated as the same song. | Duplicates are matched by **ISRC** first, then by a normalised `title + primary artist`, ignoring "- Remastered 2011", "(feat. …)" and similar. |
| 5 | A cover or live version of a song someone else picked | Allowed. It's a different recording. | Only matching recordings (case 4) count as a jinx. |
| 6 | **The song is unavailable** in the host's market | It is hidden in search results, so it can't be picked. | Search uses `market=from_token`, and tracks are filtered on `is_playable` and `restrictions`. |
| 7 | The song can be picked but fails at playback (error, or it hasn't started within 5 s) | The TV shows "This track refused to play 🎵✗" with the title and artist. The game moves on, and the song **stays in the vote** with a "(couldn't play)" tag. | Players aren't punished for Spotify failures. Voters can judge by the title. One retry, then skip. |
| 8 | **An explicit song in Family mode** | It is shown greyed out in search with an 🅴 badge and a note: "Family mode: try the clean version". If a clean version with the same ISRC is available, it is suggested. The server also rejects it. | Family mode means `explicit == false`. Spicy mode allows anything. Note: the `explicit` flag only covers lyrics, so song titles and themes can still be edgy. That is what the VIP veto is for. |
| 9 | **A podcast episode, audiobook or local file** | It can't be picked. Search only looks for tracks. A pasted Spotify link (if we allow pasting) is checked and rejected if it isn't a track ("Only songs, no podcasts!"). | Only URIs of the form `spotify:track:*` are accepted. |
| 10 | **The song is shorter than the clip** (for example 18 s against a 25 s clip) | It plays from 0:00 to the end. Listening continues with no dead air. | `start = 0` if `duration < clipLen + 10s`. |
| 11 | A very short song (under 10 s) | It plays in full, and the narrator says something like "Short. Sweet. Gone." | The same as case 10. |
| 12 | A very long song (over 10 minutes, or a "10 hour version") | The clip uses the normal offset (section 5). | The offset rule caps the start, so the clip is never taken from very far in. |
| 13 | **A joke submission** (silent tracks such as 4'33", white noise, rickrolls, the same meme song every round) | Allowed. Voters decide. A silent track plays as silence, with a "🔇 (this is intentional)" caption once there has been no sound for 3 seconds. That is only a hint, since we can't measure audio. | Comedy is allowed. Taste is enforced by votes, not code. The VIP veto (case 25) handles anything truly offensive. |
| 14 | **Timeouts: a player doesn't lock in** | They have no song this round and get 0 points, but they **can still vote**. The TV shows "⏰ Sam is still choosing…" in the last 10 s, and the narrator mentions it at the reveal. | No penalty beyond 0 points. Players can turn on extended timers. |
| 15 | A player has a song chosen but not confirmed when the timer ends | It is **not** submitted. | Only an actual lock-in counts. Auto-submitting would go against the explicit confirm step. |
| 16 | Every player times out | The round is skipped, and the narrator says "Nobody? Really?" The multiplier still moves on. | Section 1.8. |
| 17 | Only one song was submitted | It plays, with no vote, and the picker gets a walkover of 100 × M. | Section 1.8. |
| 18 | **A phone disconnects during the pick phase** | Rejoining with the same device token returns them to the pick screen with their search and the time remaining. If they had already locked in, the lock stays. | The server holds all state. Phones are thin views. Session token in `localStorage`, plus a rejoin by name and room code with a 60-second grace period. |
| 19 | A phone disconnects during listening or voting | Their song still plays. If they come back before the vote closes, they can vote. | The vote timer doesn't wait for disconnected players. "Everyone voted" only counts connected players. |
| 20 | A player is gone for a whole round or more | They stay on the scoreboard with a 💤 "away" tag after 1 round. They don't count toward "everyone locked in" or "everyone voted". The VIP can remove them. | The game doesn't stall because of an absent player. |
| 21 | The player count drops below 3 during the game | The game pauses: "Need at least 3 players — waiting…". After 2 minutes the VIP can end the game early (with the current standings) or wait. | Voting with fewer than 3 players doesn't work (section 1.1). |
| 22 | **The host screen (TV) disconnects or the tab reloads** | The server keeps the room. Timers **pause** after 5 s without a host screen (because no one can see or hear the game). Reloading the host page with its host token resumes in the same phase, and phones show "Host reconnecting…". | The host screen holds no state of its own. The room ends after 10 minutes without a host. |
| 23 | The server restarts or crashes | MVP: the room is lost, and phones show "Room ended unexpectedly". | Accepted for the MVP. Later, room state can be stored in Redis or a database. |
| 24 | **The Spotify device goes offline** (the speaker, TV app or player tab is closed, or the device goes to sleep) | The game pauses during listening, and the TV shows "🔈 Speaker lost — pick a device" with a device picker for the VIP. The game resumes from the current song. After 60 s the VIP can choose **"Continue without music"**: a round with titles only, where people vote on the titles. | Playback health is checked before each clip (a 1-second check of player state). The game never moves on while music silently fails to play. |
| 25 | **The VIP vetoes a song** | The VIP can veto from the TV or VIP phone while a song's title card or clip is on screen. The clip stops, the TV shows a "VETOED" stamp, and the song is out of the vote with 0 points. The picker is not named until the reveal. | A safety valve for offensive or genuinely broken picks. Limit: 1 veto per round, so the VIP can't abuse it. Every veto is listed in the reveal. |
| 26 | Someone else starts playing on the host's Spotify account in the middle of the game (on a phone, or by changing the active device) | It is detected through player-state polling (the track isn't ours, or the device changed). The game pauses with "Someone grabbed the aux! Resume Tracklash?" | Detect, pause, and let the VIP take control back. Playback is never fought over automatically. |
| 27 | **The host's Spotify Premium has lapsed, or the account is Free** | Checked at login and before a game starts. The game is blocked with a "Tracklash needs Spotify Premium to play music" screen. If it lapses during a game, "Continue without music" is offered. | The Web API requires Premium for playback control. |
| 28 | **Ads** | Not a problem: Spotify Premium has no ads. | Covered by case 27. |
| 29 | **Volume** (a quiet intro, a very loud track, the narrator over music, or someone turning the TV right up) | Clips **fade in over about 1 s and fade out over about 1.5 s**. Volume returns to its starting level between clips. There is a master volume slider on the host screen and the VIP phone. Players cannot change the volume. | Avoids sudden loud starts and harsh cut-offs. If the TV runs the Web Playback SDK, volume changes are local and instant. If we control a remote device through the Web API, only 3–4 volume steps per fade, because of rate limits. |
| 30 | **Players vote for themselves** | Not possible: their song is greyed out on their phone, and the server rejects it anyway. | No self-votes (section 1.7). |
| 31 | A player votes for a vetoed or missing song | Not possible: those songs are not offered as options. | |
| 32 | **Nobody votes** | All songs get 0, and the narrator says something like "Silence." | Section 1.8. |
| 33 | Everyone else votes for the same song | "TRACKLASH!" sweep bonus. | Section 1.8. |
| 34 | Ties in a round, or for the win | Section 1.8: equal points, then the tie-break order, then co-champions. | |
| 35 | **A player joins during the game** | MVP: if the room is in a game, new phones see "Game in progress — you'll be in the next one" with a live view (prompt and songs) and can't vote. With audience play (v1.1) they become audience. | Joining mid-game as a scoring player is unfair to them and hard to balance, so they get the next game. Someone who reconnects with a valid token is not "joining" (case 18). |
| 36 | A 9th player tries to join the lobby | "Room is full (8/8)". They can watch, or join as audience in v1.1. | Section 1.1. |
| 37 | **Kicking** | The VIP can kick from the lobby or the scoreboard. The kicked player's device token is **banned** from the room, and their name is taken off the scoreboard. Their song that round is still played if listening has already started; otherwise it is removed. | Follows Jackbox (kicked players cannot rejoin). Kicking is not possible if it would leave fewer than 3 players. |
| 38 | A kicked player tries to rejoin with a new name or browser | A new device token gets in; we can't block everything without accounts. Keep it simple: the VIP kicks again. A room setting **"Lock room"** stops new joins once the game has started. | Good enough for a party with friends. |
| 39 | An offensive player name | Family mode: names are checked against a profanity list and rejected. All modes: the VIP can kick. Names are limited to 12 characters. | Same idea as the Jackbox profanity filter. |
| 40 | Two players with the same name | The second one gets "Sam 2", or is asked to change it. | Names are unique within a room. |
| 41 | The room code spells a bad word | The code generator skips words on a blocklist. 4 letters, with no vowels or no I/O, to avoid words and confusion between letters and numbers. | |
| 42 | The VIP disconnects | VIP passes to the longest-connected player after 30 s. If the original VIP returns, they get it back. | There is always someone who can start, pause or kick. |
| 43 | A player locks in a song at the last moment (a race with the timer) | The server time decides. A submission received after `deadline + 500ms` is rejected with "Too late!". | 500 ms of grace for network delay. |
| 44 | A player uses an outside source (for example a Spotify app) to choose | Fine. They still pick through our search. Pasting a link is a v1.1 feature. | |
| 45 | Searching a song is slow or fails (Spotify rate limit / 429) | The phone shows "Search is busy — try again in a sec", and the timer keeps running. Results are cached by query in a room, debounced by 300 ms. | Search goes through our server using the host's token or an app token. Watch rate limits as the player count grows. |
| 46 | A song's lyrics or title break the family filter even though it's not marked explicit | Not caught by code. The VIP can veto. | `explicit` is the best signal available (case 8). |
| 47 | Playing songs pollutes the host's Spotify recommendations and history | We can't turn on a private session through the API. We tell the host in settings and recommend turning on a Spotify Private Session before playing. | Spotify limitation, so we document it. |
| 48 | A song's start offset lands in silence (a long quiet intro, or a quiet section) | It is played as is. In v1.1 the picker can set the start (section 5). | No audio analysis is available. |
| 49 | A player's phone sleeps or the screen locks during the pick phase | When it wakes up, it reconnects (case 18). We use the Screen Wake Lock API when the phone supports it. | |
| 50 | Players have the TV and a phone in the same room, so the TV gives away submissions | The TV never shows who has locked in *what*, only *who* has locked in (avatars turn green). | Anonymity (section 1.6). |
| 51 | A player picks a song that is also the prompt's "obvious" answer (for example "Breakup" for "a song for a breakup") | Allowed. Several players picking it would be a jinx (case 3). | The narrator can react: "Bold. Literal. Effective." |
| 52 | The host wants to stop the game partway | VIP menu → **End game** → confirm → winner screen with current standings. | |
| 53 | Clip length or settings are changed in the middle of a game | Settings are locked once the game starts, except volume and extended timers. Extended timers apply from the next phase. | Fair to everyone. |

---

## 5. Clip selection (without audio analysis)

**Background:** Spotify's `audio-analysis` and `audio-features` endpoints (which return sections, beats and loudness), and the `preview_url` field, have not been available to new apps since November 2024. We only get `duration_ms` and metadata. Playback starts at a chosen point with `position_ms` when starting a track (Web API `PUT /me/player/play`, or the Web Playback SDK). Phones can't preview audio.

### Options

| Option | How it works | Pros | Cons |
|---|---|---|---|
| **A. Fixed offset** (for example from 0:30) | Every clip starts at 30 s | Simple and predictable. Usually skips the intro and gets close to the first verse or chorus. | Too late for short songs, possibly early for songs with long intros. Feels the same every time. |
| **B. Percentage of duration** (for example 30%) | `start = 0.30 × duration` | Scales with the song. On a 3:30 pop song, 30% is about 1:03, which is often around the first chorus. | Long songs start much too late (a 9-minute song starts at 2:42). Short songs are fine. |
| **C. The picker chooses** | After choosing a song, the picker gets chips: **Intro (0:00)**, **Auto** (default), **Custom mm:ss** | Puts the skill and the joke in the player's hands ("wait for the line at 1:42"). Adds a fun decision. | An extra step during the pick, and they can't hear the song, so it relies on memory. Misused, it could start in silence. |
| **D. Crowd-sourced hotspot data** | Use third-party "most replayed" or lyrics timing services | Best quality | Another dependency, licensing risk, and coverage problems. Not for the MVP. |

### Recommendation

**MVP: a hybrid of A and B with limits, called "Auto".**

```
clipLen  = clip length for this round (section 1.4)
if duration < clipLen + 10s:      start = 0
else:
    start = clamp(0.25 × duration, 30s, 75s)       # 25%, but between 0:30 and 1:15
    start = min(start, duration − clipLen − 5s)    # never run past the end
```

- For a typical 3–4 minute song, this gives a start of about **0:45–1:00**, which is usually the end of verse 1 or the first chorus. A 10-minute epic starts at 1:15, not at 2:30.
- Every clip fades in (about 1 s) and fades out (about 1.5 s).

**v1.1: add Option C as an optional step.** After locking in, the phone shows "▶ Start from: [Auto ✓] [Intro] [Custom 1:42]" for 10 seconds (it doesn't add pick time; Auto is used if they ignore it). The custom time is limited to `[0, duration − clipLen]`. This also enables the "Drop the Needle" mode (section 3.3).

- **Lock-in and the start time:** The start-time step comes *after* the song is locked. The song itself can't change (first submission counts); only the start time is an extra setting.

---

## 6. Phone and TV UX per phase (wireframe descriptions)

**General rules for the phone:** One task per screen. Big touch targets (at least 48 px). The player's colour and avatar are always in the header. A countdown ring in the top right. Works in portrait, with one hand. No scrolling for core actions apart from search results.

**General rules for the TV:** Readable from 3 metres (body text at least 32 px, prompt text at least 64 px). The room code is always in a corner. Narrator captions in a speech bubble at the bottom. A strong visual identity per phase (colour or background change), so people can see from across the room what is happening.

### 6.1 Lobby

**TV**
```
┌───────────────────────────────────────────────────────────────┐
│  TRACKLASH logo                         Join at tracklash.app │
│                                            Room code:  KXRT   │
│                                            [ QR code ]        │
│  ┌─────┐ ┌─────┐ ┌─────┐ ┌─────┐                              │
│  │ 🦊  │ │ 🐙  │ │ 🦖  │ │  +  │  …up to 8 slots              │
│  │ Sam │ │Priya│ │ Leo │ │     │                              │
│  └─────┘ └─────┘ └─────┘ └─────┘                              │
│  Pack: Family ▸  Timers: Standard ▸  Clip: Auto ▸             │
│  🗨 "Three players. We can start, but more is better."        │
│  Spotify: ● Living Room Speaker (Premium ✓)                   │
└───────────────────────────────────────────────────────────────┘
```
- Spotify device status is always visible, and changing the device is one click.
- Ambient lobby music: optional and off by default.

**Phone**
- Join screen: room code (4 letters, auto-uppercase), name (max 12 characters), and avatar/colour picker → **Join**.
- Waiting screen: "You're in! 🦊 Sam". For the **VIP**: **Start game** (enabled once 3 or more have joined) and a ⚙ settings sheet (pack, timers, clip length, secret ballot, lock room).

### 6.2 Prompt intro (5 s)

**TV:** Full-screen prompt animating in, word by word. Round badge "ROUND 2 · DOUBLE POINTS". 
**Phone:** The same prompt in large text, and "Get ready to search…" with a progress bar.

### 6.3 Pick (75 s)

**TV**
```
┌───────────────────────────────────────────────────────────────┐
│  ROUND 1                                            ⏱ 0:48    │
│                                                               │
│      "The song playing as you walk into your own funeral"     │
│                                                               │
│  🦊 ✓    🐙 …    🦖 ✓    🐸 …    🐝 ✓                          │
│  (avatars turn green with a ✓ when locked in)                 │
│  🗨 "Leo locked in already. Bold."                            │
└───────────────────────────────────────────────────────────────┘
```
- Plays quiet "thinking" music through a browser audio element, not Spotify. In the MVP this can be skipped.

**Phone**
```
┌──────────────────────────┐
│ 🦊 Sam            ⏱ 48s  │
│ "…your own funeral"      │
│ ┌──────────────────────┐ │
│ │ 🔍 Search songs…     │ │
│ └──────────────────────┘ │
│ ┌──┐ Highway to Hell     │
│ │🖼│ AC/DC · 3:28    🅴  │
│ └──┘                     │
│ ┌──┐ Another One Bites…  │
│ │🖼│ Queen · 3:35         │
│ └──┘                     │
│  … (up to 10 results)    │
└──────────────────────────┘
```
- Tap a result → **confirm sheet**: large cover art, title, artist, and a **"🔒 Lock it in"** button. Below it, "You can't change it after this" and a **Back** button.
- After lock-in: "Locked in ✓" with the song card (visible only to you), and "Waiting for 2 others…". In v1.1 this screen also has the "Start from" chips (section 5).
- A jinx rejection shows a shaking toast and returns to the results.
- Explicit tracks in Family mode are greyed out with an 🅴 tag and a hint.
- The last 10 s: the timer turns red and the phone vibrates (if supported) once.

### 6.4 Listen (N × (3 s + clip))

**TV**
```
┌───────────────────────────────────────────────────────────────┐
│  TRACK 3 of 6                                        ⏱ 0:17   │
│  ┌────────────┐                                               │
│  │            │   Another One Bites the Dust                  │
│  │  cover art │   Queen                                       │
│  │            │                                               │
│  └────────────┘   ▁▃▅▇▅▃▁ (animated "visualiser", not real)   │
│  ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━○──────── clip    │
│  "…your own funeral"                                          │
│  Picked by: ??? 🕵                                              │
└───────────────────────────────────────────────────────────────┘
```
- The prompt always stays visible in small text, to remind people what they are judging.
- The visualiser is a fake animation. Spotify doesn't give access to the audio.

**Phone**
- "Now playing: Track 3 of 6", with the cover art, title and artist.
- A **⭐ "Shortlist"** button to mark favourites while listening. These are shown at the top of the vote list. Your own song shows "🎧 This one's yours. Act natural."
- VIP extras: **⏭ Next**, **⛔ Veto**, **🔊 Volume**, and **⏸ Pause**.

### 6.5 Vote (20 s)

**TV:** A grid of all songs (cover art, title and artist, numbered 1–N). The prompt is on top. Avatars light up as players vote; the TV doesn't say who they voted for. 
**Phone**
```
┌──────────────────────────┐
│ VOTE for the best fit ⏱15│
│ ⭐ ┌──┐ Highway to Hell   │
│    │🖼│ AC/DC        ( ) │
│ ⭐ ┌──┐ Another One…     │
│    │🖼│ Queen        (●) │
│    ┌──┐ Funeral for a F… │
│    │🖼│ Elton John   ( ) │
│    ┌──┐ My Way   YOUR PICK│
│    │🖼│ (greyed)         │
│ [ Submit vote ]          │
└──────────────────────────┘
```
- A vote can be changed until the phase ends. There's a "Vote sent ✓ (tap to change)" state.
- Final round: tap three times to give 🥇, 🥈 and 🥉 (tap order = rank), with an **Undo** button.

### 6.6 Reveal (about 4 s per song)

**TV:** Cards flip from fewest votes to most. Each card shows the song, a **"Picked by 🦊 Sam"** banner flipping down, the voters' avatars dropping onto the card one by one (unless Secret ballot is on), and the points counting up ("+200"). Ties flip at the same time. On a sweep, there's a full-screen **"TRACKLASH!"** flash with confetti, and the narrator reacts. The top song gets a 5-second replay of its clip.
**Phone:** "Your song got 2 votes · +200" or "No votes this time 😬". Spectating phones just say "Look at the TV 👀".

### 6.7 Scoreboard (8 s)

**TV:** A vertical bar chart that reorders with an animation, showing the points gained this round (+200) and up/down arrows. The narrator comments on the leader changing or the last-placed player moving up. 
**Phone:** "You're #3 · 600 pts" with the change since last round.

### 6.8 Final round "LAST TRACK" (×3)

**TV:** A different visual theme (darker, with a spotlight) and "FINAL ROUND · TRIPLE POINTS · RANK YOUR TOP 3". Otherwise it is the same as a normal round, with 15-second clips. 
**Phone:** The same pick flow. The vote screen uses gold, silver and bronze ranking.

### 6.9 Winner and end screen (20 s)

**TV:** A podium (1st, 2nd, 3rd), the winner's song playing for 10 seconds as a victory lap, and the superlatives shown one by one. Buttons (for the VIP): **Play again**, **New players**, **Save playlist**. 
**Phone:** Your final position and your best song. VIP: the same three buttons. Other players: "Waiting for the VIP…".

### 6.10 Interrupt and system states (both screens)

| State | TV | Phone |
|---|---|---|
| Paused (VIP) | Dimmed screen and "⏸ Paused by Sam" | "Paused" |
| Speaker lost | "🔈 Speaker lost" with a device list (VIP) and "Continue without music" after 60 s | "Hang on — music hiccup" |
| Host reconnecting | — (the TV is what reconnects) | "Host reconnecting…" spinner |
| Too few players | "Need 3 players — waiting…" with an End game option | Same |
| Someone grabbed the aux | "Someone else is playing on this Spotify account. Resume Tracklash?" | "Music paused" |
| Kicked | — | "You were removed from this room" |

---

## 7. Open decisions for the owner

1. **Jinx handling:** block and pick again (recommended), or "shared song" (it plays once and both pickers split the votes).
2. **Vote visibility:** show who voted for what (recommended, Quiplash-style), or Secret ballot as the default.
3. **Picker start-time chips:** v1.1 (recommended) or MVP.
4. **Max players:** 8 (recommended), or 10 with fixed 15-second clips.
5. **Narrator:** captions only (MVP), or TTS voice in a later version.

---

## Sources

- [Quiplash review — Shacknews](https://www.shacknews.com/article/90364/quiplash-review-just-add-people-and-lash-away)
- [Quiplash review — Windows Central](https://www.windowscentral.com/quiplash-review)
- [Quiplash 3 — Jackbox Games](https://www.jackboxgames.com/quiplash-three)
- [Quiplash audience of 10,000 — PlayStation Blog](https://blog.playstation.com/2015/06/30/quiplash-new-party-game-expands-audience-participation-to-10000/)
- [How audience play-along differs in each Jackbox game](https://www.jackboxgames.com/how-audience-play-along-differs-in-each-jackbox-game)
- [The Jackbox Party Pack — TV Tropes](https://tvtropes.org/pmwiki/pmwiki.php/VideoGame/TheJackboxPartyPack)
- [These design principles made Jackbox a party game phenomenon — Built In](https://builtin.com/articles/jackbox-games-design-party-pack)
- [Behind the scenes of PP10: directing — Jackbox blog](https://jackboxgames.com/blog/behind-the-scenes-of-pp10-directing)
- [Brooke Breit interview — Room Escape Artist](https://roomescapeartist.com/2024/10/22/comedy-collaboration-brooke-breit-creative-director-jackbox-games-repod-s8e4/)
- [How lockdown opened Jackbox to a new audience — Thumbsticks (GDC Summer)](https://www.thumbsticks.com/how-lockdown-opened-up-jackbox-party-to-a-massive-new-audience/)
- [Trivia Murder Party — Jackbox Games](https://jackboxgames.com/trivia-murder-party)
- [Fibbage 4 — Jackbox Games](https://www.jackboxgames.com/fibbage-four)
- [Safety and moderation: streaming Jackbox games](https://www.jackboxgames.com/safety-and-moderation-streaming-jackbox-games)
- [Kicking players and other features in Party Pack 9 — Jackbox](https://www.jackboxgames.com/the-ability-to-kick-players-and-other-new-features-coming-to-party-pack-9/)
- [How does moderation work — Jackbox support](https://support.jackboxgames.com/hc/en-us/articles/15794773430295-How-does-Moderation-work)
- [How does profanity filtering work — Jackbox support](https://support.jackboxgames.com/hc/en-us/articles/15794794632983-How-does-Profanity-Filtering-work)
- [Hitster — how to play](https://hitstergame.com/en-us/?p=80391)
- [Official Hitster rules](https://officialgamerules.org/game-rules/hitster/)
- [Music League — league rules and scoring](https://next.musicleague.com/support/league-rules-and-scoring)
- [Music League — Vice](https://www.vice.com/en/article/music-league-spotify/)
- [Music League — Headphonesty](https://www.headphonesty.com/2024/04/tired-music-streaming-try-music-league/)
- [What Song — Product Hunt](https://www.producthunt.com/products/what-song?page=2)
- [Playlist Shuffle — GitHub](https://github.com/danohart/playlistshuffle)
