import {draftSchema} from "./meaning.ts";

// A verbatim item needs only one copy in transit. Expand before validation,
// reconciliation and storage. Never infer a missing field or a visual quote.
export function quoteReading() {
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
