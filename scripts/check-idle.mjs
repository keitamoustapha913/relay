// Updates remove the previous release, including the Codex executable.
import { readdirSync } from "node:fs";
import { createConnection } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";

const dir = join(homedir(),".relay","run");
let entries = [];
try { entries = readdirSync(dir); }
catch (error) { if (error.code !== "ENOENT") throw error; }
for (const name of entries.filter(name => /^[a-f0-9]{32}\.sock$/.test(name))) {
  const running = await new Promise((resolve,reject) => {
    const socket = createConnection(join(dir,name));
    socket.once("connect",() => { socket.destroy(); resolve(true); });
    socket.once("error",error => {
      if (["ENOENT","ECONNREFUSED"].includes(error.code)) resolve(false);
      else reject(error);
    });
  });
  if (running) {
    console.error("Close open Relay sessions before updating or uninstalling. Use relay attach in the project folder to return.");
    process.exitCode = 1;
    break;
  }
}
