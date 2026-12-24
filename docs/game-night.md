# Game night guide

One page for the host. Print it or keep it open on your phone.

## The day before
1. Start the game and open http://127.0.0.1:3100/tv in Chrome on the laptop:
   ```bash
   cd ~/Development/Repos/tracklash && pnpm install && pnpm play
   ```
2. Click **Open a room**, then the **♪** button. Connect Spotify, choose **This screen**, and click **Test the sound**. If you hear nothing, sort it out today, not tomorrow.
3. Join with your own phone and play one round with fake friends: `pnpm bots CODE 3`.

## Before people arrive
- Plug the laptop into power and the TV. Keep the lid open.
- Send the laptop's sound to the TV or a speaker, and test it again.
- Put the laptop and all phones on the same Wi-Fi. A "guest" network often blocks phones from reaching the laptop.
- Close Spotify on your other devices. It is one account, so music started elsewhere stops the game's music.
- Use one Chrome window for the TV page all night.

## Playing
- Friends scan the code on the TV and type a name. No app, no account.
- **The first person to join is the VIP** and runs the show from their phone. That should be you.
- The VIP picks a game and the prompts (Family or Spicy), then taps **Everybody's in**. The games: **Classic** (best song wins), **We write the prompts**, **Who picked it?** (guess the owner of each song) and **Head to head** (two songs per prompt, the others choose). You need at least 3 players. Up to 8 can play, and the rest watch and vote.
- Want a faster game? The VIP ticks **Short song clips** before starting. Songs then play for 15 seconds instead of up to 35.
- To pick a song, search for it, or copy its link in the Spotify app and paste it. You can listen on your phone first, and slide to where the TV should start it.
- A game takes about 15 minutes, 20 at most. That is worked out from the timers; nobody has timed a real one yet.

## When something goes wrong

| What you see | What to do |
|---|---|
| A phone can't open the page | Check it is on the same Wi-Fi, not mobile data or a guest network |
| "The sound is off" on the TV, for example after reloading the page | Click **Turn the sound on**. The song starts again by itself |
| "Where did the speaker go?" on the TV | Open Spotify on that speaker, or play on this screen instead. The game goes on by itself |
| "Spotify isn't answering" on the TV | Check the internet. The game goes on by itself |
| "No sound" on the TV | Check the speaker, then the VIP taps **Continue** or **Skip this song** |
| "Spotify logged out" | Click **Connect Spotify again** on the laptop, then close the new tab. The game goes on by itself |
| Your Spotify login runs out soon (14 days before) | Click **Connect again now** in the TV lobby |
| Everyone waits for one person | The VIP taps **Don't wait for the rest** (once half are done) |
| Somebody left for good | VIP: Host controls, **Remove** |
| Time for a snack | VIP: Host controls, **Pause** |
| The game stops or freezes | In the Terminal, press Ctrl+C and run `pnpm play` again. The room comes back, then the VIP taps **Continue** |
| Spotify won't work at all | `SPOTIFY=fake pnpm play` runs the game with made-up songs and no sound |
