# Tracklash (working title)

A Jackbox-style party game powered by Spotify. A host screen sits on the TV, everyone else joins on their phone with a room code. A prompt appears ("a song for a breakup"), each player secretly picks a song, the songs play through the host's Spotify Premium account, and everyone votes for the best fit.

> Status: **playable on made-up music**. Real Spotify playback is next. See `.planning/STATE.md`.

- Research: `.planning/research/`
- Roadmap and current state (GSD): `.planning/ROADMAP.md`, `.planning/STATE.md`
- How we work tickets: `docs/SOP-tickets.md`
- For AI agents: `CLAUDE.md`

Not affiliated with Spotify or Jackbox Games.

## Run it

```bash
corepack enable pnpm && pnpm install
pnpm play     # TV: http://127.0.0.1:3100/tv, phones: scan the QR code on the same Wi-Fi
```

Playing alone? Join with your phone first, then add fake friends: `pnpm bots CODE 3`.

`pnpm dev` runs with live reload, `pnpm verify` runs lint, types and tests, and `pnpm e2e` plays the game in real browsers. Everything uses fake music for now; no Spotify account is needed.
