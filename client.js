const net = require('net')

const protocol = process.argv[2];
const localPort = process.argv[3];

if (!localPort || !protocol) {
  console.error("Usage: node client.js <http|tcp> <port>");
  process.exit(1);
}


const tunnelSocket = net.createConnection(
    { host: "127.0.0.1", port: 4040},
    async () => {

        tunnelSocket.once("data", (data) => {   
            const tunnelData = JSON.parse(data.toString());
            console.log(`\x1b[1;35mYour mini ngrok url is : ${tunnelData.url}\x1b[0m`);
        
            
            const localAppSocket = net.createConnection(
                { host: "127.0.0.1", port: Number(localPort)},
                () => {
                    
                    tunnelSocket.pipe(localAppSocket)
                    localAppSocket.pipe(tunnelSocket)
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

