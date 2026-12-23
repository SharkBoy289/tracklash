# 001: Fork matah, build fresh, or switch to Elixir

**Status: Accepted 2026-12-23: option (b), build fresh and copy matah parts.** Claude made this call after the owner said they want to be hands-on only for testing and critiquing. The owner has not read this document and can reverse it.

Also settled: Fastify; Node 22 for now (24 is not installed on the dev machine); `THIRD_PARTY_NOTICES.md` carries the matah notice. Resume tokens are **not** rotated as matah does, because a lost reply would lock a phone out of its seat. TypeScript stays on 6.0 until typescript-eslint supports 7.
**Date:** 2026-12-19 · **Issue:** #13 (part of #1, Phase 1) · **Decides:** the code base Phase 2 (#1 criterion 3) starts from

**Honesty labels:**
- **[ran]**: executed on this machine, with the result shown.
- **[read]**: verified by reading the code.
- **[est]**: an estimate or judgement, not measured.

The owner has not reviewed any of this yet.

---

## 1. Context

- Tracklash requirements that shape this choice:
  - **FND-01**: pnpm monorepo `apps/server`, `apps/web`, `packages/core`, `packages/protocol`; Fastify + Socket.IO, React + Vite, zod, Vitest.
  - **FND-03**: the game core is a **pure reducer** with an injected clock, a seeded RNG and a `MusicProvider` port.
  - **TEST-01 / TEST-04**: property tests and seeded bots on that reducer.
  - **ROOM-05**: token-based rejoin with a 120 s seat hold.
- The owner wants to copy existing work rather than retype it ("it's easier to start from something that works"). Copying is fine **only where the license allows it**:
  - `IACBI/matah` is **MIT**, so we can copy any of it as long as we keep its copyright and license notice.
  - `Deablr/whose-jam` has **no license**, so we can read it for ideas only. See `research/08-whose-jam-study.md`.

## 2. What the matah spike found

Clone: `/Users/sharkboy/Development/Repos/_reference/matah`, a shallow clone at `049da25` ("chore(release): 0.3.0 (#78)", 2026-10-22).

- **Correction to research 02:** that report said "1 squashed commit". The repo is actually at **v0.3.0, with PR #78 and a detailed CHANGELOG**, so it has a real release history. The author count is still unknown, because the clone is shallow. [read: `CHANGELOG.md`, `git log`]

### 2.1 Tests: do they pass?

All of the following were **[ran]** in a copy at `/private/tmp/claude-501/s/405648191778/scratchpad/matah-test`. The copy was installed with `npm ci --ignore-scripts`.

**Is the install safe?** Yes, as far as the files show.
- The root, `server`, `client` and `shared` `package.json` files have no `preinstall`, `install`, `postinstall` or `prepare` scripts.
- In the lockfile, only `esbuild` and `fsevents` declare install scripts, and both were skipped.
- All 541 resolved packages come from `registry.npmjs.org`.
- `.npmrc` only sets `include=dev`.

**Node version mismatch:** matah declares Node `^24.15 || >=26`, but this machine runs Node 22.23.5. npm warned about it, and everything still passed.

| Suite | Result |
|---|---|
| `test:unit` (node:test) | 135 tests: **133 pass, 0 fail**, 2 skipped (they need a real Redis) |
| `test:integration` (real Socket.IO server) | 54 tests: **48 pass, 0 fail**, 6 skipped (4 need `npm run build`, 2 need Redis) |
| `test:client` (Vitest + jsdom) | 20 files, **166/166 pass** |
| `test:coverage:server` (93 % line gate) | 181 pass; **97.68 % lines, 85 % branches** across engines, room, index, persistence, limiter, util |
| `typecheck` (server + client) | clean |
| `lint` (eslint) | clean |

**Not run:** the browser, load and smoke scripts (`tests/*.mjs`, which need a built app and Playwright browsers), and the Redis-backed tests.

### 2.2 Code quality

**State machine.** [read: `server/src/engine.ts`, `room.ts`, `engines/quiplash.ts`]
- **How it works:** the `Room` class owns `phase`, `phaseId`, `phaseEndsAt`, a single phase timer, and pause/resume. It saves the remaining time on pause and re-arms it on resume.
  - Engines (`quiplash` 673 lines, `trivia`, `bluff`) are **mutable classes** that drive the room through a narrow `EngineContext`: `setPhase(phase, seconds, onTimeout)`, `award`, `sendAssignment`, `now()`.
  - The clock is injectable at the `Room` level (`wallNow` and `monotonicNow` options), and tests use a fake context or fake timers.
- **Where it falls short of FND-03:** it is **not a pure reducer**.
  - Engines call `setTimeout` themselves in places (for example the minimum vote-display timer in `quiplash.ts`).
  - They use `node:crypto` randomness, so runs can't be reproduced with a seed.
  - Transitions are callbacks, not a transition table.
- **Verdict:** well built and well tested, but a different shape from the core we specified.

**Protocol.** [read: `shared/src/index.ts`, `server/src/index.ts`]
- **Strengths:**
  - Typed client-to-server and server-to-client event maps.
  - Every control command carries `phaseId`, and stale commands are refused.
  - Ack callbacks return `ApiResult` with typed error codes.
  - The server sends one coalesced full `room:state` per tick and flushes before it acks.
  - Private per-player `PlayerAssignment` messages.
  - Payloads are validated by hand-written `typeof` checks; there's no zod.
- **Weakness:** `server/src/index.ts` is one 1,207-line file on Express 5 + helmet + express-rate-limit. Tracklash planned Fastify.

**Reconnect.** [read: `room.ts` 254–330, `client/src/App.tsx` 59–94]
- **Server:**
  - Each player gets a 32-byte resume token, and only its SHA-256 hash is stored. Rejoin checks it with a constant-time compare and then **rotates** it.
  - If an older socket is still connected, it is told its session was replaced.
  - Seats are held for 120 s.
  - If the host drops, after 10 s a connected player becomes a stand-in controller.
  - Socket.IO's own connection-state recovery is turned on.
- **Client:**
  - Answer drafts are saved, `useWakeLock` keeps the screen on, and `useCountdown` corrects for the server clock offset.
- **Gaps:**
  - The session is kept in `sessionStorage`. We need `localStorage` so a phone that killed the tab can still rejoin.
  - Room codes are 5 letters (`ROOM_CODE_LENGTH = 5`) and there's no word filter.
  - There's no way to start the game from a phone. The capability system makes adding it straightforward.
- **Verdict:** this is the best part, and it already matches ROOM-05.

**Tests.**
- **Strengths:** about 355 automated tests at three layers, a coverage gate in CI, and integration tests that run a real Socket.IO server (security, rate limits, persistence, restart). This is better than most hobby projects. [ran + read]

**Extras we don't need:**
- Two other game engines.
- 14-language i18n (`client/src/i18n/translations.ts`, 2.5k lines).
- Reactions, avatars, custom prompt packs for the other games, and Redis persistence.
- Rough count [read, `wc -l`]: server is about 4.5k lines of TS plus 508 lines of shared types, and client is about 7k lines, of which 2.5k are translations.

**Nothing Tracklash-specific exists.** There's no music, Spotify, OAuth, playback, clip timing or song picking. None of the HOST, PICK or PLAY requirements is covered. Those are about half the v1 work [est], and they cost the same whichever option we pick.

## 3. Options

### (a) Fork matah and adapt it

Copy the whole repo in, keep the MIT notice, delete what we don't need, and write a Tracklash engine against `EngineContext`.

**Steps** [est]:
- Import and strip trivia, bluff, i18n and their tests; switch to pnpm: about 1 day.
- 4-letter codes with a word filter, `localStorage` sessions, VIP start from a phone: about 1 day.
- Tracklash engine plus the `MusicProvider` port and FakeSpotify: 3–5 days.
- **About 5–7 build days** to a skeleton game on fake music (the Phase 3 equivalent).

**Pros:**
- Rooms, reconnect, failover, pause, kick, rate limits, restart snapshots and the client shell work from day one, with tests that already pass.

**Cons:**
- **Conflicts with FND-01 and FND-03.** We'd keep Express, matah's folder layout and class-based engines, or spend another **3–5 days** restructuring, which uses up most of the head start.
- We inherit two 1.2k-line files with leftover game-specific code woven through them (languages, custom packs, Bluff lies).
- Property tests and seeded bots (TEST-01, TEST-04) are harder against a mutable class that reads crypto randomness.

### (b) Build fresh in TypeScript, copying matah's best parts (MIT) and using Whose Jam for ideas

Scaffold FND-01 as specified. Write `packages/core` as a pure reducer. Then **copy specific matah files or functions** (with its license notice in a `THIRD_PARTY_NOTICES` file and a header comment on each copied file) and adapt them.

**What to copy:**
- From `room.ts`: resume-token issue, hash and rotate; seat lease; controller failover; the `setPhase`/timer/pause logic; coalesced emit with flush-before-ack; snapshots.
- `rateLimiter.ts`
- `util.ts`: the NFC, bidi and length sanitizers.
- From `shared/src/index.ts`: the `ApiResult` and `phaseId` protocol pattern.
- From the client: `useCountdown.ts`, `useWakeLock.ts`, the reconnect flow in `App.tsx`, `socket.ts`, `ConfirmDialog`.
- Their tests, as templates: `room-controller-recovery`, `socket-security`, `reconnectRejoin`, `useCountdown`, `useWakeLock`.

**Steps** [est]:
- Scaffold and CI: about 1 day.
- Core reducer with property tests: 3–4 days.
- Server room and socket layer, ported from matah to Fastify + zod: 3–5 days.
- Web shell (TV and phone) reusing matah's hooks: 3–4 days.
- **About 10–14 build days** to the same point.

**Pros:**
- Matches the requirements and test strategy exactly, with no dead code.
- Every line is one we chose, so it's easier for the owner and future Claude sessions to understand.
- Still copies the hardest, already-tested logic instead of retyping it.

**Cons:**
- About 1 week slower to the first playable skeleton than (a).
- The copied parts lose their surrounding tests until we port those too.

### (c) Switch the stack to Elixir/Phoenix and build on Whose Jam

Only possible if the Whose Jam author adds a license (draft request: `docs/whose-jam-license-request.md`, not sent). Without a license this option is just "build fresh in Elixir", which gains nothing over (b).

**If it were licensed** [est]:
- It already has a host screen, Spotify OAuth with a Premium check, the Web Playback SDK, audience, a provider interface with a mock, and a strong E2E suite.
- We would still need to:
  - Change the vote model from "guess who" to "best fit", and rewrite scoring.
  - Add server-owned clip playback (PLAY-01/02/03).
  - Add host-screen authentication (study G1).
  - Store the refresh token encrypted and persistently (HOST-01).
  - Add link paste, the share target and Connect for regulars (PICK-02/03/04), plus JINX, pause and the seat lease.
- That's **about 3–4 weeks**, plus learning Elixir and OTP.
- It would also mean rewriting FND-01/02/03, TEST-01–04 and research 03/04, and Fly.io would need an Elixir release.

**Pros:**
- The closest existing product.
- The BEAM's process-per-game model suits this kind of game.

**Cons:**
- Blocked by the license.
- A new language for the owner.
- Throws away the TypeScript plan and research.
- Its weakest areas (host-token handling and server-owned playback) are exactly the ones Tracklash cares about most.

### Summary

| | (a) Fork matah | (b) Fresh + copy matah parts | (c) Elixir on Whose Jam |
|---|---|---|---|
| Days to skeleton game on fake music [est] | **5–7** (or 8–12 if restructured to FND-01/03) | **10–14** | 15–20+, only if licensed |
| Fits FND-01 / FND-03 | No (needs requirement changes) | **Yes** | No (stack change) |
| Reuses tested reconnect logic | Yes, as-is | Yes, copied and adapted | Its own; weaker (no rotation or lease) |
| Spotify/picking/playback work | Same in all three | Same | Partly done, but needs redesign |
| Legal | MIT, keep notice | MIT, keep notice | Blocked until licensed |
| Long-term code we understand | Medium | **High** | Low (new language) |

## 4. Recommendation

**Option (b): build fresh in TypeScript per FND-01 and FND-03, and copy matah's room, reconnect, rate-limit and client-hook code under its MIT license, with tests ported alongside.**

**Why:**
- Most of the v1 risk is Spotify, picking and playback, and none of the three options gives us those.
- What matah *does* give us (rooms, reconnect, timers) we can copy piece by piece without inheriting two other games, i18n and a core shape that fights our test plan.
- (b) costs about a week more than a raw fork and gives a code base that matches the plan.

**Fallback:** if the owner would rather see something playable as early as possible and accept Express plus class-based engines, choose **(a)**. Then amend FND-01 (Express, matah layout) and FND-03 (an engine class with an injected clock and seeded RNG instead of a pure reducer) before Phase 2 is planned.

**Not recommended:** (c), unless the Whose Jam author licenses it **and** the owner wants to switch to Elixir.

## 5. What the owner must decide

1. **Approve (b), or choose (a) or (c).** Choosing (a) also means approving the FND-01 and FND-03 changes above.
2. **Fastify or Express** for (b)? The plan says Fastify. Keeping Express would let more of matah's `index.ts` be copied verbatim (about 1–2 days saved [est]). Suggested default: keep Fastify, and revisit only if the port turns out painful.
3. **Node 24 LTS** as the project's Node version? matah requires it. It was tested here on Node 22.
4. **Whose Jam license request:** send it or not. It doesn't block (b).
5. Agree to a `THIRD_PARTY_NOTICES` file that carries matah's MIT notice for every copied file.

## 6. Consequences if (b) is approved

- **Phase 2 plan** starts from the FND-01 scaffold, then ports the matah pieces listed above, each with its tests and the license header.
- **LEDGER:** move "`IACBI/matah` quality claims" from Reported to **Verified**: tests ran green, code read for #13. Note the correction about the "1 commit" claim.
- **Phase 4 design** should use the Whose Jam lessons on host-token handling, server-owned playback and SDK error messages (study §15 G1–G5 and §14 B5, B7–B10).
