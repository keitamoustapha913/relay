import test from "node:test";
import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import { pathContext } from "../src/goals/path-context.ts";
import type { Specification } from "../src/goals/specification.ts";
const root = resolve("workspace with spaces");
const name = "input.csv";
const path = join(root, name);
const project = { root, files: new Map([[name, "x"]]), limited: false, stamps: new Map() };
const spec = { id: "test", files: [{ original: path, copy: "F1.csv", digest: "saved" }] } as Specification;
test("Report matching saved and current paths without disclosing the directory", () => {
  const evidence = pathContext(spec, project, name, path + " 123 original data");
  assert.equal(evidence?.file, name);
  assert.ok(!JSON.stringify(evidence).includes(root));
  assert.match(evidence!.location, /location only/);
});
test("Do not assert a location using another workspace, path prefix or incomplete evidence", () => {
  for (const prior of [name, "other" + path, path + ".old", path + " " + path, undefined])
    assert.equal(pathContext(spec, project, name, prior), undefined);
  assert.equal(pathContext({ ...spec, integrityIssue: "changed" }, project, name, path), undefined);
  assert.equal(pathContext({ ...spec, files: [{ original: path }] }, project, name, path), undefined);
  assert.equal(
    pathContext({ ...spec, files: [{ ...spec.files[0], original: resolve(name) }] }, project, name, path),
    undefined,
  );
  assert.equal(pathContext(spec, { ...project, limited: true }, name, path), undefined);
  assert.equal(pathContext(spec, { ...project, files: new Map() }, name, path), undefined);
});
