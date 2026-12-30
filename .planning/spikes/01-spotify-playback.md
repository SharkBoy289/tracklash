# Spike 01: play a clip mid-song on the TV speakers

Issue #12. Test page: `spikes/spotify-playback` (built in #17). **Status: this page was never run. The first real game on 2026-12-23 answered questions 1 and 2 in part for the laptop: clips play, starting 0.6 to 1.0 s after the command.**

## How to run it (owner, about 15 minutes)

1. In the [Spotify developer dashboard](https://developer.spotify.com/dashboard), logged in with the Premium account, create an app. Tick **Web API** and **Web Playback SDK**. Add this exact Redirect URI: `http://127.0.0.1:8888/callback` (Spotify does not accept `localhost`).
2. Copy the **Client ID**. The client secret is not needed.
3. In the repo folder, run `SPOTIFY_CLIENT_ID=paste-it-here node spikes/spotify-playback/server.ts` (Node 22.18 or newer).
4. Open <http://127.0.0.1:8888> in Chrome, log in, and follow the page from 1 to 5.
5. For question 7: choose a Connect device, close Spotify on it, then press **Play the clip**. Write down what the page says.
6. Press **Copy results** and paste them into issue #12.

The login lives only in the server's memory. Ctrl+C forgets it.

## Results

| # | Question | This laptop (Web Playback SDK) | Connect device |
|---|---|---|---|
| 1 | Does a clip start at 30% and stop after N seconds? | not measured yet | not measured yet |
| 2 | Start latency | not measured yet | not measured yet |
| 3 | Offset error (where it started, minus 30%) | not measured yet | not measured yet |
| 4 | Does radio or autoplay start after the pause? | not measured yet | not measured yet |
| 5 | Still listed after 30+ minutes, tab in the background? | not measured yet | not measured yet |
| 6 | Does moving Spotify to this device work? | not measured yet | not measured yet |
| 7 | What happens when no device is active? | not measured yet | not measured yet |

| # | Question | Result |
|---|---|---|
| 8 | Eight searches at once: any 429s? At most 10 results? | not measured yet |
| 9 | After removing the app at spotify.com/account/apps, does the login test say "reconnect needed"? | not measured yet |
| 10 | Does a pasted `open.spotify.com` share link find the song? | not measured yet |
| 11 | Does a `spotify.link` short link find the song? | not measured yet |
| 12 | Did login work with the profile permissions, or only without? | not measured yet |

## Reading the numbers

- Spotify's clock alone cannot separate "started late" from "started at the wrong place". That latency figure assumes the start position was exact.
- The in-tab figures come from the player itself and are the best ones for the laptop.
- "By ear" is the only offset figure for a Connect device. It includes roughly 200 ms of reaction time.

## Known unknowns

- Forum reports say `spotify.link` pages redirect with script. The resolver handles that and plain redirects, but no real short link has been tried.
- Spotify's current docs do not say which permissions the Web Playback SDK needs beyond `streaming`. The page also asks for the two profile permissions older guides require.
