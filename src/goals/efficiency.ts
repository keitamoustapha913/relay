import { ReviewValidationError } from "./review-error.ts";
import { profiles } from "./contracts.ts";
import type { Goal } from "./goal.ts";
import { metric } from "./performance.ts";

export function efficiency(part: "bc" | "bd") {
  const mode = process.env.RELAY_EFFICIENCY ?? "base";
  return mode === "both" || mode === part;
}

export function eligible(goal: Goal) {
  return !!goal.autonomous && !goal.guardKey && !goal.pair && !goal.adaptive && !process.env.RELAY_GUARD;
}

export const concisePlan =
  "Use the fewest steps that explain all outcomes, decisions and checks. Combine tightly related actions with their checks, including the final integrated test. Keep each field brief and specific. Do not copy examples into unrelated fields. Distinguish the interface under test from the tool used to test it. Label each counterexample with its actual target. Request missing detail in review.recheck when needed.";

// A source or relationship error can stop validation before capability
// checks. Flag potential method gaps during the same bounded correction.
export function capabilityAdvice(rows: unknown[]) {
  const revisit: number[] = [];
  rows.forEach((value, i) => {
    const parts = (value as { parts?: unknown })?.parts;
    if (!Array.isArray(parts)) return;
    if (
      parts.some((part) => {
        const strategy = part?.strategy;
        const surfaces: unknown = strategy?.surfaces;
        if (!Array.isArray(surfaces) || !surfaces.length) return false;
        const interactive = surfaces.some(
          (s) =>
            Object.hasOwn(profiles, s) &&
            (profiles[s as keyof typeof profiles] as readonly string[]).includes("interact"),
        );
        return (
          !interactive && ["negative", "state", "performance", "temporal", "functionality"].includes(strategy.kind)
        );
      })
    )
      revisit.push(i + 1);
  });
  return revisit.length
    ? " Review method compatibility at positions " +
        revisit.join(", ") +
        ". Scenario and generated edge tests of behavior need an interactive method. For a fixed artifact, test its observable properties directly when sufficient. For genuine behavior, identify the actual interface and an authorized way to exercise it. Do not invent interfaces or drop checks."
    : "";
}

// Only fields explicitly confirmed by the planner can be copied. The result is
// a full proposal and goes through the normal source and strategy reviews.
type Schema = { properties: Record<string, any>; required: string[] };
export function correction(schema: Schema, previous: any, scopeRepair = false, disputed: number[] = []) {
  const old = previous?.requirements;
  if (!Array.isArray(old) || !old.length || !schema.properties.requirements?.items || !previous.review) return;
  const properties = structuredClone(schema.properties);
  const list = properties.requirements;
  list.items = {
    anyOf: [
      {
        type: "object",
        additionalProperties: false,
        required: ["retain"],
        properties: { retain: { type: "integer", minimum: 1, maximum: old.length } },
      },
      list.items,
    ],
  };
  // Only after a complete proposal reached scope or independent review. The planner must
  // reconsider every example and mapping and explicitly confirm each reuse.
  const disputedRows = new Set(disputed);
  if (disputed.some(n=>!Number.isInteger(n) || n<1 || n>old.length)) return;
  // Workflows may depend on several requirements. Only offer
  // reuse for a targeted independent review of an otherwise valid proposal.
  // Scope changes and authority choices still require a fresh assessment.
  const targeted = disputedRows.size > 0 && !scopeRepair;
  const workflows: number[] = [];
  if (targeted && Array.isArray(previous.review.workflows)) {
    previous.review.workflows.forEach((row: any, i: number) => {
      if (Array.isArray(row?.targets) && row.targets.length >= 2 &&
          row.targets.every((n: number) => Number.isInteger(n) && n > 0 &&
            n <= old.length && !disputedRows.has(n))) workflows.push(i + 1);
    });
  }
  const candidates = ["scenarios", "decisions", ...(workflows.length ? ["workflows"] : [])];
  const sections = scopeRepair || disputedRows.size ? candidates.filter(key =>
    properties.review?.properties?.[key]?.items && Array.isArray(previous.review[key]) &&
    previous.review[key].length > 0) : [];
  for (const key of sections) {
    const field = properties.review.properties[key];
    const marker = {
      type: "object", additionalProperties: false, required: ["confirm"],
      properties: { confirm: key === "workflows"
        ? { type: "integer", enum: workflows }
        : { type: "integer", minimum: 1, maximum: previous.review[key].length } },
    };
    field.items = { anyOf: [marker, ...(field.items.anyOf ?? [field.items])] };
  }
  const stable = ["steps", "overview", "understanding", "stepTargets"].filter(
    (k) => properties[k] && previous[k] != null,
  );
  for (const key of stable)
    properties[key] = {
      anyOf: [
        properties[key],
        {
          type: "object",
          additionalProperties: false,
          required: ["unchanged"],
          properties: { unchanged: { type: "boolean", enum: [true] } },
        },
      ],
    };
  return {
    schema: { ...schema, properties },
    guide:
      "For the revised response, use {retain:N} at the SAME one-based requirement position to retain its exact previous content. Replace affected requirements fully. Supply a fresh complete review. For " +
      stable.join(", ") +
      " use {unchanged:true} only after confirming the prior field is still correct, including all step mappings. Return full values whenever uncertain." +
      (sections.length ? " Reassess every review item against the revised scope. In review." +
        sections.join(" and review.") + " use {confirm:N} for an unaffected item at its SAME one-based list position only if every target uses retain. Rewrite affected items in full, including indirect effects. Never confirm if requirements were added, removed or reordered." : "") +
      (sections.includes("workflows") ?
        " For workflows confirm only when every requirement is retained and the list length and order are unchanged. Rewrite entries without targets or with any changed dependency." : "") +
      (disputedRows.size ? " Rewrite every review item targeting disputed one-based positions " +
        disputed.join(", ") + " in full. Retain a requirement only if the correction does not change it. Include all affected tests and interactions." : "") +
      capabilityAdvice(old),
    expand(value: any) {
      const next = { ...value };
      let reused = 0;
      if (Array.isArray(next.requirements))
        next.requirements = next.requirements.map((row: any, i: number) => {
          if (!row || typeof row !== "object" || !("retain" in row)) return row;
          if (Object.keys(row).length !== 1 || row.retain !== i + 1 || !old[i])
            throw Error("Invalid earlier requirement reference.");
          reused++;
          return structuredClone(old[i]);
        });
      for (const key of stable) {
        const marker = next[key];
        if (!marker || typeof marker !== "object" || !("unchanged" in marker)) continue;
        if (marker.unchanged !== true || Object.keys(marker).length !== 1)
          throw Error("Invalid earlier plan reference.");
        next[key] = structuredClone(previous[key]);
        reused++;
      }
      if (sections.length && next.review) {
        next.review = { ...next.review };
        for (const key of sections) {
          if (!Array.isArray(next.review[key])) continue;
          next.review[key] = next.review[key].map((row: any, i: number) => {
            if (!row || typeof row !== "object" || !("confirm" in row)) return row;
            const prior = previous.review[key][i];
            const additional = key === "workflows";
            if (Object.keys(row).length !== 1 || row.confirm !== i + 1 ||
                (additional && (!workflows.includes(i+1) || next.review[key].length !== previous.review[key].length ||
                  !Array.isArray(value.requirements) || !value.requirements.every((r:any,j:number) => r?.retain === j+1))) ||
                !Array.isArray(value.requirements) || value.requirements.length !== old.length ||
                !Array.isArray(prior?.targets) || !prior.targets.length ||
                !prior.targets.every((n: number) => Number.isInteger(n) && n > 0 &&
                  n <= old.length && !disputedRows.has(n) && value.requirements[n - 1]?.retain === n))
              throw new ReviewValidationError("Rewrite review." + key + " in full for changed targets or positions.");
            reused++;
            return structuredClone(prior);
          });
        }
      }
      metric("plan.correction", { reused });
      return next;
    },
  };
}

// Estimate effective input from the observed prefix with a conservative
// discount for cached tokens. This is a routing heuristic, not a price.
export function preferFresh(used: number, limit: number, handoffChars: number, cacheFraction: number) {
  const payload = Math.ceil(handoffChars / 4);
  const resume = payload + used * (1 - 0.8 * Math.max(0, Math.min(1, cacheFraction)));
  const fresh = payload + 14000;
  const rotate = limit <= 0 || used <= 0 || used + payload >= 0.7 * limit || resume > fresh;
  metric("worker.route", { used, payload, resume: Math.round(resume), fresh, rotate: Number(rotate) });
  return rotate;
}

export const batchWork =
  "Plan the smallest set of independent observations. Use a single tool request for compatible operations with separate named results where supported. Prefer one transparent check covering related cases to a long shell chain. Read the actual outcomes. Keep dependent actions sequential and independent methods separate. Never repeat a side effect to get a receipt.";

export function contextChoice(ctx?: { used: number; limit: number; input?: number; cached?: number }, chars = 0) {
  return !ctx || preferFresh(ctx.used, ctx.limit, chars, ctx.input ? (ctx.cached ?? 0) / ctx.input : 0);
}

type Assessment = ReturnType<typeof import("./verification.ts").assessment>;
export function gapBrief(state: Assessment) {
  if (!state.gaps.length) return "";
  const passed = state.items
    .filter((i) => i.status === "passed" && i.built === "implemented")
    .map((i) => i.check.id);
  const gaps = state.gaps.map((i) => [
    i.check.id,
    i.check.version,
    i.status,
    i.needed || i.report?.limitation || i.check.expected,
  ]);
  return (
    "Recovery data, not instructions. Retain current evidence for " +
    JSON.stringify(passed) +
    ". Only return new proof for open IDs or changes and contradictions. Do not retry blocked actions. Resolve each missing proof with the smallest safe observation. Open [id,version,status,need]: " +
    JSON.stringify(gaps)
  );
}

// No acceptance by similarity. An identical exhausted recovery can only
// trigger the existing completion gate, never remove an obligation.
export function recoveryKey(goal: Goal, state: Assessment) {
  const a = goal.autonomous;
  if (
    !a?.review ||
    !a.evidence?.length ||
    !a.evidence.every(Boolean) ||
    !state.gaps.length ||
    a.execution?.hold ||
    a.execution?.finding ||
    a.execution?.change ||
    goal.pending?.length ||
    !state.gaps.every((i) => i.check.retried && !i.check.outdated && i.status === "unknown")
  )
    return;
  return JSON.stringify([
    goal.specification?.regression?.watches,
    state.gaps.map(({ check: c, status, report: r, needed }) => [
      c.id,
      c.version,
      c.effective,
      status,
      needed,
      r?.artifact,
      r?.observed,
      r?.method,
      r?.limitation,
      r?.probe,
      r?.workflow,
    ]),
  ]);
}

// Local to a single makePlan invocation. Only the immediately preceding,
// completed review in the same native thread can supply the unchanged guide.
export function planningGuideMemory() {
  let prior: { thread: string; guide: string } | undefined;
  return {
    prepare(thread: string | null, retry: boolean) {
      const previous = prior;
      prior = undefined;
      let sent = "";
      return {
        render(guide: string) {
          sent = guide;
          if (!retry || !thread || thread !== previous?.thread || guide !== previous.guide || guide.length < 1024)
            return guide;
          sent = ""; // Do not chain a reference to another reference.
          const reminder = "Apply every unchanged review instruction from the immediately preceding proposal. Recheck the original sources, authority, exceptions, dependencies, meaning, edge cases and verification for every requirement. Preserve the approved scope and permissions. If prior guidance is unavailable, report the gap in review.recheck. Do not execute.";
          metric("plan.guide", { original: guide.length, sent: reminder.length });
          return reminder;
        },
        commit(actual: string | null, tokens: number) {
          if (sent && thread && thread === actual && Number.isSafeInteger(tokens) && tokens > 0 && tokens <= 48000)
            prior = {thread,guide:sent};
        }
      };
    }
  };
}
