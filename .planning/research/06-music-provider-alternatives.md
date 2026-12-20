# 06: Music provider alternatives to the Spotify Web API

Researched 2026-12-19. Builds on `01-spotify-api.md`. Spotify's Developer Policy III.2 (effective 7 Jan 2027) says "Do not create a game, including trivia quizzes", so this doc looks at every other way to get music into Tracklash.

> Method note: terms pages were downloaded and searched for exact clause text where possible (Apple DPLA, YouTube Developer Policies, Deezer and SoundCloud API terms, Spotify Developer and Widget Terms). The TIDAL developer portal is a JavaScript-only app and could not be read directly; TIDAL findings come from search summaries of its pages and its GitHub repos. Quotes are short and were checked against the downloaded text on 2026-12-19. Re-check before quoting anything publicly.

---

## TL;DR

1. **YouTube (IFrame Player API + Data API) is the best first provider.** Its developer policies have **no game ban**. Any host can use it with no subscription. It plays full videos from `startSeconds` to `endSeconds`, which is the clip feature we need, and it runs in any browser, including most TV browsers. The costs: **`search.list` now has its own quota of only 100 calls per day per project** (granular quota since 1 Jun 2026, page updated 3 Dec 2026), the player must stay **visible (at least 200×200 px, no overlays)**, audio must not be separated from the video, there may be ads, and some videos block embedding.
2. **Apple Music (MusicKit on the Web) is the best second provider.** The Apple Developer Program License Agreement has **no game ban**. Games built on Apple Music are live on the App Store (BopQuiz plays through the host's subscription while other players' phones act as remotes, and Music League 2.0 added Apple Music). It plays full tracks with `setQueue({..., startTime})`, with no ads. The costs: we need a **$99/year Apple Developer Program** membership to sign developer tokens, the **host needs an Apple Music subscription**, playback needs a DRM-capable desktop browser (plan on a laptop plugged into the TV), and the DPLA wording ("full songs must be enabled", "users must initiate playback", standard controls, no synchronising with other content) needs a careful UI.
3. **Deezer, SoundCloud, TIDAL and Amazon are out.** Deezer's terms (27 Oct 2026) ban "games or other applications that constitute or support a separate business", allow playback only through the Deezer widget, and grant API access selectively (self-serve access was cut in mid-2025). SoundCloud bans putting User Content into a "game" without sync licences and needs an Artist Pro subscription to register an app. TIDAL gives third-party apps 30-second previews only. Amazon Music's Web API is a closed beta.
4. **A "no-API" Spotify hybrid is legally the cleanest Spotify option, but the experience is poor.** The Developer Terms bind "Spotify Developer Applications", meaning apps that use the Spotify Platform (APIs, SDKs, Widgets/Embeds). A game that only shows ordinary `open.spotify.com` links falls outside that, and the host's own consumer Terms of Use allow "personal, non-commercial use". **Embeds don't escape the ban:** the Widget Terms IV.d separately ban "game functionality (including trivia quizzes)". The price: the host becomes a manual DJ for every clip, start offsets via `#m:ss` are unreliable, nothing stops the clip automatically, and we need a separate catalog for search (Odesli's public API now returns `PUBLIC_API_ACCESS_DEPRECATED`).
5. **Enforcement is real but aimed at scale and money.** Spotify-backed music games operate openly (Hitster, Music League with paid tiers, Rockstar Bingo). We found no public case of Spotify revoking a small private game under III.2. Spotify enforces mainly at the quota and approval gate. YouTube did shut down Groovy and Rythm (2021), but those were audio-ripping Discord bots on 16M+ servers. For a private, non-commercial, self-hosted game the risk is low, and the worst case is a revoked key, not a lawsuit. Still, a game ban written into the terms is a bad base for a public open-source project.
6. **Recommendation:** split the code into `CatalogSearch` (what players type into) and `PlaybackProvider` (what the TV plays), with a capability flag per provider. Build **YouTube first**, **Apple Music second**, and a **"Manual DJ" mode** (deep links to any app, including Spotify) as a zero-API fallback. Keep the Spotify Web API provider only as an opt-in "bring your own Client ID, at your own risk" plugin, or drop it.

---

## Comparison table

| | YouTube IFrame + Data API | Apple MusicKit JS | Deezer | SoundCloud | TIDAL | Amazon Music | Spotify "no-API" hybrid | Spotify Web API (ref: doc 01) |
|---|---|---|---|---|---|---|---|---|
| **Game allowed by terms?** | Yes. No game clause. Must not reward users for views (III.F.3.c); game points for votes aren't that. | Yes. No game clause. Live App Store precedents. | **No** (III.6: games "that constitute or support a separate business"; ambiguous for non-commercial, but access is selective anyway) | **No** without sync licences ("game" in the content-use ban) | Not stated; moot because of the 30 s cap | Unknown (closed beta) | Developer Terms arguably don't apply (no Platform use). Consumer ToS: personal, non-commercial. | **No** (Policy III.2; Widget Terms IV.d) |
| **Search catalog from web app** | Yes, `search.list`, **100 calls/day** default bucket | Yes, Apple Music API catalog search (developer token) | Public `/search` answers without a key; terms need approval | Yes (SoundCloud catalog, mostly user uploads) | Yes (catalog API) | Beta only | Needs a third-party catalog (iTunes, MusicBrainz, Deezer) | Yes |
| **Full track from chosen position** | Yes: `loadVideoById({videoId, startSeconds, endSeconds})` | Yes: `setQueue({song, startTime})` / `seekToTime` (subscriber) | Widget only; full tracks for logged-in subscribers unverified | Widget API; Go+ content is preview-only | **No**: 30 s previews only for third parties | Full playback for all tiers per docs, beta only | Manual; `spotify:track:id#m:ss` reported broken on desktop | Yes (`position_ms`) |
| **Account needs** | None. Host YouTube Premium optional (ad-free, unverified for embeds) | Host: Apple Music subscriber. Us: Apple Developer Program | Developer approval; Deezer account | App owner: Artist Pro | Subscriber + approved app | Approved partner | Host: Spotify (Premium for on-demand) | Host Premium; BYO Client ID |
| **Runs on TV/laptop browser** | Yes, anywhere the IFrame player runs | Desktop Chrome/Edge/Safari/Firefox with DRM. Smart-TV browsers unlikely. | Yes (widget) | Yes (widget) | Web SDK | n/a | Host's Spotify app (phone/desktop/Connect) | Web Playback SDK on desktop, or Connect device |
| **Cost to us** | Free | **$99/yr** | Free | Artist Pro subscription | Free | n/a | Free | Free |
| **Rate limits** | 100 `search.list`/day; 10,000 units/day for everything else (`videos.list` = 1). Extension needs an audit. | Not published (expect 429s) | Historically about 50 req / 5 s (unofficial) | Documented per app | Documented in portal | n/a | Depends on catalog: iTunes ~20/min, MusicBrainz 1/s | Rolling 30 s window (doc 01) |
| **Stability** | Mature; quota tightened in 2026 | Mature but under-documented; v3 forum bug reports | API access shut to individuals Jun 2025; terms rewritten Oct 2026 | Registration reopened May 2026 | Active SDK, preview-only for years | Closed beta for years | Depends on links still opening | Repeated cuts 2024–2026 |
| **Verdict** | **Build first** | **Build second** | Skip | Skip | Skip | Skip | **Fallback mode** | Opt-in plugin at most |

---

## 1. Apple MusicKit JS / Apple Music API

**Terms (Apple Developer Program License Agreement, section 3.3.6.D "MusicKit", read 2026-12-19)**
- MusicKit may be used only "for purposes ... facilitating access to Your end users' Apple Music subscriptions". A party game that plays the host's subscription fits that.
- **No game or quiz ban** anywhere in 3.3.6.D or the MusicKit definitions.
- If we offer playback, "full songs must be enabled for playback, and users must initiate playback and be able to navigate playback using standard media controls such as 'play,' 'pause,' and 'skip'." **Design impact:** the TV shows visible play/pause/skip controls, and the host taps "Play round" (a user gesture), not silent autoplay. Starting at an offset and stopping after N seconds is not explicitly banned, but whether it counts as "full songs enabled" is a judgement call. Mitigation: a "keep listening" or "play full song" action on the reveal screen.
- "MusicKit Content cannot be synchronized with any other content." **Don't play game SFX or music over clips**; duck or stop game audio while a clip plays. A visual countdown on screen is not synchronisation of content.
- No downloading, uploading or modifying content. Album art and metadata "may not be used separately from music playback" (showing cover art on phones for picking is tied to playback, so it is fine).
- Monetisation: no requiring payment for, or indirectly monetising, access to Apple Music (no ads, no paywall around it). Section 2.8 also bans charging "solely for access to or use of the Apple Services".
- Must follow the Apple Music Identity Guidelines (badge, naming).
- MusicKit JS must be loaded as Apple hosts it, not bundled or re-hosted.

**Tech**
- Developer token: an ES256-signed JWT made with our MusicKit private key and Team ID. `exp` is at most 6 months. An `origin` claim is "optional, but recommended for web clients". Needs **Apple Developer Program membership ($99/year)**. ([Generating developer tokens](https://developer.apple.com/documentation/applemusicapi/generating-developer-tokens), [Programs](https://developer.apple.com/programs/))
- User token: the host signs in with `MusicKit.authorize()` on the TV/laptop. Only the host needs a subscription. Players search through our server using the developer token, so the catalog search needs no player sign-in.
- Start position: MusicKit v3 supports `setQueue({ song: id, startTime: 30 })`. `seekToTime` after `play()` works but can start at 0 first, and there are concurrency bug reports. ([Forum 676104](https://developer.apple.com/forums/thread/676104), [Forum 706264](https://developer.apple.com/forums/thread/706264))
- Browser: full playback is DRM-protected (EME), so use desktop Chrome, Edge, Firefox or Safari. Smart-TV built-in browsers are unlikely to work. **Plan on a laptop with HDMI** (or a browser tab cast from a laptop).
- Rate limits: not published. The docs only describe error responses, so handle 429 with backoff.
- Self-hosting problem: each self-hoster needs a developer token. Either every self-hoster joins the Developer Program, or we run a small token-minting service for our own deployment only. A developer token is a credential, so don't ship our key in a public repo.

**Precedents (are games tolerated?)**
- **BopQuiz** (App Store, v2.5.1, Oct 2026): "All you need is an active Apple Music subscription". In BopSesh mode only the host needs one and other players are remotes, with 1–3 s snippets. That is almost Tracklash's shape, and it passed App Review. ([App Store](https://apps.apple.com/US/app/id6443646933))
- **SongCapsule Quiz** (2023) builds its quiz from the user's Apple Music library ([9to5Mac](https://9to5mac.com/2023/06/01/songcapsule-quiz-apple-music-game/)).
- **Music League 2.0** added Apple Music next to Spotify ([App Store](https://apps.apple.com/app/id1589815321)).
- An Oct 2026 forum question asks whether a MusicKit intro quiz is allowed and has **no Apple reply** ([Forum 850156](https://developer.apple.com/forums/thread/850156)). Apple has not said yes in writing.

## 2. YouTube IFrame Player API + YouTube Data API

**Terms (YouTube API Services Developer Policies, updated 2026-11-06; Required Minimum Functionality)**
- **No game or quiz clause.** The closest rule is III.F.3.c: no incentives "for engaging with YouTube Applications ... by performing actions like viewing content". Points for winning a vote are not a reward for viewing, but don't award points for watching.
- **III.I.7:** must not "separate, isolate, or modify the audio or video components". **No audio-only mode and no hidden player.** III.I.9 bans a "background player ... not displayed in the page, tab, or screen".
- **III.I.5/6:** must not block ads or "modify, build upon, or block any portion or functionality of a YouTube player".
- RMF: the player viewport is **at least 200×200 px** (16:9 recommended at least 480×270). **No overlays or frames in front of any part of the player.** Autoplay only when more than half the player is visible, and only one auto-playing player per screen.
- III.E.4: non-authorised API data (such as video IDs from search) may be cached for **no more than 30 calendar days**, then refreshed or deleted.
- Commercial use is allowed (III.G), so this doesn't block a future paid version, unlike Spotify and Deezer.

**Tech**
- Clip playback: `player.loadVideoById({videoId, startSeconds, endSeconds})`. It starts at the nearest keyframe and stops at `endSeconds`. `setVolume()` handles fades. `onAutoplayBlocked` fires if the browser blocks playback, so get one "Start game" click on the TV first. ([IFrame API reference](https://developers.google.com/youtube/iframe_api_reference))
- Errors **101/150**: the owner disables embedding. Fall back to the next candidate video automatically.
- **Quota (big change):** since **1 Jun 2026**, `search.list` and `videos.insert` have their own buckets. The quota page (updated 2026-12-03) says projects get "100 search.list calls ... and 10,000 units per day combined for all other endpoints". `videos.list` costs 1 unit. Extra quota needs the Quota Extension Form and a compliance audit. ([Quota calculator](https://developers.google.com/youtube/v3/determine_quota_cost), [Revision history 2026-06-01](https://developers.google.com/youtube/v3/revision_history))
  - 8 players × 10 rounds × 1–3 searches each would blow 100/day in one game if phones searched YouTube directly. **Design:** players search a metadata catalog (section 5.2). The server runs **one** `search.list` per locked-in pick (`q="artist title"`, `type=video`, `videoEmbeddable=true`, `videoCategoryId=10`), checks the result with `videos.list` (duration, embeddable, region), and caches artist+title → videoId for up to 30 days. Also accept pasted YouTube links (1 unit each). Self-hosters bring their own API key, so each host gets their own 100/day.
- Accounts: **none** for host or players. Ads may play on monetised videos. Whether a signed-in YouTube Premium host gets ad-free embeds is **unverified** (spike).
- Content quality: the first result may be a music video with a skit intro, a lyric video, or a fan upload. The clip-offset rule (doc 05 section 5) should use `videos.list` duration, and the reveal can show the video title so people know which version played.
- Browser: works on desktop and most TV or streaming-stick browsers. A visible video is a plus on a TV.

**Enforcement history:** Google sent cease-and-desist letters to the **Groovy** (Aug 2021) and **Rythm** (Sep 2021) Discord bots, which streamed YouTube *audio only* to millions of servers ([NME](https://www.nme.com/news/discord-music-bot-rythm-follows-groovy-into-the-void-after-cease-and-desist-3045407), [9to5Google](https://9to5google.com/2021/08/25/youtube-nukes-popular-groovy-bot-discord-music-service-for-breaking-platforms-tos/)). The lesson: use the official visible player and never extract audio. The open-source Hitster clone "Webster" downloads YouTube audio ([Codeberg](https://codeberg.org/mr-gray/webster)), which is exactly what we must not copy.

## 3. Deezer

- **Terms of Use for Developers, last updated 27 Oct 2026** ([developers.deezer.com/termsofuse](https://developers.deezer.com/termsofuse)):
  - II: access is "granted on a selective basis". Deezer reviews each application at its sole discretion.
  - III.1: "private, personal and non-commercial" use only.
  - III.2: no combining Content with visual or audiovisual images.
  - III.3: sound recordings (excerpts or full) only through the **Deezer Widget**.
  - **III.6: "No games or businesses based on sound recordings ... to create games or other applications that constitute or support a separate business."** Reading this as banning only *business* games is possible but risky.
- **Status:** in Jun 2025 Deezer stopped creating new API access for private individuals, citing "too many abuses" (Community Manager, 19 Oct 2025). Users still reported it blocked in Mar 2026 ([Deezer Community](https://en.deezercommunity.com/features-feedback-44/api-auth-impossible-80857)). The Oct 2026 terms describe an application and approval process. The JS SDK and API docs now redirect to a login wall, and the native SDK is deprecated ([Deezer FAQ](https://support.deezer.com/hc/en-gb/articles/360011538897-Deezer-FAQs-For-Developers)).
- **Public search still answers without a key** (tested 2026-12-19: `api.deezer.com/search` returned ranked results with `rank`, ISRC, duration, 30 s `preview` URL). Deezer has the best typeahead ranking of the free sources, but using it without being an approved developer is a grey area under section II.
- Previews vs full: previews are 30 s MP3s. Full tracks only through the widget for logged-in subscribers (unverified). There is no seek-to-offset control we can rely on.
- **Verdict:** not a playback provider. At most an unofficial search fallback.

## 4. SoundCloud, TIDAL, Amazon Music

**SoundCloud** ([API Terms](https://developers.soundcloud.com/docs/api/terms-of-use), [Get an API key](https://developers.soundcloud.com/docs/api/register-app))
- Self-serve app registration reopened in May 2026 but needs an **Artist Pro subscription**.
- Terms ban using User Content "with or into any advertisement, **game**, video ... unless you've obtained all relevant licenses, including synchronization licenses". They also say "You must not use clips of User Content to create games or other applications to create a separate business", and ban mixing SoundCloud with other services' streams.
- The catalog is user uploads. Major-label tracks are often Go+ only (preview-only through the API). **Out.**

**TIDAL** ([Developer Terms](https://developer.tidal.com/documentation/guidelines/guidelines-developer-terms), [tidal-sdk-web](https://github.com/tidal-music/tidal-sdk-web), [Discussion #40](https://github.com/orgs/tidal-music/discussions/40))
- Playback only through the official Player module. Third parties get **previews**. The terms (per search summaries of the portal) ban using playbacks "for longer than 30 seconds". Full length is available only through TIDAL Embeds for subscribers.
- Full-length playback for third-party apps was promised for "later this year" in Aug 2024 and is still unconfirmed in Dec 2026. Another open-source blind-test game is gating its TIDAL provider on exactly this ([blind-test #180](https://github.com/laurentChin/blind-test/issues/180), opened 11 Dec 2026). **Out for now.** Watch it.

**Amazon Music** ([Web API overview](https://developer.amazon.com/docs/music/API_web_overview.html), [Playback overview](https://developer.amazon.com/docs/music/API_playback_overview.html))
- "Currently in closed Beta ... limited to already approved developers". Access goes through an Amazon business-development contact. The docs claim full playback for Free, Prime and Unlimited tiers through queue sessions. **Out.** A hobby project can't get in.

## 5. "No-API" hybrid on Spotify

### 5.1 Do Spotify's developer terms apply?
- The Developer Terms (Section II) define a **Spotify Developer Application (SDA)** as an app "that accesses the Spotify Service or Spotify Content through, or which incorporates, the Spotify Platform". The **Spotify Platform** is "our developer tools and materials (e.g. APIs, SDKs, Widgets, Sample Materials) and Documentation". Acceptance happens "by using or otherwise accessing the Spotify Platform". ([Developer Terms](https://developer.spotify.com/terms))
- **If Tracklash never calls the Web API, never loads an SDK, and never embeds a Spotify widget, it is arguably not an SDA**, and Developer Policy III.2 doesn't bind us. A plain hyperlink to `open.spotify.com/track/...` uses the consumer service, not developer tooling. This is our reading, not legal advice. Spotify could argue that URI formats in its Documentation count, but that's a stretch.
- **Embeds are not an escape hatch.** Widgets fall under the separate Widget Terms (v2.0, 27 May 2014), and **IV.d "Games and Trivia Quizzes"** says that unless Spotify gives written approval, "you may not use the Spotify Platform to incorporate Spotify Content into any game functionality (including trivia quizzes)". ([Widget Terms](https://developer.spotify.com/documentation/widgets/terms)) The iFrame API's `seek()` is also documented for podcast episodes.
- **The host is still bound by the consumer Terms of Use** (updated 4 Sep 2026): "personal, non-commercial use of the Spotify Service". Friends at home is personal use. A bar night or paid event is not. ([Spotify Terms of Use](https://www.spotify.com/us/legal/end-user-agreement/))
- Don't scrape open.spotify.com, and don't use Spotify logos beyond plain text naming.

### 5.2 Where does search come from?
| Source | Ranking for typeahead | Limits | Terms fit | Tested 2026-12-19 |
|---|---|---|---|---|
| **iTunes Search API** | Good ("one more time" → Daft Punk first) | "approximately 20 calls per minute" | Promo content "only to promote store content and not for entertainment purposes". Grey for a game. | Works, no key |
| **Deezer `/search`** | Best (has `rank`, ISRC) | About 50 req / 5 s (unofficial) | Needs approved developer; games clause | Works, no key |
| **MusicBrainz** | Poor (exact-title matches, obscure first; no popularity) | 1 req/s per IP, meaningful User-Agent required; 503 when busy | Open data (core data CC0). Cleanest licence. | First call returned "server is currently busy" |
| **Odesli / song.link** (cross-service ID mapping) | n/a | n/a | n/a | **`PUBLIC_API_ACCESS_DEPRECATED` (401)** |

With no mapping API, a Spotify link would have to be a **search link** (`https://open.spotify.com/search/<artist title>` or `spotify:search:...`). The host then taps the right result, which is one more manual step per clip.

### 5.3 What the experience costs us
- **The host becomes a DJ.** For every clip: open the link, pick the right result, scrub to the start, play, watch the timer, pause. With 8 players that's 8 manual cycles per round. This breaks the "sit back and judge" party flow and the host's own blind vote.
- **Start offset:** the `spotify:track:<id>#m:ss` timecode is reported broken on desktop, and `open.spotify.com` links ignore timestamps ([Spotify Community](https://community.spotify.com/t5/Desktop-Windows/Lost-feature-URI-link-with-timestamp/m-p/6601232/highlight/true)). Expect "play from 0:00" or manual scrubbing.
- **No auto-stop, no state.** The game can't know what's playing or when to move on, so the timer becomes advisory.
- **Unofficial automation** (for example AppleScript on the host's Mac: `play track "spotify:track:…"` and `set player position`) would restore control. It's macOS only and needs a local helper. It isn't a documented Spotify Platform tool, but it's clearly the spirit of what III.2 targets. Not recommended as a default.
- **Where it shines:** zero keys, zero quota, zero risk to any developer account. It works with *any* service the host has (Spotify, Apple Music, YouTube Music, Tidal), so it doubles as a universal **"Manual DJ" fallback mode**.

## 6. Music party games that exist anyway, and enforcement

| Game | Provider | What it does | Signal |
|---|---|---|---|
| **Hitster** (Jumbo; new native apps by Q42, rolled out end of 2025) | Spotify (others manual) | Scan card QR, song plays. Paid accounts get full tracks or previews; no account gets a short fragment. | Mass-market commercial game on Spotify, live in 2026. Forum users dispute whether it uses the playback API or just links; a user says Spotify told them it "doesn't support a game like it". ([FAQ](https://hitstergame.com/en-us/faq-v3/), [Spotify Community](https://community.spotify.com/t5/Spotify-for-Developers/What-is-the-reason-for-not-allowing-games-and-quizzes/m-p/6219736/highlight/true)). Likely a partner deal or tolerance; not a precedent for us. |
| **Music League** | Spotify + Apple Music (2.0) | Prompt → submit song → anonymous vote. Exactly our loop, played asynchronously through generated playlists. | Paid tiers and ads. Running for years. Added Apple Music in 2026. Shows the multi-provider pattern. ([App Store](https://apps.apple.com/app/id1589815321)) |
| **Rockstar Bingo** | Spotify playback API (Premium) | Commercial music bingo | Operating, with help docs on Spotify Premium connections. ([Help](https://help.rockstar.bingo/en/article/troubleshooting-spotify-connections-du6y3p/)) |
| **Spotiguess → Tapzz** | Spotify (optional) | Paid music quiz | Rebranded and "retired" Spotify login in v1.4.3, then later added a one-tap Spotify connection. Cause unknown. The "Spot…" name breaks Policy VI branding, which may be why. ([App Store](https://apps.apple.com/us/app/-/id6754511325)) |
| **Heardle** | Spotify (owner) | Daily guess-the-intro | Spotify *bought* it (Jul 2022) and shut it down (May 2023) as a business decision, not enforcement. ([TechCrunch](https://techcrunch.com/2023/04/14/spotify-is-shutting-down-heardle-the-wordle-like-music-guessing-game-it-bought-last-year)) |
| **BopQuiz**, **SongCapsule Quiz** | Apple Music | Host-subscription music quizzes | App Review-approved. Apple tolerates games. |
| **Aux Battles** (browser) | Spotify / YouTube / SoundCloud | Room code, prompt, submit song, blind vote | Same concept as Tracklash. Exists, low profile. (Page returned 403 to our fetcher; details from search summary.) |
| **Groovy / Rythm** | YouTube (audio-only bots) | Discord music bots | **Shut down by Google cease-and-desist letters (2021)** at 16M+ and 20M+ servers. |

**Takeaways on enforcement risk**
- We found **no public case of Spotify revoking a small, private, non-commercial game** under III.2. Spotify mainly enforces at the **gate**: extended-quota and Business-tier review deny games, and forum posters report inconsistent approvals. Below the gate (Personal tier, owner plus 5 users), nobody reviews you.
- Enforcement that did happen was **big and monetised** (Groovy, Rythm) or **branding** (likely Spotiguess). For a self-hosted game played by friends, the realistic worst case is that a host's Client ID or API key is disabled.
- But a **public GitHub repo whose README says "Spotify party game"** is visible, and III.2 is unambiguous. Building the *default* path on a provider whose terms allow games (YouTube, Apple) removes the issue rather than betting on tolerance.

---

## Recommendation: provider-agnostic design

**Two interfaces, not one.** Search and playback come from different places for most providers.

```
CatalogSearch   search(q) -> Track[] {title, artist, album, artworkUrl, durationMs, isrc?, ids:{appleMusic?, youtube?, deezer?}}
PlaybackProvider
  capabilities: { exactOffset, autoStop, needsVisiblePlayer, needsHostAccount, needsHostGesture, audioOnly }
  resolve(track) -> PlayableRef     // e.g. YouTube: 1 search.list + videos.list, cached ≤30 days
  prepare(ref, startMs, endMs)
  play() / pause() / setVolume()
  onEnded / onError(code)           // e.g. YouTube 101/150 → next candidate
```

The game engine reads `capabilities` and adapts. For example, `needsVisiblePlayer` means the TV gives the player a framed, never-overlaid area. `autoStop=false` (Manual DJ) means the timer becomes advisory and the host taps "next".

**Build order**
1. **YouTube** (MVP). Free, no accounts, no game ban, works on any TV browser, has exact `startSeconds`/`endSeconds`. Players type into a catalog (iTunes Search first, Deezer `/search` as fallback; MusicBrainz if we want a clean licence). One `search.list` per lock-in, with a cache, plus "paste a YouTube link". Each self-hoster brings their own Google Cloud API key. Show the video on the TV (a feature, not a cost). Never overlay it, and never play game audio over it.
2. **Apple Music** (v1.1). Best audio-only experience with no ads. Needs our $99/yr membership, the host's subscription, and a laptop browser. The UI must show standard play/pause/skip, start each clip from a host gesture, offer "play full song" on reveal, and duck game SFX.
3. **Manual DJ mode** (cheap; ship with the MVP if time allows). Deep links to Spotify, Apple Music or YouTube Music search. Universal, zero-API fallback, and the legally clean way to "use Spotify".
4. **Spotify Web API** (optional plugin, off by default). Only as "bring your own Client ID" for hosts who accept the III.2 risk. Never on a shared Client ID, never monetised, never named "Spot…".
5. **Watch list:** TIDAL full-length for third parties, Deezer access reopening, Amazon Music beta.

**Spike before committing (about 1 day)**
- YouTube: measure resolve accuracy for 50 popular songs (top result is official, embeddable, has no long intro), ads on a signed-out vs Premium-signed-in host, and autoplay behaviour after one gesture in Chrome on a laptop and on a TV-stick browser.
- Apple: `setQueue({startTime})` accuracy, stopping after N seconds, Chrome/Edge DRM on macOS and Windows, and token minting for a self-hosted deployment.
- Catalog: iTunes Search rate limits when 8 phones share one home IP (route through the server with a cache).

## Sources (accessed 2026-12-19)
- Apple Developer Program License Agreement §1.2, §2.8, §3.3.6.D: https://developer.apple.com/support/terms/apple-developer-program-license-agreement/
- Apple Music API, Generating developer tokens: https://developer.apple.com/documentation/applemusicapi/generating-developer-tokens
- Apple Developer Program pricing: https://developer.apple.com/programs/
- Apple forums: https://developer.apple.com/forums/thread/676104, https://developer.apple.com/forums/thread/706264, https://developer.apple.com/forums/thread/850156
- iTunes Search API: https://performance-partners.apple.com/search-api
- YouTube Developer Policies (updated 2026-11-06): https://developers.google.com/youtube/terms/developer-policies
- YouTube Required Minimum Functionality: https://developers.google.com/youtube/terms/required-minimum-functionality
- YouTube IFrame Player API: https://developers.google.com/youtube/iframe_api_reference
- YouTube Data API quota calculator (updated 2026-12-03): https://developers.google.com/youtube/v3/determine_quota_cost
- YouTube Data API revision history (2026-06-01 granular quota): https://developers.google.com/youtube/v3/revision_history
- Deezer Terms of Use for Developers (27 Oct 2026): https://developers.deezer.com/termsofuse
- Deezer Community, API access disabled: https://en.deezercommunity.com/features-feedback-44/api-auth-impossible-80857
- Deezer developer FAQ: https://support.deezer.com/hc/en-gb/articles/360011538897-Deezer-FAQs-For-Developers
- SoundCloud API Terms: https://developers.soundcloud.com/docs/api/terms-of-use and registration: https://developers.soundcloud.com/docs/api/register-app
- SoundCloud blog (May 2026): https://developers.soundcloud.com/blog/vibe-coding-ai-agent-docs-self-serve-api-keys
- TIDAL Developer Terms: https://developer.tidal.com/documentation/guidelines/guidelines-developer-terms; SDK: https://github.com/tidal-music/tidal-sdk-web; https://github.com/orgs/tidal-music/discussions/40; https://github.com/laurentChin/blind-test/issues/180
- Amazon Music Web API: https://developer.amazon.com/docs/music/API_web_overview.html, https://developer.amazon.com/docs/music/API_playback_overview.html
- Spotify Developer Terms: https://developer.spotify.com/terms; Developer Policy: https://developer.spotify.com/policy; Widget Terms: https://developer.spotify.com/documentation/widgets/terms; iFrame API: https://developer.spotify.com/documentation/embeds/references/iframe-api
- Spotify Terms of Use (4 Sep 2026): https://www.spotify.com/us/legal/end-user-agreement/
- MusicBrainz rate limiting: https://musicbrainz.org/doc/MusicBrainz_API/Rate_Limiting
- Odesli API (tested: `PUBLIC_API_ACCESS_DEPRECATED`): https://api.song.link/v1-alpha.1/links
- Hitster FAQ: https://hitstergame.com/en-us/faq-v3/; Q42 case: https://www.q42.nl/en/work/hitster-app
- Spotify Community, games thread: https://community.spotify.com/t5/Spotify-for-Developers/What-is-the-reason-for-not-allowing-games-and-quizzes/m-p/6219736/highlight/true
- Spotify Community, URI timestamps: https://community.spotify.com/t5/Desktop-Windows/Lost-feature-URI-link-with-timestamp/m-p/6601232/highlight/true
- App Store: BopQuiz https://apps.apple.com/US/app/id6443646933; Music League https://apps.apple.com/app/id1589815321; Tapzz/Spotiguess https://apps.apple.com/us/app/-/id6754511325
- Rockstar Bingo help: https://help.rockstar.bingo/en/article/troubleshooting-spotify-connections-du6y3p/
- Heardle shutdown: https://techcrunch.com/2023/04/14/spotify-is-shutting-down-heardle-the-wordle-like-music-guessing-game-it-bought-last-year
- Groovy/Rythm: https://www.nme.com/news/discord-music-bot-rythm-follows-groovy-into-the-void-after-cease-and-desist-3045407, https://9to5google.com/2021/08/25/youtube-nukes-popular-groovy-bot-discord-music-service-for-breaking-platforms-tos/
- Webster (Hitster clone): https://codeberg.org/mr-gray/webster
- 9to5Mac SongCapsule Quiz: https://9to5mac.com/2023/06/01/songcapsule-quiz-apple-music-game/
