# haraka-plugin-jitsi

[![Test][ci-img]][ci-url] [![Cover][cov-img]][cov-url] [![Qlty][qlty-img]][qlty-url]

Jitsi video calls for [Haraka](https://haraka.github.io) v4 booking pages. When someone books a meeting on one of your
public booking pages, the confirmation and the invitation carry a link to a video call, and only the booking's owner,
signed in to Haraka, can host it.

Works with [Jitsi as a Service (JaaS) by 8x8](https://jaas.8x8.vc), a hosted Jitsi, or a Jitsi Meet you run yourself.

## INSTALL

Haraka v4.0.0-alpha.18 or later (it needs the video call provider interface that release adds).

```sh
cd /path/to/haraka
npm install haraka-plugin-jitsi haraka@next
echo "jitsi" >> config/plugins
```

Name `haraka` too: until 4.0.0 is out, npm resolves the plugin's `haraka` dependency to `4.0.0-dev.0`, which sorts
above every alpha and has no video call provider interface.

## JaaS by 8x8

1. Sign up at https://jaas.8x8.vc. The free tier covers up to 25 monthly active users.
2. In the console, open **API Keys** and choose **Add API Key**. The console makes the key pair and downloads it: a
   private key (`<name>.pk`) and a public key (`<name>.pub`). To use your own pair instead, upload the public half
   ([8x8's guide](https://developer.8x8.com/jaas/docs/api-keys-generate-add)).
3. Note two values from that page: the **App ID** (`vpaas-magic-cookie-...`) and the key's **ID**, the full
   `vpaas-magic-cookie-.../<short id>` in the ID column. The key's title is only a label; Haraka needs the ID.
4. Put the private key where Haraka can read it and nothing else can (`chmod 600`, owned by the Haraka user), then
   `config/jitsi.ini`:
   ```ini
   [main]
   mode = jaas
   app_id = vpaas-magic-cookie-...     ; the App ID from the console
   kid = vpaas-magic-cookie-.../...    ; the key's full ID
   private_key = ${file:/srv/haraka/config/jitsi.pk}
   ```
5. Turn off **Allow meeting participants to join unauthenticated** at the top of the API Keys page. Every visitor
   arrives with a token Haraka signed, so this leaves rooms closed to anyone else.
6. Restart Haraka, open a booking page in webmail (Settings → Booking pages) and tick **Video call**.

## Self-hosted Jitsi

Run Jitsi Meet with JWT authentication ([the Docker guide](https://jitsi.github.io/handbook/docs/devops-guide/devops-guide-docker)):
`ENABLE_AUTH=1`, `AUTH_TYPE=jwt`, `ENABLE_GUESTS=0`, and your own `JWT_APP_ID` and `JWT_APP_SECRET`.

```ini
[main]
mode = self-hosted
base_url = https://meet.example.com
app_id = my_app_id
app_secret = ${file:/srv/haraka/config/jitsi.secret}
```

## How it works

A Jitsi room exists when someone joins it with a token, so there is nothing to create. This plugin provides Haraka's
`video.provider` service; the booking engine does the rest:

- Each booking gets its own room, named after the page and the booking.
- The links in the event, the invitation and the confirmation page are Haraka's own routes. Haraka checks them
  before this plugin is asked for anything: a visitor's link works only while the booking exists and around its time
  (15 minutes before to 1 hour after); the host link needs the booking's owner to be signed in to Haraka.
- Only then does the plugin sign a token that lasts ten minutes. The host's token carries the moderator right; a
  visitor's never does. Nobody who only has a link can take a room over.
- The token carries a display name, nothing else: no email address, no avatar.

`config check` refuses a `jitsi.ini` it cannot use (a missing key, or a self-hosted setup without a secret). A second
video provider plugin on the same server fails the start, naming both.

## When a call will not open

The browser console of the meeting page says why:

- `JWT error: Invalid signature`: `kid` is not the ID of the key whose private half is in `private_key`.
- A visitor sees "not open yet" or "has ended": Haraka's window is 15 minutes before the start to 1 hour after the end.
- A host sees the sign-in page: the host link needs a webmail session as the page's owner.

## Links

- [Haraka v4](https://github.com/haraka/Haraka/tree/v4)
- [Booking pages and the video provider interface](https://github.com/haraka/Haraka/blob/v4/docs/guide/plugins/writing.md)

[ci-img]: https://github.com/haraka/haraka-plugin-jitsi/actions/workflows/ci.yml/badge.svg
[ci-url]: https://github.com/haraka/haraka-plugin-jitsi/actions/workflows/ci.yml
[cov-img]: https://codecov.io/github/haraka/haraka-plugin-jitsi/coverage.svg
[cov-url]: https://codecov.io/github/haraka/haraka-plugin-jitsi
[qlty-img]: https://qlty.sh/gh/haraka/projects/haraka-plugin-jitsi/maintainability.svg
[qlty-url]: https://qlty.sh/gh/haraka/projects/haraka-plugin-jitsi
