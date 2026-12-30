# Tracklash (working title)

A Jackbox-style party game powered by Spotify. A host screen sits on the TV, everyone else joins on their phone with a room code. A prompt appears ("a song for a breakup"), each player secretly picks a song, the songs play through the host's Spotify Premium account, and everyone votes for the best fit.

> Status: **v1.3.0, online and played with friends.** Try the demo at https://demo.tracklash.party, no Spotify needed. The Spotify version is private. See `VERSIONS.md` and `.planning/STATE.md`.

- Research: `.planning/research/`
- Roadmap and current state (GSD): `.planning/ROADMAP.md`, `.planning/STATE.md`
- Testing the complete version: `docs/test-it.md`
- Hosting a party: `docs/game-night.md`
- Putting the game on the internet: `docs/going-online.md` (it is online since 2026-12-29)
- What we learned from other party games (opens as an Obsidian vault): `docs/game-vault/`
- Every version, and how to play or build on an old one: `VERSIONS.md`
- How we work tickets: `docs/SOP-tickets.md`
- For AI agents: `CLAUDE.md`

Not affiliated with Spotify or Jackbox Games.

## Run it

```bash
corepack enable pnpm && pnpm install
pnpm play     # TV: http://127.0.0.1:3100/tv, phones: scan the QR code on the same Wi-Fi
```

Playing alone? Click **+ Add a bot** on the TV page. Or try everything on one screen, without Spotify: `DEMO=1 PORT=3500 pnpm play`, then open http://127.0.0.1:3500/demo.

`pnpm dev` runs with live reload, `pnpm verify` runs lint, types and tests, and `pnpm e2e` plays the game in real browsers. Tests always use fake music.

### Real Spotify

The game starts in practice mode with made-up songs. To hear real ones, on the computer running the game:

1. In your app at [developer.spotify.com](https://developer.spotify.com/dashboard), set the redirect URI to `http://127.0.0.1:8888/callback`. The account needs Premium.
2. Open the TV page in Chrome, open a room, click the ♪ button and paste the Client ID. There is no secret to paste.
3. Log in, choose "This screen" or another Spotify device, and test the sound.

The login is kept in `.data/` (never committed) and lasts about six months. `SPOTIFY=fake pnpm play` ignores it.
