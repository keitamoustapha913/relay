import type { Report } from "./activity.ts";
import { layoutLine, messageLines } from "./messages.ts";
import { reportTitle } from "./outcome.ts";
import { accent, highlight, pad, withScrollbar, wrap } from "./ui.ts";

// The third field is the original picker number, including after filtering.
export function reportChoice(report: Report, index: number) {
  const title = reportTitle(report);
  const time = new Date(report.time).toLocaleTimeString("en-GB");
  const heading = "## " + title + "\n";
  const text = report.text.startsWith(heading) ? report.text.slice(heading.length).trimStart() : report.text;
  let body = text.replace(/^## ✓ Task complete · /, "")
    .replace(/\n+\/reports · View individual updates and checks$/, "")
    .replace(/ Check · /, "\n**Check** · ");
  if (body.endsWith("…")) body += "\n**This older report may be incomplete in storage.**";
  return [time, title === "Progress" ? "Update" : title, String(index + 1), body, report.title];
}

export class ReportMenu {
  private lines: string[] = [];
  private starts: number[] = [];
  private width = 0;
  private height = 0;
  private top = 0;
  private selected = -1;
  private previous: string[][] = [];

  private layout(choices: string[][], width: number) {
    this.width = width;
    this.previous = choices;
    this.lines = [];
    this.starts = [];
    this.selected = -1;
    this.top = 0;
    const indent = width >= 24 ? "    " : "";
    const margin = width >= 4 ? "  " : "";
    choices.forEach(([time, title, id, body], i) => {
      if (i) this.lines.push("");
      this.starts.push(this.lines.length);
      const heading = id + "  ·  " + time + "  ·  " + title;
      this.lines.push(...wrap(heading, width - margin.length).map(s => margin + s));
      // Reuse the reply renderer without its speaker label.
      const content = messageLines(body, "Report", true).slice(1);
      for (const line of content) {
        for (const row of layoutLine(line, width - indent.length - (width >= 24 ? 2 : 0))) this.lines.push(indent + row);
      }
    });
  }

  rows(choices: string[][], index: number, width: number, height: number) {
    if (this.width !== width || this.previous.length !== choices.length ||
        choices.some((item, i) => item !== this.previous[i])) this.layout(choices, width);
    if (this.selected !== index || this.height !== height) {
      this.selected = index;
      this.height = height;
      const start = this.starts[index];
      const end = (this.starts[index + 1] ?? this.lines.length);
      if (start < this.top || end > this.top + height) this.top = Math.min(start, Math.max(0, this.lines.length - height));
    }
    const visible = this.lines.slice(this.top, this.top + height);
    if (this.starts[index] < this.top && width >= 24) {
      visible[0] = accent("› ") + visible[0].slice(2);
    }
    for (let i = 0; i < this.starts.length; i++) {
      const row = this.starts[i] - this.top;
      if (row < 0 || row >= visible.length) continue;
      const text = visible[row];
      visible[row] = i === index ? highlight(pad(width >= 4 ? "› " + text.slice(2) : text, width)) : accent(text);
    }
    return withScrollbar(visible, width, this.top, this.lines.length).map(line => " " + line);
  }

  scroll(key: string) {
    const page = Math.max(1, this.height - 1);
    const bottom = Math.max(0, this.lines.length - this.height);
    const moves: Record<string, number> = {
      up: -1, down: 1, wheelup: -3, wheeldown: 3, pageup: -page, pagedown: page, home: -bottom, end: bottom,
    };
    this.top = Math.max(0, Math.min(bottom, this.top + moves[key]));
    // Enter should always act on a report in view, even midway through a long entry.
    if (key === "end") this.selected = this.starts.length - 1;
    else if (key === "home") this.selected = 0;
    else if (this.starts[this.selected] < this.top || this.starts[this.selected] >= this.top + this.height) {
      const first = this.starts.findIndex(start => start >= this.top && start < this.top + this.height);
      this.selected = first >= 0 ? first : this.starts.findLastIndex(start => start <= this.top);
    }
    return this.selected;
  }
}
