import { once } from "node:events";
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
import { agentName, defaultAgent, names, register } from "./agents.ts";

export type Runtime = {
  name:string;
  background:boolean;
  readOnly:boolean;
  save: (work: Work, stop?: () => void) => void;
  clear: (id?:string) => void;
  moveThread: (from:string,to:string)=>void;
  idle: () => void;
  read: (thread?:string|null) => Work | undefined;
};
type Main = (args:string[], runtime?:Runtime) => Promise<void>;

function endpoint(home:string,name:string) {
  const dir = join(homedir(),".relay","run");
  mkdirSync(dir,{recursive:true,mode:0o700});
  const stat = lstatSync(dir);
  if (!stat.isDirectory() || stat.uid !== process.getuid?.() || (stat.mode & 0o077)) {
    throw new Error("Relay needs a private ~/.relay/run folder with permissions 700.");
  }
  const path = join(dir,projectKey(home,process.cwd(),name)+".sock");
  if (Buffer.byteLength(path) >= 103) throw new Error("Home directory path is too long for a Relay socket.");
  return path;
}

// Each agent owns one socket per project and has no controlling terminal.
async function serve(path:string, home:string, main:Main, args:string[], name:string, mode:string) {
  const store = checkpoints(home,process.cwd(),name);
  const suffix = name === defaultAgent ? "" : " "+name;
  let launching = mode !== "interactive";
  function reply(message:string) {
    if (process.connected) {
      process.send?.(message);
      process.disconnect?.();
    }
  }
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
    name, background:launching, readOnly:mode === "read-only",
    read:store.read,
    clear:store.clear,
    moveThread:store.moveThread,
    save(work,stop) {
      store.save(work);
      active = work;
      stopTask = stop;
      if (launching) {
        launching = false;
        reply("ready");
      }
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
    if (launching) reply("Could not start the task. Open relay agent "+name+" to check the session.");
    finishing = true;
    server.close();
    for (const peer of peers) peer.end();
    channel.input.end();
  }
  function run() {
    started = true;
    main(args,runtime).catch(e=>{
      if (launching) reply(clean(String(e)));
      client?.write("\r\n"+clean(String(e)));
      process.exitCode = 1;
    }).finally(finish);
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
    let offered: Socket | undefined;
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
          socket.end("Stop requested. Use relay status"+suffix+" to check progress.\n");
          if (stopTask) stopTask();
          else channel.input.write("\x03");
        } else if (msg.op === "attach") {
          // Consent applies only to the terminal that was connected when we asked.
          if (client && msg.confirm && !msg.hasArgs && (!msg.takeover || offered !== client)) {
            offered = client;
            return socket.write("CONFIRM\n");
          }
          if (client && !msg.takeover) return socket.end("Already connected. Run relay attach"+suffix+" to switch terminals.\n");
          if (started && msg.hasArgs) return socket.end("A session is active. Run relay attach"+suffix+" first.\n");
          client?.end();
          client = socket;
          socket.write("READY\n");
          if (paste) socket.write("\x1b[?2004h");
          channel.resize(msg.cols,msg.rows);
          if (!started) run();
        } else if (client === socket && msg.op === "resize") channel.resize(msg.cols,msg.rows);
        else if (client === socket && msg.op === "keys") channel.input.write(Buffer.from(msg.data,"base64"));
      } catch { socket.destroy(); }
    });
  });
  await new Promise<void>((ok,fail)=>{
    server.once("error",fail);
    server.listen(path,ok);
  });
  try { register(home,name); }
  catch (error) { server.close(); throw error; }
  if (launching) run();
  else reply("ready");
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

async function start(args:string[],name:string,mode="interactive",env=process.env) {
  // Send prompts over the private channel so they stay out of the worker process listing.
  const child = fork(process.argv[1],["--relay-worker","--named",name,mode],{env,detached:true,stdio:["ignore","ignore","ignore","ipc"]});
  await new Promise<void>((resolve,reject)=>{
    child.once("error",reject);
    child.once("message",message=>message === "ready" ? resolve() : reject(new Error(String(message))));
    child.once("exit",()=>reject(new Error("Could not start Relay. Check relay agents.")));
    child.send(args);
  });
  child.unref();
}

function attach(socket:Socket, explicit:boolean, hasArgs:boolean,suffix:string) {
  const {stdin,stdout} = process;
  const send = (msg:object) => {if (socket.writable) socket.write(JSON.stringify(msg)+"\n");};
  const resize = () => send({op:"resize",cols:stdout.columns,rows:stdout.rows});
  const request = (takeover:boolean) => send({op:"attach",takeover,confirm:!hasArgs && !explicit,hasArgs,cols:stdout.columns,rows:stdout.rows});
  let prompt: ReturnType<typeof createInterface> | undefined;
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
    if (prefix.slice(0,end) === "CONFIRM") {
      prefix = "";
      const rl = prompt = createInterface({input:stdin,output:stdout});
      let accepted = false;
      rl.once("SIGINT",()=>rl.close());
      rl.once("close",()=>{
        prompt = undefined;
        if (accepted) request(true);
        else socket.end();
      });
      stdout.write("This Relay session is open in another terminal.\n");
      rl.question("Take over here and disconnect the other terminal? [y/N] ",answer=>{
        accepted = /^(y|yes)$/i.test(answer.trim());
        rl.close();
      });
      return;
    }
    if (prefix.slice(0,end) !== "READY") { stdout.write(prefix); socket.end(); return; }
    leave = enterScreen();
    stdin.setRawMode(true);
    stdin.on("data",keys);
    stdin.resume();
    stdout.on("resize",resize);
    stdout.write(prefix.slice(end+1));
    prefix = "";
  });
  socket.on("close",()=>{
    prompt?.close();
    if (!leave) return;
    stdout.off("resize",resize);
    stdin.off("data",keys);
    stdin.setRawMode(false);
    stdin.pause();
    leave();
    if (detaching) console.log("Disconnected. Use relay status"+suffix+" to check work or relay attach"+suffix+" to return.");
  });
  request(explicit);
}

export async function startAgent(home:string, value:string, prompt:string, readOnly=false,key?:string,model?:string,effort?:string) {
  const name = agentName(value);
  if (!prompt.trim() || prompt.trim().startsWith("/")) {
    throw new Error('Give a plain task, for example relay start docs "Write the guide". For slash commands use relay agent '+name+".");
  }
  const socket = await connect(endpoint(home,name));
  if (socket) {
    socket.destroy();
    throw new Error("Agent "+name+" is already open. Use relay attach "+name+".");
  }
  const last = checkpoints(home,process.cwd(),name).read();
  if (last && last.phase !== "done") throw new Error("Unfinished work. Use relay recover "+name+" or choose another name.");
  await start([prompt.trim()],name,readOnly ? "read-only" : "background",{...process.env,OPENAI_API_KEY:key,
    RELAY_WORKER_BACKEND:key?"agents":"codex",RELAY_WORKER_MODEL:model,RELAY_WORKER_EFFORT:effort});
  return "Started "+name+". Use relay attach "+name+" to follow along.";
}

async function control(home:string,name:string,op:string) {
  const socket = await connect(endpoint(home,name));
  if (!socket) {
    if (op === "stop") return "No running task.";
    const last = checkpoints(home,process.cwd(),name).read();
    return clean(describeWork(last).replaceAll("\n"," · "))+
      (last && last.phase !== "done" ? "\nUse relay recover"+(name===defaultAgent ? "" : " "+name)+" to continue the saved work." : "");
  }
  socket.setTimeout(3000,()=>socket.destroy(new Error("Agent is not responding.")));
  socket.write(JSON.stringify({op})+"\n");
  socket.setEncoding("utf8");
  let result = "";
  for await (const chunk of socket) result += chunk;
  return result.trim();
}

export async function agentList(home:string) {
  const rows = await Promise.all(names(home).map(async name=>{
    try {
      const status = await control(home,name,"status");
      return name+"  ·  "+status.split("\n")[0];
    } catch { return name+"  ·  Could not read status"; }
  }));
  return rows.join("\n");
}

export async function launch(home:string,main:Main) {
  let args = process.argv.slice(2);
  if (args[0] === "--relay-worker" && process.send) {
    const named = args[1] === "--named";
    const name = named ? agentName(args[2]) : defaultAgent;
    const input = named ? (await once(process,"message"))[0] : args.slice(1);
    return serve(endpoint(home,name),home,main,input,name,named ? args[3] : "interactive");
  }
  const verb = args[0];
  if (verb === "agents" && args.length === 1) return console.log(await agentList(home));
  if (verb === "start") return console.log(await startAgent(home,args[1],args.slice(2).join(" ")));
  let name = defaultAgent;
  if (verb === "agent") {
    name = agentName(args[1]);
    args = args.slice(2);
  } else if (["status","stop","attach","recover"].includes(verb) && args.length > 1) {
    if (args.length > 2) throw new Error("Specify one agent name.");
    name = agentName(args[1]);
    args = [verb];
  }
  const command = args.length === 1 ? args[0] : "";
  if (command === "status" || command === "stop") return console.log(await control(home,name,command));
  if (["--version","-v","--help","-h","sessions"].includes(command)) return main(args);
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    if (verb === "agent" || command === "attach" || command === "recover") throw new Error("Open an interactive terminal first.");
    return main(args);
  }
  const path = endpoint(home,name);
  let socket = await connect(path);
  if (!socket) {
    if (name !== defaultAgent && verb !== "agent" && !names(home).includes(name)) throw new Error("Unknown agent. Run relay agents to see available names.");
    if (command === "attach") console.log("No live worker. Opening the saved session.");
    await start(command === "attach" ? [] : args,name);
    socket = await connect(path);
    if (!socket) throw new Error("Relay stopped during startup. Check relay agents.");
  }
  attach(socket,command === "attach",!!args.length && command !== "attach",name===defaultAgent ? "" : " "+name);
}
