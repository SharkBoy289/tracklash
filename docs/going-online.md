# Putting the game online

There are two ways, and they can live side by side:

| | Demo | The real game |
|---|---|---|
| For | A portfolio, or anybody curious | Your own parties |
| Who can open a room | Everybody | You and up to 5 friends you add, each with their own Spotify Premium |
| Songs | Made up, played by the page itself | The host's own Spotify, so several games can run at once |
| Settings | `fly.demo.toml` | `fly.toml` |
| Asleep when unused | Yes, wakes in a few seconds | Yes, wakes in a few seconds |

## The demo

**Online since 2026-12-29: https://demo.tracklash.party** (the domain is registered at Porkbun; https://tracklash.party and https://tracklash-demo.fly.dev forward there). It holds no secrets and saves nothing. Sign up at https://fly.io (**add a card**: without one, Fly stops every machine after 5 minutes, even in the middle of a game, and the credit ends after 7 days), run `fly auth login`, and then:

```bash
fly apps create tracklash-demo
fly deploy --config fly.demo.toml --ha=false
```

If the name is taken, choose another and put it in `fly.demo.toml`. Put your own address in `PUBLIC_URL` there, or remove that line to use `https://<name>.fly.dev`. For your own address run `fly certs add <address>` and add the A and AAAA records it shows where you bought it. Wait until `fly certs check <address>` says it is issued before you deploy.

# The real game, with Spotify

**Set up on 2026-12-29** up to step 8, under an address that is not written down here on purpose. Steps 9 and 10 need the owner. Steps 1, 6, 9 and 10 can only be done by the owner. At home, `pnpm play` works as before without any of it.

**Estimated cost:** at most about $4 a month if it never slept; much less because it sleeps between parties. Going over the free $5 in a month means paying for that whole month, not only the part above it. Fly.io's price page listed $3.69 for the machine and $0.15 for 1 GB of storage in the cheapest regions on 2026-12-24; other regions cost more. It also listed $5 of free use a month once you add a card, which would cover it. Check https://docs.fly.io/about/pricing yourself first. A domain is extra, often $10 to $20 a year (a guess), and optional: `https://YOUR-APP.fly.dev` is free.

**Before you start:** Spotify's rules don't allow games (risk R1 in `.planning/RISKS.md`). A public address makes the game easier to notice than one on your Wi-Fi. Keep the address among friends.

## Set it up

1. Make an account at https://fly.io and add a card.
2. Install Fly's tool and log in:
   ```bash
   brew install flyctl
   fly auth login
   ```
3. Choose a name. In `fly.toml`, put it after `app =`, and set `primary_region` to the one nearest you (`fly platform regions` lists them). Commit that change.
4. Create the app and its storage, with your name and region:
   ```bash
   fly apps create YOUR-APP
   fly volumes create tracklash_data --app YOUR-APP --region YOUR-REGION --size 1
   ```
   Fly warns that one volume has no backup machine. That is right for this game: say yes.
5. Set the address everybody will use. Nothing may come after the name, not even a slash:
   ```bash
   fly secrets set --stage PUBLIC_URL=https://YOUR-APP.fly.dev
   ```
6. Tell the game which Spotify app hosts log in through. The Client ID is on your app's page at https://developer.spotify.com/dashboard. It is not a secret, unlike the Client Secret, which the game never needs:
   ```bash
   fly secrets set --stage SPOTIFY_CLIENT_ID=YOUR-CLIENT-ID
   ```
7. Make the key that locks the saved Spotify logins. You never need to see it:
   ```bash
   fly secrets set --stage SPOTIFY_TOKEN_KEY="$(openssl rand -base64 32)"
   ```
8. Put it online:
   ```bash
   fly deploy --ha=false
   ```
9. In your app at https://developer.spotify.com/dashboard, **add** this redirect URI and keep the `127.0.0.1` one for home:
   ```
   https://YOUR-APP.fly.dev/api/host/spotify/callback
   ```
10. Open `https://YOUR-APP.fly.dev/tv` in Chrome on the computer at the TV and click **Connect Spotify**. A room opens by itself. Choose **This screen** and test the sound.

## Let a friend host

Each host needs Spotify Premium, and plays from their own account. Spotify allows you plus 5 people.

1. In your app at https://developer.spotify.com/dashboard, open **User Management** and add the friend's name and the email address of their Spotify account.
2. Send them the address. They open `/tv` and click **Connect Spotify**.

Somebody who isn't on that list is told so, and nothing of theirs is kept. **Disconnect Spotify**, under ♪, deletes a host's login from the server and ends it in every browser. Without that, a browser stays connected for a month after the last visit. Two browsers with the same Spotify account are one host and have to take turns.

## Your own domain (optional)

1. Buy a domain, then run `fly certs add game.YOUR-DOMAIN` and create the DNS records it shows.
2. When `fly certs check game.YOUR-DOMAIN` is happy, change the address: `fly secrets set PUBLIC_URL=https://game.YOUR-DOMAIN`. This restarts the game.
3. Add `https://game.YOUR-DOMAIN/api/host/spotify/callback` in the Spotify dashboard. Signing in now only works on the new address.

## Updating from GitHub (optional)

1. Make a key that can only deploy this app: `fly tokens create deploy --app YOUR-APP`.
2. In the repo on GitHub, open Settings > Secrets and variables > Actions. Save the key as the secret `FLY_API_TOKEN`, and add a variable `PUBLIC_URL` with the game's address.
3. The **Deploy** workflow shows up under Actions once it is on the main branch. It only runs when you click **Run workflow**, and it refuses while a game is running. Tick "server_is_down" only when the game isn't answering.

`fly deploy` from your own computer does not check for a running game. A game caught by a restart comes back paused, and the VIP taps **Continue**.

## Check these first

Ticked ones were checked on 2026-12-29:

- [x] **Fly itself.** It starts, the volume is mounted, and a stranger can't open a room.
- [ ] **Real addresses.** One connection was checked and looked right; two different ones were not. Open `https://YOUR-APP.fly.dev/api/host/session` on your phone with Wi-Fi off, then on the laptop. `yourAddress` must differ, and must not start with `172.`. If it does, everybody shares one limit on logins and room codes.
- [x] **Faked addresses.** `curl -H "Fly-Client-IP: 1.2.3.4" https://YOUR-APP.fly.dev/api/host/session` must not show `1.2.3.4`. Fly's documentation doesn't promise this.
- [x] **The volume.** (Seen when Fly restarted it mid-game.) Open a room, run `fly apps restart YOUR-APP`, and check that the room comes back and Spotify stays connected. If the logs say "The game couldn't be saved", run `fly ssh console -C "chown node:node /data"`.
- [x] **Spotify's login** on the public address (by the owner).
- [ ] **Sharing on Android.** In Chrome, open the game, then menu > Add to Home screen > Install. In Spotify, tap Share on a song and pick Tracklash (it may be under More). iPhones can't do this; they paste the link.
- [ ] **The GitHub workflow.** Its busy check was run by hand, but the whole workflow never was.

## Looking after it

- **Is it healthy?** `https://YOUR-APP.fly.dev/healthz` answers 200 while the server works. Point a free uptime monitor at it.

  | `spotify` | Meaning |
  |---|---|
  | `ok` | Fine |
  | `renew_soon` | 14 days or fewer left. Connect again on the TV page |
  | `trouble` | Spotify didn't confirm the login at the last hourly check. Often passes by itself |
  | `reconnect` | A host with an open room has to log in to Spotify again |
  | `practice` | Nobody is connected right now |

  With several hosts it shows the worst one. In a host's own browser it also shows their `daysLeft`.
- **Logs:** `fly logs`. They leave out names, searches, passwords and tokens, and error messages too, because those can quote them.
- **Sign everybody out:** repeat step 7 without `--stage`. The old logins can't be read any more, so every host connects again.
- **Stop paying:** `fly apps destroy YOUR-APP` deletes the app, its storage and the saved login for good.
