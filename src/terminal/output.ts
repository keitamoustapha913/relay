import type { Speaker } from "./messages.ts";
import { format } from "node:util";

// Route messages into the scrollable conversation only while the TUI owns the screen.
let display: ((message: string, who?: Speaker) => void) | undefined;
export function setDisplay(handler?: typeof display) {
  display = handler;
}

export const output = {
  message(who: Speaker, text: string) {
    if (display) display(text, who);
    else console.log(text);
  },
  log(...args: unknown[]) {
    if (display) display(format(...args));
    else console.log(...args);
  },
  error(...args: unknown[]) {
    if (display) display(format(...args));
    else console.error(...args);
  },
};
