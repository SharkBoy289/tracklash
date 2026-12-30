# End phases early

**Effort: S (exists) / M (vote while listening)**

**What it is.** A timer is a limit, not a plan. The phase ends when the last person is done.

**Who does it.** The first [Quiplash](../games/quiplash.md) did not, and a reviewer listed it as a main fault: the clock kept running after all votes were in ([source](https://www.shacknews.com/article/90364/quiplash-review-just-add-people-and-lash-away)). [Job Job](../games/job-job.md) can wait for everyone with no timer ([source](https://jackboxgames.com/streaming-moderation-accessibility-features-jackbox-party-pack-eight)). [Gartic Phone](../games/gartic-phone.md) has a clock that starts once most players are done ([source, search excerpt only](https://medium.com/gartic/unlocking-gartic-phone-how-to-fully-customize-your-gartic-phone-match-3c3d67f418de)). Trivia Murder Party 2 stops waiting for idle players ([source, search excerpt only](https://jackboxgames.fandom.com/wiki/Trivia_Murder_Party_2?oldid=3322)).

**Why it works.** Nobody minds a long timer they never see. Everybody minds waiting for a clock that has no purpose.

**How Tracklash should do it**
- *Already done:* write, pick and vote end 1,000 ms after the last connected player acts. Do not cut that to zero. Use it for the ALL IN stamp in the [Polish plan](../polish-plan.md).
- *Vote:* let phones mark a favorite **while the clips play**, so most ballots are ready when voting opens. Prefill the ballot and ask for one tap to confirm. This needs a new message to the server (inferred design).
- *Reveal and scores:* these have no human input, so they need a [Beat budget](beat-budget.md).
- *Do not* shorten the pick timer. See [Use Your Words](../games/use-your-words.md).

**Watch out.** A phone that left for the music app counts as briefly away, and the game holds the phase for up to 60 seconds. Say so on the TV by name, or the wait looks like a bug.

Up: [Vault home](../README.md) · [Polish plan](../polish-plan.md)
