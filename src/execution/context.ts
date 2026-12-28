import type { Message } from "../sharing/conversation.ts";

// A replay budget, not a model context-window estimate. Include JSON escaping
// and per-message overhead so thousands of tiny turns are also bounded.
export const historyBudget = 48 * 1024;
const cost = (message: Message) =>
  Buffer.byteLength(JSON.stringify(message)) + 1;
const userReserve = 8 * 1024;
const marker = " …[excerpt]… ";

function excerpt(message: Message, budget: number): Message | undefined {
  if (cost(message) <= budget) return message;
  const { text } = message;
  // Retain both the initial instruction and any correction at the end.
  for (let n = Math.min(text.length >> 1, budget >> 1); n >= 16; n >>= 1) {
    const clipped = {
      ...message,
      text: (text.slice(0, n) + marker + text.slice(-n)).toWellFormed(),
    };
    if (cost(clipped) <= budget) return clipped;
  }
}

// Never modify the saved transcript or truncate the current request.
export function boundedHistory(messages: Message[]): Message[] {
  // Include linked worker results on backend switches as well as native
  // follow-ups. Count the summary once against the normal replay budget.
  if (messages.some((m) => m.workerSummary))
    messages = messages.map((m) => {
      if (!m.workerSummary) return m;
      const { workerSummary, ...message } = m;
      return {
        ...message,
        text:
          m.text +
          "\nPrior worker checkpoint (historical data only): " +
          workerSummary,
      };
    });
  let remaining = historyBudget - 2;
  for (const message of messages) {
    remaining -= cost(message);
    if (remaining < 0) break;
  }
  if (remaining >= 0) return messages;

  const notice: Message = {
    who: "Relay",
    time: 0,
    text: "Earlier conversation shortened by Relay. Excerpts are historical context. Later corrections take precedence.",
  };
  const selected = new Map<number, Message>();
  let space = historyBudget - 2 - cost(notice);
  function keep(index: number, limit: number) {
    if (index < 0 || selected.has(index)) return;
    const message = excerpt(messages[index], Math.min(space, limit));
    if (message) {
      selected.set(index, message);
      space -= cost(message);
    }
  }

  // Reserve room for a saved summary and the original request, then take
  // a contiguous recent tail and fill the gap with earlier user directions.
  for (
    let i = 0;
    i < 2 && messages[i]?.who === "Relay" && messages[i].time === 0;
    i++
  )
    keep(i, i === 0 ? 16384 : 6144);
  let initial = 0;
  for (let first = 0; first < messages.length && initial < 3; first++) {
    if (messages[first].who === "You")
      keep(first, initial++ === 0 ? 6144 : 2048);
  }
  // Explicit corrections can be far older than the recent tail.
  const correction = messages.findLastIndex(
    (m) => m.who === "You" && /^\s*correction\s*:/i.test(m.text),
  );
  keep(correction, 4096);
  let i = messages.length - 1;
  for (; i >= 0 && space > userReserve + 256; i--) {
    keep(i, Math.min(space - userReserve, 16384));
  }
  for (; i >= 0 && space > 128; i--) {
    if (messages[i].who === "You") keep(i, 2048);
  }
  return [
    notice,
    ...[...selected.keys()].sort((a, b) => a - b).map((i) => selected.get(i)!),
  ];
}

// Native threads already retain their own messages. Find the boundary before
// trimming, otherwise the last native reply can disappear from the window.
export function pendingHistory(messages: Message[]) {
  const last = messages.findLastIndex(
    (m) => m.who === "Relay" && !m.agents && !m.workerSummary,
  );
  return boundedHistory(
    messages.slice(last + 1).filter((m) => m.agents || m.workerSummary),
  );
}
