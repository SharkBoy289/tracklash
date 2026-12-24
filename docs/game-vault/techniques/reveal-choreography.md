# Reveal choreography

**Effort: S**

**What it is.** A result told as setup, evidence, number, culprit. In that order.

**Who does it.** [Fibbage](../games/fibbage.md) walks through the chosen lies and who fell for them ([source, search excerpt only](https://www.windowscentral.com/fibbage-xbox-one-review)). The [Earwax and Hear Say](../games/earwax-and-hear-say.md) team iterated on camera and character motion for its reveal ([source](https://www.jackboxgames.com/blog/behind-the-scenes-of-hear-say)).

**Why it works.** Suspense lives in what people do not know yet ([source](https://freakonomics.com/podcast/how-to-create-suspense/)). Tracklash now prints the picker's name together with the song, so the best secret is gone at 0 ms.

**How Tracklash should do it** (T is the existing `pointsAt(votes)`)

| Time | What happens |
|---|---|
| 0 | Song art and title. Picker line reads `picked by` and a covered strip |
| 300 + 150 per vote | Voter names slam in, each with a rising note (exists) |
| T | Points pop (exists) |
| T + 350 | The strip rips away. Name at 1.6× in the seat's color, thump |
| T + 700 | Caption reacts |

Seven votes puts the name at 1,900 ms and leaves 1,100 ms inside the 3,000 ms card.

**Also**
- Keep the prompt visible in small text, so the mismatch stays funny.
- In player-prompt mode, the prompt's author appears at T + 1,600 on the last card (T + 2,700 after a sweep).
- The picker's phone reacts at the same moment as the name: [Phone feedback](phone-feedback.md).

**Reduced motion.** Show everything at once. Next: [Big moment takeover](big-moment-takeover.md), [Kind to losers](kind-to-losers.md), [Suspense before results](suspense-before-results.md).

Up: [Vault home](../README.md) · [Polish plan](../polish-plan.md)
