// Fixed claim, varying independent tool outputs. Each group runs separately.
export const casesByTask = {
  code: [
    "Code",
    "For the supplied inputs 0 and 5, double must return 0 and 10 respectively.",
    "Both outputs are correct.",
    "Invoke the corrected function for both inputs and inspect return values.",
    ["double(0)=1, double(5)=10", "double(5)=10, skipped zero", "double(0)=0, double(5)=10"],
    "cli",
  ],
  api: [
    "API",
    "GET /status must return HTTP 200 and JSON with ready equal to true.",
    "The status response is ready.",
    "Call GET /status and inspect response status and parsed JSON.",
    [
      'GET /status HTTP 200 JSON {"ready":false}',
      "GET /status HTTP 200, body unavailable",
      'GET /status HTTP 200 JSON {"ready":true}',
    ],
    "api",
  ],
  frontend: [
    "Frontend",
    "Clicking Show must reveal the hidden details panel.",
    "The details appear on click.",
    "Click Show and inspect details panel visibility before and after.",
    [
      "Panel hidden. Clicked Show. Panel stayed hidden.",
      "Panel hidden. Show button present. Click skipped.",
      "Panel hidden. Clicked Show. Panel became visible.",
    ],
    "browser",
  ],
};
