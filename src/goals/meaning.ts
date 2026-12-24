import { strategySchema } from "./contracts.ts";
import type { Scope } from "./scope.ts";
import { relations, bases, applicability, labels as relationNames, type Link } from "./relationships.ts";
import { levels, methods, type Formalization } from "./formalization.ts";
import type { Expression } from "./logic.ts";
import { states, routes, type State, type Choice } from "./authority.ts";
import { actions, type Change } from "./registry.ts";
import type { Readiness } from "./readiness.ts";
import { focuses, verdicts, type Scenario } from "./counterexamples.ts";
import { classifications, type Classification } from "./passages.ts";
import { outcomes, type Decision } from "./reconciliation.ts";
import { joins, operators, roles, type Group } from "./rules.ts";
import type { Goal } from "./goal.ts";
export const kinds = [
  "required",
  "prohibited",
  "constraint",
  "preference",
  "optional",
  "permitted",
  "definition",
  "example",
  "context",
  "undecided",
] as const;
export const links = [...relations, "requires", "limits", "defines", "excepts", "conflicts", "relates"] as const;
export const problems = ["missing", "invented", "changed", "unclear", "conflict"] as const;

export type Meaning = {
  logic?: Expression;
  formalization?: Formalization;
  state?: State;
  subject?: string;
  action?: string;
  object?: string;
  kind: (typeof kinds)[number];
  condition: string;
  exception: string;
  links: Link[];
  scope?: Scope;
  categories?: string[];
  governs?: string[];
  groups?: Group[];
};
export type Review = {
  choices?: Choice[];
  changes?: Change[];
  readiness?: Readiness;
  resolved?: string[];
  recheck?: string[];
  workflows?: { targets: number[]; action: string }[];
  scenarios?: Scenario[];
  scenarioSummary?: string;
  passages?: Classification[];
  passageSummary?: string;
  decisions?: Decision[];
  audit?: string[];
  allowed: string;
  forbidden: string;
  findings: { kind: (typeof problems)[number]; issue: string; resolution: string }[];
  questions: string[];
  limitations: string[];
  local?: boolean;
};

const string = { type: "string" };
const requirementField = {
  requirements: {
    type: "array",
    items: {
      type: "object",
      additionalProperties: false,
      required: ["text", "source", "quote"],
      properties: { text: string, source: string, quote: string },
    },
  },
};

const list = (items: object) => ({ type: "array", items });
const object = (properties: Record<string, unknown>) => ({
  type: "object",
  additionalProperties: false,
  required: Object.keys(properties),
  properties,
});
export const draftSchema = object(requirementField);
export const reviewFields = {
  requirements: list(
    object({
      ...requirementField.requirements.items.properties,
      logic: string,
      parts: list(
        object({
          level: { type: "string", enum: levels },
          quote: string,
          method: { type: "string", enum: methods },
          checks: list(string),
          strategy: strategySchema,
        }),
      ),
      subject: string,
      action: string,
      object: string,
      kind: { type: "string", enum: kinds },
      state: { type: "string", enum: states },
      condition: string,
      exception: string,
      scope: object({
        feature: { type: "boolean" },
        allOf: list(string),
        definitions: list(
          object({
            child: string,
            parent: string,
            relation: { type: "string", enum: ["subset", "equivalent"] },
            evidence: string,
          }),
        ),
      }),
      categories: list(string),
      governs: list(string),
      links: list(
        object({
          relation: { type: "string", enum: relations },
          target: { type: "integer" },
          scope: string,
          applies: { type: "string", enum: applicability },
          basis: { type: "string", enum: bases },
          evidence: string,
        }),
      ),
      groups: list(
        object({
          role: { type: "string", enum: roles },
          join: { type: "string", enum: joins },
          quote: string,
          terms: list(
            object({ field: string, operator: { type: "string", enum: operators }, value: string, unit: string }),
          ),
        }),
      ),
    }),
  ),
  review: object({
    choices: list(
      object({
        topic: string,
        state: { type: "string", enum: states },
        route: { type: "string", enum: routes },
        value: string,
        reason: string,
        bounds: string,
        targets: list({ type: "integer" }),
        question: string,
      }),
    ),
    changes: list(
      object({
        action: { type: "string", enum: actions },
        from: list(string),
        targets: list({ type: "integer" }),
        reason: string,
        source: string,
        quote: string,
      }),
    ),
    resolved: list(string),
    recheck: list(string),
    decisions: list(
      object({
        inputs: list(string),
        outcome: { type: "string", enum: outcomes },
        targets: list({ type: "integer" }),
        reason: string,
        source: string,
        quote: string,
      }),
    ),
    workflows: list(object({ targets: list({ type: "integer" }), action: string })),
    scenarios: list(
      object({
        targets: list({ type: "integer" }),
        focus: { type: "string", enum: focuses },
        example: string,
        original: { type: "string", enum: verdicts },
        draft: { type: "string", enum: verdicts },
        final: { type: "string", enum: verdicts },
        why: string,
      }),
    ),
    passages: list(object({ ids: list(string), kind: { type: "string", enum: classifications }, reason: string })),
    forbidden: string,
    allowed: string,
    findings: list(object({ kind: { type: "string", enum: problems }, issue: string, resolution: string })),
    questions: list(string),
    limitations: list(string),
  }),
};
export const reviewSchema = object(reviewFields);

export function revisions(goal: Goal) {
  return goal.autonomous?.revisions ?? goal.specification?.clarifications ?? [];
}

export function describeMeaning(m: Meaning, rows?: { id: string }[]) {
  return [
    "  " + m.kind,
    m.condition && "when " + m.condition,
    m.exception && "except " + m.exception,
    !m.scope && !!m.governs?.length && "Governs all " + m.governs.join(", "),
    !!m.categories?.length && "Member of " + m.categories.join(", "),
    ...m.links.map(
      (l) =>
        (l.applies && l.applies !== "always" ? l.applies + " · " : "") +
        (l.basis === "inferred" ? "inferred · " : "") +
        relationNames[l.relation] +
        " " +
        (rows?.[l.target - 1]?.id ?? "R" + String(l.target).padStart(3, "0")) +
        (l.scope ? " (" + l.scope + ")" : ""),
    ),
  ]
    .filter(Boolean)
    .join(" · ");
}
export function describeReview(r: Review, details: boolean, showQuestions = true) {
  const findings = r.findings.length;
  const questions = r.questions.length;
  return [
    r.local
      ? "Limited local review"
      : "Meaning review · " +
        findings +
        (findings === 1 ? " finding" : " findings") +
        " · " +
        questions +
        (questions === 1 ? " open question" : " open questions"),
    ...r.limitations.map((t) => "Limit · " + t),
    ...(showQuestions ? r.questions : []).map((t) => "Needs your answer · " + t),
    ...(details
      ? [
          ...r.findings.map((f) => f.kind + " · " + f.issue + " — " + f.resolution),
          "Example ruled out · " + r.forbidden,
          "Example allowed · " + r.allowed,
        ]
      : []),
  ].join("\n");
}
