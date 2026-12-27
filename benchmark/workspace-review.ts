// Fixed archived evidence only. Never run commands from the record.
import assert from "node:assert/strict";
import {mkdtempSync,readFileSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {checkedVerdict,parseRow,reviewSchema,joinReviewFacts,splitFactGuide} from "../src/goals/adequacy.ts";
import {lunaReader} from "../src/goals/inspection.ts";
import {openInspector} from "../src/goals/inspector.ts";
const archived=readFileSync(join(import.meta.dirname,"workspace-review.txt"),"utf8");
const guide=archived.slice(0,archived.indexOf('[{"id":0,"case":'));
const [row]=JSON.parse(archived.slice(guide.length));
const c=row.case;
assert.equal(guide+JSON.stringify([row]),archived);
assert.equal(c.method,"Relay complete file read main.cjs");
assert.deepEqual(Object.keys(c.output),["1","9"]);
assert.deepEqual(c.output[9].kernelEvents.fileNames,["main.cjs"]);
assert.equal(c.target.test.required.length,4);
const rules=c.target.rules.map((r:{id:string})=>r.id);
const previous="Facts are split. Give actual command result keys in outputFacts, even for edit scope. Set workspaceFact true only when using supplementary workspace key 9. Include 9 in citations only for scope it supports. Compare writer, events and changes. Never use 9 alone or as runtime evidence. If no result supports a required observation, mark unverified.\n";
const variants=[guide,...[previous,splitFactGuide].map(g=>guide.replace(/Where present, key 9[^\n]*\n/,g))];
assert.equal(new Set(variants).size,3);
const cwd=process.cwd(), root=mkdtempSync(join(tmpdir(),"relay-scope-review-"));
try {
  process.chdir(root);
  const read=lunaReader(openInspector,root,"benchmark",()=>"gpt-6-luna");
  for(let trial=1;trial<=3;trial++) for(const broken of [false,true])
    for(let i=0;i<3;i++){
      const variant=(i+trial+Number(broken))%3;
      const copy=structuredClone(row);
      if(broken)copy.case.output[9].kernelEvents.fileNames.push("temporary.js");
      const schema=reviewSchema(rules,false,true,[1,9],[4],false,true,true,false,variant!==0);
      const prompt=variants[variant]+JSON.stringify([copy]);
      const start=Date.now();
      const result=await read(prompt,AbortSignal.timeout(90000),schema);
      const {reviews}=JSON.parse(result.response);
      assert.equal(reviews.length,1);
      const v=reviews[0];
      assert.equal(v.id,0);
      const verdict=checkedVerdict(parseRow(variant?joinReviewFacts(v):v),
        {edge:false,data:JSON.stringify(copy.case)},rules,true);
      console.log(JSON.stringify({trial,broken,variant,ms:Date.now()-start,tokens:result.tokens,
        raw:v.conclusion,citations:v.citations,checked:verdict.conclusion,reason:verdict.reason}));
    }
} finally {
  process.chdir(cwd);
  rmSync(root,{recursive:true,force:true});
}
