# 01: Spotify API feasibility for Tracklash

Researched 2026-12-19. Every claim carries the date of its source. Spotify changed its platform in Nov 2024, Feb 2025, Apr 2025, Nov 2025, Feb 2026, Mar 2026, Jun 2026, Jul 2026 and Dec 2026, so re-check anything older than a few months before building on it.

> Method note: doc pages were read through a summarising fetcher. The clause numbers and short quotes below match what the pages returned on 2026-12-19. Open the primary page before quoting any of them in anything public.

---

## TL;DR verdict

**Technically: yes. Policy-wise: it's a game, and Spotify bans games. That ban is the real blocker, not the API.**

1. **Tech works on the free Personal tier.** One Premium host account authorises once (Authorization Code + PKCE). The server searches and plays one track at a time with `PUT /me/player/play` and `uris` + `position_ms`. Players never touch Spotify. None of the player endpoints were removed in the 2026 cuts.
2. **Policy blocks it.** Developer Policy III.2 (effective 7 Jan 2027, same text in earlier versions) says "Do not create a game, including trivia quizzes." The Compliance Tips page and forum answers read it broadly, for example a "name that tune" quiz is not allowed. Tracklash is a game with voting, so it falls inside the ban.
3. **No path to scale.** The Business tier (renamed from Extended Quota, 8 Dec 2026) needs a registered business, KYB checks and review of the integration. A game would fail that review under III.2. The Personal tier is capped at the owner plus 5 users, quota is pooled per developer account, and it is for "personal, non-commercial" use only.
4. **The only workable shape:** an open-source, self-hosted, non-commercial party toy where each host registers **their own Client ID** ("bring your own Client ID"). Every host is then their own Personal-tier developer and owner. Even so, it breaks III.2 on paper, and Spotify can revoke the Client ID. Don't monetise it, don't run a central hosted service on one Client ID, and put Spotify behind a `MusicProvider` interface so another provider can replace it.
5. **The 6-month refresh token** (since Jun/Jul 2026) means "always connected" really means "re-authorise at least every 180 days." Build a re-auth nag.
6. **There's no chorus data.** Audio analysis and audio features are gone (Nov 2024), and Policy III.13 bans analysing Spotify Content anyway. Use a player-chosen start time or a heuristic.

---

## 1. Auth for an always-on host account

| Item | Finding | Source / date |
|---|---|---|
| Flow | **Authorization Code with PKCE** (or classic Authorization Code with a secret on the server). Implicit grant, HTTP redirect URIs and `localhost` aliases were removed **27 Nov 2025**. Loopback must be `http://127.0.0.1:PORT` or `http://[::1]:PORT`. | [Blog 2025-02-12](https://developer.spotify.com/blog/2025-02-12-increasing-the-security-requirements-for-integrating-with-spotify), [Reminder 2025-10-14](https://developer.spotify.com/blog/2025-10-14-reminder-oauth-migration-27-nov-2025), [Redirect URIs](https://developer.spotify.com/documentation/web-api/concepts/redirect_uri) |
| Access token | 1 hour (`expires_in`). | [Refreshing tokens](https://developer.spotify.com/documentation/web-api/tutorials/refreshing-tokens) (read 2026-12) |
| Refresh token lifetime | **Absolute 6 months (180 days) from authorisation.** Refreshing does **not** extend it. Applied to new apps 18 Jun 2026 and existing apps 20 Jul 2026. On expiry `/api/token` returns `400 {"error":"invalid_grant"}`. Client Credentials is unaffected. | [Blog 2026-06-18](https://developer.spotify.com/blog/2026-06-18-refresh-token-expiration) |
| Rotation | Spotify says the "`refresh_token` field is not always included." If a new one comes back, store it, because the old one stops working. | [Refreshing tokens](https://developer.spotify.com/documentation/web-api/tutorials/refreshing-tokens) |
| Scopes | `user-modify-playback-state` (play, queue, seek, pause, transfer), `user-read-playback-state` (devices, state, queue), `user-read-currently-playing`. Add `streaming` (plus the customary `user-read-email` and `user-read-private`) if the host browser runs the Web Playback SDK. | Endpoint reference pages (2026-12) |

**Keeping it alive unattended**
- Store the refresh token encrypted, plus `authorized_at` (Spotify gives no issue timestamp, so record it yourself, per the 2026-06-18 blog).
- Refresh proactively about 5 minutes before the access token expires, behind a single-flight lock so parallel rooms don't race. Persist any rotated refresh token atomically.
- On `invalid_grant`, **don't retry**. Mark the host "disconnected" and show a re-connect QR or button on the TV. Warn the host from about day 150.
- On the Personal tier, the app owner needs active Premium. One report says calls fail with "Active premium subscription required for the owner of the app" and recover a few hours after the subscription changes ([rspotify #550](https://github.com/ramsayleung/rspotify/issues/550), Feb–Mar 2026).

## 2. Development mode (now "Personal") vs extended quota (now "Business")

Timeline:
- **27 Nov 2024:** new and development-mode apps lose recommendations, audio features and analysis, related artists, featured and category playlists, `preview_url` in multi-get, and algorithmic or editorial playlists ([blog](https://developer.spotify.com/blog/2024-11-27-changes-to-the-web-api)).
- **15 May 2025:** extended quota restricted to "established, scalable" apps. Reported criteria: a registered business, a launched service and ≥250k MAU ([blog 2025-04-15](https://developer.spotify.com/blog/2025-04-15-updating-the-criteria-for-web-api-extended-access)).
- **6 Feb 2026:** Development Mode requires the owner to have **Premium**, allows 1 Client ID and **5 users** per Client ID, and a reduced endpoint set. This applied to new IDs from 11 Feb and to existing ones from 9 Mar. Endpoint cuts for existing apps were postponed. Spotify also said dev mode "should not be relied on as a foundation for building or scaling a business" ([blog](https://developer.spotify.com/blog/2026-02-06-update-on-developer-access-and-platform-security)).
- **23 Jul 2026:** up to 25 Client IDs per developer account, **quota pooled per developer account**, and a new 429 with `reason: "QUOTA_EXCEEDED"` ([blog](https://developer.spotify.com/blog/2026-07-23-web-api-quota-updates)).
- **8 Dec 2026:** Dev Mode becomes the **Personal tier** (owner plus up to 5 users, owner needs Premium, "personal, non-commercial"). Extended becomes the **Business tier** (open to all users, **250k MAU removed**, needs a registered business, KYB and integration approval; pending applications must reapply). A Partner tier was added. Some Feb 2026 removals were restored for Personal (`GET /tracks`, `/albums` and `/artists` batch, `available_markets`, `label`). New Terms and Policy apply to existing developers from **7 Jan 2027** ([blog](https://developer.spotify.com/blog/2026-12-08-updates-to-spotify-for-developers), [Dec 2026 changelog](https://developer.spotify.com/documentation/web-api/references/changes/december-2026), [Access tiers](https://developer.spotify.com/documentation/web-api/concepts/access-tiers)).

**Can a one-authenticating-user game run indefinitely on Personal?** Technically yes. Only the host authenticates, and players are just users of *our* web app, not of Spotify, so they don't count against the 5-user cap. The constraints:
- Every *host* must be the owner or one of the 5 allowlisted users of that Client ID. For more than 6 hosts, each host needs **their own Client ID** (self-hosted, BYO-Client-ID model).
- Quota is pooled per developer account (Jul 2026), and the limits aren't published. One shared Client ID serving many rooms will hit `QUOTA_EXCEEDED`.
- Personal is non-commercial. Spotify can change the tier again, as it has done 4 times in 2 years.

**Does search with Client Credentials need a user?** It needs no *user token*. But Client Credentials calls on Personal apps fail unless the **app owner has Premium** (rspotify #550, 2026). The same issue quotes Spotify as "moving away from the Client Credentials flow for metadata endpoints" (second-hand, not confirmed on a Spotify page). **Recommendation:** search with the host's user token (it's already there and Premium), and keep Client Credentials only as a fallback.

## 3. Search

- `GET /v1/search?q=&type=track&market=&limit=&offset=&best_match=`. Since **Feb 2026**, `limit` max is **10** (was 50) and the default is **5** (was 20). `offset + limit ≤ 1000`. `best_match` (optional) was added in **Dec 2026**. `q` is at most 250 characters and supports `artist:`, `track:`, `year:` and `isrc:` filters ([Search ref](https://developer.spotify.com/documentation/web-api/reference/search), [Feb 2026 changelog](https://developer.spotify.com/documentation/web-api/references/changes/february-2026)).
- Market: with a user token the account country wins. With neither a user token nor `market`, content is treated as unavailable, so always pass the host's market or use the host token.
- Track fields: `explicit` (bool), `is_playable` and `restrictions.reason` (`market`, `product` or `explicit`; handle unknown values) and `album.images[]` (widest first). `available_markets` was removed Feb 2026 and restored for Personal Dec 2026, but is marked deprecated, so rely on `is_playable`. `popularity` was removed Feb 2026. `preview_url` is effectively gone for new apps (Nov 2024). `external_ids` (ISRC) was restored Mar 2026.
- Rate limits: no published numbers. Rolling-window rate limits apply (429 + `Retry-After`; retry 3–5 times), plus a pooled account quota (429 `QUOTA_EXCEEDED`, don't auto-retry) ([Quota modes](https://developer.spotify.com/documentation/web-api/concepts/quota-modes), 2026).
- **Server proxy from phones: yes, and you should do it.** Phones call our server, which searches with the host token. Debounce at about 300 ms, require at least 2 characters, cache by `(market, q)` for a few minutes, and cap per-player requests. Don't ship the host token to phones. Policy II.4.1/II.4.2/II.5 require Spotify attribution, a link back, and cover art shown during playback, so show the Spotify logo and "Open in Spotify" on results and on the TV.

## 4. Playback control

| Need | Endpoint | Notes |
|---|---|---|
| Play exact track from a point | `PUT /me/player/play?device_id=…` body `{"uris":["spotify:track:…"],"position_ms":45000}` | Premium only. This is **the** primitive for clips ([ref](https://developer.spotify.com/documentation/web-api/reference/start-a-users-playback)). |
| Seek | `PUT /me/player/seek?position_ms=` | Still available after Feb 2026 ([migration guide](https://developer.spotify.com/documentation/web-api/tutorials/february-2026-migration-guide)). |
| Pause | `PUT /me/player/pause` | |
| Transfer | `PUT /me/player` `{"device_ids":[id],"play":false}` | Only one device id is allowed (more returns 400) ([ref](https://developer.spotify.com/documentation/web-api/reference/transfer-a-users-playback)). |
| Devices | `GET /me/player/devices` | |
| Add to queue | `POST /me/player/queue?uri=` | **No remove, reorder or clear endpoint exists.** ([ref](https://developer.spotify.com/documentation/web-api/reference/add-to-queue)) |
| Read queue | `GET /me/player/queue` | Returns `currently_playing` plus `queue[]`. The length cap isn't documented, and it mixes in autoplay/context items, so it isn't a reliable source of truth ([ref](https://developer.spotify.com/documentation/web-api/reference/get-queue)). |

- Every player page says: "The order of execution is not guaranteed when you use this API with other Player API endpoints." So await each 204, then confirm with `GET /me/player` before the next command.
- **"No active device":** a command without `device_id` fails when nothing is active (commonly a 404 `NO_ACTIVE_DEVICE` in practice; the current reference pages list only 401/403/429). Fix: always pass an explicit `device_id`. If it's missing or stale, `GET /devices`, then transfer, then play.
- **Server-owned queue (recommended).** Never use Spotify's queue. The server holds the round's submissions (first submission per player wins; later ones are rejected server-side). For each clip it calls `play` with `uris: [track]` and `position_ms: start`, sets a server timer for N seconds, then `pause` (or plays the next one). Because `uris` replaces the context, nothing stale is left to "remove." After a round, pause, so Spotify autoplay doesn't keep going. This turns the missing queue-removal endpoint into a non-issue and makes "first song counts" trivial.

## 5. Playback devices for the TV

| Option | Pros | Cons | Verdict |
|---|---|---|---|
| **Web Playback SDK in the host page** | The TV page *is* the device. `ready` gives `device_id`. Works in desktop Chrome, Edge, Firefox and Safari (Premium only, not "mobile-only Premium"). | Widevine/EME required. **Not supported on Tizen** (staff answer) or Electron; webOS and Fire TV are unconfirmed. Autoplay needs a user gesture (`activateElement()` on a click). Cross-origin iframes need `allow="encrypted-media; autoplay"`. The SDK page says no commercial use without written approval. Ad blockers break it. | **Best default** when the TV is a laptop or mini-PC with Chrome on HDMI, or Chromecast tab-casting. |
| Spotify desktop / TV / console app as a Connect device | The most robust audio stack. Works on smart TVs that have the Spotify app. | It has to be open and visible to the account. It can go idle and drop off `/devices`. Our UI and Spotify's UI are two separate screens. | **Best fallback.** Let the host pick any device from `/devices`. |
| Phone / speaker Connect devices | Easy. | Same as above. | Fallback. |
| librespot / spotifyd / go-librespot on a server | Headless and always on. | Unofficial; Spotify's terms bar reverse-engineered clients. Recurring breakage in 2025–2026 (audio-key errors Oct 2025; login5 auth failures Aug 2026 reported on Mopidy, Music Assistant and Spotizerr). Audio comes out of a *server*, not the TV. | **Don't build on it.** |

**Most reliable for a TV host screen:** a host page in desktop Chrome running the Web Playback SDK, with a device picker that falls back to any Connect device (for example the TV's own Spotify app). Add a "click to start" gesture screen.

## 6. Deprecations and what's left

- Gone for new and Personal apps since **27 Nov 2024**: audio-features, **audio-analysis** (sections and segments, which is what you'd use to find the chorus), recommendations, related-artists, featured and category playlists, `preview_url`, and editorial or algorithmic playlists.
- **Feb 2026** (Personal): search limit cut to 10. Batch getters removed, then restored Dec 2026. `popularity`, `followers`, `label` and user `country`/`email`/`product` removed (some restored Dec 2026). Artist top-tracks, browse/new-releases and categories removed.
- **Chorus start time options:**
  1. **Player-chosen "drop the needle" (best).** When submitting, the phone shows a slider over `duration_ms` (default 30–40%). The player chooses the start, which is also part of the fun. No preview is needed, because the player knows the song.
  2. **Heuristic default:** `clamp(0.3 × duration, 30 s, 75 s)`. The host can tap "+15 s" on the TV.
  3. **Crowd memory:** remember the start offsets chosen for each track ID in our own DB and suggest the median next time. This is our own data, not Spotify analysis.
  4. Third-party chorus or lyrics timing (for example via ISRC): **avoid.** Policy III.5 bans integrating content from another service, "including lyrics." III.13 bans analysing Spotify Content.
- No previews on phones. Players pick by title, artist and art. The TV is the only audio source.

## 7. Developer Terms (updated 8 Dec 2026) and Policy (effective 7 Jan 2027)

| Clause | Short quote | Risk for Tracklash |
|---|---|---|
| Policy **III.2** | "Do not create a game, including trivia quizzes." | **Direct hit.** Tracklash is a game. Compliance Tips cite "name that tune" as disallowed, and forum answers say Spotify "does not support" games like Hitster. |
| Policy III.10 | "Spotify is for personal, non-commercial use" | No bars, events or venues. A home party is OK. |
| Policy III.4 | "plays content from a single source to several simultaneous listeners" | Aimed at internet webcasting. One TV in a room is normal use. **Never stream audio to phones.** |
| Policy III.6 | "Do not synchronize any sound recordings with any visual media" | Aimed at ads, film, video and slideshows. An animated voting UI is grey. Keep visuals as UI, not choreographed to music, and don't record or share clips. |
| Policy III.7 | "segue, mix, re-mix, or overlap any Spotify Content" | **Don't play game SFX or voice-over over the music.** Pause first. No crossfades. |
| Policy III.13 | "Do not analyze the Spotify Content" | Rules out DIY chorus detection. |
| Policy II.4.1/II.4.2/II.5 | Attribute Spotify; link back; show cover art during playback | UI requirement. |
| Policy IV.2 / IV.2.2 / IV.2.3 | "commercial uses are not permitted for SDAs"; no in-app payment or ads | No monetisation of a streaming app. |
| Policy IV.1 | Streaming only for Premium subscribers | Met: the host is Premium, and players don't stream. |
| Terms III.1.1 | "for private personal use by you or your end users" | Private parties only. |
| Terms IV.2.1.2 | no "modifying, editing, altering, creating derivative works" | Playing from `position_ms` for N seconds is ordinary player control, but don't loop or splice. |
| Terms V.11 | require users to agree to an end-user agreement | Needs a ToS/privacy page plus a "disconnect Spotify" control (Policy I.1.2). |
| Web Playback SDK page | no commercial use without prior written approval | Same non-commercial constraint. |

**Summary:** contests and voting aren't named, but III.2 covers the whole product. Clips and partial play are allowed control. Public or commercial performance is banned. Synchronisation is mostly about media production, though III.7's "overlap" is the subtle trap for game audio. **Risk: high for any public or hosted or monetised launch; medium-low enforcement risk for a self-hosted personal toy (Spotify enforces unevenly, judging by Hitster and SongTrivia-style apps), but revocation is at Spotify's discretion.**

## 8. "Janky" alternatives

| Alternative | How | Status | Risk |
|---|---|---|---|
| Spotify Jam / Group Session | Guests add songs to the host's Jam | **No Web API.** Staff said Jam won't come to the Web API "anytime soon." Guests also need Spotify accounts, which breaks "players need no account." | Low policy risk, **no game control** (no voting, clipping or enforced picks). Only works as a manual mode where players join the Jam and the TV just runs voting. Clunky. |
| Embed / iFrame API on the TV | `EmbedController.loadUri/play/seek(seconds)` | Full tracks only when the viewer is logged into spotify.com with Premium on desktop. Otherwise 30 s previews. `seek` is integer seconds. Reports of API `play()` falling back to preview (2025–2026). | Low-medium policy risk (widgets are allowed for non-Premium too), **medium tech risk**. A decent backup when the SDK fails. |
| Unofficial endpoints / librespot / web-player internal APIs | Scrape tokens, private endpoints | Breaks often (2025–2026 auth changes). Violates the Terms. | **High.** Account or Client ID bans. Don't. |
| Deep links (`spotify:track:` on the host device) | Host taps to play | Fully manual. | Low risk, bad UX. |
| Non-Spotify provider | Out of scope here | Not researched | Keep the `MusicProvider` abstraction so this stays possible. |

---

## Balls that could hit us

| # | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| 1 | Spotify enforces Policy III.2 and revokes the Client ID | Medium (rises with visibility) | Fatal for that host | BYO Client ID per host; no central hosted Spotify app; non-commercial; low profile; provider abstraction |
| 2 | Business tier rejects us (game, no company, KYB) | Very high | Caps us at 6 users per Client ID | Don't plan on Business. Self-host model. |
| 3 | 6-month refresh token expiry | Certain | Host silently "disconnected" | Store `authorized_at`, warn at day 150, re-auth QR on TV, handle `invalid_grant` |
| 4 | Another tier or endpoint change (4 in 2 years) | High | Medium to high | Thin Spotify adapter, contract tests in CI against a real account, watch the changelog |
| 5 | Pooled quota and unpublished limits produce `QUOTA_EXCEEDED` | Medium with a shared ID | Search dies mid-game | BYO ID, cache search, debounce, distinguish 429 types |
| 6 | No active device / device goes idle | High | Clip doesn't play | SDK device kept alive by the page; explicit `device_id`; transfer-then-play; device picker; health check before each round |
| 7 | TV browser lacks Widevine (Tizen, webOS, Fire TV) or autoplay blocked | High on smart-TV browsers | No audio | Recommend laptop/HDMI + Chrome or Chromecast tab; fallback to the TV's Spotify app via Connect; start-gesture screen |
| 8 | Player command ordering not guaranteed | Medium | Wrong track or position | Serialise commands per room, confirm with `GET /me/player`, retry seek |
| 9 | Explicit or unplayable tracks submitted | Medium | Awkward or broken round | Filter `is_playable` and `restrictions`; host "family mode" filters `explicit` |
| 10 | Policy III.7 overlap (SFX over music) | Medium | Policy breach | Pause or duck by pausing; never mix audio |
| 11 | Owner Premium lapses | Low | Everything 403s | Surface the clear error; status page |
| 12 | Client Credentials deprecated for metadata | Medium | Fallback search breaks | Use the host user token as the primary search path |

## Recommended integration architecture

```
 Phones (no Spotify)          Game server (Node/WS)                  Spotify
 ───────────────────          ─────────────────────                  ───────
 search box ──WS──▶  /search proxy ─▶ cache ─▶ GET /v1/search (host token, market)
 pick + start slider ─WS─▶  Room state: first-submission-wins, votes
                             PlaybackController (per room, serial queue)
                               play(uri, position_ms, device_id) ─▶ PUT /me/player/play
                               timer N s → PUT /me/player/pause
                               verify ─▶ GET /me/player
                             TokenStore (encrypted refresh token, authorized_at,
                               single-flight refresh, invalid_grant → re-auth)
 TV host page ◀──WS──  state/timers
   └ Web Playback SDK (streaming scope) → device_id → server
   └ fallback: device picker from GET /me/player/devices
```

- **Deployment model:** open-source self-host. Each host creates their own Spotify app (Personal tier), pastes the Client ID into a setup screen, and runs the PKCE login once. Redirect is `https://<their host>/callback` or `http://127.0.0.1:PORT/callback`.
- **Provider interface:** `search(q)`, `play(trackId, startMs)`, `pause()`, `listDevices()`, `ensureDevice()`. Spotify is just one implementation.
- **No Spotify queue usage.** Clip length and start live in our state.
- **UI compliance:** Spotify logo, cover art while playing, an "Open in Spotify" link, a disconnect button, and a ToS page.

## Open questions for a spike (1–2 days, with a real Premium account)

1. Create a new Personal app today. Do `GET /search` (host token **and** Client Credentials), `PUT /me/player/play` with `position_ms`, seek, pause and transfer all work? Record status codes and bodies.
2. Web Playback SDK in Chrome on a laptop connected by HDMI, Chromecast tab-casting, a Fire TV Silk browser, LG webOS and Samsung Tizen: does `ready` fire and does audio play? Note autoplay behaviour after `activateElement()`.
3. Latency from `play` with `position_ms` to audible sound, on the SDK device vs a Connect device. Does `position_ms` land accurately, or do we need a follow-up `seek`?
4. Does the SDK device stay in `/devices` with the tab in the background for 30+ minutes? Does Connect hardware go idle?
5. Does playing `uris:[x]` and then pausing trigger autoplay or a "radio" track afterwards? Check `GET /me/player/queue` after a round.
6. Measure search burst behaviour: 8 players typing at once, with caching and a 300 ms debounce. Any 429s? Which `reason`?
7. Confirm the refresh-token rotation behaviour and that `invalid_grant` handling works (revoke access in account settings to simulate it).
8. Read the full Developer Policy and Terms effective 7 Jan 2027 ourselves. Decide go/no-go on III.2 risk, ideally with a note from a lawyer if this ever goes public.
9. iFrame Embed API as a fallback device: can a logged-in Premium desktop browser get full tracks via `play()` + `seek()`?

## Sources (accessed 2026-12-19)

- Nov 2024 changes: https://developer.spotify.com/blog/2024-11-27-changes-to-the-web-api
- OAuth security (Feb 2025, reminder Oct 2025): https://developer.spotify.com/blog/2025-02-12-increasing-the-security-requirements-for-integrating-with-spotify, https://developer.spotify.com/blog/2025-10-14-reminder-oauth-migration-27-nov-2025
- Extended access criteria (Apr 2025): https://developer.spotify.com/blog/2025-04-15-updating-the-criteria-for-web-api-extended-access
- Developer access update (Feb 2026): https://developer.spotify.com/blog/2026-02-06-update-on-developer-access-and-platform-security
- Feb 2026 changelog and migration guide: https://developer.spotify.com/documentation/web-api/references/changes/february-2026, https://developer.spotify.com/documentation/web-api/tutorials/february-2026-migration-guide
- Refresh token expiration (Jun 2026): https://developer.spotify.com/blog/2026-06-18-refresh-token-expiration
- Quota updates (Jul 2026): https://developer.spotify.com/blog/2026-07-23-web-api-quota-updates
- Tiers (Dec 2026): https://developer.spotify.com/blog/2026-12-08-updates-to-spotify-for-developers, https://developer.spotify.com/documentation/web-api/references/changes/december-2026, https://developer.spotify.com/documentation/web-api/concepts/access-tiers
- Quota modes: https://developer.spotify.com/documentation/web-api/concepts/quota-modes
- Endpoint refs: search, add-to-queue, get-queue, start-a-users-playback, transfer-a-users-playback (developer.spotify.com/documentation/web-api/reference/…)
- Web Playback SDK: https://developer.spotify.com/documentation/web-playback-sdk (+ getting-started tutorial)
- Developer Terms (updated 8 Dec 2026): https://developer.spotify.com/terms
- Developer Policy (eff. 7 Jan 2027): https://developer.spotify.com/policy, Compliance tips: https://developer.spotify.com/compliance-tips
- Forum: games policy threads (Hitster), Jam API thread, Tizen SDK thread (community.spotify.com, Spotify-for-Developers board)
- rspotify issue #550 (Client Credentials and Premium owner, Feb–Mar 2026): https://github.com/ramsayleung/rspotify/issues/550
- librespot breakage reports 2025–2026: Mopidy discourse, Music Assistant support #4392, Spotizerr #16
