import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { projectKey } from "./checkpoint.ts";

export const defaultAgent = "default";
const valid = /^[a-z0-9][a-z0-9_-]{0,31}$/;

export function agentName(value?:string) {
  if (!value || !valid.test(value)) throw new Error("Use 1–32 lowercase letters, digits, - or _ for the agent name. Start with a letter or digit.");
  return value;
}

function registry(home:string) {
  return join(home,"terminal-goals","agents",projectKey(home));
}

export function register(home:string,name:string) {
  if (name === defaultAgent) return;
  const dir = registry(home);
  mkdirSync(dir,{recursive:true,mode:0o700});
  writeFileSync(join(dir,agentName(name)),"",{mode:0o600,flag:"a"});
}

export function names(home:string) {
  try { return [defaultAgent,...readdirSync(registry(home)).filter(n=>valid.test(n) && n!==defaultAgent).sort()]; }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return [defaultAgent];
  }
}
