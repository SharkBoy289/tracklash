# Research summary (2026-12-19)

Six parallel research reports sit next to this file. This page holds the decisions they point to. Items marked **OPEN** wait on the owner.

| # | Report | One-line takeaway |
|---|---|---|
| 01 | spotify-api | Technically works with one Premium host; **policy III.2 bans games** |
| 02 | jackbox-patterns-and-clones | Server-authoritative; phones render state; fork candidate `IACBI/matah` |
| 03 | stack-and-hosting | TS monorepo, Fastify + Socket.IO, React/Vite, Fly.io (~$1/mo) |
| 04 | testing-strategy | 12 layers; pure core + fake clock + FakeSpotify; bots; Playwright agents |
| 05 | game-design | 3–8 players, pick 75 s, vote 20 s, clips 20–35 s, ×1/×2/×3 scoring |
| 06 | music-provider-alternatives | YouTube is policy-safe; Apple Music second; "Manual DJ" fallback |

## 1. The Spotify question (biggest finding)

- The Spotify Developer Policy, **III.2: "Do not create a game, including trivia quizzes."** (The page shows it effective 7 Jan 2027; per report 02 the 2025 version said the same.) III.10: personal, non-commercial use only. III.7: no other audio over Spotify audio. The Widget/Embed terms ban games too.
- Precedent: `Kal-Elx/marenero` dropped its game features because of this rule. No case was found of Spotify revoking a small, private, non-commercial game. Enforcement seen so far targeted huge or monetised services.
- Personal tier (formerly Development Mode): owner plus up to 5 users, Premium required. Only the host authenticates, so this is fine. Refresh tokens **expire 6 months after authorization**, so the game needs a reconnect flow.
- **OPEN, decision D1:** the music provider strategy. See the options in `.planning/RISKS.md` R1.

## 2. Architecture (regardless of provider)

- **Server-authoritative.** All game logic is a pure `reduce(state, event, now) → {state, effects}`. Phones and the TV only render redacted, per-role snapshots. A TV refresh can't kill the game.
- **Music behind two interfaces:** a `CatalogSearch` port (what players search) and a `PlaybackProvider` port (what the TV plays), with capability flags (exact offset, auto-stop, visible player required).
- **We own the queue.** Never use a provider's queue. The server plays one clip at a time (`play(uri, position_ms, device_id)` → pause on a timer), sends commands one at a time per room, and confirms state afterwards. "Only your first song counts" is enforced at lock-in.
- **Stack:** pnpm monorepo: `apps/server` (Fastify + Socket.IO 4), `apps/web` (React 19 + Vite, `/tv` and `/play` routes), `packages/protocol` (zod), `packages/core` (pure game logic).
- **Hosting:** Fly.io, one always-on machine plus a volume (token store, AES-GCM encrypted SQLite). Fallback: Mac mini with Cloudflare Tunnel.
- **Base code:** **OPEN D2**: fork `IACBI/matah` (MIT; has the Quiplash loop, reconnect, audience, tests; single author) or build fresh, borrowing its patterns. Recommended: a 2-hour spike to read its code before deciding.

## 3. Game design defaults (see 05)

3–8 players · 3 rounds + final (2 + final at 6–8 players) · pick 75 s · vote 20 s · clip length shrinks with player count · 100 pts/vote × round multiplier · no self-votes · anonymous until the reveal · explicit "Lock it in" · duplicate song → "JINX!" and pick again · VIP = first player · late joiners = audience.
Clip start: the picker chooses it with a slider, defaulting to about 30% of the track. No audio analysis (removed by Spotify and banned by policy III.13).

**OPEN D3 (from 05):** block or share duplicates · secret ballot or public votes · picker start-time in MVP · 8 or 10 player cap · captions only or a narrator voice.

## 4. Testing (see 04)

Pure core with an injected clock and RNG → Vitest unit tests plus fast-check property tests → zod contract tests → socket integration tests with N clients → Playwright with 1 TV + N phones (test-only server clock hook) → seeded bots (Random/Greedy/Idle/Chaos/VIPLeaver) for fuzz, soak and load → FakeSpotify everywhere; the real API only in a manual or nightly contract suite → Playwright planner/generator/healer agents writing tests from markdown plans (the healer may not change assertions without approval) → a nightly Claude explorer filing `ai-found` issues → owner UAT per phase plus a "phone party" per milestone.

## 5. Verify before pinning

Version numbers reported from secondary sources: Playwright 1.66, Vitest 5, MSW 3, Colyseus 0.18. Spotify's 5-user cap. Whether YouTube Premium removes ads in embeds. The iTunes Search API rate limit with 8 phones on one network.

## Owner decisions (2026-12-19)
- **D1 Music:** Spotify first, for private non-commercial play. Each host brings their own Spotify Client ID. Provider ports from day one; Manual DJ and YouTube are later fallbacks.
- **D2 Base:** a timeboxed spike on `IACBI/matah` (read the code, run its tests), then fork or build fresh.
- **D3a Duplicates:** JINX: the first to lock in keeps the song; the second picks again (the rejected pick doesn't count as their one pick).
- **D3b Ballots:** public. The reveal shows who voted for each song.
- **D4 Player-prompts mode (2026-12-20, v1 or later still open):** players write their own prompts before the game. When a prompt comes up, everyone picks a song; everyone else guesses whose prompt it is (small bonus for a correct guess). Scoring is a **heavy vote**: everyone votes, and the prompt's author gets the heaviest vote (weight TBD, e.g. 2×). No one can vote for their own song. Points are split by weighted vote share, so 2nd place still scores. Open: whether the author also submits a song for their own prompt (if so, their heavy vote can't go to it).
- Still open: picker start-time slider in the MVP, 8 vs 10 player cap, captions vs narrator voice.
