import type { Message } from "../sharing/conversation.ts";
// Select the first request, recent corrections and recent user directions in order.
export function essentials(messages: Message[]) {
  const selected = new Map<number, string>();
  let space = 8000;
  function keep(i: number) {
    const m = messages[i];
    if (!m || selected.has(i) || space < 128) return;
    const n = Math.min(1800, space);
    const text =
      m.text.length <= n
        ? m.text
        : (
            m.text.slice(0, n / 2) +
            " … " +
            m.text.slice(-n / 2)
          ).toWellFormed();
    selected.set(i, text);
    space -= text.length;
  }
  keep(messages.findIndex((m) => m.who === "You"));
  for (let i = messages.length - 1; i >= 0 && space >= 128; i--)
    if (
      messages[i].who === "You" &&
      /^\s*correction\s*:/i.test(messages[i].text)
    )
      keep(i);
  for (let i = messages.length - 1; i >= 0 && space >= 128; i--)
    if (messages[i].who === "You" && messages[i].text.length <= 1800) keep(i);
  return [...selected.entries()].sort(([a], [b]) => a - b).map(([, s]) => s);
}
