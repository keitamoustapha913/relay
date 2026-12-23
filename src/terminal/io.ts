import { PassThrough, Writable } from "node:stream";

// The same UI can run against the local terminal or an attached client.
export let stdin = process.stdin;
export let stdout = process.stdout;
export let remote = false;
export let detach: (() => void) | undefined;

export function remoteTerminal(send: (frame: string) => void, disconnect: () => void) {
  const input = new PassThrough();
  const output = new Writable({
    write(chunk, _encoding, done) { send(chunk.toString()); done(); }
  });
  stdin = Object.assign(input,{isTTY:true,setRawMode() { return this; }}) as unknown as typeof stdin;
  stdout = Object.assign(output,{isTTY:true,columns:80,rows:24}) as unknown as typeof stdout;
  remote = true;
  detach = disconnect;
  return {
    input,
    resize(columns: number, rows: number) {
      stdout.columns = Math.min(1000,Math.max(10,columns || 80));
      stdout.rows = Math.min(500,Math.max(5,rows || 24));
      output.emit("resize");
    }
  };
}
