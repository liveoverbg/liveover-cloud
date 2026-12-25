# liveOVER Cloud Web App

The app is a mobile-first PWA served as static assets by Cloudflare Workers.
The current browser-only experience supports uploading and recording videos,
local drafts, camera switching, a configurable recording countdown and
pause/resume, a vertical video feed, likes, comments and replies, saved videos,
sharing, caption/hashtag search, local watch history, persistent playback
preferences, and an on-device profile. Video files and interactions are stored
in IndexedDB; profile details and playback preferences are stored in local
storage. They do not sync between devices. The service worker caches the static
app shell for offline launch; it does not synchronize server data or remotely
host local video files.

Camera and microphone access require browser permission and a secure context
(HTTPS or localhost). The browser must support `getUserMedia`, `MediaRecorder`,
and IndexedDB for recording and persistent video storage.

**Backend-dependent features are not implemented or simulated.** Live video,
WebRTC guests and PK, remote feeds, accounts and authentication, messaging,
moderation, notifications, commerce, wallets, payments, creator/agency tools,
server-side privacy or deletion controls, and platform or LIVE-room RBAC require
authenticated APIs and configured services. OBS Studio broadcasting, RTMPS
ingest, authenticated OBS WebSocket control, stream-key management, and live
playback inside the PWA also require a configured media service and shared
backend; none is present. Never put RTMPS stream keys in the browser bundle.
No server-authoritative LIVE room lifecycle, invitation engine, participant
state, PK state, seat assignment or versioned realtime event service exists.
Do not treat the local profile as an account or local likes/comments as social
activity. No production database, media ingest, or payment service is configured.
Advanced editing, filters/effects, licensed music, and Stories are not
implemented.
PK timers, scoring, bonuses, glove rules/assets and rematch behavior are also
absent; no battle thresholds or financial scoring rules are invented here.
The gift catalog, Coin ledger, MVP rules, and PHOENIX/KING KONG/PLANE or other
Luxury Gift original animation assets are absent, so their animations, rankings
and transactions are not simulated or replaced with unrelated art.
Wallet/payment packages, XP and Diamond levels, League divisions/seasons,
phases/facets, MVP rankings and their approved formulas/assets are also absent;
no balance, price, threshold or reward is invented.
No original liveOVER Diamond/GUILD/League/MVP badge or shield graphics,
progression schema, transaction engine or authoritative events are included.
No HEART ME/GUILD implementation, approved shield assets, progression
thresholds, or membership lifecycle rules exist in this repository; Diamond and
GUILD rules must not be fabricated. No Multi-Guest projector/layout code or local copies of the supplied original
recordings are present. The user-supplied selector and PK visual bounds are not
projector dimensions and have not been independently measured against source
frames; layout behavior cannot be inferred or claimed as verified.
No native iOS or Android projects/builds, store listing assets, privacy/terms
URLs, or app-store compliance metadata are present. The user-supplied TikTok
video and PDF reference URLs could not be retrieved in this environment, so no
frame-by-frame measurements or reference-based layout claims were made.

## Develop and deploy

- Install the pinned tools with `npm ci`.
- Check the asset bundle without deploying with
  `npx wrangler deploy --dry-run --outdir /tmp/liveover-cloud-dry-run`.
- Once deployment is authorized, Workers Builds uses the `main` branch, root
  path, no build command, and `npx wrangler deploy`.

Never deploy to production without owner approval.
