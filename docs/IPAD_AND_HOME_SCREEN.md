# iPad Pro M4 and "Add to Home Screen"

Target: iPad Pro 11" (834x1210) and 13" (1032x1376), portrait and landscape, installed to the Home Screen.

## Installed app (PWA)
- `public/manifest.webmanifest` (standalone, cream background, icons incl. a maskable one), Apple settings in `app/layout.tsx` (home-screen name "SAT Academy", status bar, safe areas via `viewport-fit=cover`).
- Icons from the real logo: `apple-touch-icon-167/152/120/180.png`, `icon-192/512.png`, `icon-maskable-512.png`, `favicon.ico`. Launch screens for iPad Pro 13" M4, 11" M4, 12.9" and 11" (older) in `public/splash/`, both orientations.
- `<html>` gets `data-standalone` (installed), `data-ios` and `data-ipad` before first paint (script in `app/layout.tsx`) so styles and screens can adapt.
- iPadOS has no install button, so `app/shell/InstallHint.tsx` shows a one-time banner and a profile-menu item "Add to Home Screen" with the three steps (only in iPad/iPhone Safari, not once installed).
- Notifications for a closed app: see "Phone notifications" below. Offline use is not included (the service worker does no caching).

## Layout
- Side menu: full with labels from 901px (13" portrait and landscape); an icon rail with short labels under each icon from 761 to 900px (11" portrait). Phone layout only at 760px and below. Chat, People, Overview, Attendance use two-pane layouts from 701px.
- No sideways scrolling anywhere (`overflow-x: clip`); long names in card lists truncate instead of widening cards.

## Touch
- 44px tap targets for the main controls on touch screens, 16px minimum text in fields (stops iOS zooming in on tap), no double-tap zoom delay, no hover-only controls (card controls always visible on touch, chart tooltips open on tap), safe-area padding for the home indicator.

## Practice test
- Installed app: no fullscreen choice, the countdown offers one "Start now" button ("The app is already full screen").
- Question and answer images are larger on tablets (re-flowed question images up to 1.2x, answer choices 940px wide) for comfortable reading.
- Calculator and reference sheet open in the lower part of an upright iPad so the question stays visible; both can be dragged by touch.

## Still to check on a real iPad
Splash images appear only on a real device after "Add to Home Screen"; Safari caches home-screen icons, so remove and re-add the app after icon changes. The re-flowed question images were made at phone resolution; re-rendering the 50 questions at higher density would make them crisper on the 2x display.


## Phone notifications (Web Push)

Push controls are available in the full production workspace. They are hidden only when `APP_FEATURES_TESTS_ONLY=true`. Delivery still requires permission and a supported browser or installed home-screen app.

Works on iPhone/iPad (iOS/iPadOS 16.4+), Android and desktop browsers, over HTTPS only.

- **iPhone/iPad:** the site must be added to the Home Screen first (Share, then Add to Home Screen) and opened from that icon; only then does Safari offer notifications. The Account page says this when it detects an iPhone or iPad in a normal Safari tab.
- **Android/desktop:** open My account, Notifications, "This device", tap Turn on and allow.
- **Who gets what:** new chat messages, new assignments, "marked done" and practice-test results (the kinds listed under My account, Notifications, column Push). Nobody is notified about their own messages. If the app is open and in use (activity in the last 12 s) the in-app pop-up is used instead of a push.
- **Tapping a notification** opens the app on that chat.
- **Keys:** the server needs one VAPID key pair. It creates one and keeps it in the database. On hosts that wipe the database on every deploy (Railway without a volume) set `APP_VAPID_PUBLIC` and `APP_VAPID_PRIVATE` (private key = PKCS8 in base64; the public key is shown by `GET /api/notify/push-key`) so the pair survives, otherwise people must turn notifications on again after each deploy. `APP_PUSH_SUBJECT` (default `mailto:admin@demo.test`) is the contact address sent to Apple/Google.
- **Local testing:** `APP_PUSH_ALLOW_LOCAL_ENDPOINTS=true` lets the server post to http://localhost; normally only Apple, Google, Mozilla and Microsoft push services are accepted.
