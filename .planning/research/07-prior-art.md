# 07: Prior art: who already built this (2026-12-19)

**Bottom line:** The concept isn't new. At least two live or open projects run almost the same loop. None combines everything Tracklash wants: Jackbox-style TV + phones, full Spotify tracks on the host, players picking from **their own** Spotify via share links, and voting for the best fit.

| Project | Loop | Music | TV + phones | Open? | Status | Closeness |
|---|---|---|---|---|---|---|
| **Whose Jam** ([Deablr/whose-jam](https://github.com/Deablr/whose-jam)) | Prompt → search and submit a track → song plays → vote on **who** submitted it. Also a "Head to Head" bracket mode | Host Spotify Premium (verified after OAuth) **or** YouTube | Yes: laptop `/host/:code` on the TV, `/play/:code` phones, QR, 8 players + audience | Public repo, **no license** (all rights reserved: read, don't copy) | Elixir/Phoenix LiveView, 0★, pushed 2026-11-19 | **Very close**: nearly our architecture, differs on vote type |
| **Spotixit** ([alexpoov/spotixit](https://github.com/alexpoov/spotixit)) | Everyone adds songs → server builds a playlist on the host account → guess who added each | Host Spotify Premium, plays on the host's Spotify client via Connect | Phones only, 4-letter code/QR | Public repo, **no license** | Vue + Express + SQLite + SSE, pushed 2026-12-20 | Close (Dixit-style guessing) |
| **Aux Riot** ([auxwars.org](https://auxwars.org/)) | Prompt → secret pick (search or paste a link) → blind 1–5 rating → reveal | **No Spotify.** Apple iTunes Search API with **30 s previews**, or YouTube embeds. Spotify/Apple links are matched to the iTunes catalogue | Phones (optional "host only" audio on a speaker); no TV view | Closed, free | Live | **Same loop**, different music approach |
| Aux Battles (moddb) | Room code, prompt, submit, blind vote | Spotify/YouTube/SoundCloud (per search summary) | ? | Closed | Page refused fetch | Same loop, unverified |
| Music League | Async prompt → submit a Spotify link → vote | Spotify + Apple | No (async, playlists) | Closed, paid tiers | Years old | Same idea, async |
| Kal-Elx/marenero | Queue songs → guess who | Spotify | Phones | Unlicense | Dropped the game over Spotify's terms (2022) | Warning precedent |

## What this means for Tracklash

1. **Differentiators to protect:** picking from your **own Spotify** via share/copy link (none of them do this for Spotify playback), **full tracks** on the host speakers (Aux Riot is limited to 30 s previews), and Jackbox polish on a TV view with public-ballot reveals.
2. **Whose Jam is the reference to study.** Same shape, recent, and handles Spotify Premium verification, audience mode, a host-screen timeout and YouTube as a second provider. It has no license, so **read for ideas only; copy no code**. It might be worth contacting the author.
3. **Aux Riot shows a policy-safe fallback:** the iTunes Search API gives free search **and 30-second previews on phones**. That could let players **preview songs on their phone** before locking in, which earlier research said was impossible (true only of Spotify). **Unverified risk:** Spotify policy III.5 restricts mixing Spotify with other services' content, so pairing iTunes previews with Spotify playback needs a policy check before use.
4. Aux Riot, Spotixit and Whose Jam all run openly. Consistent with report 06: no sign of enforcement against small games. (Absence of evidence, not proof.)
