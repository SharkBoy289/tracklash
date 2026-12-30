# Putting the game online

There are two ways, and they can live side by side:

| | Demo | The real game |
|---|---|---|
| For | A portfolio, or anybody curious | Your own parties |
| Who can open a room | Everybody | Only you, with a password |
| Songs | Made up, played by the page itself | Your Spotify Premium |
| Settings | `fly.demo.toml` | `fly.toml` |
| Asleep when unused | Yes, wakes in a few seconds | Yes, wakes in a few seconds |

## The demo

**Online since 2026-12-29: https://tracklash-demo.fly.dev.** It holds no secrets and saves nothing. Sign up at https://fly.io (**add a card**: without one, Fly stops every machine after 5 minutes, even in the middle of a game, and the credit ends after 7 days), run `fly auth login`, and then:

```bash
fly apps create tracklash-demo
fly deploy --config fly.demo.toml --ha=false
```

If the name is taken, choose another and put it in `fly.demo.toml`. The address is `https://tracklash-demo.fly.dev`.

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
6. Choose a host password of 12 characters or more, and save it in your password manager. This asks for it twice and shows nothing while you type:
   ```bash
   fly secrets set --stage HOST_PASSWORD_HASH="$(pnpm -s host-password)"
   ```
7. Make the key that locks the saved Spotify login. You never need to see it:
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
10. Open `https://YOUR-APP.fly.dev/tv` in Chrome on the computer at the TV. Sign in with the host password, open a room, click **♪**, paste the Client ID and connect Spotify. Choose **This screen** and test the sound.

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
- [ ] **Real addresses.** One connection was checked and looked right; two different ones were not. Open `https://YOUR-APP.fly.dev/api/host/session` on your phone with Wi-Fi off, then on the laptop. `yourAddress` must differ, and must not start with `172.`. If it does, everybody shares one limit on wrong passwords and room codes.
- [x] **Faked addresses.** `curl -H "Fly-Client-IP: 1.2.3.4" https://YOUR-APP.fly.dev/api/host/session` must not show `1.2.3.4`. Fly's documentation doesn't promise this.
- [ ] **The volume.** Open a room, run `fly apps restart YOUR-APP`, and check that the room comes back and Spotify stays connected. If the logs say "The game couldn't be saved", run `fly ssh console -C "chown node:node /data"`.
- [ ] **Spotify's login** on the public address.
- [ ] **Sharing on Android.** In Chrome, open the game, then menu > Add to Home screen > Install. In Spotify, tap Share on a song and pick Tracklash (it may be under More). iPhones can't do this; they paste the link.
- [ ] **The GitHub workflow.** Its busy check was run by hand, but the whole workflow never was.

## Looking after it

- **Is it healthy?** `https://YOUR-APP.fly.dev/healthz` answers 200 while the server works. Point a free uptime monitor at it.

  | `spotify` | Meaning |
  |---|---|
  | `ok` | Fine |
  | `renew_soon` | 14 days or fewer left. Connect again on the TV page |
  | `trouble` | Spotify didn't confirm the login at the last hourly check. Often passes by itself |
  | `reconnect` | Log in to Spotify again |
  | `practice` | Spotify was never connected, so songs are made up |

  When you are signed in, the same page also shows `daysLeft`.
- **Logs:** `fly logs`. They leave out names, searches, passwords and tokens, and error messages too, because those can quote them.
- **Lost or leaked host password:** repeat step 6 without `--stage`. That signs out every screen.
- **Stop paying:** `fly apps destroy YOUR-APP` deletes the app, its storage and the saved login for good.
