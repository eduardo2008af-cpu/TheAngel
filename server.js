// swncde relay: lets the Mac and iPad reach each other on Wi-Fi that blocks
// device-to-device traffic. Both connect OUT to this server over WebSocket
// (normal HTTPS port when behind a TLS proxy), and it pipes bytes between them.
//
// It never sees the screen or typing: the apps run their own pairing-code TLS
// end-to-end through the pipe. The room name is derived from the pairing key,
// so only devices with the code can find each other.
//
//   GET /r/<room>?role=host    the Mac waits here (one socket per future iPad)
//   GET /r/<room>?role=client  an iPad; paired with a waiting Mac, or waits 15 s
//
// Run: PORT=8080 node server.js

const http = require("http");
const { WebSocketServer } = require("ws");

const PORT = Number(process.env.PORT || 8080);
const CLIENT_WAIT_MS = 15_000;
const MAX_WAITING_HOSTS_PER_ROOM = 4;
const MAX_ROOMS = 1000;

// room -> { hosts: [ws], clients: [ws] }
const rooms = new Map();

const server = http.createServer((req, res) => {
  res.writeHead(req.url === "/health" ? 200 : 404, { "content-type": "text/plain" });
  res.end(req.url === "/health" ? "ok\n" : "not found\n");
});
const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 * 1024, perMessageDeflate: false });

server.on("upgrade", (req, socket, head) => {
  const url = new URL(req.url, "http://x");
  const match = url.pathname.match(/^\/r\/([0-9a-f]{32})$/);
  const role = url.searchParams.get("role");
  if (!match || (role !== "host" && role !== "client")) {
    socket.destroy();
    return;
  }
  if (!rooms.has(match[1]) && rooms.size >= MAX_ROOMS) {
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => join(match[1], role, ws));
});

function room(id) {
  let r = rooms.get(id);
  if (!r) rooms.set(id, (r = { hosts: [], clients: [] }));
  return r;
}

function forget(id, ws) {
  const r = rooms.get(id);
  if (!r) return;
  r.hosts = r.hosts.filter((x) => x !== ws);
  r.clients = r.clients.filter((x) => x !== ws);
  if (!r.hosts.length && !r.clients.length) rooms.delete(id);
}

function join(id, role, ws) {
  ws._socket.setNoDelay(true);
  const r = room(id);
  ws.on("close", () => forget(id, ws));
  ws.on("error", () => ws.terminate());

  const others = role === "host" ? r.clients : r.hosts;
  const peer = others.shift();
  if (peer) return pipe(id, ws, peer);

  if (role === "host") {
    if (r.hosts.length >= MAX_WAITING_HOSTS_PER_ROOM) r.hosts.shift().close();
    r.hosts.push(ws);
  } else {
    r.clients.push(ws);
    setTimeout(() => {
      if (r.clients.includes(ws)) ws.close(4004, "mac not online");
    }, CLIENT_WAIT_MS);
  }
  // Keep idle waiting sockets alive through NATs and proxies.
  ws._ping = setInterval(() => ws.ping(), 20_000);
  ws.on("close", () => clearInterval(ws._ping));
}

function pipe(id, a, b) {
  forget(id, a);
  forget(id, b);
  clearInterval(a._ping);
  clearInterval(b._ping);
  // Tell both sides they're linked, then pass every binary message through.
  a.send("paired");
  b.send("paired");
  for (const [from, to] of [[a, b], [b, a]]) {
    from.on("message", (data, isBinary) => {
      if (isBinary && to.readyState === to.OPEN) to.send(data, { binary: true });
    });
    from.on("close", () => to.close());
  }
  a._ping = setInterval(() => { a.ping(); b.ping(); }, 20_000);
  a.on("close", () => clearInterval(a._ping));
  console.log(new Date().toISOString(), "paired a Mac and iPad");
}

server.listen(PORT, () => console.log(`swncde relay on :${PORT}`));
