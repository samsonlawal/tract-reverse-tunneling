const net = require("net");
const TunnelServer = net.createServer();
const publicWebServer = net.createServer();
const dataServer = net.createServer();

const activeTunnels = new Map();
const pendingRequests = new Map();
const crypto = require("crypto");

// Tunnel Server Event Listener:
// listen to the inital saerver connections and then uses the
// provided port number and protocol to create a tunnel to the client
TunnelServer.on("connection", (socket) => {
  const tunnelId = crypto.randomBytes(4).toString("hex");
  const url = `http://${tunnelId}.localhost:8080`;

  activeTunnels.set(tunnelId, {
    id: tunnelId,
    socket: socket,
    path: url,
    createdAt: Date.now(),
  });

  // sends the intial data read in once to the socket
  socket.write(
    JSON.stringify({ id: tunnelId, url: `http://${tunnelId}.localhost:8080` }) +
      "\n",
  );

  // console.log(JSON.stringify(`\x1b[1;36m${ id: tunnelId, url: `http://${tunnelId}.localhost.me:8000` }\x1b[0m`))

  socket.on("error", (error) => {
    if (error.code === "ECONNRESET") {
      console.log(`${tunnelId} disconnected abruptly`);
    } else {
      console.error(`Socket error for ${tunnelId}:`, error.message);
    }
  });

  socket.on("close", () => {
    console.log(`${tunnelId} disconnected`);
    activeTunnels.delete(tunnelId);
  });
});

// Client Server Event Listener:
// the event listener that handles connections from the public clients
// the users use port 8080 and this is the server for it.

// Reads the intitial HTTP and tunnel id and sedns notification to ____ when a request comes in and saves request in the pendingRequest map

publicWebServer.on("connection", (publicSocket) => {
  let headerBuffer = Buffer.alloc(0);

  const onHeaderData = (chunk) => {
    headerBuffer = Buffer.concat([headerBuffer, chunk]);

    // Safety guard: drop connections sending > 16KB of headers (prevents RAM abuse)
    if (headerBuffer.length > 16384) {
      publicSocket.removeListener("data", onHeaderData);
      publicSocket.end("HTTP/1.1 431 Request Header Fields Too Large\r\n\r\n");
      return;
    }

    // Wait until the full HTTP header block (\r\n\r\n) has arrived
    if (headerBuffer.includes("\r\n\r\n")) {
      // Stop listening to raw chunks—we have the complete headers now!
      publicSocket.removeListener("data", onHeaderData);

      const httpRequest = headerBuffer.toString("latin1");

      // Case-insensitive match for "Host: a1b2.localhost" (ignores port :8080)
      const hostMatch = httpRequest.match(/^host:\s*([^\r\n:]+)/im);

      if (!hostMatch) {
        publicSocket.end(
          "HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n400 Missing Host Header",
        );
        return;
      }

      const hostId = hostMatch[1].split(".")[0].toLowerCase();
      const tunnel = activeTunnels.get(hostId);

      if (!tunnel) {
        publicSocket.write(
          "HTTP/1.1 404 Not Found\r\nHost: localhost:8000\r\nConnection: close\r\n\r\n404 Not Found",
        );
        publicSocket.end();
        return;
      }

      // tunnel.socket.write(chunk)
      // const piper = publicSocket.pipe(tunnel.socket, { end: false })
      // const tunnelPiper = tunnel.socket.pipe(publicSocket)

      publicSocket.pause();
      const ticketId = crypto.randomBytes(4).toString("hex");

      pendingRequests.set(ticketId, {
        id: ticketId,
        firstChunk: chunk,
        socket: publicSocket,
        tunnel: tunnel,
        createdAt: Date.now(),
      });

      tunnel.socket.write(
        JSON.stringify({ type: "NEW_REQUEST", ticketId }) + "\n",
      );
    }
  };

  publicSocket.on("data", onHeaderData);

  publicSocket.on("error", (error) => {
    if (error.code === "ECONNRESET") {
      console.log(`Public socket disconnected abruptly`);
    } else {
      console.error(`Socket error for public socket:`, error.message);
    }
  });
});

dataServer.on("connection", (dataSocket) => {
  dataSocket.once("data", (chunk) => {
    const data = chunk.toString();
    const ticketId = data.split("\n")[0];

    const req = pendingRequests.get(ticketId);

    if (!req) {
      dataSocket.end();
      return;
    }

    pendingRequests.delete(ticketId);
    // dataSocket.write("OK\n");
    console.log("OK\n");

    dataSocket.write(req.firstChunk);
    console.log(req.firstChunk.toString());

    req.socket.pipe(dataSocket);
    dataSocket.pipe(req.socket);
  });

  dataSocket.on("error", (error) => {
    if (error.code === "ECONNRESET") {
      console.log(`Public socket disconnected abruptly`);
    } else {
      console.error(`Socket error for public socket:`, error.message);
    }
  });
});

// Server Listeners

TunnelServer.listen(4040, "127.0.0.1", () => {
  console.log("Tunnel server running on port 4040");
});

publicWebServer.listen(8080, "127.0.0.1", () => {
  console.log("Client Listener running on port 8080");
});

dataServer.listen(4041, "127.0.0.1", () => {
  console.log("Client Listener running on port 4041");
});
