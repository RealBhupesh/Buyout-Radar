// Test preload: fail immediately if the stdio child tries network I/O.
// Node's --permission flags separately refuse filesystem writes and spawning.
import net from "node:net";
import dgram from "node:dgram";
import { syncBuiltinESMExports } from "node:module";

function offlineOnly() {
  throw new Error("The bundled research test child has no network access.");
}

globalThis.fetch = offlineOnly;
net.Socket.prototype.connect = offlineOnly;
net.Server.prototype.listen = offlineOnly;
dgram.createSocket = offlineOnly;
syncBuiltinESMExports();
