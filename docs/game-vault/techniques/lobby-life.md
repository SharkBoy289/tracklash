# Lobby life

**Effort: M**

**What it is.** The lobby is the first toy of the night, and it runs while people are still finding their shoes.

**Who does it.** [Earwax and Hear Say](../games/earwax-and-hear-say.md): in Hear Say, players' avatars have recorded sounds that can be redone in answer to each other, right in the lobby ([source](https://www.jackboxgames.com/blog/behind-the-scenes-of-hear-say)). Trivia Murder Party 3 builds its lobby as a full environment ([source](https://jackboxgames.com/blog/trivia-murder-party-3-dev-diary-4)).

**Why it works.** It teaches that phones control the TV before anything counts (inferred).

**How Tracklash should do it**
- *Join:* the seat slams in (exists). Add the seat's own note and a random tilt of up to 3 degrees.
- *Poke:* the waiting phone shows one big button in your color. Each tap makes your seat hop 14 px in 300 ms, squash to 0.92 and play its note. Limit of four a second.
- *Combo:* three different seats within 500 ms makes every tile jump, once, with the chord.
- *Idle:* every 8 s one random seat blinks or yawns. Empty seats show a faint pulsing question mark.
- *Captions, one every 12 s:* `Three is enough. Five is a problem. Get five.`
- *Start:* when the VIP taps, all seats leap off the top in 500 ms, 40 ms apart. The game starts right away.

**How to build it**
It uses the same throwaway message as [Crowd reactions](crowd-reactions.md), so build them together.

**Watch out.** The code and QR must never move. The rules on phones stay readable. The "Effects off" switch also mutes pokes. More on tone: [Host copy](host-copy.md). More on notes: [Sound cues](sound-cues.md).

Up: [Vault home](../README.md) · [Polish plan](../polish-plan.md)
