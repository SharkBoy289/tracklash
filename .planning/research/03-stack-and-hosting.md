# 03 — Stack and Hosting Research

**Project:** Tracklash (Jackbox-style music party game: TV host screen, 3–10 phone players, room codes, timed phases, one always-on Spotify Premium host account controlled by the server)
**Researched:** 2026-12-19
**Constraints taken as given:** public GitHub repo, built mostly by AI agents (Claude Code), so typed, well-tested, conventional choices win; hobby budget; host Spotify account is Premium.

---

## 1. TL;DR recommendation

| Decision | Pick | One-line reason |
|---|---|---|
| Language / repo | TypeScript (strict) monorepo, pnpm workspaces | One language end to end; shared protocol types between server and clients |
| Realtime | **Socket.IO 4** on Node, one server-authoritative process | Rooms, acks, auto-reconnect and typed events built in; easiest to test; most training data for agents |
| Message validation | **zod** schemas in a shared `protocol` package | Every inbound client message parsed at the edge; types derived from schemas |
| Game logic | **Hand-rolled pure reducer** per room (`(state, event, now) => {state, effects}`) with discriminated unions; injectable clock | Trivially unit-testable; XState v5 is an option later, not needed for a linear lobby → prompt → pick → vote → reveal loop |
| Frontend | **React 19 + Vite**, Tailwind, Motion (framer-motion) for animation; one web app with `/tv` and `/play` routes | Biggest ecosystem and the stack agents write most reliably; Svelte 5 is a fine alternative but not worth the trade |
| Hosting | **Fly.io**, one always-on `shared-cpu-1x` 512 MB Machine + 1 GB volume, single region | ~$3.84/mo list price, covered by Fly's $5/mo free usage once a card is on file; real WebSockets, no sleep, secrets, volumes, free TLS on custom domain |
| Fallback hosting | Mac mini at home + **Cloudflare Tunnel** ($0) | Same Docker image runs there unchanged; good for dev nights, weaker on uptime |
| Spotify token | Client ID/secret as platform secrets; refresh token obtained once via an admin-only OAuth route, stored **encrypted in SQLite on the Fly volume**, rewritten whenever Spotify rotates it | Never in git, survives restarts, handles rotation |
| Observability | pino JSON logs → `fly logs`; Sentry Developer (free, 5k errors/mo) for server + both clients; Better Stack or UptimeRobot free uptime check on `/healthz` | $0 |
| Tests | Vitest (unit + Socket.IO integration with real clients in-process), Playwright with multiple browser contexts (1 TV + N phones) | Lets agents verify full rounds without a human |

**Not recommended:** Vercel for the game server (connections are cut at function max duration and room state must live in Redis across instances); Render free tier (spins down after 15 min, ~1 min cold start); Tailscale Funnel for production (no custom domain, unpublished bandwidth caps); boardgame.io (turn-based focus, slow maintenance).

**Worth knowing:** Cloudflare Workers + Durable Objects is the strongest *architectural* alternative (one Durable Object per room, WebSocket Hibernation, free plan available). It is rejected for v1 only because it forces a non-Node runtime, no Socket.IO, and a less conventional test setup — more risk for agent-built code. Revisit if the game ever needs many concurrent rooms worldwide.

---

## 2. Comparison tables

### 2.1 Realtime layer

| Option | Room-state authority | Reconnects | Scaling to many rooms | Testability | TypeScript | Verdict |
|---|---|---|---|---|---|---|
| **Socket.IO 4** | You own it: in-memory room objects on the server, Socket.IO rooms for fan-out | Client auto-reconnect with backoff; optional *connection state recovery* (restores id, rooms, missed packets; default 2 min window) — still need app-level resync | Single process handles thousands of sockets; multi-node needs sticky sessions + Redis adapter (not needed here) | Excellent: spin up server + `socket.io-client` in Vitest, no mocks | Typed `ServerToClientEvents` / `ClientToServerEvents` generics | **Pick** |
| plain `ws` | You own everything | You write heartbeat, backoff, resume | Same as above | Good, more boilerplate | `@types/ws` only; protocol typing is yours | Viable, more code for agents to get wrong |
| Colyseus (0.17 / 0.18) | Built-in authoritative `Room` with schema-based delta state sync | Built-in reconnection (0.17 added automatic client reconnection) | Built-in matchmaking/presence, Redis for multi-node; paid Colyseus Cloud | Has test utilities | Strong; schema moved to a function-based `schema()` API in 0.18 / `@colyseus/schema` 5 | Good fit, but fast-moving APIs (two major schema changes in a year) are a hazard for agents trained on older versions |
| PartyKit / Cloudflare Durable Objects (`partyserver`) | One Durable Object per room = natural single authority | Client lib (`partysocket`) reconnects; Hibernation API keeps idle sockets free | Scales effortlessly, globally | Needs `@cloudflare/vitest-pool-workers`/Miniflare; less conventional | Good | Strong alternative; non-Node runtime |
| boardgame.io | Authoritative, but built around turns/moves | Built in | Built-in server | Good | Partial | Poor fit for simultaneous timed phases; maintenance has slowed |
| Playroom Kit | Hosted, peer/host-authoritative SaaS | Handled by vendor | Vendor | Hard to test offline | JS-first | Vendor lock-in, pricing only on aggregator sites (free tier ~10 DAU reported); no server to hold Spotify tokens anyway |

Sources: [Socket.IO connection state recovery](https://socket.io/docs/v4/connection-state-recovery/), [Socket.IO 4.6.0 changelog](https://socket.io/docs/v4/changelog/4.6.0), [Colyseus 0.17 release](https://colyseus.io/blog/colyseus-017-is-here/), [Colyseus 0.18 release](https://colyseus.io/blog/colyseus-018-is-here/), [Colyseus 0.18 migration](https://docs.colyseus.io/migrating/0.18), [Cloudflare acquires PartyKit](https://blog.cloudflare.com/cloudflare-acquires-partykit), [Durable Objects pricing / hibernation](https://developers.cloudflare.com/durable-objects/platform/pricing), [boardgame.io repo](https://github.com/boardgameio/boardgame.io), [Playroom directory listing](https://www.b12.io/ai-directory/playroom/) (unofficial).

Why Socket.IO over Colyseus for this project specifically: the hard part of Tracklash is not state sync (game state is small — 10 players, a few strings and votes) but the Spotify integration and the phase timer logic. Sending a full, redacted per-player snapshot on every change is cheap and makes reconnects trivial ("here is the whole world as you are allowed to see it"). That removes the main thing Colyseus buys.

### 2.2 App stack

| Concern | Options considered | Pick | Notes |
|---|---|---|---|
| Package manager / monorepo | pnpm workspaces, npm workspaces, Nx, Turborepo | pnpm workspaces (+ optional Turborepo later) | Minimal config; agents handle it well |
| Server framework | Fastify, Hono, Express | Fastify 5 (or Hono on Node) attached to the same `http.Server` as Socket.IO | Serves the built web app, `/healthz`, OAuth callback and admin routes |
| Frontend framework | React 19 + Vite, Svelte 5 (runes), Solid | React 19 + Vite | Svelte 5 is lighter, but React has the largest component/animation ecosystem and the most agent training data. Either is fine on TV and phone. |
| Animation | Motion (framer-motion), CSS, GSAP | Motion + CSS transitions | Layout/score animations on TV; keep phone UI mostly static for battery |
| Styling | Tailwind 4, CSS modules | Tailwind | Fast for agents, consistent |
| Validation | zod, valibot, TypeBox | zod | Parse every client → server message; derive TS types with `z.infer` |
| Phase logic | XState v5 (5.33.x), hand-rolled reducer | Hand-rolled pure reducer + typed effects | Phases are linear; a reducer with an injected `now` and a scheduler is easiest to unit test. XState v5 (requires TS ≥ 5) is the upgrade path if branching grows; note Stately has a v6 beta announced. |
| Tests | Vitest, Jest; Playwright, Cypress | Vitest + Playwright | Playwright can open 1 TV context + 3–10 phone contexts (mobile emulation) in one test |
| Lint/format | ESLint + Prettier, Biome | Biome (one tool, fast) or ESLint flat config | Either; pick one and lock it in CI |

Sources: [XState repo](https://github.com/statelyai/xstate), [XState TypeScript docs](https://stately.ai/docs/typescript), [Svelte vs React 2026 (Strapi)](https://strapi.io/blog/svelte-vs-react-comparison).

### 2.3 Hosting with WebSockets

Assumes one always-on small instance (~512 MB RAM) plus a tiny disk for SQLite.

| Platform | Always-on cost (hobby) | Sleep / cold start | WebSockets | Secrets | Persistent storage for refresh token | Custom domain + TLS | Deploy from GitHub |
|---|---|---|---|---|---|---|---|
| **Fly.io** | shared-cpu-1x 256 MB **$2.19/mo**, 512 MB **$3.69/mo**, 1 GB $6.70/mo; volume $0.15/GB/mo; shared IPv4 free. Free plan: $5/mo usage once a card is added (personal org, up to 3 Machines, 5 GB volumes) → effectively **$0** | None if `auto_stop_machines = "off"` / `min_machines_running = 1`; optional auto-stop to save money | Native via Fly Proxy | `fly secrets set` (encrypted, injected as env) | Fly Volumes (attach to the one Machine; snapshot storage first 10 GB free) | `fly certs add`; first 10 single-hostname certs free | GitHub Action `superfly/flyctl-actions` + `FLY_API_TOKEN` secret |
| **Railway** | Hobby **$5/mo** includes $5 usage. RAM $10/GB/mo, CPU $20/vCPU/mo (usage-based), volume $0.15/GB. 0.5 GB always-on ≈ $5 RAM + small CPU → **~$5–7/mo**. Free plan ($5 usage) is meant for apps that sleep | Hobby: no sleep. Free: sleeps when idle | Supported | Service variables, sealed variables | Volumes (5 GB max on Hobby) | Yes, automatic TLS | Native GitHub integration, PR environments |
| **Render** | Free instance (spins down); paid "<1 CPU / 512 MB" **$7/mo**; disk $0.25/GB/mo; Hobby workspace $0 | Free: **spins down after 15 min idle; ~1 min spin-up**; filesystem lost | Supported (messages on open sockets count as activity) | Env vars / secret files | Persistent disks on paid instances only | Yes, automatic TLS | Native auto-deploy |
| **Cloudflare Workers + Durable Objects** | Free plan: DOs allowed (SQLite-backed only), 100k req/day, 13,000 GB-s/day, 5 GB SQLite. Workers Paid **$5/mo minimum**. Incoming WS messages billed 20:1, outgoing free | No server to sleep; Hibernation API means idle sockets cost nothing | Native, best-in-class (Hibernation) | `wrangler secret put` | DO SQLite storage (built in) | Yes, if domain on Cloudflare | `wrangler deploy` in GitHub Actions or Workers Builds |
| **Vercel** | Function pricing (provisioned memory billed while a socket is open, even idle) | Fluid compute; no "sleep", but **connections close at function max duration** | Supported on all plans since 2026, but each connection is pinned to one instance; rooms must be coordinated through Redis; existing sockets stay on old deployment after deploy | Env vars | Needs external store (Upstash Redis etc.) | Yes | Native |
| **Mac mini + Cloudflare Tunnel** | **$0** marginal (power ≈ a few $/mo) | None while the Mac is up; home power/ISP outages take the game down | Cloudflare Tunnel has full WebSocket support; WS on all CF plans; add client heartbeats | macOS Keychain or a `0600` env file outside the repo | Local disk | Yes, domain must be on Cloudflare (free plan fine) | Needs a self-hosted GitHub runner or a pull-and-restart script |
| **Mac mini + Tailscale Funnel** | $0 | Same as above | Works over TLS, but Funnel has **non-configurable, undisclosed bandwidth limits** | Same | Local disk | **No custom domains** (only `*.ts.net`); ports 443/8443/10000 only | Same |

Sources: [Fly.io resource pricing](https://docs.fly.io/about/pricing), [Fly.io 2026 pricing update](https://fly.io/pricing-update/), [Railway plans](https://docs.railway.com/pricing/plans), [Render pricing](https://render.com/pricing), [Render free tier](https://render.com/docs/free), [Render on sleep/cold starts](https://render.com/articles/do-render-apps-sleep-or-have-cold-starts), [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing), [Durable Objects free tier changelog](https://developers.cloudflare.com/changelog/2025-04-07-durable-objects-free-tier), [Vercel WebSockets docs](https://vercel.com/docs/functions/websockets) (updated 2026-12-16), [Cloudflare Tunnel FAQ](https://developers.cloudflare.com/cloudflare-one/faq/cloudflare-tunnels-faq/), [Cloudflare WebSockets](https://developers.cloudflare.com/network/websockets/), [Tailscale Funnel](https://tailscale.com/kb/1223/tailscale-funnel).

Caveats on the numbers: Fly raised RAM from $5 to $6/GB/mo in 2026 (the reason 256 MB went from $1.94 to $2.19); some older Fly docs still show the old rates. Railway third-party sites report conflicting figures; the table uses Railway's own docs. Check live pricing pages before committing.

**Why Fly.io wins here:** it is the cheapest option that is (a) a normal long-running Node process — so Socket.IO, in-memory rooms and `setTimeout` phase timers just work, (b) never sleeps, (c) has a real attached disk for the rotating refresh token, and (d) deploys the same Dockerfile that runs on the Mac mini. Railway is the runner-up (nicer GitHub integration and preview environments, ~$5–7/mo).

**Region:** pick the Fly region nearest the living room (e.g. `iad`/`ewr` for the US East Coast). Latency matters more for phase transitions and music start than for anything else.

### 2.4 Spotify constraints that affect the stack

| Fact | Impact |
|---|---|
| Since Feb 11 2026 (all existing apps from Mar 9 2026), Development Mode requires Spotify Premium, caps each Client ID at **5 authorized users**, and (until July 2026) one Client ID per developer; July 2026 raised it to 25 Client IDs per account, quota shared per account | Fine: only the **one host account** authorizes the app. Players never log in to Spotify. Do not design features that need each player's Spotify account. |
| Feb 2026 changes: player/queue endpoints (start/resume, add to queue, get queue, transfer playback) remain; **search `limit` max dropped from 50 to 10**; bulk "Get Several Tracks/Albums/Artists" removed; `user.product` removed; `popularity`, `available_markets` removed from tracks | Song-search UX on phones must page 10 at a time; cache track metadata; do not rely on popularity for scoring; check Premium by trying playback, not by reading `product`. |
| Quota errors now return 429 with a reason field (July 2026) | Back off and surface "music paused" on the TV rather than crashing the round. |
| Web Playback SDK needs Premium and a supported desktop/mobile browser; smart-TV built-in browsers are often unsupported | Plan two playback modes: (1) SDK in the host page when the TV screen is a laptop/Chromecast-tab/desktop browser, (2) server drives an existing Spotify Connect device (TV app, speaker) through the Web API. The server should give the host page only short-lived access tokens, never the refresh token. |

Sources: [Spotify: Update on developer access (2026-02-06)](https://developer.spotify.com/blog/2026-02-06-update-on-developer-access-and-platform-security), [February 2026 Web API migration guide](https://developer.spotify.com/documentation/web-api/tutorials/february-2026-migration-guide), [Web API quota updates (2026-07-23)](https://developer.spotify.com/blog/2026-07-23-web-api-quota-updates), [TechCrunch coverage](https://techcrunch.com/2026/02/06/spotify-changes-developer-mode-api-to-require-premium-accounts-limits-test-users/).

---

## 3. Recommended architecture

```
                          Spotify Accounts + Web API
                     (OAuth token refresh, play/queue/seek)
                                     ^
                                     | HTTPS (server only; refresh token never leaves server)
                                     |
+------------------------------------+----------------------------------------------+
|  Fly.io Machine (Node 24, single region, always on)                               |
|                                                                                   |
|  Fastify HTTP                         Socket.IO (namespaces /tv, /play)           |
|   - GET /, /tv, /play (static Vite    - zod-parse every inbound event             |
|     build)                            - roomCode -> RoomActor                     |
|   - GET /healthz                                                                  |
|   - /admin/spotify/connect  (OAuth,    RoomActor (one per room, in memory)        |
|     admin-token protected)              state = reduce(state, event, now)         |
|   - /api/spotify/token (short-lived     effects -> broadcast / schedule timer /   |
|     access token for TV SDK only)                  spotify command                |
|                                                                                   |
|  SpotifyService  (single host account, token refresh w/ mutex, 429 backoff)       |
|  TokenStore      (SQLite on /data volume, AES-256-GCM encrypted refresh token)    |
|  Sentry SDK  +  pino JSON logs -> stdout -> `fly logs`                            |
+--------------------------+------------------------------+-------------------------+
                           | wss://tracklash.<domain>     | wss://
                           v                              v
        +----------------------------+         +-----------------------------+
        |  TV browser  /tv           |         |  Phones  /play  (3-10)      |
        |  React + Motion            |         |  React, big tap targets     |
        |  room code + QR, timers,   |         |  join by code + name,       |
        |  reveal animations         |         |  pick track, vote           |
        |  optional Web Playback SDK |         |  reconnect via session id   |
        +----------------------------+         +-----------------------------+

  Uptime monitor (Better Stack / UptimeRobot) --> GET /healthz every 3-5 min
  GitHub Actions: typecheck + lint + vitest + playwright --> flyctl deploy (main only)
```

Key design rules:

1. **Server is the only authority.** Clients send intents (`join`, `submitPick`, `castVote`); the server validates with zod, applies them through the reducer, and broadcasts per-recipient snapshots (players never receive other players' hidden picks before reveal).
2. **Snapshot, not deltas.** State is tiny. On every change and on every (re)connect, send `{ version, phase, deadlineAt, ...view }`. Reconnect = rejoin with a stored `playerSessionId` (random 128-bit token in `localStorage`) and receive the current snapshot.
3. **Timers are server-side and absolute.** Phases carry `deadlineAt` (server epoch ms). Clients estimate clock offset with a ping on connect and render countdowns locally. The reducer takes `now` as an argument; a scheduler effect fires a `tick`/`deadline` event, so tests can use a fake clock.
4. **Spotify calls are effects, not inline.** The reducer emits `{ type: 'spotify.play', uri, positionMs }`; `SpotifyService` executes it with retry/backoff. Unit tests assert on emitted effects; integration tests use a fake Spotify adapter. One real-Spotify smoke test runs manually.
5. **Rooms are ephemeral.** Rooms live in memory and die on restart/deploy (acceptable for a party game; deploy outside game nights). Only the token store and optional game history need the disk.
6. **One process, one region.** No Redis, no sticky sessions. 10 players × a few rooms is far below one small Machine's capacity.

---

## 4. Repo layout proposal

```
tracklash/
├─ apps/
│  ├─ server/                 # Node 24, Fastify + Socket.IO
│  │  ├─ src/
│  │  │  ├─ index.ts          # http server, socket wiring, static files
│  │  │  ├─ rooms/            # RoomActor, room registry, room-code generator
│  │  │  ├─ game/             # pure reducer, phases, scoring (no I/O)
│  │  │  ├─ spotify/          # SpotifyService, OAuth routes, TokenStore, fake adapter
│  │  │  ├─ http/             # healthz, admin, token endpoint
│  │  │  └─ observability/    # pino logger, Sentry init
│  │  └─ test/                # vitest: reducer units, socket integration
│  └─ web/                    # Vite + React 19 (one app, two entry routes)
│     ├─ src/
│     │  ├─ tv/               # host/TV screens, animations, optional Web Playback SDK
│     │  ├─ play/             # phone screens
│     │  ├─ shared/           # socket client hook, clock sync, UI kit
│     │  └─ main.tsx
│     └─ e2e/                 # Playwright: 1 TV + N phone contexts
├─ packages/
│  ├─ protocol/               # zod schemas for every event + derived TS types, version const
│  └─ config/                 # shared tsconfig, biome/eslint config
├─ .github/workflows/
│  ├─ ci.yml                  # install, typecheck, lint, unit, e2e, gitleaks
│  └─ deploy.yml              # on main: flyctl deploy --remote-only
├─ Dockerfile                 # multi-stage: build web + server, run server
├─ fly.toml                   # auto_stop_machines="off", min_machines_running=1, [mounts] /data
├─ .env.example               # names only, no values
├─ .gitignore                 # .env*, !.env.example, data/, *.sqlite
├─ pnpm-workspace.yaml
├─ package.json
└─ CLAUDE.md                  # agent rules: run `pnpm verify` before claiming done
```

One `web` app instead of separate host/player apps: shared socket client, clock sync and design tokens; one build; served from the same origin as the API, so no CORS and no cross-origin cookie problems. Code-split `/tv` and `/play` so phones never download TV animation code. Splitting into `apps/tv` and `apps/play` later is mechanical if needed.

`pnpm verify` = `typecheck && lint && test && e2e` — the single command agents must pass.

---

## 5. Secret handling for the Spotify refresh token (public repo)

**What exists and where it lives**

| Secret | Lives in | Never in |
|---|---|---|
| `SPOTIFY_CLIENT_ID` | Fly secret (not truly secret, but keep it out of code anyway) | git |
| `SPOTIFY_CLIENT_SECRET` | Fly secret | git, client bundles, logs |
| Refresh token | SQLite row on the Fly volume, encrypted with AES-256-GCM | git, env files committed, logs, Sentry events, client |
| `TOKEN_ENC_KEY` (32 random bytes, base64) | Fly secret | git |
| `ADMIN_TOKEN` (guards `/admin/*`) | Fly secret + your password manager | git |
| Access token (1 h) | Server memory; minted to the TV page only via `/api/spotify/token` when the SDK is in use | logs |
| `FLY_API_TOKEN` (deploy-scoped) | GitHub Actions repository secret | anywhere else |
| `SENTRY_DSN` | Fly secret / Vite build env (DSNs are semi-public, fine in the client bundle) | — |

**Flow:** after first deploy, open `/admin/spotify/connect?token=…` (or POST with the admin token), log in as the host Spotify account, the callback exchanges the code and stores the encrypted refresh token. On every refresh, if Spotify returns a new `refresh_token`, overwrite the stored one atomically (this is why an env-var-only refresh token is insufficient: it cannot be updated by the app). Guard refresh with a mutex so concurrent requests don't double-refresh.

**Never committing it:**
- `.gitignore` all `.env*` except `.env.example`; local dev reads `.env.local`.
- Enable GitHub **secret scanning + push protection** (free for public repos).
- Run `gitleaks` in CI and as a pre-commit hook (lefthook/husky).
- pino `redact` paths for `authorization`, `*token*`, `*secret*`; Sentry `beforeSend` scrubs the same keys.
- CLAUDE.md rule: agents never print, echo or write secret values; use `.env.example` for names.

**Rotation:**
- Client secret: rotate in the Spotify Developer Dashboard, `fly secrets set SPOTIFY_CLIENT_SECRET=…` (restarts the Machine).
- Refresh token: revoke by removing the app from the host account's Spotify "Apps" settings, then re-run the admin connect flow.
- `TOKEN_ENC_KEY`: support `TOKEN_ENC_KEY_PREVIOUS` for one deploy to re-encrypt.
- If anything leaks into git: rotate first, then rewrite history; assume it is compromised the moment it is pushed.

---

## 6. Observability on a budget

| Need | Tool | Cost | Setup |
|---|---|---|---|
| Logs | pino JSON to stdout → `fly logs` (live tail; short retention) | $0 | Log per room with `roomCode`, never player names beyond the room |
| Longer log retention (optional) | Fly log shipper → Better Stack Logs free tier | $0 | Only if debugging after the fact becomes painful |
| Errors | **Sentry Developer plan**: 1 user, ~5k errors/mo | $0 | `@sentry/node` on server, `@sentry/react` on web; upload source maps in CI; tag `phase`, `roomCode` |
| Uptime | Better Stack free (10 monitors, 3-min checks, status page) or UptimeRobot free (50 monitors) | $0 | Monitor `GET /healthz`; have healthz also report Spotify token freshness (`lastRefreshOk`) |
| Game metrics | Counters in logs (rooms started/finished, Spotify 429s, reconnects) | $0 | Add Grafana/Fly metrics only if needed |

Sources: [Sentry pricing](https://sentry.io/pricing/), [Sentry free plan summary](https://costbench.com/software/developer-tools/sentry/free-plan/), [Better Stack Uptime](https://betterstack.com/uptime), [Better Stack vs UptimeRobot](https://betterstack.com/community/comparisons/better-stack-vs-uptimerobot/).

---

## 7. Cost estimate (monthly, USD)

| Item | Fly.io plan | Mac mini plan | Railway (runner-up) |
|---|---|---|---|
| Compute (512 MB, always on) | $3.69 | $0 | ~$5 RAM + ~$0.5–2 CPU |
| Volume 1 GB | $0.15 | $0 | $0.15 |
| IPv4 | $0 (shared) | $0 | $0 |
| TLS + custom domain cert | $0 | $0 (Cloudflare) | $0 |
| Platform fee / credit | −$5 free usage (card on file) | — | $5 fee covers first $5 |
| Domain name | ~$1 (≈$10–15/yr) | ~$1 | ~$1 |
| Spotify Premium | already paid | already paid | already paid |
| Sentry / uptime / CI (public repo Actions) | $0 | $0 | $0 |
| **Total** | **≈ $1/mo (domain only); ≈ $5/mo worst case if free usage changes** | **≈ $1/mo + electricity** | **≈ $6–8/mo** |

Upgrade path: 1 GB Machine is $6.70/mo if memory gets tight; Cloudflare Workers Paid is $5/mo if migrating to Durable Objects.

---

## 8. Risks

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Spotify tightens Development Mode further (endpoint removals, quota) | Medium | High | Isolate all Spotify calls behind `SpotifyService` + fake adapter; keep feature set to play/queue/search/track; watch Spotify dev blog; Connect-device fallback |
| Smart-TV browser can't run Web Playback SDK | High | Medium | Make server-driven Spotify Connect playback the default; SDK is optional |
| Refresh token lost (volume deleted/redeployed elsewhere) | Low | Medium | Admin re-connect flow takes 30 s; Fly volume snapshots |
| Refresh token or client secret leaked via public repo/logs | Low | High | Push protection, gitleaks, redaction, encrypted at rest, rotation runbook above |
| Deploy mid-game kills in-memory rooms | Medium | Low | Deploy only from `main` and not during game nights; optional room snapshot to SQLite later |
| Single Machine / single region outage | Low | Medium | Uptime alerts; Mac mini + Cloudflare Tunnel as manual failover running the same image |
| Fly pricing/free allowance changes (RAM price already +20% in 2026) | Medium | Low | Costs are a few dollars; Dockerfile is portable to Railway/Render/Mac mini |
| Phone sockets drop when screens lock | High | Medium | Session token rejoin + full snapshot; generous phase timers; Socket.IO auto-reconnect; visible "reconnecting" state |
| Agents write version-mismatched APIs (Colyseus schema v4 vs v5, XState v4 vs v5, React patterns) | Medium | Medium | Chose stable APIs (Socket.IO 4, zod, React); pin versions; CLAUDE.md lists exact versions; strict TS + tests catch drift |
| Clock skew makes countdowns disagree between TV and phones | Medium | Low | Absolute `deadlineAt` + offset estimation on connect; server is the only judge of lateness |
| Room-code guessing / griefing on a public URL | Low | Low | 4–5 letter codes without ambiguous letters, rate-limit joins per IP, host can kick, rooms expire after inactivity |
| Vercel/Render free tiers tempting later | — | — | Documented above why they don't fit stateful WebSocket rooms |
