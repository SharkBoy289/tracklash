# Risk register: "balls that could hit us"

Likelihood (L) and impact (I) are rated H/M/L. Issues that touch a risk get the `risk` label.

| ID | Risk | L | I | Mitigation |
|---|---|---|---|---|
| R1 | **Spotify Developer Policy III.2 bans games**; Spotify revokes the Client ID | M (public/commercial) / L (private) | H | Music behind provider ports; each host brings their own Client ID; non-commercial and private; YouTube/Apple/Manual-DJ providers as alternatives (decision D1) |
| R2 | Spotify refresh token expires 6 months after authorization | H | M | Show the expiry date on the admin page; warn 14 days ahead; reconnect QR on `invalid_grant` |
| R3 | No active Spotify device / device sleeps mid-game | H | H | Always pass `device_id`; transfer then play; pause the game and show a "speaker lost" screen; confirm with `GET /me/player` |
| R4 | Smart-TV browser can't run the Web Playback SDK (DRM, Tizen unsupported) | H | M | Default: laptop Chrome on HDMI, or drive a Spotify Connect device (the TV's Spotify app); one tap on "Sound on" for autoplay |
| R5 | Player commands run out of order (Spotify warns of this) | M | M | One command queue per room, serialized; confirm state after each command |
| R6 | Search capped at 10 results/request; per-developer pooled quota → 429 | M | M | Debounce and cache on the server; respect Retry-After; FakeSpotify enforces the cap in tests |
| R7 | Phones lose the socket when the screen locks | H | M | Seat-preserving reconnect (token, 120 s hold), wake lock, full-snapshot resync |
| R8 | A deploy mid-game wipes in-memory rooms | M | M | Deploy only when no rooms are active (or drain); persist room snapshots later if needed |
| R9 | Secrets leaked in the public repo | L | H | gitleaks in CI, GitHub push protection, an encrypted token store, log redaction |
| R10 | Players can't preview songs (no `preview_url`) | certain | L | Design choice: pick by title, artist and art; the first listen happens on the TV, as part of the fun |
| R11 | Policy III.7: no game sound effects over Spotify audio | certain | L | SFX only between clips, never over music |
| R12 | Agents write code for the wrong library version | M | M | Pin versions; check docs (context7) in the plan phase; `pnpm verify` gate |
| R13 | Forked base (`matah`) has a single author and no upstream | certain | L | We own it after the fork; spike its quality first (D2) |
| R14 | YouTube alternative: 100 search calls/day per project | H | M | Free catalog search for typing; one YouTube lookup per locked pick, cached 30 days |
| R15 | **Lyrics (#78):** Spotify's policy says not to combine its music with other services' content, and names lyrics; lyrics are also copyrighted | L (private) | H | Asked for by the owner. Only in the real game among friends, never in the public demo; one option in `main.ts` turns it off; lyrics are fetched when asked for and kept in memory only |
