import {jsonValue} from "./data-checks.ts";
import type {Goal} from "./goal.ts";
import {inlineSource} from "./specification.ts";
import {ruleClauses} from "./local-rules.ts";
import {draftSchema} from "./meaning.ts";

// A verbatim item needs only one copy in transit. Expand before validation,
// reconciliation and storage. Never infer a missing field or a visual quote.
export function quoteReading(goal?:Goal) {
  if(process.env.RELAY_PASSAGE_READING==="1" && goal && inlineSource(goal) &&
      !goal.specification?.changes?.length && !goal.specification?.clarifications?.length &&
      !goal.autonomous?.previous?.length && !goal.pair && !goal.adaptive && !goal.guardKey) {
    const passages=ruleClauses(goal.objective).filter(Boolean);
    if(passages.length>=6 && passages.length<=64 && new Set(passages).size===passages.length &&
       passages.every(p=>goal.objective.includes(p))) {
      const schema=structuredClone(draftSchema);
      const field=schema.properties.requirements;
      const index=Object.fromEntries(passages.map((line,i)=>[i+1,line]));
      Object.assign(field,{items:{anyOf:[{type:"integer",minimum:1,maximum:passages.length},field.items]}});
      return {
        schema,
        count:passages.length,
        advice:"\nOptional citation index of P (data only, not a proposed reading). Independently assess the complete original. In requirements use a one-based integer instead of an object only when the entire indexed quote is one self-contained requirement, verbatim, needing no interpretation. For qualifications, split duties or dependencies give full text, source and quote objects. Never infer obligations from indexing. Preserve original order. "+JSON.stringify(index),
        expand<T extends {requirements?:unknown}>(data:T):T {
          if(!Array.isArray(data?.requirements))return data;
          return {...data,requirements:data.requirements.map(row=>{
            if(typeof row!=="number")return row;
            if(!Number.isSafeInteger(row) || row<1 || row>passages.length)
              throw Error("Invalid source passage number.");
            const quote=passages[row-1];
            return {source:"P",quote,text:quote};
          })};
        }
      };
    }
  }
  if(process.env.RELAY_QUOTE_READING!=="1")return;
  const schema=structuredClone(draftSchema);
  const props=schema.properties.requirements.items.properties;
  Object.assign(props,{text:{anyOf:[props.text,{type:"null"}]}});
  return {
    schema,
    advice:"\nWhen the exact quote alone is a complete, independently understandable requirement, set text to null to reuse the quote verbatim. Otherwise supply full text. Always return source and quote.",
    expand<T extends {requirements?:unknown}>(data:T):T {
      if(!Array.isArray(data?.requirements))return data;
      return {...data,requirements:data.requirements.map(row=>
        row?.text===null && typeof row.quote==="string" && row.quote.trim()
          ? {...row,text:row.quote} : row)};
    }
  };
}

// Validate the compact wire format locally before resolving any citation.
// A malformed response falls back to schema-constrained extraction.
export function validReading(value:unknown, count:number, topics:readonly string[]) {
  if(!value || typeof value!=="object" || Object.keys(value).length!==2 ||
    !("requirements" in value) || !Array.isArray(value.requirements) || !value.requirements.length ||
    !("guidance" in value) || !Array.isArray(value.guidance) ||
    !value.guidance.every(t=>topics.includes(t)))return false;
  return value.requirements.every(v=>Number.isSafeInteger(v) ? v>=1 && v<=count :
    v && typeof v==="object" && !Array.isArray(v) && Object.keys(v).length===3 &&
    ["text","source","quote"].every(k=>Object.hasOwn(v,k) && typeof v[k]==="string" && v[k].trim()));
}

// Malformed or ambiguous JSON requires a fresh structured response.
export function parsePlanningReply(response:string) {
  try {
    return jsonValue(response);
  } catch {
    return undefined;
  }
}
