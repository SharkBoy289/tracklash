# Test the complete version

For the owner. Do the first part alone in about 20 minutes. The second part needs people. Write down anything that felt wrong, even if you can't say why.

## Start it
1. Stop the old game first: in the Terminal tab where it runs, press **Ctrl+C**.
2. Then:
   ```bash
   cd ~/Development/Repos/tracklash-versions/v1.0 && pnpm try v1.0 --spotify
   ```
3. Open http://127.0.0.1:3400/tv in **Google Chrome**. Click **Open a room**, then **♪**, then **This screen**, and test the sound.
4. Scan the code with your phone and join. Then add friends made of code, with the four letters from the TV:
   ```bash
   cd ~/Development/Repos/tracklash-versions/v1.0 && TRACKLASH_URL=http://127.0.0.1:3400 pnpm bots CODE 3
   ```

## Alone, with three bots

| Try | You should see | Good? |
|---|---|---|
| Choose **Classic**. Find a song and press play on your phone | You hear it before you lock it in | |
| Move the slider before locking in | The TV starts your song there | |
| Let one song play to its end | The bar and the music end together | |
| Watch the votes come in and the names appear | Fast, funny, and still readable | |
| Reload the TV page during a song | **Turn the sound on**, one click, and the same song starts again | |
| Play **Who picked it?** | You guess who picked each song | |
| Play **Head to head** | Two prompts on your phone, then songs in pairs | |
| Turn your phone's silent switch on and preview a song | Unknown. Tell Claude what happens | |

**Then tell Claude:** which game was the most fun, which big moment gets annoying by round 4, and which sounds are bad. Claude can't hear them.

## With real people
Follow `docs/game-night.md`. Watch for:
- Does everybody get in without help?
- Where do people wait or look bored?
- Can they read the TV from the couch?
- What did they laugh at?
