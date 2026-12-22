# drgn voice

Voice rooms with push-to-talk, AI noise suppression, camera, and screen sharing up to 2K at 60 FPS. It runs in the browser and as a desktop app (Electron), in English and Vietnamese.

The backend lives in a separate repository: [drgn-voice-api](https://github.com/kmbigdragon/drgn-voice-api).

**Download the desktop app:** [Windows](https://github.com/kmbigdragon/drgn-voice/releases/latest/download/drgn-voice-setup.exe) · [macOS (Apple silicon)](https://github.com/kmbigdragon/drgn-voice/releases/latest/download/drgn-voice-mac-arm64.dmg) · [macOS (Intel)](https://github.com/kmbigdragon/drgn-voice/releases/latest/download/drgn-voice-mac-x64.dmg) · Linux: [Debian/Ubuntu (.deb)](https://github.com/kmbigdragon/drgn-voice/releases/latest/download/drgn-voice-linux.deb), [Fedora/openSUSE (.rpm)](https://github.com/kmbigdragon/drgn-voice/releases/latest/download/drgn-voice-linux.rpm), [Arch (pacman)](https://github.com/kmbigdragon/drgn-voice/releases/latest/download/drgn-voice-linux.pacman) · [all releases](https://github.com/kmbigdragon/drgn-voice/releases)

## Features

- Voice rooms that anyone can create, with an optional password. A room closes when its last member leaves.
- Every room has a 6-character code (`[A-Za-z0-9]`) and a link, `/app/<code>`. Opening the link, or typing the code in the lobby, asks to join that room.
- Push-to-talk on any key or mouse button, or voice activity with an adjustable threshold.
- Noise suppression with RNNoise compiled to WebAssembly, running on the user's device.
- Camera up to 1440p60 and screen sharing up to 1440p60, sent as simulcast layers so each viewer gets what their network can carry. H.264 or AV1, hardware encoded where available.
- Profile pictures: upload an image (cropped to a 256×256 square in the browser) or use any https image link, such as a CDN, Gravatar or GitHub.
- English and Vietnamese interface. The first visit follows the browser language, and the choice is saved. Verification emails are sent in the language the interface was in.
- A public home page at `/` that introduces the project and links to the latest desktop release.

## Repository layout

pnpm monorepo:

| Folder | Package | Contents |
|---|---|---|
| `packages/core` | `@drgn/core` | Shared code with no UI: protobuf types, auth REST client, WebSocket gateway, WebRTC (`media/link.ts`), simulcast plans (`media/layers.ts`), session store, and the contract with the desktop app (`desktop.ts`) |
| `apps/web` | `@drgn/web` | React 19 + Mantine 9 + Tailwind CSS 4 interface, self-hosted Google Sans |
| `apps/desktop` | `@drgn/desktop` | Electron shell: loads the web app from the server, adds global push-to-talk, a screen/window picker and a tray icon |
| `native/voice-dsp` | | C++ audio filter (RNNoise, voice gate) built to WebAssembly |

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

- Push-to-talk while another app has focus (a system-wide keyboard/mouse hook through `uiohook-napi`, which only observes and never blocks keys). Middle and side mouse buttons (Mouse 3/4/5) work too.
- A window for choosing the screen or window to share. On Windows it can include system audio.
- Closing the window minimizes the app to the tray and the call continues. Quit from the tray menu.
- If the server cannot be reached at launch, an error page retries every 10 seconds.
- Menus, the tray and the offline page follow the system language (English or Vietnamese).

Security: `contextIsolation`, `sandbox`, no Node in the page. The page may only navigate within the server's origin (other links open in the browser). Microphone, camera, screen capture and notification permissions are granted to that origin only.

## Releases

Pushing a tag such as `v0.2.0` runs [`.github/workflows/release.yml`](.github/workflows/release.yml), which builds the installers on Windows, macOS and Linux and publishes them as a GitHub release. The tag becomes the app version.

Before the first release, set the repository variable `DRGN_SERVER` (Settings → Secrets and variables → Actions → Variables) to the server's https address.

Release files keep the same names in every version (`drgn-voice-setup.exe`, `drgn-voice-mac-arm64.dmg`, `drgn-voice-mac-x64.dmg`, `drgn-voice-linux.deb`, `drgn-voice-linux.rpm`, `drgn-voice-linux.pacman`). GitHub serves `https://github.com/<repo>/releases/latest/download/<file>` from the newest release, so the home page and the links above always point at the latest build without any change. The release is published only when all three platforms built and each Linux package installed cleanly in a container of its distribution (Ubuntu, Debian, Fedora, openSUSE, Arch), so no "latest" link ever breaks.

On Linux: `sudo apt install ./drgn-voice-linux.deb`, `sudo dnf install ./drgn-voice-linux.rpm` (or `zypper install`), or `sudo pacman -U drgn-voice-linux.pacman`.

To point the home page at a fork, build the web app with `VITE_RELEASES_REPO=owner/name` (and `VITE_API_REPO` for the server repository link).

## Translations

Strings live in `apps/web/src/i18n`: `en.ts` defines every key, and `vi.ts` must match its shape, so TypeScript reports any missing translation. Components read strings with the `useT()` hook. Code outside components (stores, notifications) calls `t()` when it needs the text. `@drgn/core` returns structured errors (`RequestError`, `ConnectionError`, password rule ids) rather than text, and the web app translates them in `i18n/errors.ts`.

To add a language: copy `vi.ts`, translate it, and register it in `i18n/index.ts`. The server also needs an entry in `emailTexts` (`internal/auth/verify.go` in the API repository) for verification emails.

## Commands

| Command | What it does |
|---|---|
| `pnpm build` | Type-checks and builds the web app into `apps/web/dist` |
| `pnpm typecheck` | Type-checks all three packages |
| `pnpm lint` | oxlint |
| `pnpm proto` | Regenerates `packages/core/src/proto/voice_pb.ts` from the backend's `voice.proto` (needs `protoc`) |
| `pnpm dsp` | Rebuilds the audio filter to WebAssembly (needs Emscripten `emcc`); the output, `apps/web/src/media/dsp/voice-dsp.wasm`, is committed |

## Notes

- Outside `localhost`, the microphone, camera and screen sharing only work over HTTPS (in browsers and in the desktop app).
- The web app only receives the push-to-talk key while its tab is focused. Use the desktop app to receive it everywhere.
- If a game or app runs as Administrator, Windows hides its key presses from the hook. Run drgn voice as Administrator too in that case. On macOS, grant the app Accessibility permission.
- Shared audio never contains drgn voice's own sound (voices in the room, other people's screen audio), so there is no echo or feedback loop when two people share at once. The app requests `restrictOwnAudio` and checks the captured track. If the browser cannot honor it when sharing a whole screen or window, the app drops the audio and tells the presenter. Sharing a tab only captures that tab's audio. In the desktop app, system audio is available on Windows only.
- While sharing, "Change source" switches to another screen or window without stopping the stream. Cancelling the picker keeps the current source.
- Profile picture links are loaded directly by each viewer's browser (the page's CSP allows `https:` images), with no referrer. An image that stops loading falls back to the user's initials.
- The app has no auto-update and is not code-signed yet (Windows SmartScreen and macOS Gatekeeper warn on first launch).
