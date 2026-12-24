# Polish plan

**All twelve are built** (1 to 6 and 9 in v0.12, the rest in v0.14). Nobody has judged them in a real game yet.

Twelve changes, ranked by fun per effort. The ranking and all timings are **inferred** from the linked notes and the code as of 23 December, so check them in a real game. This note is longer than the others because each item must be buildable alone.

**Shared terms.** `T` is `pointsAt(votes)` in `sounds.ts`: 500 ms + 150 ms per vote. "Slam" is the existing curve `cubic-bezier(0.2, 1.6, 0.4, 1)`. With reduced motion on, always show the end state at once. No sound during clips or for 3 s after: [Sound cues](techniques/sound-cues.md).

## 1. The name lands last (S)
- **Screen, trigger:** TV reveal, every card.
- **Motion:** the picker line starts as `picked by` plus a covered strip. At T + 350 ms the strip rips away in 180 ms and the name slams in at 1.6×, in the seat's color.
- **Sound:** low thump (C3, 180 ms) with the name.
- **Copy:** none new. The caption waits until T + 700.
- **Length:** fits the current 3,000 ms. If a prompt author follows, show them at T + 1,600 (T + 2,700 after a sweep, once the takeover is gone) and add 2,000 ms to that last card.
- **Why:** [Reveal choreography](techniques/reveal-choreography.md)

## 2. "That was you" on the phone (S)
- **Screen, trigger:** phone reveal, when a new card's `pickedBy` is your name.
- **Motion:** at T + 350 ms the screen fills with your seat color in 200 ms. Points slam in at 5 rem, voter names below. Back to `Look at the TV` with the next card.
- **Sound:** none. Vibrate 60 ms where supported.
- **Copy:** `That was you.` Zero votes: `The TV loved it.` Sweep: `Everyone. Literally everyone.`
- **Why:** [Phone feedback](techniques/phone-feedback.md)

## 3. TRACKLASH takeover (S)
- **Screen, trigger:** TV reveal, card with `sweep`, at T + 900 ms. Length 1,600 ms. A sweep is the last card, which has 5,000 ms.
- **Motion:** 200 ms freeze. A red panel at 6 degrees, the word at 90% width from 2.2× to 1× in 220 ms, a 12 px shake for 300 ms, confetti in the winner's color. Wipe off in 200 ms.
- **Sound:** silence in the freeze, then C5-E5-G5-C6 together for 900 ms, louder than anything else. Move it from T to the slam.
- **Copy:** `TRACKLASH!` First time in a game, below it: `Every vote in the room. Bonus points.`
- **Why:** [Big moment takeover](techniques/big-moment-takeover.md)

## 4. A clock with nerves (S)
- **Screen, trigger:** TV and phones in write, pick and vote, at 10 s and at 5 s left.
- **Motion:** at 10 s it grows to 1.25× in 300 ms and turns red, and unfinished seats wobble by 2 degrees every 600 ms. From 5 s it pops 1 → 1.35 → 1 in 220 ms each second.
- **Sound:** the five ticks rise by a semitone each, C5 to E5, 60 ms long.
- **Copy, one or two people left:** `Sam, no pressure. Some pressure.`
- **Why:** [Countdown treatment](techniques/countdown-treatment.md)

## 5. Lock-in stamps and ALL IN (S)
- **Screen, trigger:** TV footer, when a player becomes `done`; then when all are.
- **Motion:** the chip hops 16 px and gets a check mark stamp from 2× to 1× in 200 ms. When all are done, `ALL IN` slams across the stage at -5 degrees in 200 ms and holds until the phase ends. This uses the existing 1,000 ms grace.
- **Sound:** one note per seat, from a C major pentatonic scale. ALL IN: three of those notes as a chord, 400 ms.
- **Copy:** `ALL IN`. After voting: `VOTES ARE IN`.
- **Watch out:** if the phase is waiting for a phone that is briefly away, do not stamp. Show `Waiting for Sam's phone`.
- **Why:** [End phases early](techniques/end-phases-early.md)

## 6. Round card and prompt slam (S)
- **Screen, trigger:** TV, start of the prompt phase, 4,000 ms.
- **Motion:** 0 to 900 ms a full-screen card in the round's color, tilted 4 degrees. It wipes left in 250 ms. From 1,150 ms the words drop in 90 ms apart, 1.3× to 1×, 180 ms each, 1,400 ms in total at most.
- **Final:** dark background, gold text, a spotlight that closes in over 900 ms.
- **Sound:** the existing three notes with the card, a thump on the last word.
- **Copy:** `ROUND 2` / `DOUBLE POINTS`. Final: `LAST TRACK` / `TRIPLE POINTS. RANK YOUR TOP THREE.`
- **Why:** [Prompt slam](techniques/prompt-slam.md)

## 7. The opening acts: one card for all zero-vote songs (M)
- **Screen, trigger:** TV reveal, start, if two or more songs scored 0 and at least one scored. In `enterReveal`, set `shown` to the number of zero-point songs instead of 1.
- **Length:** 3,500 ms, in place of 3,000 ms per song.
- **Motion:** covers slide in 80 ms apart. At 700 ms a tumbleweed crosses in 1,200 ms, bouncing three times. At 1,300 ms all names pop in together.
- **Sound:** G4, E4, C4, 180 ms each, from 700 ms.
- **Copy:** heading `THE OPENING ACTS`. Caption: `No votes. Great stage presence.`
- **Watch out:** item 2 must find your card anywhere in the group.
- **Why:** [Kind to losers](techniques/kind-to-losers.md)

## 8. Captions that noticed (M)
- **Screen, trigger:** TV captions. In `captionFor`, check facts first and fall back to the lists.
- **Facts and copy:**
  - Tie for the most points, last card: `A tie. Awkward for everyone.`
  - One vote only: `One vote. That's a fan club.`
  - Same artist twice in a round, at the vote: `Two for the same artist. Get a room.`
  - All locked in with 40+ s left: `Forty seconds to spare. Nobody thought about this.`
- **Motion:** existing 400 ms entrance, 350 ms after the event. **Sound:** none.
- **Rule:** the same view must still give the same line after a reload. The spare-time fact needs a field from the server; the others are in the view already.
- **Why:** [Host copy](techniques/host-copy.md)

## 9. The score race (M)
- **Screen, trigger:** TV scores phase, 5,000 ms.
- **Motion:** old order and totals at 0 ms, gains at 500 ms, count-up from 900 to 1,700 ms, rows slide from 1,800 to 2,400 ms with climbers in front at 1.06×, crown at 2,500 ms.
- **Data:** keep the previous board in a ref on the TV. First round: start from zero. After a reload: final state only.
- **Sound:** a rising run of eight notes during the count, one click per overtake, at most five.
- **Copy at 2,700 ms:** lead changed: `New leader. Speech! Actually, no speech.`
- **Why:** [Score race](techniques/score-race.md)

## 10. Crowd buttons during songs (M)
- **Screen, trigger:** phones while a clip plays: 🔥 😂 😱, at least 64 px each. New message `player:react`, at most four a second per phone, passed to the TV as a throwaway event.
- **Motion:** on the TV each emoji rises 60% of the height in 1,400 ms and fades. At most 24 on screen. Ten taps in a second: the record grows to 1.08× for 400 ms.
- **Sound:** none, ever: [Sound cues](techniques/sound-cues.md).
- **Copy on the phone:** `Make some noise. Quietly.`
- **Watch out:** anonymous and without counts. Check that it does not decide the vote.
- **Why:** [Crowd reactions](techniques/crowd-reactions.md)

## 11. A podium with awards (M)
- **Screen, trigger:** TV winner phase, which waits for the VIP.
- **Timeline:** 0 ms dark stage. 500 ms third place rises in 300 ms. 1,300 ms second place. 2,100 ms silence, spotlight sweeps. 3,000 ms the champion slams in with confetti. 5,000 and 6,500 ms two award cards. The full board from 8,000 ms.
- **Sound:** a thump per step, 900 ms of silence, then the win tune at 3,000 ms instead of 0.
- **Copy:** `Crowd favorite` (the song with the most votes tonight), `Bravest pick` (a zero-vote song; skip it if there is none).
- **Data:** the server adds `awards` to the winner view. Play-again buttons work from 0 ms.
- **Watch out:** fewer than three scorers: start at second or first. A tie: both names together. Phones hold back `You won!` until 3,000 ms.
- **Why:** [Suspense before results](techniques/suspense-before-results.md), [Kind to losers](techniques/kind-to-losers.md)

## 12. Pokeable lobby (M; S after item 10)
- **Screen, trigger:** lobby phones get one big button in the seat color. It sends the message from item 10.
- **Motion:** the seat on the TV hops 14 px and squashes to 0.92 in 300 ms. Three seats within 500 ms: all hop once.
- **Sound:** the seat's note from item 5, 120 ms, quiet. Combo: the chord.
- **Copy on the button:** `Poke the TV`
- **Watch out:** the code and QR never move.
- **Why:** [Lobby life](techniques/lobby-life.md)

## Leave alone
The 75-second pick timer (it ends early, and pressure makes people less funny: [Use Your Words](games/use-your-words.md)) and the clip length (the owner can already choose short clips).

Up: [Vault home](README.md)
