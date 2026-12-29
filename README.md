# drgn voice

Voice rooms with push-to-talk, AI noise suppression, camera, and screen sharing up to 2K at 60 FPS. It runs in the browser, as a desktop app (Electron) and on phones (React Native), in English and Vietnamese.

The backend lives in a separate repository: [drgn-voice-api](https://github.com/kmbigdragon/drgn-voice-api).

**Download the desktop app:** [Windows](https://github.com/kmbigdragon/drgn-voice/releases/latest/download/drgn-voice-setup.exe) · [macOS (Apple silicon)](https://github.com/kmbigdragon/drgn-voice/releases/latest/download/drgn-voice-mac-arm64.dmg) · [macOS (Intel)](https://github.com/kmbigdragon/drgn-voice/releases/latest/download/drgn-voice-mac-x64.dmg) · Linux: [Debian/Ubuntu (.deb)](https://github.com/kmbigdragon/drgn-voice/releases/latest/download/drgn-voice-linux.deb), [Fedora/openSUSE (.rpm)](https://github.com/kmbigdragon/drgn-voice/releases/latest/download/drgn-voice-linux.rpm), [Arch (pacman)](https://github.com/kmbigdragon/drgn-voice/releases/latest/download/drgn-voice-linux.pacman) · [all releases](https://github.com/kmbigdragon/drgn-voice/releases)

## Features

- Voice rooms that anyone can create, with an optional password. A room closes when its last member leaves.
- Every room has a 6-character code (`[A-Za-z0-9]`) and a link, `/app/<code>`. Opening the link, or typing the code in the lobby, asks to join that room. The page behind the link can also hand it to the desktop app (`drgn://join/<code>`).
- Hidden rooms, which are not in anyone's list. The code or the link leads to them, and whoever was in one keeps seeing it while it is open.
- People who are away for 15 minutes are taken out of the room, after a warning. Each room can turn this off. See [Being away](#being-away).
- Whoever creates a room owns it: they decide how many people fit, can mute someone for everyone or remove them, and can hand the room over.
- End-to-end encrypted rooms, where the server forwards audio and video it cannot read. The key travels in the part of the invite link after `#`, which never reaches the server. See [Encryption](#encryption).
- Push-to-talk on any key or mouse button, or voice activity with an adjustable threshold.
- Noise suppression on the user's device, compiled to WebAssembly: RNNoise, or DeepFilterNet for computers with power to spare.
- Screen sharing at 720p, 1080p or 1440p with 30, 60, 90 or 120 FPS, and cameras up to 1440p60. H.264 or AV1, hardware encoded where available: the presenter can change the codec, and in the desktop app also whether the graphics card or the processor does the work. A screen always keeps the resolution its presenter chose: on a slow network it gets less sharp, then loses frames, and viewers who cannot receive all of it get a lighter stream of the same size. Cameras are sent in several sizes instead, one for each size of tile.
- Camera background blur or a background picture, also on the user's device.
- A stream is received only by those who watch it, and shows who they are. It can move to a window of its own or picture-in-picture, and its sound has a volume apart from the person's voice. Both go up to 200%, for quiet microphones.
- A clock on every room, also in the list of rooms, that shows how long it has been open.
- Pages that stay open for days, as in the desktop app, bring in a new version of the web app by themselves once the server was updated.
- Short sounds when someone joins, leaves, mutes or starts sharing, with a switch to turn them off.
- Calls that get through networks which block UDP, over the TURN server built into the backend. Where no media connection is possible at all, voices still get through, over the WebSocket. See [Voice tunnel](#voice-tunnel).
- Accounts with password reset, changing email and password, two-step sign-in with an authenticator app, a list of signed-in devices, and deletion.
- Profile pictures: upload an image (cropped to a 256×256 square in the browser) or use any https image link, such as a CDN, Gravatar or GitHub.
- English and Vietnamese interface. The first visit follows the browser language, and the choice is saved. Verification emails are sent in the language the interface was in.
- A public home page at `/` that introduces the project and links to the latest desktop release.

## Repository layout

pnpm monorepo:

| Folder | Package | Contents |
|---|---|---|
| `packages/core` | `@drgn/core` | Shared code with no UI: protobuf types, auth REST client, WebSocket gateway, WebRTC (`media/link.ts`), simulcast plans (`media/layers.ts`), session store, and the contract with the desktop app (`desktop.ts`) |
| `apps/web` | `@drgn/web` | React 19 + Mantine 9 + Tailwind CSS 4 interface, self-hosted Google Sans |
| `apps/desktop` | `@drgn/desktop` | Electron shell: loads the web app from the server, adds global shortcuts, screen capture at a steady 60 FPS, a screen/window picker, updates and a tray icon |
| `apps/mobile` | `@drgn/mobile` | React Native app for Android and iOS, see [its README](apps/mobile/README.md) |
| `e2e` | `@drgn/e2e` | Tests of the whole app with the real backend, see [its README](e2e/README.md) |
| `native/voice-dsp` | | C++ audio filter (RNNoise, voice gate) built to WebAssembly |
| `native/deep-filter` | | DeepFilterNet (Rust) built to WebAssembly |
| `native/screen-capture` | | C++ screen capture for the Windows app (Desktop Duplication, all on the GPU) |

## Routes

| Path | Page |
|---|---|
| `/` | Home page: what drgn voice is, with the desktop download first. Needs no sign-in. |
| `/app` | The app: sign-in, then the lobby. |
| `/app/<code>` | The app, inviting the user into the room with that code. While in a room, the address bar always shows its link. |

Moving between `/` and `/app` is a normal page load, so a call never keeps running behind a page that does not show it. The desktop app skips the home page and opens `/app`.

## Running the web app

```sh
pnpm install
pnpm dev        # http://localhost:5173, proxies /api and /ws to API_URL (default http://localhost:8080)
```

Start the backend first (see the `drgn-voice-api` README).

## Desktop app

The app opens a server fixed at build time, so users have nothing to configure. Set the address in `apps/desktop/.env` (template in `.env.example`):

```sh
DRGN_SERVER=https://voice.example.com
```

Use the same address people open in a browser. A `DRGN_SERVER` environment variable at build time takes precedence over the `.env` file.

```sh
pnpm dev               # web on :5173
pnpm dev:desktop       # Electron pointed at :5173 (override with DRGN_URL, unpackaged builds only)
pnpm build:desktop     # installers in apps/desktop/release (Windows: NSIS, macOS: dmg, Linux: deb, rpm and pacman)
```

Electron shares cookies, the WebSocket and WebRTC with the web app because it opens the server's own page. What the desktop app adds:

- Push-to-talk, mute and deafen while another app has focus (a system-wide keyboard/mouse hook through `uiohook-napi`, which only observes and never blocks keys). Keys are chosen in the settings; middle and side mouse buttons (Mouse 3/4/5) work too. Linux under Wayland does not allow this.
- On Windows, whole screens are captured by `native/screen-capture` instead of the browser engine: it paces frames evenly and keeps them on the GPU up to the encoder. When the whole picture changes at once, it starts soft and gets its detail within a fifth of a second, because the one huge frame that encoders make of it otherwise freezes the stream, or loses the connection's bandwidth for seconds. It is used when the GPU encodes the stream and drives the shared screen; windows, and everything else, go through the browser engine.
- `drgn://join/<code>` links open the app and ask to join that room.
- Updates. The app asks GitHub for a newer release at the start and every few hours, downloads it, and offers to restart. Otherwise it installs when the app is quit.
- A window for choosing the screen or window to share. On Windows it can include system audio.
- Closing the window minimizes the app to the tray and the call continues. Quit from the tray menu.
- If the server cannot be reached at launch, an error page retries every 10 seconds.
- Menus, the tray and the offline page follow the system language (English or Vietnamese).

Security: `contextIsolation`, `sandbox`, no Node in the page. The page may only navigate within the server's origin (other links open in the browser). Microphone, camera, screen capture and notification permissions are granted to that origin only.

## Releases

Pushing a tag such as `v0.2.0` runs [`.github/workflows/release.yml`](.github/workflows/release.yml), which builds the installers on Windows, macOS and Linux and publishes them as a GitHub release. The tag becomes the app version.

Before the first release, set the repository variable `DRGN_SERVER` (Settings → Secrets and variables → Actions → Variables) to the server's https address.

Installed apps find the new version through the `latest*.yml` files in the release. Anyone still on a version without updates (1.0.2 and earlier) has to install the next one by hand once.

### Signing

Without certificates everything still builds, but Windows SmartScreen and macOS Gatekeeper warn before the first start, and the macOS app can only announce an update and open the download page. With these repository secrets the workflow signs:

| Secret | Value |
|---|---|
| `WIN_CSC_LINK`, `WIN_CSC_KEY_PASSWORD` | Windows code signing certificate (.pfx in base64) and its password |
| `MAC_CSC_LINK`, `MAC_CSC_KEY_PASSWORD` | "Developer ID Application" certificate (.p12 in base64) and its password |
| `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` | Apple account for notarization |

The Android app needs a key you create yourself; see [apps/mobile](apps/mobile/README.md#an-android-app-to-hand-out).

Release files keep the same names in every version (`drgn-voice-setup.exe`, `drgn-voice-mac-arm64.dmg`, `drgn-voice-mac-x64.dmg`, `drgn-voice-linux.deb`, `drgn-voice-linux.rpm`, `drgn-voice-linux.pacman`). GitHub serves `https://github.com/<repo>/releases/latest/download/<file>` from the newest release, so the home page and the links above always point at the latest build without any change. The release is published only when all three platforms built and each Linux package installed cleanly in a container of its distribution (Ubuntu, Debian, Fedora, openSUSE, Arch), so no "latest" link ever breaks.

On Linux: `sudo apt install ./drgn-voice-linux.deb`, `sudo dnf install ./drgn-voice-linux.rpm` (or `zypper install`), or `sudo pacman -U drgn-voice-linux.pacman`.

To point the home page at a fork, build the web app with `VITE_RELEASES_REPO=owner/name` (and `VITE_API_REPO` for the server repository link).

## Encryption

In an encrypted room every audio and video frame is encrypted with AES-GCM on the sender's device, before it is packetized (`packages/core/src/media/e2ee.ts`). The key is made in the browser of whoever creates the room. Someone without the whole link cannot join, and the server cannot let them in.

What this does not hide from the server: who is in which room and when, names, who speaks (for the ring around the picture), and the size and timing of packets. And as with any web app, the server delivers the code that encrypts, so it protects against a server that is read or recorded, not against one that hands out altered code.

It needs a browser with `RTCRtpScriptTransform`. The mobile app cannot join encrypted rooms yet.

## Voice tunnel

When no media connection comes up within a few seconds, or one is lost, the web and desktop apps send and receive voices over the WebSocket instead (`apps/web/src/media/tunnel`). The panel then says "Voice only", as cameras and screen sharing need a media connection. The app keeps trying to get one in the background and switches back by itself.

The voice is a little later than usual: a WebSocket stops while a lost packet is sent again, so 60 ms or more are kept in reserve, depending on the network. After a stop the voice hurries until it is on time again.

It needs a browser with WebCodecs for Opus: Chrome and Edge, Firefox on computers, Safari from version 26. The mobile app cannot do it yet.

## Being away

Speaking, muting, moving the mouse or pressing a key in the app, and watching someone's stream all count as being there (`apps/web/src/features/useActivity.tsx`). After 14 minutes without any of it the app asks, with a sound, and a minute later the server takes the person out. The lobby then offers the way back. Whoever shares their screen stays.

A web page cannot see what happens in other programs, so someone who plays a game and only listens in a browser tab is asked. The desktop app also looks at how long the keyboard and mouse have been idle, in any program. It passes on that number only, and only while in a room.

## Translations

Strings live in `apps/web/src/i18n`: `en.ts` defines every key, and `vi.ts` must match its shape, so TypeScript reports any missing translation. Components read strings with the `useT()` hook. Code outside components (stores, notifications) calls `t()` when it needs the text. `@drgn/core` returns structured errors (`RequestError`, `ConnectionError`, password rule ids) rather than text, and the web app translates them in `i18n/errors.ts`.

To add a language: copy `vi.ts`, translate it, and register it in `i18n/index.ts`. The server also needs an entry in `emailTexts` (`internal/auth/verify.go` in the API repository) for verification emails.

## Commands

| Command | What it does |
|---|---|
| `pnpm build` | Type-checks and builds the web app into `apps/web/dist` |
| `pnpm typecheck` | Type-checks all packages |
| `pnpm lint` | oxlint |
| `pnpm test` | Unit tests of `packages/core` and `apps/web` |
| `pnpm e2e` | End-to-end tests in a browser (needs Go and the backend repository, see [e2e](e2e/README.md)) |
| `pnpm proto` | Regenerates `packages/core/src/proto/voice_pb.ts` from the backend's `voice.proto` (needs `protoc`) |
| `pnpm dsp` | Rebuilds the audio filter to WebAssembly (needs Emscripten `emcc`); the output, `apps/web/src/media/dsp/voice-dsp.wasm`, is committed |
| `pnpm deep-filter` | Rebuilds DeepFilterNet to WebAssembly (needs git and Rust with the target `wasm32-unknown-unknown`); the output in `apps/web/src/media/deep-filter` is committed |

## Notes

- Outside `localhost`, the microphone, camera and screen sharing only work over HTTPS (in browsers and in the desktop app).
- The web app only receives the push-to-talk key while its tab is focused. Use the desktop app to receive it everywhere.
- If a game or app runs as Administrator, Windows hides its key presses from the hook. Run drgn voice as Administrator too in that case. On macOS, grant the app Accessibility permission.
- Shared audio never contains drgn voice's own sound (voices in the room, other people's screen audio), so there is no echo or feedback loop when two people share at once. The app requests `restrictOwnAudio` and checks the captured track. If the browser cannot honor it when sharing a whole screen or window, the app drops the audio and tells the presenter. Sharing a tab only captures that tab's audio. In the desktop app, system audio is available on Windows only.
- While sharing, "Change source" switches to another screen or window without stopping the stream. Cancelling the picker keeps the current source.
- Profile picture links are loaded directly by each viewer's browser (the page's CSP allows `https:` images), with no referrer. An image that stops loading falls back to the user's initials.
- `@mediapipe/tasks-vision` (camera backgrounds) is pinned to 0.10.34 on purpose: later versions send usage statistics to Google. Look for that before updating it.
- DeepFilterNet (MIT or Apache-2.0) and its model add about 11 MB, downloaded only by those who turn it on. The app measures how long it takes and stays with RNNoise on computers that are too slow.
