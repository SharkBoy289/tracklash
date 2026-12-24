# Prompt slam

**Effort: S**

**What it is.** The prompt arrives as an event. The room reads it together, word by word.

**Who does it.** Jackbox games lean on TV conventions such as narrative timing and transitions ([source](https://www.builtinchicago.org/articles/jackbox-games-design-party-pack)). Prompts with funny words or silly characters tell people to be silly back ([source](https://www.jackboxgames.com/the-science-of-creating-a-quiplash-prompt/)). [Mad Verse City](../games/mad-verse-city.md) shows how much a grand delivery adds to a small line ([source](https://shacknews.com/article/108065/the-jackbox-party-pack-5-review-jack-of-all-trades)).

**Why it works.** A word-by-word entrance sets one reading speed for the room, so the laugh comes at the same moment (inferred).

**How Tracklash should do it** (prompt phase, 4,000 ms)
- *0 ms:* full-screen round card in the round's color: `ROUND 2` with `DOUBLE POINTS` below, tilted 4 degrees.
- *900 ms:* the card wipes off to the left in 250 ms.
- *1,150 ms:* prompt words drop in, 90 ms apart, scale 1.3 → 1 in 180 ms. Cap the total at 1,400 ms, so long prompts use shorter gaps.
- *Last word:* 60 ms late and a little bigger, with one low thump.
- *From about 2,600 ms:* hold still. Then the pick line slides in and the prompt stays exactly where it is.

**The final looks different.** Darker background, gold text, spotlight, and `TRIPLE POINTS`. Players of [What Do You Meme](../games/what-do-you-meme.md) got tired of sameness ([source](https://www.diabolicalplots.com/tabletop-game-review-what-do-you-meme/)).

**Accessibility.** With reduced motion on, show the whole prompt at once. The heading must be one readable text for screen readers, not separate words.

Up: [Vault home](../README.md) · [Polish plan](../polish-plan.md)
