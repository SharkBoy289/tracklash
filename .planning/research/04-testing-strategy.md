# 04 — Testing Strategy for Tracklash

Researched 2026-12-19. Versions below are what current sources report. Run `npm view <pkg> version` before pinning anything.

---

## TL;DR

- **Write the game as a pure, deterministic core.** That means a reducer or state machine of `(state, event, now) -> state + effects`, with an injected clock, an injected RNG seed and a `SpotifyPort` interface. Everything below gets cheap once that holds. If it does not hold, every layer turns flaky.
- **Most tests live in the bottom two layers.** Vitest unit tests and property tests cover game logic. Zod-schema contract tests cover the socket protocol. Integration tests run the real server in-process with 8–20 real socket clients and a fake clock.
- **Bots are the multiplayer workhorse.** Build one headless `Bot` class with swappable strategies: random, greedy and chaos (disconnect, late join, double submit, spam, malformed messages). Bots are seeded, and an invariant checker watches every broadcast. The same bots serve four uses: fuzz tests in CI, nightly soak runs, k6/Artillery load scenarios, and a `pnpm bots` CLI that fills a real room so the owner can do UAT alone.
- **Playwright is for the actual screens.** One test drives one host context plus N phone contexts, with device emulation for iPhone and Pixel. Keep these tests few but real: the golden path, reconnect, and visual snapshots of the TV and phone screens.
- **Browser clock control is not enough.** `page.clock` freezes browser timers, but round timers belong to the server. Add a server-side `Clock` with a test-only `advance` hook so E2E tests can skip a 60-second round instantly.
- **Spotify never appears in PR CI.**
  - Game code depends on a `SpotifyPort` interface.
  - A `FakeSpotify` implementation (in-memory catalog, simulated playback, fault injection) runs in all automated layers.
  - The real HTTP adapter is tested against recorded fixtures through MSW (v3 is out, see below).
  - A live contract suite runs the same tests against the real API, only nightly or manually.
  - The Web Playback SDK is stubbed with `page.route` plus `addInitScript`. Playwright's bundled Chromium generally can't play DRM audio, so tests assert on *intended* playback state, not sound.
- **AI testing works today, used carefully.**
  - Playwright's built-in **planner / generator / healer** agents (since 1.56) and **Playwright MCP** are real and usable with Claude Code.
  - Use them to *propose* tests and fixes as PRs that a human reviews, and for a nightly charter-based exploratory run that files issues.
  - A healer that silently rewrites assertions to make tests green is hype. So is fully autonomous coverage.
- **UAT is a GSD gate on every phase.** `/gsd-verify-work` produces the phase UAT checklist. Failures become GitHub issues from a `uat-failure` issue form. Each milestone ends with a "phone party" on real devices.
- **CI on GitHub Actions** (free standard runners for a public repo):
  - PRs: lint, typecheck, unit, contract and integration tests, a short bot fuzz, and Playwright sharded 3 ways with blob reports merged into one HTML report. Traces and videos are uploaded on failure.
  - Nightly: all browsers, a long soak, load, live Spotify contract tests, and AI exploration.

---

## 1. The layered strategy

| # | Layer | Tool | What it catches | When it runs |
|---|---|---|---|---|
| L0 | Static | `tsc --noEmit`, ESLint, Zod schemas shared by server and clients | Type drift between server and clients, unhandled message types | Pre-commit, every PR |
| L1 | Game-logic unit and property tests | Vitest + `fast-check` | Scoring bugs, illegal phase transitions, tie-breaks, voting for your own pick, edge counts (2 players, 12 players) | Watch mode locally, every PR (seconds) |
| L2 | Protocol contract tests | Vitest + Zod (or JSON Schema) + message snapshots | Breaking wire-format changes, server emitting payloads the client can't parse, phone/host version skew | Every PR |
| L3 | Server integration | Vitest + real server in-process + N `ws`/`socket.io-client` clients + fake `Clock` + `FakeSpotify` | Broadcast fan-out, room lifecycle, reconnect and session resume, rate limiting, race conditions between submits and timer expiry | Every PR (under 1 min) |
| L4 | Bot fuzz / simulation | Custom `Bot` + seeded PRNG + invariant checker | Crashes and stuck rooms under random or adversarial play, non-determinism | Short (200 games) on PRs, long (10k games or 2h soak) nightly |
| L5 | Spotify adapter tests | Vitest + MSW 3 (`msw/http`) with recorded fixtures | Wrong request shapes, pagination, 429/401/403/404 handling, token refresh | Every PR |
| L6 | Spotify live contract | Same contract suite run against the real API with a test account | Spotify changing behavior (it did in Feb, Jul and Dec 2026) | Nightly (read-only subset) plus manual `workflow_dispatch` (playback) |
| L7 | Multi-client E2E | Playwright: 1 host context + N phone contexts, device emulation, server clock hook | Real UI flows: join by code, the phone and TV staying in sync, reconnect on a phone, layout on small screens | Every PR (Chromium, sharded), nightly (Chromium + WebKit + Firefox) |
| L8 | Visual regression | Playwright `toHaveScreenshot` in the pinned Playwright Docker image | Unintended layout or style changes on TV and phone screens | Every PR (Chromium only); baselines updated by a dispatch workflow |
| L9 | Load / soak | k6 `k6/websockets` (plain WS) or Artillery `socketio` engine | Capacity per instance, broadcast latency at P95, memory leaks over hours | Nightly or weekly, and before a launch |
| L10 | AI-driven | Playwright test agents (planner/generator/healer), Playwright MCP + Claude Code | Gaps in coverage, UX dead-ends, confusing copy, regressions humans didn't script | Nightly/weekly exploratory run, on-demand generation and healing (always as a PR) |
| L11 | Manual UAT | GSD `/gsd-verify-work` checklists + phone party + GitHub issue forms | "Is it fun", real-device quirks (iOS Safari backgrounding, screen lock, cellular), audio actually playing on the TV | End of every phase; phone party per milestone |

Target ratio by test count: roughly 70% L1–L3, 15% L4–L6, 10% L7–L8, plus whatever L9–L11 need. L7 stays small on purpose. Every multiplayer scenario that doesn't need pixels belongs in L3 or L4.

### Design prerequisites (make the code testable)

1. **`GameEngine` is pure.** `reduce(state, event, ctx) -> { state, effects[] }`. Here `ctx = { now, rng }`, and effects are data such as `{type:'broadcast'}`, `{type:'spotify.queue', trackId}` and `{type:'schedule', at, event}`.
2. **The `Clock` interface is injected into the server:** `now()`, `setTimeout`, and `advance(ms)` on the fake. Production uses the real clock. Tests use `FakeClock`. In E2E builds, a `TEST_HOOKS=1` env flag exposes `POST /__test/clock/advance`, which must never be enabled in production. Startup should assert that the flag is off when `NODE_ENV=production`.
3. **The RNG is seeded per room** (for prompt order and tie-breaks). The seed is logged, so any failure can be replayed.
4. **`SpotifyPort` interface:** `search`, `getTrack`, `queue`, `play`, `pause`, `getPlaybackState`, `transferPlayback`. It has `RealSpotify` and `FakeSpotify` implementations.
5. **Stable selectors:** use accessible roles and names first, and `data-testid` for game-specific elements (room code, timer, player chips). Both Playwright tests and AI agents depend on these.
6. **Version handshake:** clients send `protocolVersion` on join, and the server rejects incompatible versions with a clear error. L2 tests this.

---

## 2. A concrete example test for each layer

Examples assume TypeScript, a plain-`ws` JSON protocol validated by Zod, and pnpm. If you use Socket.IO, swap the client library; the structure is identical.

### L1 — Game logic (Vitest + fast-check)

```ts
// packages/engine/src/round.test.ts
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { reduce, initialState } from './engine';

const ctx = (now = 0) => ({ now, rng: seeded(42) });

describe('voting', () => {
  it('rejects a vote for your own pick', () => {
    let s = startedRoundWithPicks({ alice: 't1', bob: 't2' });
    const r = reduce(s, { type: 'vote', playerId: 'alice', pickOwner: 'alice' }, ctx());
    expect(r.state.votes.alice).toBeUndefined();
    expect(r.effects).toContainEqual({ type: 'reject', to: 'alice', reason: 'SELF_VOTE' });
  });

  it('property: total points awarded == number of valid votes', () => {
    fc.assert(fc.property(
      fc.integer({ min: 3, max: 12 }), fc.integer(), // player count, seed
      (n, seed) => {
        const final = simulateRound(n, seed);          // random legal picks and votes
        const points = Object.values(final.roundScores).reduce((a, b) => a + b, 0);
        expect(points).toBe(Object.keys(final.votes).length * POINTS_PER_VOTE);
      }));
  });
});
```

For the state machine, use `fast-check`'s model-based testing (`fc.commands` / `fc.modelRun`). It generates random sequences of `join / pick / vote / disconnect / tick` and checks invariants after each step. If you use XState, `@xstate/graph` can enumerate every path for you.

### L2 — Protocol contract

```ts
// packages/protocol/src/contract.test.ts
import { ServerMsg, ClientMsg, PROTOCOL_VERSION } from './schema'; // Zod discriminated unions
import fixtures from './__fixtures__/server-messages.json';         // one of each type

it.each(fixtures)('server message %# parses', (msg) => {
  expect(ServerMsg.safeParse(msg).success).toBe(true);
});

it('schema is frozen for this protocol version', () => {
  // Fails if someone changes the wire format without bumping PROTOCOL_VERSION.
  expect({ v: PROTOCOL_VERSION, schema: zodToJsonSchema(ServerMsg) }).toMatchSnapshot();
});
```

The server's `send()` wrapper should call `ServerMsg.parse` when `NODE_ENV !== 'production'`. Every L3–L7 test then doubles as a contract check.

### L3 — Server integration with many sockets

```ts
// apps/server/test/room.int.test.ts
import { startServer } from '../src/server';
import { FakeClock } from '@tracklash/engine/testing';
import { FakeSpotify } from '@tracklash/spotify/fake';
import { TestClient } from './TestClient'; // thin ws wrapper: send(), next(type), all(type)

it('8 players complete a round; timer expiry auto-advances stragglers', async () => {
  const clock = new FakeClock();
  const srv = await startServer({ port: 0, clock, spotify: new FakeSpotify() });
  const host = await TestClient.host(srv.url);
  const { code } = await host.next('room.created');
  const phones = await Promise.all(
    Array.from({ length: 8 }, (_, i) => TestClient.join(srv.url, code, `p${i}`)));

  host.send({ type: 'game.start' });
  await Promise.all(phones.map(p => p.next('phase.pick')));
  phones.slice(0, 6).forEach((p, i) => p.send({ type: 'pick', trackId: `fake:${i}` }));
  clock.advance(60_000);                       // two players never picked
  const phase = await host.next('phase.vote');
  expect(phase.picks).toHaveLength(6);         // stragglers were skipped, not stuck
  await srv.close();
});
```

### L4 — Bot fuzz (see section 3)

```ts
it.each(range(200))('random game seed=%i has no invariant violations', async (seed) => {
  const result = await runSimulatedGame({ seed, players: 3 + (seed % 10), chaos: 0.2 });
  expect(result.violations, `replay with SEED=${seed}`).toEqual([]);
});
```

### L5 — Spotify adapter vs recorded fixtures (MSW 3)

MSW 3.0 (released Nov 2026) is ESM-only, uses per-protocol entrypoints (`msw/http`, `msw/ws`) and needs Node 22+. `setupServer` still works. `defineNetwork` is experimental and is meant to replace `setupServer` eventually. ([InfoQ](https://infoq.com/news/2026/11/mock-service-worker-v3))

```ts
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import searchFixture from './fixtures/search-mr-brightside.json'; // recorded and scrubbed

const server = setupServer(
  http.get('https://api.spotify.com/v1/search', ({ request }) => {
    const limit = Number(new URL(request.url).searchParams.get('limit') ?? 5);
    if (limit > 10) return HttpResponse.json({ error: { status: 400 } }, { status: 400 }); // Feb 2026 cap
    return HttpResponse.json(searchFixture);
  }),
);

it('retries after 429 using Retry-After', async () => {
  server.use(http.post('https://api.spotify.com/v1/me/player/queue', () =>
    new HttpResponse(null, { status: 429, headers: { 'Retry-After': '1' } }), { once: true }));
  await expect(realSpotify.queue('spotify:track:x')).resolves.toBeUndefined();
});
```

### L6 — Live contract (same suite, two implementations)

```ts
// packages/spotify/test/spotify.contract.ts
export function spotifyContract(make: () => Promise<SpotifyPort>) {
  it('search returns playable tracks with uri, name, artists, duration', async () => {
    const sp = await make();
    const r = await sp.search('daft punk', { limit: 5 });
    expect(r.tracks.length).toBeGreaterThan(0);
    expect(r.tracks[0]).toMatchObject({ uri: expect.stringMatching(/^spotify:track:/) });
  });
}
// fake.contract.test.ts  -> spotifyContract(async () => new FakeSpotify())        (every PR)
// live.contract.test.ts  -> runs only if SPOTIFY_REFRESH_TOKEN is set              (nightly/manual)
```

Running the same suite against both keeps the fake honest. When Spotify changes behavior, the live run fails first. You then update the fake and the fixtures together.

### L7 — Playwright multiplayer (host + phones)

```ts
// e2e/full-round.spec.ts
import { test, expect, devices } from '@playwright/test';

test('host + 3 phones play a full round', async ({ browser, request }) => {
  const host = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const hostPage = await host.newPage();
  await stubSpotifySdk(hostPage);                       // see section 4
  await hostPage.goto('/host');
  const code = await hostPage.getByTestId('room-code').innerText();

  const phoneDevices = [devices['iPhone 15'], devices['Pixel 7'], devices['iPhone SE']];
  const phones = await Promise.all(phoneDevices.map(async (d, i) => {
    const ctx = await browser.newContext({ ...d });     // isolated storage, as on a real device
    const p = await ctx.newPage();
    await p.goto(`/?code=${code}`);
    await p.getByRole('textbox', { name: 'Name' }).fill(`Player${i}`);
    await p.getByRole('button', { name: 'Join' }).click();
    return p;
  }));

  await expect(hostPage.getByTestId('player-chip')).toHaveCount(3);
  await phones[0].getByRole('button', { name: 'Start game' }).click(); // VIP starts

  for (const p of phones) {
    await p.getByRole('searchbox').fill('fake');
    await p.getByRole('option').first().click();
    await p.getByRole('button', { name: 'Lock in' }).click();
  }
  await request.post('/__test/clock/advance', { data: { ms: 5_000 } }); // skip reveal animation
  await expect(hostPage.getByRole('heading', { name: /vote/i })).toBeVisible();
});
```

Notes:
- Each `browser.newContext()` is an isolated "device" with its own cookies and localStorage, which is what reconnect tests need. Device descriptors set viewport, user agent, `isMobile` and `hasTouch`. Run a separate **WebKit project** for the iOS Safari engine, because emulating an iPhone inside Chromium only changes the screen size. ([Playwright emulation](https://playwright.dev/docs/emulation), [browser contexts](https://playwright.dev/docs/browser-contexts))
- **Clocks:** `page.clock.install()` / `runFor()` / `fastForward()` control *browser* time, and they apply per context: all pages in one context share one clock. ([Clock docs](https://playwright.dev/docs/clock)) Use it for client-only animations and countdown rendering. Use the server hook for game timers. To freeze countdown text for screenshots, call `clock.install({ time })` on every context before `goto`.
- To test reconnect, call `await phones[1].context().setOffline(true)`, advance the clock, then `setOffline(false)` and assert the phone resumes in the right phase with the same score.

### L8 — Visual regression

```ts
test('vote screen — TV and phone', async ({ page }) => {
  await gotoSeededState(page, 'vote-phase-6-players');   // /__test/state?fixture=…
  await expect(page).toHaveScreenshot('tv-vote.png', {
    animations: 'disabled',
    mask: [page.getByTestId('room-code')],               // random per run
    maxDiffPixelRatio: 0.01,
  });
});
```

Generate and compare baselines **only on Linux** inside the pinned `mcr.microsoft.com/playwright:v1.xx-noble` image, because font rendering differs between macOS and Linux. A `workflow_dispatch` job runs `--update-snapshots` and opens a PR with the new PNGs, so baselines change only through review. Since 1.62, baselines can be stored as WebP, which keeps the repo smaller. ([testdino 2026 summary](https://testdino.com/blog/playwright-2026-new-features/), [snapshots docs](https://playwright.dev/docs/test-snapshots))

### L9 — Load (k6, plain WebSocket)

```js
// load/rooms.k6.js — `k6/websockets` is the current module; k6/experimental/websockets is deprecated
import { WebSocket } from 'k6/websockets';
import { Trend } from 'k6/metrics';
const fanout = new Trend('broadcast_latency_ms');

export const options = { scenarios: { rooms: { executor: 'constant-vus', vus: 800, duration: '10m' } },
  thresholds: { broadcast_latency_ms: ['p(95)<150'] } };

export default function () {
  const room = `LOAD${Math.floor(__VU / 8)}`;             // 8 players per room -> 100 rooms
  const ws = new WebSocket(`${__ENV.WS_URL}?room=${room}&bot=1`);
  ws.onopen = () => ws.send(JSON.stringify({ type: 'join', name: `vu${__VU}`, protocolVersion: 3 }));
  ws.onmessage = (e) => { const m = JSON.parse(e.data);
    if (m.sentAt) fanout.add(Date.now() - m.sentAt);
    if (m.type === 'phase.pick') ws.send(JSON.stringify({ type: 'pick', trackId: 'fake:1' })); };
}
```

The `k6/websockets` module follows the browser WebSocket API and runs on a global event loop, so one VU can hold several connections. ([k6 docs](https://grafana.com/docs/k6/latest/using-k6/protocols/websockets/)) If you use Socket.IO, use Artillery's built-in `socketio` engine instead. It supports `emit` with `acknowledge`. Check that your Socket.IO major version is supported, or use the `artillery-engine-socketio-v3` plugin. ([Artillery Socket.IO engine](https://www.artillery.io/docs/reference/engines/socketio), [WS engine](https://www.artillery.io/docs/reference/engines/websocket), [Socket.IO load-testing guide](https://socket.io/docs/v4/load-testing/))

Load-test with `FakeSpotify` enabled. Never point load at the real Spotify API, because Personal-tier quotas are counted per developer account. ([Spotify July 2026 changelog](https://developer.spotify.com/documentation/web-api/references/changes/july-2026))

---

## 3. Bot design

One package, `@tracklash/bots`, used by the L4 tests, the soak runs, the load scenarios and the owner's CLI.

```ts
interface Strategy {
  onMessage(msg: ServerMsg, me: BotState, rng: Rng): Action[];   // Action = send | wait | disconnect | reconnect | raw
}
class Bot {
  constructor(opts: { url: string; code: string; name: string; strategy: Strategy; seed: number; transport?: 'ws'|'socketio' });
  run(): Promise<BotReport>;   // resolves at game.over or abort
}
```

**Strategies**

| Strategy | Behavior |
|---|---|
| `Random` | Picks random legal moves at random think-times drawn from a distribution like a real player's (fast, normal, last-second) |
| `Greedy` | Always votes for the current leader, and always picks the same track. Exposes scoring exploits and tie handling |
| `Idle` | Never acts. Tests timer auto-advance and AFK handling |
| `Chaos(p)` | With probability `p` per message it does one of the following: **disconnect and reconnect** (same session token, or a new tab with no token); **late join** after the game starts (should become an audience member or join next round, per spec); **double submit** (the same pick twice, or two different picks quickly); **out-of-phase messages** (vote during pick); **spam** (100 msgs/s, which should trip the rate limit without hurting other players); **malformed messages** (invalid JSON, wrong types, a 1 MB payload, unknown `type`); **impersonation** (another player's id or the host-only `game.start` sent from a phone); **room-code brute force** (should be rate-limited) |
| `VIPLeaver` | The room's VIP or host leaves mid-game. Tests ownership transfer |

**Invariant checker.** It subscribes as a silent observer (the host channel) and checks after every message:
- Phase transitions follow the allowed graph (lobby, then pick, reveal, vote, results, and so on).
- All connected clients reach the same phase within N ms of each other.
- Scores only go up, and round points equal valid votes times the points value.
- No vote for yourself, and no more than one active pick per player per round.
- A disconnected player keeps their score on resume.
- The server answers every malformed message with a typed error or ignores it, and never crashes. Unhandled rejections fail the run.
- The room is garbage-collected within T after everyone leaves (the soak test checks heap growth).

**Determinism and replay.** Each bot uses `seed + botIndex`. The in-process runner uses `FakeClock`, so 1,000 games run in seconds. Failures print `SEED=… PLAYERS=… CHAOS=…`. Failing seeds go into a `regressions.json` file that runs on every PR.

**Run modes**

1. **In-process** (L4): Vitest, server plus bots in one process, fake clock. This is fastest, and it is fully deterministic.
2. **Against a running server** (soak): `pnpm bots soak --url … --rooms 50 --duration 2h --chaos 0.1`, with a real clock. Reports crashes, stuck rooms, and heap and FD growth. Runs nightly in Actions.
3. **Owner CLI** (UAT helper): `pnpm bots fill ABCD --n 5 --strategy random`. The owner opens the TV and one phone, and 5 bots fill the rest of the room. This lets one person test an 8-player game.
4. **Load** (L9): k6 or Artillery reuse the protocol fixtures. Bots there are deliberately dumb, because load tests measure the server, not game logic.

---

## 4. Mocking Spotify

**Architecture**

```
GameEngine effects --> SpotifyService --> SpotifyPort
                                         |- RealSpotify  (fetch to api.spotify.com; token refresh; 429 backoff)
                                         '- FakeSpotify  (in-memory)
Host browser       --> PlayerPort    --> WebPlaybackSdkPlayer | ConnectDevicePlayer | FakePlayer
```

**FakeSpotify** (used in L3, L4, L7, L9 and local dev with `SPOTIFY=fake`):
- It holds a fixed catalog of about 200 fake tracks with realistic metadata (`fake:0…`), including long titles, emoji and non-Latin scripts to exercise layout.
- Simulated playback state: `play`/`queue`/`pause` update an internal timeline driven by the injected `Clock`. `getPlaybackState()` returns position and track, so the game can assert "the reveal plays track X from 0:30".
- Fault injection: `fake.failNext('queue', { status: 404, reason: 'NO_ACTIVE_DEVICE' })`, 401 token expiry, 403 premium-required, 429 with `Retry-After`, and latency.
- It enforces current real constraints so tests catch wrong assumptions. For example, search `limit` is at most 10 (lowered from 50 in the February 2026 changes). ([Feb 2026 migration guide](https://developer.spotify.com/documentation/web-api/tutorials/february-2026-migration-guide))
- It is kept honest by the shared contract suite (L6).

**Recorded fixtures:** a script, `pnpm spotify:record`, calls the real API once with the owner's token and saves JSON under `fixtures/`. It strips tokens and user IDs, and the fixtures are committed. MSW serves them to `RealSpotify` in L5 tests.

**Live contract tests (L6):**
- **Nightly, read-only:** search, get track, get playback state. Credentials are a refresh token stored as a GitHub **environment** secret (`spotify-live`), which is never exposed to fork PRs.
- **Manual playback suite:** `workflow_dispatch` plus a local `pnpm test:spotify-live`. The owner opens Spotify on a device first. These tests queue, play and pause on the owner's Premium account. Never run them on a schedule, because they would start music at 3 a.m. and fail when no device is active.
- **Account constraints:** Development Mode became the **Personal tier** in Dec 2026. It needs a Premium owner, and the app works only while that Premium subscription is active. The February rules capped Dev Mode apps at five authorized users. Test accounts count toward that cap, and the Dec changelog doesn't mention any change to it. ([Spotify blog Feb 2026](https://developer.spotify.com/blog/2026-02-06-update-on-developer-access-and-platform-security), [TechCrunch](https://techcrunch.com/2026/02/06/spotify-changes-developer-mode-api-to-require-premium-accounts-limits-test-users/), [Dec 2026 changelog](https://developer.spotify.com/documentation/web-api/references/changes/december-2026)) Re-check these limits whenever the live contract suite fails.

**Testing playback without real audio:**
- In Playwright, `page.route('https://sdk.scdn.co/spotify-player.js', r => r.fulfill({ body: FAKE_SDK }))` plus `page.addInitScript` define a fake `window.Spotify.Player`. The fake fires `ready` with a fake `device_id` and emits `player_state_changed` when the test (or FakeSpotify, through the server) says so. Tests then assert that the host UI shows "Now playing: …", the progress bar and the reveal sequence.
- Assert on **intent**: the server's `PlaybackState` (track, offset, which round) and the effects log. Do not assert on audio output.
- The real SDK needs Widevine/EME. Playwright's bundled Chromium usually lacks a working CDM ("No supported keysystem" errors are common), and Spotify doesn't support Electron or other Chromium forks for the SDK. Real-audio checks therefore happen in UAT on branded Chrome or on the TV, not in CI. ([Web Playback SDK docs](https://developer.spotify.com/documentation/web-playback-sdk), [EME error thread](https://community.spotify.com/t5/Spotify-for-Developers/EMEError-Failed-to-execute-generateRequest-on-MediaKeySession/td-p/5464530)) If you ever automate it, use `channel: 'chrome'` in headed mode on a local machine.

---

## 5. AI-testing plan

### What exists and how mature it is (Dec 2026)

| Capability | Status | Verdict |
|---|---|---|
| **Playwright MCP** (`@playwright/mcp`, also bundled as `npx playwright mcp` since ~1.62) | Official Microsoft project. Gives the LLM accessibility-tree snapshots with element refs, and no vision model is required. ([intro](https://playwright.dev/mcp/introduction), [snapshots](https://playwright.dev/mcp/snapshots)) | **Mature enough to use.** It is expensive in tokens: one third-party benchmark puts it around 4× the Playwright CLI path ([morphllm](https://morphllm.com/playwright-mcp)). |
| **Playwright Test Agents**: planner, generator, healer (`npx playwright init-agents --loop=claude`) | Shipped in 1.56 (late 2025). Writes `.claude/agents/playwright-test-*.md` plus a `playwright-test` MCP server. The planner writes markdown test plans to `specs/`, the generator turns plans into `.spec.ts`, and the healer runs failing tests and proposes patches. Regenerate the definitions on every Playwright upgrade. ([docs](https://playwright.dev/docs/test-agents)) | **Useful as a drafting tool, not an oracle.** The generator works well when your selectors are accessible. The healer is good at locator drift and poor at deciding whether a behavior change is a bug. |
| Trace CLI (1.59), `--shuffle` (1.64), failures-only reporter (1.65), `page.webmcp` (1.64) | Released ([summary](https://testdino.com/blog/playwright-2026-new-features/)) | The trace CLI lets Claude read failure traces in CI. `--shuffle` finds order dependence in nightly runs. |
| **Claude Code in CI** (`anthropics/claude-code-action@v1`) | GA. Reads `.mcp.json` / `.claude/` from the repo and accepts `claude_args` such as `--max-turns`. ([docs](https://code.claude.com/docs/en/github-actions)) | **Usable** for scheduled exploratory runs and on-demand healing PRs. It does not enforce trust boundaries, so run it only on trusted events. |
| "Self-healing / regenerative" commercial suites, vision-only agents, "100% autonomous coverage" | Mostly marketing | **Hype.** Auto-healing that rewrites assertions hides real regressions. Ban it by policy. |

### How Tracklash uses it

1. **Specs are the source of truth, and tests are regenerable.** For each feature there is a human-readable plan in `e2e/specs/<feature>.md`, written by the planner and edited by the owner. The `.spec.ts` files are generated from those plans and then committed. When the UI changes substantially, the generator regenerates the affected specs, so the suite "regenerates" from plans instead of being hand-patched. Review the diff like any PR.
2. **Healer policy.** The healer may change locators, waits and navigation steps. It may **not** change `expect(...)` values or delete assertions. Enforce this with a small CI check: if a PR labeled `ai-healed` touches lines containing `expect(`, it requires the `human-approved-assertion-change` label. Healer output always arrives as a PR and is never pushed to `main`.
3. **Nightly exploratory agent** (`ai-explore.yml`, Claude Code + Playwright MCP):
   - Boot the app with `SPOTIFY=fake TEST_HOOKS=1`, and start `pnpm bots fill <code> --n 4` so the room is populated. Playwright MCP drives one browser, so it can't easily act as 5 players. The agent plays the host or one phone, and bots play everyone else.
   - Give it a **charter** for each run, rotated from `e2e/charters/*.md`. Examples: "Try to break joining: wrong codes, duplicate names, emoji names, joining mid-round", "Play a whole game only with keyboard and a screen reader-style accessibility tree", "Rotate the phone and resize during each phase".
   - Output: for each finding, a GitHub issue labeled `ai-found` with the steps, the expected vs actual result, and the trace zip as an artifact link. If it's reproducible, a draft Playwright spec goes in the issue body. The owner triages: real bug, spec gap, or noise.
   - Budget: `--max-turns 60`, one charter per night, and a `workflow_dispatch` trigger for ad-hoc runs.
4. **On-demand generation.** After each GSD phase, run the planner on the new screens, then promote the useful scenarios into the spec. This pairs well with `/gsd-add-tests`, which generates tests from UAT results.
5. **Agent-friendly app.** Use semantic HTML, labeled controls, `data-testid` on game elements, and a `/__test/state?fixture=` endpoint that jumps to any phase. This one investment helps humans, Playwright and AI agents alike.
6. **Rules for public-repo safety.** Never run the Claude action on `pull_request_target` or on fork PRs. Give it a scoped `ANTHROPIC_API_KEY` secret. Its tool allowlist is limited to the Playwright MCP and `gh issue create`.

---

## 6. Manual UAT protocol (GSD-style)

### Per phase: `/gsd-verify-work`

At the end of each phase, GSD's verify-work skill walks the owner through the phase's deliverables conversationally and writes `.planning/phases/NN-*/NN-UAT.md`. Seed it from this template:

```markdown
# UAT — Phase NN: <name>          Date: YYYY-MM-DD   Build: <git sha>   Tester: owner
Setup: `pnpm dev` (SPOTIFY=fake|live) · TV: <browser/device> · Phones: <list> · Bots: `pnpm bots fill CODE --n N`

| # | Scenario (from phase success criteria) | Steps | Expected | Result | Issue |
|---|---|---|---|---|---|
| 1 | Join with room code | Open /, enter code, name | Appears on TV within 1s; phone shows lobby | PASS / FAIL / BLOCKED | #   |
| 2 | Wrong code | Enter ZZZZ | Inline error, no crash | | |
| 3 | Lock phone mid-pick, unlock after 20s | | Same phase, pick preserved | | |
| … | | | | | |

Feel check (1–5): Pace ☐  Clarity ☐  Fun ☐  — notes:
Verdict: ☐ Ship phase  ☐ Fix first (blocking issues: #…)
```

Rules: every phase success criterion gets at least one UAT row. A FAIL row must link an issue before the phase can close. BLOCKED means "could not test", and the reason must be written down.

### Standing feature checklists (reuse across phases)

- **Lobby/join:** code entry (case, whitespace, paste); duplicate names; long and emoji names; max players; QR code join; joining from a second tab.
- **Rounds:** prompt readable from 3 m away on the TV; timers visible on both screens; submit feedback on the phone; what happens at 0 seconds; reveal pacing; vote UI on a small screen.
- **Spotify (live):** host auth flow; device selection; search relevance; the preview or segment plays the right part; skip and pause; what happens when the host's Spotify app is closed (no active device); recovery from token expiry.
- **Resilience:** phone locked, phone app switch, Wi-Fi↔cellular switch, TV page refresh, server restart mid-game.
- **Accessibility:** contrast on the TV, font sizes on phones, VoiceOver focus order on the join screen.

### "Phone party" (once per milestone, about 45 minutes)

- **Devices:** at least 2 iPhones (one older iOS), at least 2 Android (one low-end), the TV browser you'll really use, and one player on cellular. Mix phone owners: friends will do things the owner won't.
- **Script:** 1 warm-up game at default settings, 1 game with chaos tasks handed out on cards ("lock your phone during voting", "leave and rejoin in round 2", "join late"), and 1 "just play" game for the feel score.
- **Capture:** a screen recording on the TV, plus the server log with `roomId`. Afterward, everyone fills a 5-question form (fun, clarity, lag, bugs seen, would play again).
- **Record:** create one **"Phone party YYYY-MM-DD" tracking issue** (label `uat:party`). Each bug becomes a **sub-issue** using the form below.

### GitHub recording

`.github/ISSUE_TEMPLATE/uat-failure.yml` (issue form) has these fields: phase, scenario #, build SHA, device and browser (dropdown), steps, expected, actual, severity (blocker/major/minor/polish), room seed or log excerpt, and attachments. Labels are `uat`, `phase:NN` and the severity. A failure that is reproducible in automation gets a regression test (L3 or L7) in the fixing PR, and that PR is linked from the UAT row. Milestone close requires zero open `uat` + `blocker` issues.

---

## 7. CI pipeline (GitHub Actions)

Public repos get standard GitHub-hosted runners free. Secrets are not passed to workflows triggered from fork PRs, which is the behavior we want.

```
.github/workflows/
  ci.yml             on: pull_request, push(main)
  e2e.yml            on: pull_request, push(main)     (could be a job inside ci.yml)
  nightly.yml        on: schedule '0 8 * * *' (~1-3 a.m. Pacific depending on DST), workflow_dispatch
  spotify-live.yml   on: workflow_dispatch             (playback suite; environment: spotify-live)
  ai-explore.yml     on: schedule (nightly or weekly), workflow_dispatch
  update-snapshots.yml on: workflow_dispatch           (opens PR with new baselines)
```

**ci.yml** (target under 4 min): `concurrency: { group: ci-${{ github.ref }}, cancel-in-progress: true }`. One job runs install (pnpm cache), `tsc`, lint, `vitest run --project unit,contract,integration`, `vitest run bots.fuzz --seeds 200`, plus the regression seeds. Coverage is uploaded as an artifact.

**e2e.yml** (sharded):

```yaml
jobs:
  e2e:
    runs-on: ubuntu-latest
    container: mcr.microsoft.com/playwright:v1.66.0-noble   # pin = @playwright/test version
    strategy: { fail-fast: false, matrix: { shard: [1, 2, 3] } }
    env: { SPOTIFY: fake, TEST_HOOKS: '1' }
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
      - run: pnpm install --frozen-lockfile
      - run: pnpm build
      - run: pnpm exec playwright test --project=chromium --shard=${{ matrix.shard }}/3 --reporter=blob
      - uses: actions/upload-artifact@v4
        if: ${{ !cancelled() }}
        with: { name: blob-${{ matrix.shard }}, path: blob-report, retention-days: 7 }
  report:
    needs: e2e
    if: ${{ !cancelled() }}
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/download-artifact@v4
        with: { pattern: blob-*, path: all-blob, merge-multiple: true }
      - run: npx playwright merge-reports --reporter=html ./all-blob
      - uses: actions/upload-artifact@v4
        with: { name: playwright-report, path: playwright-report, retention-days: 14 }
```

`playwright.config.ts` settings for CI:
- `retries: 2`.
- `trace: 'on-first-retry'`, `video: 'retain-on-failure'` and `screenshot: 'only-on-failure'`. These go inside the blob, so the merged HTML report includes the traces.
- `forbidOnly: true`.
- `webServer` starts the server with `SPOTIFY=fake`.
- Projects: `chromium` for host plus emulated phones, `webkit-phones` and `firefox`. The `default: false` option for projects (1.64) keeps the last two out of PR runs.

Keep the action versions current; v4 is shown here, and Dependabot handles bumps. Note that 1.65 made a shard with zero matching tests fail ("No tests found"). Add `--pass-with-no-tests` if you filter with `--grep` on small suites. ([sharding docs](https://playwright.dev/docs/test-sharding), [CI docs](https://playwright.dev/docs/ci-intro), [1.65 notes](https://testdino.com/blog/playwright-1-65-release))

**nightly.yml** runs these jobs in parallel:
1. Playwright on all projects with `--shuffle` and `--repeat-each=2` to catch flakes.
2. Bot fuzz with 10k seeds, and a 2-hour soak against a built server, uploading heap snapshots and the log on failure.
3. k6 load (`grafana/setup-k6-action` plus `grafana/run-k6-action`) against a server in the runner. The numbers are relative trends, not production capacity. Run real capacity tests against a staging deploy before launch.
4. Spotify live contract, read-only (`environment: spotify-live`).
5. On failure, `gh issue create --label nightly-failure` with the run link. A dedupe step skips filing if an open issue already has the same title.

**ai-explore.yml:** boots the app plus bots, then runs `anthropics/claude-code-action@v1` with `prompt: "Follow e2e/charters/$CHARTER.md …"`, `claude_args: --max-turns 60` and `.mcp.json` registering Playwright MCP. Traces are uploaded, and the run files `ai-found` issues.

**Branch protection on `main`:** require `ci` + `e2e/report` to pass. Nightly, AI and live jobs never block merges.

---

## 8. Phased rollout (what to set up first)

| When (GSD phase) | Set up | Why now |
|---|---|---|
| **Phase 0 — skeleton** | pnpm workspace, `tsc`, ESLint, Vitest, `ci.yml`, the Zod protocol package, the `Clock`/`Rng`/`SpotifyPort` interfaces, `FakeSpotify` v0, the UAT issue form and the `/gsd-verify-work` habit | These are cheap now and painful to retrofit. They make every later layer possible |
| **Phase 1 — rooms and join** | L3 integration harness (`TestClient`, in-process server), the first Playwright test (host + 2 phones join), `TEST_HOOKS` + the clock-advance endpoint, `e2e.yml` with 1 shard | Join and sync is the core multiplayer risk |
| **Phase 2 — game loop (prompt, pick, vote)** | L1 property tests and model-based state-machine tests, `@tracklash/bots` (Random + Idle), the invariant checker, 200-seed fuzz in PRs, `pnpm bots fill` for solo UAT | The game rules are where logic bugs live, and bots let the owner test alone |
| **Phase 3 — Spotify** | `RealSpotify` + MSW fixtures + `spotify:record`, the shared contract suite, nightly read-only live run, manual playback workflow, the fake Web Playback SDK stub | Isolates the one external dependency that changed three times this year |
| **Phase 4 — polish and resilience** | Chaos bot, reconnect E2E tests, visual baselines + `update-snapshots.yml`, WebKit/Firefox nightly, shard to 3, **first phone party** | The UI is stable enough that screenshots are worth keeping |
| **Phase 5 — pre-launch** | Soak + k6 load nightly, a staging-deploy load test, `init-agents` + the healer policy check, `ai-explore.yml` with 3–5 charters | Hardening. AI exploration pays off once there's enough surface to explore |
| **Ongoing** | Every bug fix adds a regression test at the lowest layer that reproduces it; every failing bot seed joins `regressions.json`; a phone party each milestone | Keeps the pyramid in the right shape |

---

## Sources

- Playwright: [Test agents](https://playwright.dev/docs/test-agents) · [Clock](https://playwright.dev/docs/clock) / [Clock API](https://playwright.dev/docs/api/class-clock) · [Emulation](https://playwright.dev/docs/emulation) · [Browser contexts](https://playwright.dev/docs/browser-contexts) · [Snapshots](https://playwright.dev/docs/test-snapshots) · [Sharding](https://playwright.dev/docs/test-sharding) · [CI](https://playwright.dev/docs/ci-intro) · [Release notes](https://playwright.dev/docs/release-notes) · [Playwright MCP intro](https://playwright.dev/mcp/introduction) · [MCP snapshots](https://playwright.dev/mcp/snapshots) · [2026 feature summary (testdino)](https://testdino.com/blog/playwright-2026-new-features/) · [1.65 release (testdino)](https://testdino.com/blog/playwright-1-65-release) · [Playwright MCP cost review (morphllm)](https://morphllm.com/playwright-mcp)
- Vitest: [Vitest 4 announcement](https://voidzero.dev/posts/announcing-vitest-4) · [Vitest 5 (Sep 2026) blog index](https://main.vitest.dev/blog) · [Vitest 5 changes (OpenReplay)](https://blog.openreplay.com/vitest-5-changes/)
- MSW: [MSW 3.0 (InfoQ, Nov 2026)](https://infoq.com/news/2026/11/mock-service-worker-v3) · [WebSocket mocking](https://mswjs.io/docs/network-behavior/websocket)
- Load: [k6 WebSockets](https://grafana.com/docs/k6/latest/using-k6/protocols/websockets/) · [Artillery Socket.IO engine](https://www.artillery.io/docs/reference/engines/socketio) · [Artillery WS engine](https://www.artillery.io/docs/reference/engines/websocket) · [Socket.IO load testing](https://socket.io/docs/v4/load-testing/)
- Spotify: [Feb 2026 developer access update](https://developer.spotify.com/blog/2026-02-06-update-on-developer-access-and-platform-security) · [Feb 2026 migration guide](https://developer.spotify.com/documentation/web-api/tutorials/february-2026-migration-guide) · [July 2026 changelog](https://developer.spotify.com/documentation/web-api/references/changes/july-2026) · [Dec 2026 changelog](https://developer.spotify.com/documentation/web-api/references/changes/december-2026) · [TechCrunch on Dev Mode changes](https://techcrunch.com/2026/02/06/spotify-changes-developer-mode-api-to-require-premium-accounts-limits-test-users/) · [Web Playback SDK](https://developer.spotify.com/documentation/web-playback-sdk) · [EME error thread](https://community.spotify.com/t5/Spotify-for-Developers/EMEError-Failed-to-execute-generateRequest-on-MediaKeySession/td-p/5464530)
- Claude Code: [GitHub Actions docs](https://code.claude.com/docs/en/github-actions)

**Verify before pinning:** Playwright 1.66.0 (released Dec 10 per secondary sources), Vitest 5.x (Sep 2026), MSW 3.x, and the Spotify Personal-tier user cap. All come from searches, and some only from secondary sources.
