# drgn voice for Android and iOS

A React Native (Expo) app on top of `packages/core`, the same code that signs in, talks to the server and sets up the media connections on the web. In rooms it has the microphone, camera, deafen, loudspeaker or earpiece, invites, and it shows other people's screen shares. A call goes on while the app is in the background.

Not in the app yet: sharing the phone's screen, end-to-end encrypted rooms (it says so when you pick one), noise suppression beyond the phone's own, and account settings. Those are on the web.

## Running it

It has native code, so Expo Go cannot run it. You need Android Studio (with its SDK) for Android, and a Mac with Xcode for iOS.

```sh
cp .env.example .env    # set EXPO_PUBLIC_DRGN_SERVER
pnpm install
pnpm --filter @drgn/mobile android    # builds, installs on a connected phone or emulator, and runs it
pnpm --filter @drgn/mobile ios
```

`EXPO_PUBLIC_DRGN_SERVER` is the address people open in a browser, fixed into the build. It has to be reachable from the phone: `localhost` is the phone itself. For a backend on your computer, use the computer's address in the local network, e.g. `http://192.168.1.20:8080`, and start the backend with `PUBLIC_IP` set to the same address. Release builds only connect over https.

`android/` and `ios/` are generated from `app.config.ts` and not committed. Change the config, not the generated files.

## An Android app to hand out

Android only installs an update that is signed with the same key as the installed app, so create one key and keep it, with its password, somewhere safe:

```sh
keytool -genkeypair -keystore release.keystore -alias drgn -keyalg RSA -keysize 4096 -validity 10000
```

Add these repository secrets (Settings → Secrets and variables → Actions). From then on, every release contains `drgn-voice.apk`:

| Secret | Value |
|---|---|
| `ANDROID_KEYSTORE` | the file in base64: `base64 -w0 release.keystore` |
| `ANDROID_KEYSTORE_PASSWORD` | its password |
| `ANDROID_KEY_ALIAS` | `drgn` |

Without them the release has no Android app. The APK that CI attaches to every run is for trying a change: it is signed with a debug key that everybody has.

For iPhones, Apple only allows TestFlight and the App Store, with a paid developer account: open `ios/` in Xcode after `pnpm --filter @drgn/mobile ios` and archive it there.

## How it works

| File | |
|---|---|
| `src/voice.ts` | The call: joining, microphone, camera, what to watch, and getting back in after a network drop |
| `src/screens/` | Sign-in, the room list, the room |
| `src/strings.ts` | Texts in English and Vietnamese, following the phone's language |
| `src/invite.ts` | `drgn://join/<code>` links and pasted ones |
| `modules/call-service` | Android foreground service, without which Android silences the microphone in the background |

`metro.config.js` gives the whole app one copy of React: the web app uses a newer one than React Native supports.
