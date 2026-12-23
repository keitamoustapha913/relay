import { fork } from "node:child_process";
import { lstatSync, mkdirSync, unlinkSync } from "node:fs";
import { createConnection, createServer, type Socket } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { enterScreen } from "../terminal/screen.ts";
import { remoteTerminal } from "../terminal/io.ts";
import { clean } from "../terminal/ui.ts";
import { checkpoints, describeWork, projectKey, type Work } from "./checkpoint.ts";

export type Runtime = {
  save: (work: Work, stop?: () => void) => void;
  clear: () => void;
  idle: () => void;
  read: () => Work | undefined;
};
type Main = (args:string[], runtime?:Runtime) => Promise<void>;

function endpoint(home:string) {
  const dir = join(homedir(),".relay","run");
  mkdirSync(dir,{recursive:true,mode:0o700});
  const stat = lstatSync(dir);
  if (!stat.isDirectory() || stat.uid !== process.getuid?.() || (stat.mode & 0o077)) {
    throw new Error("Relay needs a private ~/.relay/run folder with permissions 700.");
  }
  const path = join(dir,projectKey(home)+".sock");
  if (Buffer.byteLength(path) >= 103) throw new Error("Home directory path is too long for a Relay socket.");
  return path;
}

// One local worker owns the project. Its process group has no controlling terminal.
async function serve(path:string, home:string, main:Main, args:string[]) {
  const store = checkpoints(home);
  let client: Socket | undefined;
  let active: Work | undefined;
  let stopTask: (()=>void) | undefined;
  let started = false, paste = false;
  const peers = new Set<Socket>();
  const channel = remoteTerminal(frame => {
    if (frame === "\x1b[?2004h") paste = true;
    if (frame === "\x1b[?2004l") paste = false;
    if (client?.writable && client.writableLength < 1024*1024) client.write(frame);
  }, () => {
    if (client) {
      client.end("\x1b[?2004l");
      client = undefined;
    }
    if (!active) finish();
  });
  const runtime: Runtime = {
    read:store.read,
    clear:store.clear,
    save(work,stop) {
      store.save(work);
      active = work;
      stopTask = stop;
    },
    idle() {
      if (active?.phase === "running" || active?.phase === "waiting") store.save({...active,phase:"paused"});
      active = undefined;
      stopTask = undefined;
      if (!client) finish();
    }
  };
  let finishing = false;
  function finish() {
    if (finishing) return;
    finishing = true;
    server.close();
    for (const peer of peers) peer.end();
    channel.input.end();
  }
  const server = createServer(socket => {
    peers.add(socket);
    socket.on("error",()=>socket.destroy());
    socket.on("close",()=>{
      peers.delete(socket);
      if (client !== socket) return;
      client = undefined;
      if (!active) finish();
    });
    const lines = createInterface({input:socket});
    lines.on("error",()=>socket.destroy());
    lines.on("line",line=>{
      try {
        const msg = JSON.parse(line);
        if (msg.op === "status") {
          const last = active ?? store.read();
          const info = last ? describeWork(last,!!active) : "Relay is open · idle";
          socket.end((client ? "Connected" : "Detached")+" · "+clean(info.replaceAll("\n"," · "))+"\n");
        } else if (msg.op === "stop") {
          if (!active) return socket.end("No task is running.\n");
          socket.end("Stop requested. Use relay status to check progress.\n");
          if (stopTask) stopTask();
          else channel.input.write("\x03");
        } else if (msg.op === "attach") {
          if (client && !msg.takeover) return socket.end("Already connected. Run relay attach to switch terminals.\n");
          if (started && msg.hasArgs) return socket.end("A session is active. Run relay attach first.\n");
          client?.end();
          client = socket;
          socket.write("READY\n");
          if (paste) socket.write("\x1b[?2004h");
          channel.resize(msg.cols,msg.rows);
          if (!started) {
            started = true;
            main(args,runtime).catch(e=>{
              client?.write("\r\n"+clean(String(e)));
              process.exitCode = 1;
            }).finally(finish);
          }
        } else if (client === socket && msg.op === "resize") channel.resize(msg.cols,msg.rows);
        else if (client === socket && msg.op === "keys") channel.input.write(Buffer.from(msg.data,"base64"));
      } catch { socket.destroy(); }
    });
  });
  await new Promise<void>((ok,fail)=>{
    server.once("error",fail);
    server.listen(path,ok);
  });
  process.send?.("ready");
  process.disconnect?.();
  setTimeout(()=>{if (!started) finish();},15000).unref();
}

function connect(path:string) {
  let inode: number | undefined;
  try { inode = lstatSync(path).ino; } catch { /* No worker yet. */ }
  return new Promise<Socket | undefined>((resolve,reject)=>{
    const socket = createConnection(path);
    socket.once("connect",()=>resolve(socket));
    socket.once("error",(e:NodeJS.ErrnoException)=>{
      if (e.code !== "ECONNREFUSED" && e.code !== "ENOENT") return reject(e);
      // A killed worker can leave its socket behind. Never unlink a replacement.
      if (inode && e.code === "ECONNREFUSED") {
        try {
          const stat = lstatSync(path);
          if (stat.isSocket() && stat.ino === inode) unlinkSync(path);
        } catch { /* A concurrent client may already have removed it. */ }
      }
      resolve(undefined);
    });
  });
}

async function start(args:string[]) {
  const child = fork(process.argv[1],["--relay-worker",...args],{detached:true,stdio:["ignore","ignore","ignore","ipc"]});
  await new Promise<void>((resolve,reject)=>{
    child.once("error",reject);
    child.once("message",()=>resolve());
    child.once("exit",()=>reject(new Error("Could not start Relay. Check relay status.")));
  });
  child.unref();
}

function attach(socket:Socket, takeover:boolean, hasArgs:boolean) {
  const {stdin,stdout} = process;
  const send = (msg:object) => {if (socket.writable) socket.write(JSON.stringify(msg)+"\n");};
  const resize = () => send({op:"resize",cols:stdout.columns,rows:stdout.rows});
  let detaching = false;
  const keys = (data:Buffer) => {
    detaching = data.length === 1 && data[0] === 4;
    send({op:"keys",data:data.toString("base64")});
  };
  let leave: (()=>void) | undefined;
  let prefix = "";
  socket.setEncoding("utf8");
  socket.on("data",(chunk:string)=>{
    if (leave) { stdout.write(chunk); return; }
    prefix += chunk;
    const end = prefix.indexOf("\n");
    if (end < 0) return;
    if (prefix.slice(0,end) !== "READY") { stdout.write(prefix); socket.end(); return; }
    leave = enterScreen();
    stdin.setRawMode(true);
    stdin.on("data",keys);
    stdout.on("resize",resize);
    stdout.write(prefix.slice(end+1));
    prefix = "";
  });
  socket.on("close",()=>{
    if (!leave) return;
    stdout.off("resize",resize);
    stdin.off("data",keys);
    stdin.setRawMode(false);
    stdin.pause();
    leave();
    if (detaching) console.log("Disconnected. Use relay status to check work or relay attach to return.");
  });
  send({op:"attach",takeover,hasArgs,cols:stdout.columns,rows:stdout.rows});
}

export async function launch(home:string,main:Main) {
  const args = process.argv.slice(2);
  const command = args.length === 1 ? args[0] : "";
  if (args[0] === "--relay-worker" && process.send) return serve(endpoint(home),home,main,args.slice(1));
  if (["--version","-v","--help","-h","sessions"].includes(command)) return main(args);
  const terminal = process.stdin.isTTY && process.stdout.isTTY;
  const control = command === "status" || command === "stop";
  if (!terminal && !control) {
    if (command === "attach" || command === "recover") throw new Error("Open an interactive terminal first.");
    return main(args);
  }
  const path = endpoint(home);
  let socket = await connect(path);
  if (control) {
    if (!socket) {
      const last = checkpoints(home).read();
      console.log(command === "stop" ? "No running task." : clean(describeWork(last).replaceAll("\n"," · ")));
      if (command === "status" && last && last.phase !== "done") console.log("Use relay recover to review the saved work.");
      return;
    }
    socket.on("data",chunk => process.stdout.write(chunk));
    socket.end(JSON.stringify({op:command})+"\n");
    return;
  }
  if (!socket) {
    if (command === "attach") console.log("No live worker. Opening the saved session.");
    await start(command === "attach" ? [] : args);
    socket = await connect(path);
    if (!socket) throw new Error("Relay stopped during startup. Check relay status.");
  }
  attach(socket,command === "attach",!!args.length && command !== "attach");
}
