# End-to-end tests

The whole app in a real browser against the real server: accounts, rooms, media that really arrives, encryption, and a network that only lets the relay through.

```sh
pnpm build        # the tests use apps/web/dist
pnpm e2e
pnpm e2e rooms    # only files whose name contains "rooms"
```

Needs Go and the backend repository, next to this one as `../drgn-voice-api` or wherever `DRGN_API_DIR` says. The tests build and start their own server on port 8099 with an empty database in `e2e/.server`; it does not touch any other one. Emails are written to its log, where the tests read their codes.

The browser is an installed one, Edge on Windows and Chrome elsewhere (`E2E_CHANNEL` picks another), because Playwright's own Chromium has no H.264. Its camera, microphone and screen are made up, so nothing of the computer is captured.

`app.ts` has what every test needs: `user('Alice')` returns a signed-in user on a page of their own, with helpers for rooms and for measuring received media.
