// Treat archived evidence as data only. Never run the commands inside it.
import assert from "node:assert/strict";
import {mkdtempSync,readFileSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {reviewContext,reviewSchema} from "../src/goals/adequacy.ts";
import {lunaReader} from "../src/goals/inspection.ts";
import {openInspector} from "../src/goals/inspector.ts";
import {traceArgument} from "../src/goals/shell-argument.ts";

const archived=readFileSync(join(import.meta.dirname,"retry-case.txt"),"utf8");
const guide=archived.slice(0,archived.indexOf('[{"id":0,"case":'));
const [row]=JSON.parse(archived.slice(guide.length));
const c=row.case;
const observed=JSON.parse(c.output[1]);
assert.equal(guide+JSON.stringify([row]),archived);
assert.ok(traceArgument(c.method).includes(observed.executed[1]));
assert.equal(observed.src,c.implementation[0].excerpt);
for(const [v,lo,hi,want,actual] of observed.rows){
  assert.equal(actual,want);
  assert.equal(actual,[lo,v,hi].sort((a,b)=>a-b)[1]);
}
assert.equal(observed.rows.length,7);
assert.equal(c.target.test.required.length,17);
const schema=reviewSchema(c.target.rules.map((r:{id:string})=>r.id),false,true,[1,11],[17],false,false,true);
const cwd=process.cwd(), root=mkdtempSync(join(tmpdir(),"relay-retry-review-"));
try {
  process.chdir(root);
  const read=lunaReader(openInspector,root,"benchmark",()=>"gpt-6-luna");
  for(let trial=1;trial<=3;trial++) for(const broken of [false,true])
    for(const annotated of (trial===2)!==broken ? [true,false] : [false,true]){
      const copy=structuredClone(row);
      if(broken){
        const changed=structuredClone(observed);
        changed.rows[6][4]=-2;
        copy.case.output[1]=JSON.stringify(changed);
      }
      if(annotated){
        const context=reviewContext(c.method,c.target.priorFailure);
        assert.ok(context.outerShell && context.priorContext);
        Object.assign(copy.case,context);
      }
      const prompt=guide+JSON.stringify([copy]);
      const start=Date.now();
      const result=await read(prompt,AbortSignal.timeout(90000),schema);
      const {reviews}=JSON.parse(result.response);
      assert.equal(reviews.length,1);
      assert.equal(reviews[0].id,0);
      console.log(JSON.stringify({trial,broken,annotated,ms:Date.now()-start,tokens:result.tokens,...reviews[0]}));
    }
} finally {
  process.chdir(cwd);
  rmSync(root,{recursive:true,force:true});
}
