import "dotenv/config";

import { decode } from "next-auth/jwt";

import { createServer } from "node:http";
import { WebSocketServer } from "ws";

import { participantFor } from "@/realtime/storage/participant";
import { openSession } from "@/realtime/storage/session";

/**
 * The realtime room, for local development only.
 *
 * **Why this exists.** `@vercel/functions`' `experimental_upgradeWebSocket`
 * reads `ctx.upgradeWebSocket` off a context the Vercel runtime injects and
 * throws without one — confirmed in its source, not inferred. `next dev` does
 * not provide one and `vercel dev` shells out to `next dev`, so the upgrade
 * cannot happen on a laptop at all. Without this, every one of Phase 17's
 * remaining steps would only be verifiable on a preview deployment.
 *
 * **What is duplicated, and what is not.** Only the upgrade. Presence,
 * ordering, relay, locks and redaction are `openSession`, and the role comes
 * from `participantFor` — the same function the route uses, which is the one
 * thing that must not differ, because a local server with its own idea of
 * permissions would let you test a model nobody deploys.
 *
 * **Never runs in production.** It is a script, not a route: nothing imports
 * it, `next build` does not see it, and the deployed app answers on
 * `/api/rooms/[designId]` instead.
 */

const PORT = Number(process.env.REALTIME_DEV_PORT ?? 3100);

/**
 * The session cookie, read with Auth.js's own decoder rather than a
 * hand-rolled one.
 *
 * This is the one place the local server has to know something the route got
 * for free — `currentUser()` needs a Next request context, and there is not one
 * here. Using the library's `decode` keeps it to the cookie name and the secret
 * rather than a second understanding of the token format.
 *
 * The name matches what Auth.js writes: `__Secure-` prefixed over HTTPS, bare
 * otherwise. Local dev is HTTP, so the bare one is what shows up — both are
 * tried anyway, because getting this wrong looks exactly like being logged out.
 */
const COOKIE_NAMES = ["authjs.session-token", "__Secure-authjs.session-token"];

const sessionUserId = async (cookieHeader: string | undefined): Promise<string | null> => {
  const secret = process.env.AUTH_SECRET;
  if (cookieHeader === undefined || secret === undefined) return null;

  const jar = new Map(
    cookieHeader.split(";").map((pair) => {
      const [name, ...rest] = pair.trim().split("=");
      return [name ?? "", decodeURIComponent(rest.join("="))];
    }),
  );

  for (const name of COOKIE_NAMES) {
    const token = jar.get(name);
    if (token === undefined) continue;
    try {
      const payload = await decode({ token, secret, salt: name });
      const id = payload?.sub;
      if (typeof id === "string") return id;
    } catch {
      // A token this secret cannot open is not a session. Try the other name.
    }
  }
  return null;
};

/** `/rooms/<designId>`, matching the route's shape so the client differs only in host. */
const designIdFrom = (url: string | undefined): string | null => {
  const path = new URL(url ?? "/", "http://localhost").pathname;
  const match = /^\/rooms\/([^/]+)$/.exec(path);
  return match?.[1] ?? null;
};

const server = createServer((_request, response) => {
  response.writeHead(426, { "content-type": "text/plain" });
  response.end("This port serves WebSocket upgrades only.");
});

const sockets = new WebSocketServer({ noServer: true });

server.on("upgrade", (request, socket, head) => {
  const refuse = (status: string) => {
    socket.write(`HTTP/1.1 ${status}\r\n\r\n`);
    socket.destroy();
  };

  void (async () => {
    const designId = designIdFrom(request.url);
    if (designId === null) return refuse("404 Not Found");

    // The same order the route checks in, so a refusal here means what a
    // refusal there would.
    const userId = await sessionUserId(request.headers.cookie);
    if (userId === null) return refuse("401 Unauthorized");

    const self = await participantFor(designId, userId);
    if (self === null) return refuse("404 Not Found");

    sockets.handleUpgrade(request, socket, head, (ws) => {
      // Synchronously, all of it. `openSession` returns before the join has
      // finished precisely so the listener can go on now — a client sends
      // `resume` the instant the handshake completes, and a frame that arrives
      // before `ws` has a listener is dropped, not queued.
      const session = openSession(
        designId,
        self,
        {
          send: (data) => {
            ws.send(data);
          },
          isOpen: () => ws.readyState === ws.OPEN,
        },
        // Same question the upgrade asked, asked again — see the route.
        () => participantFor(designId, userId),
      );

      ws.on("message", (data: Buffer | string) => {
        void session.receive(typeof data === "string" ? data : data.toString());
      });
      ws.on("close", () => void session.close());
      ws.on("error", () => void session.close());

      console.log(`joined ${designId} as ${self.role} (${self.name ?? self.userId})`);
    });
  })();
});

server.listen(PORT, () => {
  console.log(
    `realtime (dev only) listening on ws://localhost:${PORT.toString()}/rooms/<designId>`,
  );
});
