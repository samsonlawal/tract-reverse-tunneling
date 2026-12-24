# tract

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](#license)
[![Node.js](https://img.shields.io/badge/node.js-raw%20net%20streams-22c55e.svg)](#prerequisites)
[![Dependencies](https://img.shields.io/badge/dependencies-0-lightgrey.svg)](#prerequisites)

A reverse-tunneling server and CLI built from scratch in Node.js using raw TCP sockets (`net`). **tract** exposes a local application behind NAT or a firewall through a public-facing HTTP listener using subdomain routing and multi-port connection multiplexing.

---

## Table of Contents

- [Architecture](#architecture)
- [Protocol & Data Flow](#protocol--data-flow)
- [Prerequisites](#prerequisites)
- [Quick Start](#quick-start)
- [CLI Usage](#cli-usage)
- [Project Files](#project-files)
- [Current Scope & Roadmap](#current-scope--roadmap)
- [Contributing](#contributing)
- [License](#license)

---

## Architecture

Instead of pushing all traffic over a single shared socket (which causes concurrent HTTP responses to interleave), `server.js` splits **control** and **data** across three TCP servers:

| Server | Port | Bind | Role |
| :--- | :--- | :--- | :--- |
| `TunnelServer` | `4040` | `127.0.0.1` | Persistent **control channel**. Registers clients in `activeTunnels`, issues subdomain URLs, and sends `NEW_REQUEST` notifications. |
| `publicWebServer` | `8080` | `127.0.0.1` | **Public entry point**. Inspects the HTTP `Host` header, pauses the visitor socket, parks the request in `pendingRequests`, and notifies the client. |
| `dataServer` | `4041` | `127.0.0.1` | **Per-request data lane**. Pairs incoming client `dataSocket` connections with parked requests via `ticketId` and pipes raw bytes end-to-end. |

```mermaid
sequenceDiagram
    participant App as Local App (:3000)
    participant Client as client.js
    participant Control as TunnelServer (:4040)
    participant Public as publicWebServer (:8080)
    participant Data as dataServer (:4041)
    participant Browser as Public Visitor

    Client->>Control: Connect (persistent outbound TCP)
    Control-->>Client: { id: "a1b2c3d4", url: "http://a1b2c3d4.localhost:8080" }

    Browser->>Public: HTTP Request (Host: a1b2c3d4.localhost:8080)
    Note over Public: Read firstChunk, pause publicSocket,<br/>save in pendingRequests[ticketId]
    Public->>Client: { type: "NEW_REQUEST", ticketId } (via :4040)

    Client->>Data: Open new dataSocket + send "<ticketId>\n" (paused)
    Client->>App: Open localAppSocket (:3000)

    Note over Data: Write saved firstChunk,<br/>pipe publicSocket <-> dataSocket
    Note over Client: Pipe dataSocket <-> localAppSocket

    Browser<<-->>App: Raw TCP bytes piped bidirectionally
```

---

## Protocol & Data Flow

1. **Client Registration (`:4040`)**
   - `client.js` opens a long-lived connection to `TunnelServer`.
   - The server assigns a 4-byte hex `tunnelId`, stores the socket in `activeTunnels`, and sends newline-delimited JSON:
     ```json
     {"id":"a1b2c3d4","url":"http://a1b2c3d4.localhost:8080"}
     ```
2. **Request Interception & Pause (`:8080`)**
   - `publicWebServer` reads the **first chunk** (`publicSocket.once("data")`) to extract the `Host` header subdomain.
   - Because `.once("data")` consumes those initial bytes, `server.js` saves `firstChunk` alongside the paused `publicSocket` inside `pendingRequests` under a generated `ticketId`, then notifies the tunnel owner on `:4040`:
     ```json
     {"type":"NEW_REQUEST","ticketId":"9f8e7d6c"}
     ```
3. **Isolated Per-Request Pipe (`:4041` ↔ `:3000`)**
   - `client.js` opens a fresh `dataSocket` to `:4041`, writes `<ticketId>\n`, and pauses `dataSocket` until `localAppSocket` connects to `127.0.0.1:<port>`.
   - `dataServer` matches the `ticketId`, writes the saved `firstChunk` into `dataSocket`, and runs `req.socket.pipe(dataSocket)` / `dataSocket.pipe(req.socket)`.
   - `client.js` runs `dataSocket.pipe(localAppSocket)` / `localAppSocket.pipe(dataSocket)`, unpausing `dataSocket` and streaming traffic in both directions with Node's built-in backpressure handling.

---

## Prerequisites

- **Node.js** (v18+ recommended)
- No third-party packages required (`net` and `crypto` are built into Node.js)

---

## Quick Start

1. **Clone the repository**

   ```bash
   git clone https://github.com/samsonlawal/tract-reverse-tunneling.git
   cd tract-reverse-tunneling/mini-ngrok
   ```

2. **Start a local target server** (on any port you want to expose, e.g., `3000`):

   ```bash
   # Example: any local Express, Next.js, or Node HTTP server on port 3000
   ```

3. **Start the tunnel server**

   ```bash
   node server.js
   ```

   Expected output:

   ```text
   Tunnel server running on port 4040
   Client Listener running on port 8080
   Client Listener running on port 4041
   ```

4. **Connect the tunnel client** (in a second terminal)

   ```bash
   node client.js http 3000
   ```

   Expected output:

   ```text
   Your mini ngrok url is : http://<tunnelId>.localhost:8080
   ```

5. **Send a test request**

   ```bash
   curl http://<tunnelId>.localhost:8080
   ```

   > If your system does not resolve `*.localhost` automatically, pass the `Host` header explicitly:
   > ```bash
   > curl -H "Host: <tunnelId>.localhost:8080" http://127.0.0.1:8080
   > ```

---

## CLI Usage

```bash
node client.js <http|tcp> <port>
```

| Argument | Required | Description | Example |
| :--- | :--- | :--- | :--- |
| `<http\|tcp>` | Yes | Protocol mode passed at startup | `http` |
| `<port>` | Yes | Local port where your app is listening | `3000` |

---

## Project Files

| File | Purpose |
| :--- | :--- |
| [`server.js`](./server.js) | Implements `TunnelServer` (`:4040`), `publicWebServer` (`:8080`), `dataServer` (`:4041`), `activeTunnels`, and `pendingRequests`. |
| [`client.js`](./client.js) | CLI client that registers on `:4040` and spawns `:4041` ↔ `localhost:<port>` pipes for each `NEW_REQUEST`. |
| [`index.html`](./index.html) | Landing and animated tunnel visualization page for `tract`. |

---

## Current Scope & Roadmap

### Current Limitations
- Binds to `127.0.0.1` for local development without TLS/HTTPS termination.
- `publicWebServer` (`:8080`) routes requests by parsing the HTTP `Host` header (raw TCP mode without HTTP headers is not routed separately yet).

### Roadmap
- [ ] Package `client.js` as a global CLI command (`package.json` `bin` entry)
- [ ] Isolate per-request socket errors so a single failed `dataSocket` does not tear down `tunnelSocket`
- [ ] Remote VPS deployment with `0.0.0.0` binding, wildcard DNS, and TLS termination
- [ ] Optional live request/response inspector logs in the client CLI

---

## Contributing

Contributions, issues, and feature requests are welcome:

1. Fork the repository
2. Create your feature branch (`git checkout -b feat/your-feature`)
3. Commit your changes (`git commit -m "Add your feature"`)
4. Push to the branch (`git push origin feat/your-feature`)
5. Open a Pull Request

---

## License

Distributed under the **MIT License**.

```text
MIT License

Copyright (c) 2026 Samson Lawal

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
