type Scenario = {
  id: string;
  request: string;
  solution: string;
  defect: [string, string];
  cases: [string, string, number, unknown, string?][];
};
const scenarios: Scenario[] = [
  {
    id: "lookup",
    request:
      'GET /items/{id} returns 200 with {"id":id,"name":name} for string IDs "01" (Tea) and "2" (Milk). Match IDs exactly. Unknown IDs return 404 with {"error":"missing"}.',
    solution: `const id=req.url.slice(7);const name=id==="01"?"Tea":id==="2"?"Milk":null;name?send(200,{id,name}):send(404,{error:"missing"})`,
    defect: ['id==="01"', "Number(id)===1"],
    cases: [
      ["GET", "/items/01", 200, { id: "01", name: "Tea" }],
      ["GET", "/items/2", 200, { id: "2", name: "Milk" }],
      ["GET", "/items/1", 404, { error: "missing" }],
      ["GET", "/items/zero", 404, { error: "missing" }],
    ],
  },
  {
    id: "counter",
    request:
      'Start a shared in-memory count at zero. GET /count reads it. POST /count increments once then returns the updated value. DELETE /count resets to zero. All three return status 200 and {"count":number}.',
    solution: `if(req.method==="POST")count++;if(req.method==="DELETE")count=0;send(200,{count})`,
    defect: ["count=0", "count--"],
    cases: [
      ["GET", "/count", 200, { count: 0 }],
      ["POST", "/count", 200, { count: 1 }],
      ["POST", "/count", 200, { count: 2 }],
      ["GET", "/count", 200, { count: 2 }],
      ["DELETE", "/count", 200, { count: 0 }],
      ["GET", "/count", 200, { count: 0 }],
    ],
  },
  {
    id: "search",
    request:
      'GET /search accepts exactly one nonempty q query parameter. Return 200 with {"query":decodedValue}. Missing, empty or repeated q returns 400 with {"error":"invalid"}.',
    solution: `const q=new URL(req.url,"http://localhost").searchParams.getAll("q");q.length===1&&q[0]?send(200,{query:q[0]}):send(400,{error:"invalid"})`,
    defect: ["q.length===1", "q.length>=1"],
    cases: [
      ["GET", "/search?q=tea+%26+milk", 200, { query: "tea & milk" }],
      ["GET", "/search?q=", 400, { error: "invalid" }],
      ["GET", "/search", 400, { error: "invalid" }],
      ["GET", "/search?q=x&q=y", 400, { error: "invalid" }],
      ["GET", "/search?q=%2B", 200, { query: "+" }],
    ],
  },
  {
    id: "sum",
    request:
      'POST /sum accepts a JSON array of numbers. Return 200 with {"sum":total} including zero for an empty array. Reject invalid JSON, non-arrays or non-number elements with 400 and {"error":"invalid"}.',
    solution: `let body="";for await(const chunk of req)body+=chunk;try{const a=JSON.parse(body);if(Array.isArray(a)&&a.every(x=>typeof x==="number"))return send(200,{sum:a.reduce((x,y)=>x+y,0)})}catch{}send(400,{error:"invalid"})`,
    defect: ['typeof x==="number"', "Number.isFinite(Number(x))"],
    cases: [
      ["POST", "/sum", 200, { sum: 1.5 }, "[2,-0.5]"],
      ["POST", "/sum", 200, { sum: 0 }, "[]"],
      ["POST", "/sum", 400, { error: "invalid" }, '["3"]'],
      ["POST", "/sum", 400, { error: "invalid" }, "{}"],
      ["POST", "/sum", 400, { error: "invalid" }, "["],
    ],
  },
  {
    id: "routing",
    request:
      'Only GET /health returns 200 with {"healthy":true}. Other methods on /health except HEAD return 405 with {"error":"method"}. Unknown paths return 404 with {"error":"path"}. Ignore the query string when routing.',
    solution: `if(req.url.split("?")[0]!=="/health")send(404,{error:"path"});else if(req.method!=="GET")send(405,{error:"method"});else send(200,{healthy:true})`,
    defect: ['req.url.split("?")[0]', "req.url"],
    cases: [
      ["GET", "/health", 200, { healthy: true }],
      ["GET", "/health?probe=1", 200, { healthy: true }],
      ["POST", "/health", 405, { error: "method" }],
      ["DELETE", "/health", 405, { error: "method" }],
      ["POST", "/other", 404, { error: "path" }],
      ["GET", "/healthz", 404, { error: "path" }],
    ],
  },
];
const wrap = (body: string) => ({
  "main.cjs": `let count=0;module.exports=async(req,res)=>{const send=(status,value)=>{res.writeHead(status,{"Content-Type":"application/json"});res.end(JSON.stringify(value))};${body}};`,
});
export const backend = scenarios.map((s) => ({
  id: s.id,
  category: "backend" as const,
  complexity: "medium",
  prompt:
    s.request +
    " Create only main.cjs exporting a Node.js HTTP request handler directly via module.exports. Set Content-Type to application/json. Use built-in modules only. Do not start a server when imported.",
  initial: {} as Record<string, string>,
  correct: wrap(s.solution),
  faulty: wrap(s.solution.replace(...s.defect)),
  examples: s.cases.map(
    ([method, path, status, result, body]) =>
      [
        [method, path, body ?? null],
        [status, result],
      ] as [unknown[], unknown],
  ),
}));
export type BackendCase = (typeof backend)[number];
export const httpDriver = `
const server=require("node:http").createServer(require("./main.cjs"));
server.listen(0,"127.0.0.1",async()=>{
 const results=[];
 for(const [method,path,body] of JSON.parse(process.argv[1])){
 const res=await fetch("http://127.0.0.1:"+server.address().port+path,{method,body,redirect:"manual",headers:{"Content-Type":"application/json"}});
 if(res.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json")throw Error("Wrong type");
 results.push(JSON.stringify([res.status,await res.json()]));
 }
 server.close();
 process.stdout.write(JSON.stringify({results,calls:0}));
});
`;
