# swncde relay

Lets the swncde Mac and iPad apps reach each other when they're on different networks
(different places, guest/hotel Wi-Fi that blocks devices from seeing each other).

Both apps connect **out** to this server over a WebSocket, and it passes bytes between them.
It never sees the screen or typing: the apps run their own pairing-code TLS end to end through
the pipe, and the server only learns a random room ID derived from the pairing key.

- `GET /r/<room>?role=host` — the Mac waits here.
- `GET /r/<room>?role=client` — an iPad; linked to a waiting Mac, or closed after 15 s.
- `GET /health` — returns `ok`.

## Run locally

```bash
npm ci
PORT=8080 node server.js
```

## Deploy on Render

`render.yaml` describes the service. In Render: **New → Blueprint**, connect this GitHub repo,
and apply. Every push to `main` redeploys. The service URL `https://<name>.onrender.com`
becomes `wss://<name>.onrender.com` in the apps' `SWNCDE_RELAY_URL` build setting.
