import { relative } from "node:path";
import { digest } from "./evidence.ts";
import { currentWatch } from "./regression.ts";
import { proofs } from "./methods.ts";
import type { Goal } from "./goal.ts";
import type { assessment } from "./verification.ts";

// A missing document outline is immaterial only for a named, changed
// work product with direct evidence. Never waive a source of obligations.
export function verifiedArtifacts(goal: Goal, summary: ReturnType<typeof assessment>) {
  const spec = goal.specification!,
    scan = spec.inspection;
  const covered = new Set<string>();
  if (
    !scan ||
    scan.pending ||
    scan.issues.length ||
    spec.integrityIssue ||
    !summary.items.length ||
    summary.gaps.length ||
    spec.regression?.limited
  )
    return covered;
  for (const [i, f] of spec.files.entries()) {
    if (!f.copy || !f.digest) continue;
    const id = "F" + (i + 1),
      file = relative(process.cwd(), f.original);
    if (!file || !spec.requirements) continue;
    const named = new RegExp(
      String.raw`(?:^|[^\w./-])${file.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\w/-]|\.\w)`,
    );
    const owners = new Set(
      spec.requirements
        .filter((r) => r.match === "exact" && r.source.split("@")[0] === "P" && named.test(r.quote))
        .map((r) => r.id),
    );
    if (!owners.size) continue;
    const citations = spec.requirements.filter((r) => r.source.split("@")[0] === id);
    if (citations.some((r) => r.match !== "exact")) continue;
    // A named verifier is an unchanged input, not an edited work product.
    // Require the approved bytes, a successful exact run and current outputs.
    const files=new Map(scan.files);
    if (spec.brief && !citations.length && files.get(file)===f.digest &&
        goal.adaptive?.parallelBatches?.some(batch=>batch.some(worker=>
          (worker.verifiedOutputs ?? worker.published).length && (worker.verifiedOutputs ?? worker.published).every(path=>worker.sha256?.[path] && files.get(path)===worker.sha256[path]) &&
          worker.checks?.some(c=>c.exact && c.exit===0 && c.inputDigest===f.digest &&
            c.tool.split(" ")[1]===file && goal.objective.includes(c.tool))))) {
      covered.add(id);
      continue;
    }
    if (scan.limited || !scan.touched.includes(file)) continue;
    const watch = spec.regression?.watches.find((w) => w.file === file);
    if (!watch || watch.digest === "missing") continue;
    const hash = scan.files.find(([path]) => path === file)?.[1];
    if (!hash || hash === f.digest) continue;
    const direct = ({ check, status }: (typeof summary.items)[number]) =>
      status === "passed" &&
      watch.ids.includes(check.requirement) &&
      proofs(spec, check).some((p) => p.audit?.run?.inputs.some(([path, h]) => path === file && h === hash));
    if (!summary.items.some((item) => owners.has(item.check.requirement) && direct(item))) continue;
    // A work product may itself supply an obligation. Require complete
    // byte coverage (except one final line ending) and evidence for each check.
    const complete = citations.every((r) => {
      if (r.meaning?.kind === "context") return true;
      const checks = summary.items.filter((item) => item.check.requirement === r.id);
      return (
        ["", "\n", "\r\n"].some((end) => digest(r.quote + end) === f.digest) &&
        checks.length > 0 &&
        checks.every(direct)
      );
    });
    if (complete && currentWatch(watch)) covered.add(id);
  }
  return covered;
}
