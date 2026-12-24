# Suspense before results

**Effort: S**

**What it is.** Hold back the one fact people want, briefly, while showing that it is coming.

**Who does it.** Economists who study entertainment describe suspense as expecting your beliefs to move soon, and surprise as how far they just moved ([source](https://freakonomics.com/podcast/how-to-create-suspense/)). The same episode warns that audiences learn to expect surprises, so use them sparingly ([source](https://freakonomics.com/podcast/how-to-create-suspense/)). [Fibbage](../games/fibbage.md) is built on holding back the truth.

**Why it works.** Order creates tension without costing a second. Fewest points first keeps the winner open until the last card, and Tracklash already does that.

**How Tracklash should do it**
- *Two cards left:* show both covers face down for 600 ms before the second-to-last one turns. The room now knows it is between two songs (inferred).
- *Last card:* 400 ms of complete stillness and silence, then go. Only on the last card.
- *Never* use a drumroll on every card. A repeated drumroll turns into a loading bar.
- *Winner screen:* third, second, pause, first. See the [Polish plan](../polish-plan.md).

**Do not leak**
- Scores are already hidden during the reveal. Keep it that way.
- Phones must not show a result before the TV does.
- If a tie for first is coming, turn both cards together.

**Limit.** 600 ms is a beat and 2,000 ms is a wait (inferred). Check every hold against the [Beat budget](beat-budget.md).

Up: [Vault home](../README.md) · [Polish plan](../polish-plan.md)
