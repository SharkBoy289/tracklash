# Big moment takeover

**Effort: S**

**What it is.** One event gets the entire screen. Because only one does, it feels huge.

**Who does it.** [Quiplash](../games/quiplash.md) names its bonus after itself when an answer takes every vote ([source](https://en.wikipedia.org/wiki/Quiplash)). [Tee K.O.](../games/tee-ko.md)'s sequel invested in more complex effects animation ([source](https://www.jackboxgames.com/blog/behind-the-scenes-of-pp10-art)). Game-feel guides suggest a shake of 100 to 300 ms, easing out, and a freeze of about 200 ms on a critical hit ([source](https://itch.io/blog/1059831/making-a-game-feel-juicy-with-simple-effects)).

**Why it works.** Contrast. If every card shakes, nothing does.

**How Tracklash should do it** (sweep, last card of a round, 5,000 ms available)
A sweep now adds a small word next to the points. Instead, start at T + 900, after the name:
1. *0 to 200 ms:* everything freezes. Silence.
2. *200 ms:* a hot red panel slams across at 6 degrees. `TRACKLASH!` fills 90% of the width, scale 2.2 → 1 in 220 ms.
3. *220 to 520 ms:* the stage shakes by 12 px, easing to 0. The motif plays at full volume.
4. *300 ms:* confetti in the **winner's color**.
5. *1,600 ms:* the panel wipes away. Song, name and points are still there.

**Budget of loud things per game**
Sweeps, the final's round card, the champion. Everything else stays medium.

**Safety**
Use at most one flash. The accessibility limit is three a second, and saturated red is judged more strictly ([source](https://www.w3.org/WAI/WCAG22/Understanding/three-flashes-or-below-threshold.html)). With reduced motion on, show the panel without shake or slam.

Related: [Reveal choreography](reveal-choreography.md), [Sound cues](sound-cues.md), [Beat budget](beat-budget.md).

Up: [Vault home](../README.md) · [Polish plan](../polish-plan.md)
