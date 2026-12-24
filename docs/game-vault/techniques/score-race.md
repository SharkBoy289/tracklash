# Score race

**Effort: M**

**What it is.** The scoreboard is a race with a story, not a table.

**Who does it.** [Mad Verse City](../games/mad-verse-city.md) sells itself on huge scores ([source](https://jackboxgames.com/blog/announcing-game-three-of-the-jackbox-party-pack-5-mad-verse-city)). Jackbox's Timejinx lets totals move both up and down between rounds, which its team found fresh ([source](https://jackboxgames.com/blog/behind-the-scenes-of-pp10-directing)).

**Why it works.** The new number is dull. Seeing who gets *passed* is the news.

**How Tracklash should do it** (scores phase, 5,000 ms, timings inferred)
- *0 ms:* the board in the **old** order with the old totals.
- *500 ms:* the round's gains (`+300`) appear next to each name.
- *900 to 1,700 ms:* totals count up together, easing out. The gain shrinks into the total.
- *1,800 to 2,400 ms:* rows slide to their new places. A climbing row passes in front and grows to 1.06×.
- *2,500 ms:* a crown drops on the leader. If the lead changed, it hops from the old leader to the new one.
- *2,700 ms:* one caption about the biggest mover: [Host copy](host-copy.md).

**How to build it**
The server sends scores only in the scores and winner phases, which is right. The TV keeps the last board it showed in a ref and animates from there. After a reload there is no old board, so show the final state.

**Kind detail.** Celebrate the climb from last to fifth, not only first place: [Kind to losers](kind-to-losers.md).

**Sound.** One rising run during the count, one click per overtake: [Sound cues](sound-cues.md).

Up: [Vault home](../README.md) · [Polish plan](../polish-plan.md)
