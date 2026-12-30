# Sound cues

**Effort: M**

**What it is.** A small family of sounds, one per meaning, with silence used on purpose.

**Who does it.** Jackbox's audio team wants each game to sound like nothing else, without pulling attention away from play ([source](https://www.jackboxgames.com/blog/behind-the-scenes-of-pp10-audio)). FixyText reuses its lobby music, slowed down, as menu music ([source](https://www.jackboxgames.com/blog/behind-the-scenes-of-pp10-audio)). Trivia Murder Party 3 reworks one theme across many styles ([source](https://www.jackboxgames.com/blog/trivia-murder-party-3-dev-diary-5)).

**Hard limit.** Spotify's rules forbid mixing or overlapping its music with other audio ([source](https://developer.spotify.com/policy)). The game already stays quiet for 3,000 ms after a song. Keep that. It means **no effects from the first clip until 3 s into the vote**, so animation carries that part.

**How Tracklash should do it**
Write one five-note Tracklash motif and derive the rest (all inferred):
- *Join:* each seat has its own note of a scale, so a full lobby plays the motif.
- *Lock in:* that same seat note, short.
- *All in:* the chord.
- *Prompt:* a low thump on the last word.
- *Votes:* the rising notes that exist today.
- *Name:* a thump plus the seat's note.
- *Zero votes:* three falling notes.
- *Sweep:* the full motif, loud. Nothing else is that loud: [Big moment takeover](big-moment-takeover.md).
- *Winner:* the motif, slower, in full.

**Silence**
400 ms of nothing before the last card is the strongest effect available, and it is free: [Suspense before results](suspense-before-results.md).

**Pick phase**
Phones may be playing previews, so use no music bed on the TV there. Short effects only: [Countdown treatment](countdown-treatment.md).

Up: [Vault home](../README.md) · [Polish plan](../polish-plan.md)
