# liveOVER Implementation Handoff

## State at handoff

- Repository: `liveoverbg/liveover-cloud`
- Working tree: `/root/liveover-cloud`
- Branch: `feat/liveover-local-video-experience`
- Base branch: `main`
- Latest confirmed committed SHA before this handoff and current backend edits:
  `9f8da178b4ff18d033668d2290197843cfc7d79a`
- A PR is open from the feature branch; do not merge without owner approval.
- `LIVEOVER-HANDOFF.md` is being committed separately. Four `src/` files listed
  below are **uncommitted, unfinished, not integrated, and not validated**.
- Do not deploy to production. No production database was modified.
- Port 3091 and 4321 were previously checked and were closed. `liveover.net`
  could not be resolved from the session. Wrangler authentication was absent.

## Architecture discovered

The original project is a minimal Cloudflare Workers Static Assets PWA:

- `wrangler.jsonc` serves `./public` with SPA fallback. It originally had no
  Worker entry point, Durable Object, D1, KV, R2, API, WebSocket, auth provider,
  database schema/migrations, or media service.
- `public/app.js` implements on-device video handling using IndexedDB and local
  profile/preferences using `localStorage`.
- `public/sw.js` caches static assets only. It does not cache private data or
  synchronize application data.
- There are no native iOS/Android projects or app-store build pipelines.
- Existing image files are only the app icons; no original TikTok recordings,
  liveOVER badges, gifts, shields, layouts, or progression assets are in the
  checkout.
- `package.json` has pinned Wrangler only; before the room-engine work began,
  there was no test script.

No backend configuration or repository files were found to reuse. The owner
authorized adding Cloudflare Workers/Durable Objects/D1 **only where genuinely
missing**, while preserving existing data and avoiding a duplicate backend.
The repo has no existing D1 binding/schema. A Durable Object per LIVE room is a
candidate for serialized room state; do not introduce D1 unless a durable
cross-room/account requirement justifies it.

## Completed and committed work

The PWA branch contains browser-local functionality:

- Mobile-first shell, PWA metadata/manifest, offline static-shell service worker.
- Local video upload, IndexedDB storage, drafts, camera preview and recording,
  camera switching, countdown, pause/resume controls.
- Local vertical feed, playback preferences, likes, comments/replies, saves,
  reposts, sharing, search/hashtags, profile/preferences and watch history.
- Fullscreen feed visual correction: full-viewport video, overlay header,
  bottom navigation pinned to bottom, safe-area inset handling, and CSS/SW
  cache version updates.
- `README.md` states local-only behavior and records missing server services,
  business rules and assets. Selector/PK values supplied in chat are not
  projector measurements and have not been independently verified.

Committed files:

- `README.md`
- `public/app.css`
- `public/app.js`
- `public/index.html`
- `public/sw.js`

## Uncommitted backend work — resume carefully

Four files were just started after the owner authorized new missing backend
services. They are not yet wired into `wrangler.jsonc`, covered by tests, or
known to run in Workers. Review and fix them before integrating:

- `src/live-room.js`: pure-ish lifecycle, invitation, participation, competition,
  media and layout command reducer. Uses roles from verified claims and version
  checks. Does not implement real media, PK scoring, the 14 layouts, layout
  geometry, timer/bonus rules, commerce or guest capacity rules.
- `src/room-auth.js`: HS256 bearer-token verification using a planned
  `LIVEOVER_AUTH_SECRET`; the project has no token issuer/login flow or secret
  configured. The HMAC secret must be set as a Cloudflare Worker secret, never
  committed. Issuer/audience env vars are optional in current draft and must be
  evaluated before production use.
- `src/live-room-do.js`: draft room Durable Object, storage transaction,
  idempotency receipt, snapshot and WebSocket event broadcast. No Durable Object
  binding/migration exists yet. Review Cloudflare API usage and security before
  relying on it.
- `src/worker.js`: draft API router and authenticated actor forwarding. It is
  not configured as the Worker entry point and the static PWA does not call it.

Known issues to review in these drafts:

- `participant.media` currently has no host-pause/unpause command; host-paused
  state is not set by any command. Ensure guest devices are never reactivated
  without explicit guest action.
- `participant.left` currently calculates participation using all remaining
  active guests; verify that a remaining Co-Host transitions to `CO_HOST`, not
  `MULTI_GUEST`, when the last Multi-Guest leaves.
- Invitation accepted/connecting/connected state and PK transitions need
  thorough table-driven tests, including duplicate requests and actor roles.
- Idempotency receipt persistence is unbounded; define retention without
  weakening duplicate protection. Ensure state and receipt writes remain atomic.
- A layout command is blocked unless `LIVEOVER_LAYOUTS_JSON` exists, but the
  draft only checks for a layout ID and does not validate approved projector
  geometry, zones, capacity, aspect ratios or transition behavior.
- The draft accepts `CAMERA`, `OBS`, and `YOUTUBE` as media-source labels; this
  does not mean any such ingest/connection is implemented.
- Auth trusts claims signed by a shared HMAC secret, but no trusted issuer or
  account system exists. Configure issuer and audience, and ensure only the
  actual auth/media services can mint the corresponding claims.
- API/DO error mapping, WebSocket reconnect snapshots, role-specific data
  visibility, command size limits, WebSocket origin checks and abuse/rate
  controls need review.
- Core state needs a clarified event contract and tests for stale versions,
  invalid transitions, duplicate event IDs, simultaneous invitation/seat
  conflicts, reconnect, media pause state, and PK results preserving Co-Host.

## Test results and evidence

Verified for the committed PWA before the new backend draft:

- Chromium viewport checks at 393×852, 390×844, 768×1024, and 1440×900:
  feed/video geometry filled the viewport; bottom nav aligned at viewport
  bottom; no horizontal overflow or feed-info/action overlap with the nav.
- At 393×852 the measured feed header was 393×58 at (0,0), video was
  393×852 at (0,0), actions ended at y=776, and bottom nav occupied y=790–852.
- Profile and camera routes rendered; local video/profile QA data existed in the
  browser. Camera hardware was unavailable, so camera recording on physical
  hardware is not verified.
- Browser console reported zero errors on the tested screens.
- `node --check public/app.js`, `node --check public/sw.js`,
  `git diff --check`, Wrangler deploy dry-run, and a manual credential-pattern
  scan passed for the committed PWA.
- Screenshots (temporary session outputs, not repository assets):
  `/tmp/liveover-feed-393x852-final-v2.png`,
  `/tmp/liveover-feed-390x844-final.png`,
  `/tmp/liveover-feed-768x1024-final.png`,
  `/tmp/liveover-feed-1440x900-final.png`.
- WebKit/Safari, iOS/Android hardware, physical camera/mic, and production
  services were not tested.

The just-added `src/` files have not had syntax checks, tests, or Wrangler
dry-run since they were added. Do not report them as passing.

## Master specification and corrections to preserve

The owner requested a TikTok-inspired (not a rebrand) mobile experience with
liveOVER branding and cyan `#00F2EA`, reference-based geometry, minimum 44px
interactive targets, mobile-first priority at 393×852, Chromium/WebKit coverage,
screenshots, measured evidence, branch/PR, and truthful blockers. Do not claim
exact parity without original source frames. No MUSE. Preserve approved
liveOVER artwork and do not fabricate users, rules, pricing, progression, timing,
or financial outcomes.

Required product areas include:

- Anonymous and authenticated registration/login, Apple/Google/Facebook/phone/
  email, recovery, linking, persistent sessions, age/safety/privacy/deletion.
- For You, Following, Friends, LIVE, search/recommendations/hashtags, autoplay,
  playback recovery, social video interactions, profiles, inbox and messaging.
- Camera/pre-live first: LIVE/CAMERA/SHOP selector, camera permissions, record,
  filters/effects/music/gallery/editor/drafts/Stories/publishing.
- LIVE lifecycle `IDLE → PRE_LIVE → CONNECTING → LIVE_ACTIVE → ENDING → ENDED`,
  with controlled reconnect/failure/cancel states. Keep participation
  (`SOLO/CO_HOST/MULTI_GUEST`), competition, media source, commerce and layout
  independent. Camera creation is separate from a LIVE lifecycle.
- Server-authoritative invitations, participant/media states, roles/permissions,
  room versioning, event IDs/idempotency, persistence-before-broadcast,
  snapshots/reconnect, uninterrupted tracks/chat/gifts/progression, and no
  automatic reactivation of paused guest camera/microphone.
- Multi-Guest, Co-Host, PK 1:1/2:2, Solo/Team Match, all-gift/specific-gift,
  results/rematch, Shop LIVE and authorized OBS/YouTube integrations.
- Wallet, Coins, creator earnings, secure payments/refunds/payouts, XP, Diamond
  1–50, GUILD I–V/HEART ME, League divisions/phases/facets/fragments/shields,
  MVP/rankings. Keep all financial/progression/PK scores independent and
  server-authoritative. Use approved thresholds/rules only.
- Original Luxury Gifts including PHOENIX (10s, 300 frames, 30fps, bottom-center,
  max 90% width/45% height, upper 55% transparent), KING KONG (20,000 Coins),
  PLANE and all other original gifts. Do not replace original media.
- Separate mobile installable PWA and authenticated OBS/WebSocket control plus
  separate RTMPS media ingest; OBS stream keys must never reach the browser.
- No deployment, merge, production DB modification, or user-data changes without
  owner approval.

Latest corrections and supplied reference data:

- Multi-Guest selector labels: Side by Side, Spotlight, Roundtable I,
  Roundtable II, Fixed Panel, Show all. Fixed Panel was a different captured
  selector state; do not render all cells simultaneously.
- User-supplied selector visual bounds at 393×852 (these are not video
  projector zones): Back 16.887/305.274/9.979/16.917; Multi-guest settings
  113.602/306.812/166.564/16.917; Layout 17.654/344.491/50.660/14.610;
  Show all 315.475/346.798/56.033/9.996; Side by Side
  52.963/377.556/64.477/102.271; Spotlight
  138.932/377.556/64.477/102.271; Roundtable I
  224.900/377.556/64.477/102.271; Roundtable II
  310.869/377.556/64.477/102.271; Fixed Panel
  150.445/377.556/63.709/102.271.
- User-supplied PK frame 90 at 3.000s, 393×852 visual bounds: HOST score
  6.141/176.090/76.758/23.838; G1 score
  354.621/184.549/24.562/9.227; timer
  187.289/204.542/36.844/9.227; glove
  163.494/203.004/18.422/12.303; HOST League badge
  8.443/200.697/40.682/23.838; opponent League badge
  344.643/200.697/41.449/24.606. Colors: HOST blue `#00B4FF`,
  opponent orange `#FF7A00`, brand cyan `#00F2EA`. Values are captured-state
  visual bounds, not DOM hit areas.
- PK values (300s standard, 180s Victory Lap, Boosting Glove 30s / alleged 30%
  ×5, Magic Mist 30s, Stun Hammer 30s, Time Maker +10s/max 3, power-up expiry
  5 days, Speed Challenge) must be verified against approved liveOVER rules
  before enabling. Do not infer financial/EXP rewards from multipliers.
- Backpack belongs to the individual viewer and must track owner ID, associated
  HOST, type, source event, acquisition/expiration, eligible modes and state.
- References supplied by user:
  - `01-TIKTOK-OUTSIDE-CUT.pdf`
  - `02-TIKTOK-INSIDE-LIVE-CUT.pdf`
  - `ScreenRecording_12-21-2026 00-20-45_1.mp4`
  - `ScreenRecording_12-13-2026 20-39-47_1.mp4`
  - `IMG_7666.png` through `IMG_7682.png`
  - `PK_025.00s.png`, `PK_030.00s.png`
  - https://sf16-va.tiktokcdn.com/obj/eden-va2/lfpzbf/live_creator_hub/TikTok-LIVE-Multi-guest-One-pager_April-2022.pdf
  - https://www.youtube.com/watch?v=XFrZwtLwMbw
  - https://www.youtube.com/watch?v=Wtpays2htI4
  - https://support.tiktok.com/en/live-gifts-wallet/tiktok-live/live-match
  - https://support.tiktok.com/en/live-gifts-wallet/tiktok-live/cohost-on-tiktok-live
  - https://support.tiktok.com/en/live-gifts-wallet/tiktok-live/multi-guest
  - https://www.thestreamchasers.com/live-tips/how-to-battle-on-tiktok
  - https://www.thundrr.co/blog/how-to-win-tiktok-live-battles/
- Attempts in this environment to retrieve the TikTok PDF and the two YouTube
  pages failed DNS lookup. The listed local source files were not in this repo.
  Do not claim frame-by-frame inspection or verified policy compliance until
  source access is available.

## Missing assets, rules, and infrastructure

- No backend/auth token issuer or existing API/database configuration.
- No approved 14-layout manifest with projector zones, capacity, ordering,
  aspect/crop, adaptive/fixed behavior, transition frames, timing or animation.
- No original media/graphics for gifts, badges, shields, facets, MVP, layouts or
  transitions.
- No approved rules for XP/League/GUILD, Diamond thresholds, gift catalog/prices,
  commissions, PK scoring/timers/probabilities/power-ups/rewards or season
  settlement.
- No WebRTC/signaling/media ingest, OBS controller, RTMPS/YouTube integration,
  payments, commerce, notifications, native app projects, store release assets,
  privacy/terms/support URLs, or compliance configuration.
- Cloudflare auth was unavailable; no production deployment has been done.

## Exact next steps

1. Review the four unfinished `src/` files and fix the known issues above.
2. Add Node tests for command transition tables, roles, actor/target checks,
   stale versions, idempotency, concurrency, invitation duplication/expiry,
   seat conflicts, camera/mic self-pause, reconnect, and PK/Co-Host continuity.
3. Add Worker entrypoint and Durable Object binding/migration in `wrangler.jsonc`;
   keep `/api/*` worker-first while serving all other paths from `ASSETS`.
4. Configure required secrets via Wrangler secret mechanism, never JSONC or
   source. Require a trusted issuer/audience and media-service identity; no
   production auth values are present. Document local-only test credentials.
5. Run syntax/tests, Wrangler dev integration tests with signed test JWTs,
   Worker dry-run, manual secret scan, and browser regression checks. Add tests
   for no geometry configured: layout command must fail closed.
6. Do not expose unfinished endpoints as production-ready or wire PWA controls
   to them until authentication and approved layouts exist.
7. Obtain the original recordings/assets/rules and independently measure the
   14 projector layouts and each supported transition. Record source filename,
   frame numbers, X/Y/W/H and uncertainty; selector bounds are not projector
   geometry.
8. Implement and test API-backed layout and invitation commands, then connect
   authenticated PWA clients and OBS using the same room snapshots/events.
9. Continue PK, gift/progression, wallets, camera/media, moderation, commerce,
   native iOS/Android, and store compliance only with approved rules, assets and
   configured integrations.
10. Revalidate PR contents. Do not merge or deploy without owner approval.

