# Crowd reactions

**Effort: M**

**What it is.** Everybody's thumbs do something visible while they wait.

**Who does it.** Jackbox lists many versions: the audience of [Mad Verse City](../games/mad-verse-city.md) taps to wreck buildings, Civic Doodle sends live emoji, [Job Job](../games/job-job.md) and [Drawful](../games/drawful.md) Animate let watchers change background art ([source](https://www.jackboxgames.com/how-audience-play-along-differs-in-each-jackbox-game)). [Hitster](../games/hitster.md) lets bystanders challenge ([source](https://hitstergame.com/en-nz/pages/how-to-play-original)).

**Why it works.** Listening is the longest part of a round. Eight songs of 20 seconds is 160 seconds with nothing to press.

**How Tracklash should do it** (listen phase, during clips)
- *Phone:* three big buttons, 🔥 😂 😱, below the song title. Each tap bounces for 120 ms.
- *TV:* each tap sends one emoji up from the bottom edge, 1,400 ms, with a small random drift. At most 24 at a time.
- *Ten taps in one second from the room:* the record grows to 1.08× and stage lights sweep once.
- *Anonymous.* No names and no counters, so nobody gives away their own song.
- *Audience phones* get the same buttons.

**How to build it**
A new message with a limit of about four a second per phone. The TV gets it as a throwaway event, outside the saved game state.

**Watch out**
- **No sounds.** Spotify's rules forbid layering other audio over its music ([source](https://developer.spotify.com/policy)). See [Sound cues](sound-cues.md).
- It may influence the vote. Try it in one real game before keeping it (inferred).
- With reduced motion on, show a gently filling bar.

Up: [Vault home](../README.md) · [Polish plan](../polish-plan.md)
