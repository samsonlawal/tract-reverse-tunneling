const net = require('net')

const protocol = process.argv[2];
const localPort = process.argv[3];

if (!localPort || !protocol) {
  console.error("Usage: node client.js <http|tcp> <port>");
  process.exit(1);
}

// creating a connection to the server 4040
const tunnelSocket = net.createConnection(
    { host: "127.0.0.1", port: 4040},
    async () => {

        // read the initial server data once and creaet a socket for the local app
        tunnelSocket.once("data", (data) => {   
            const tunnelData = JSON.parse(data.toString());
            console.log(`\x1b[1;35mYour mini ngrok url is : ${tunnelData.url}\x1b[0m`);
        
            // creating the local socket conection to local app i.e 3000
            const localAppSocket = net.createConnection(
                { host: "127.0.0.1", port: Number(localPort)},
                () => {
                    

                    // Under the hood, calling .pipe() automatically attaches its own internal .on("data") listener that stays active and forwards every packet continuously until one of the sockets closes.

                    // everything is shared in binary between both pipes and only the localapp and the borwser communicate  i.e
                    // GET /about HTTP/1.1\r\n
                    // Host: a1b2.localhost:8080\r\n
                    // User-Agent: Mozilla/5.0...\r\n
                    // Accept: text/html\r\n
                    // \r\n
                
                    let tunnelToLocal = tunnelSocket.pipe(localAppSocket, { end: false })
                    let socketToTunnel = localAppSocket.pipe(tunnelSocket, { end: false })

                    // console.log("tunnelToLocal:", tunnelToLocal)
                    // console.log("socketToTunnel:", socketToTunnel)

                }

            )

            localAppSocket.on("error", (err) => {
                if (err.code === "ECONNREFUSED") {
                    console.error(`Error: Local app is not running on port ${localPort}`);
                } else if (err.code === "ECONNRESET") {
                    console.error("Error: Local app closed the connection unexpectedly");
                } else {
                    console.error("Local app socket error:", err.message);
                }
                tunnelSocket.destroy();
            })   

            localAppSocket.on("close", () => {
                console.log("Local app connection closed.");
                // tunnelSocket.end();
            });
        });   
    }
)


tunnelSocket.on("error", (err) => {
    if (err.code === "ECONNREFUSED") {
        console.error("Error: Could not connect to Tunnel Server on port 4040");
    } else if (err.code === "ECONNRESET" || err.code === "EPIPE") {
        console.error("Error: Lost connection to Tunnel Server");
    } else {
        console.error("Tunnel socket error:", err.message);
    }
});

tunnelSocket.on("close", () => {
    console.log("Tunnel closed.");
    process.exit(0);
});



// Notes for me:
// 1. 