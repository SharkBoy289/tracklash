# Tracklash (working title)

A Jackbox-style party game powered by Spotify. A host screen sits on the TV, everyone else joins on their phone with a room code. A prompt appears ("a song for a breakup"), each player secretly picks a song, the songs play through the host's Spotify Premium account, and everyone votes for the best fit.

> Status: **playable on made-up music**. Real Spotify is built but not yet tried on a real account. See `.planning/STATE.md`.

- Research: `.planning/research/`
- Roadmap and current state (GSD): `.planning/ROADMAP.md`, `.planning/STATE.md`
- Hosting a party: `docs/game-night.md`
- Putting the game on the internet: `docs/going-online.md` (prepared, not deployed)
- What we learned from other party games (opens as an Obsidian vault): `docs/game-vault/`
- How we work tickets: `docs/SOP-tickets.md`
- For AI agents: `CLAUDE.md`

Not affiliated with Spotify or Jackbox Games.

## Run it

```bash
corepack enable pnpm && pnpm install
pnpm play     # TV: http://127.0.0.1:3100/tv, phones: scan the QR code on the same Wi-Fi
```

Playing alone? Join with your phone first, then add fake friends: `pnpm bots CODE 3`.

`pnpm dev` runs with live reload, `pnpm verify` runs lint, types and tests, and `pnpm e2e` plays the game in real browsers. Tests always use fake music.

### Real Spotify

The game starts in practice mode with made-up songs. To hear real ones, on the computer running the game:

1. In your app at [developer.spotify.com](https://developer.spotify.com/dashboard), set the redirect URI to `http://127.0.0.1:8888/callback`. The account needs Premium.
2. Open the TV page in Chrome, open a room, click the ♪ button and paste the Client ID. There is no secret to paste.
3. Log in, choose "This screen" or another Spotify device, and test the sound.

The login is kept in `.data/` (never committed) and lasts about six months. `SPOTIFY=fake pnpm play` ignores it.
