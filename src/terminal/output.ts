import { format } from "node:util";

// Route messages into the scrollable conversation only while the TUI owns the screen.
let display: ((message: string) => void) | undefined;
export function setDisplay(handler?: typeof display) {
  display = handler;
}

export const output = {
  log(...args: unknown[]) {
    if (display) display(format(...args));
    else console.log(...args);
  },
  error(...args: unknown[]) {
    if (display) display(format(...args));
    else console.error(...args);
  },
};
