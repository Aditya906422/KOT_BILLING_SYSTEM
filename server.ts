import { createServer } from "http";
import { parse } from "url";
import next from "next";
import { WebSocketServer, WebSocket } from "ws";
import type { KdsBroadcastEvent } from "./src/lib/ws-broadcast";

const dev = process.env.NODE_ENV !== "production";
const hostname = process.env.HOSTNAME || "localhost";
const port = parseInt(process.env.PORT || "3000", 10);

const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

app.prepare().then(() => {
  const server = createServer((req, res) => {
    const parsedUrl = parse(req.url || "/", true);
    handle(req, res, parsedUrl);
  });

  const wss = new WebSocketServer({ noServer: true });

  wss.on("connection", (ws: WebSocket) => {
    ws.send(
      JSON.stringify({
        type: "CONNECTED",
        timestamp: new Date().toISOString(),
      })
    );
  });

  server.on("upgrade", (request, socket, head) => {
    const { pathname } = parse(request.url || "/");
    if (pathname === "/ws/kds") {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit("connection", ws, request);
      });
    } else {
      socket.destroy();
    }
  });

  globalThis.__kdsBroadcast = (event: KdsBroadcastEvent) => {
    const payload = JSON.stringify(event);
    wss.clients.forEach((client) => {
      if (client.readyState === WebSocket.OPEN) {
        client.send(payload);
      }
    });
  };

  server.listen(port, () => {
    console.log(
      `> KOT Billing System ready on http://${hostname}:${port} (WS: ws://${hostname}:${port}/ws/kds)`
    );
  });
});
