import { mkdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { projectKey } from "../runtime/checkpoint.ts";
import type { Backend } from "./backend.ts";
import type { ModelReasoningEffort } from "@openai/codex-sdk";

export type Preference = {
  model?: string;
  modelReasoningEffort?: ModelReasoningEffort;
};
export function preferences(home: string, name?: string) {
  const dir = join(home, "terminal-goals", "models");
  const file = join(dir, projectKey(home, process.cwd(), name) + ".json");
  let values: Partial<Record<Backend, Preference>> = {};
  try {
    values = JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  return {
    get: (backend: Backend) => values[backend],
    save(backend: Backend, { model, modelReasoningEffort }: Preference) {
      values[backend] = { model, modelReasoningEffort };
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      writeFileSync(file + "." + process.pid, JSON.stringify(values), {
        mode: 0o600,
      });
      renameSync(file + "." + process.pid, file);
    },
  };
}

// The API lists IDs, not supported reasoning levels. Offer only known controls.
export function apiCatalog(ids: string[]) {
  return ids
    .filter((id) =>
      /^(gpt-[456](?:\.\d+)?(?:-(?:mini|nano|astra|terra|sol|luna|codex))?|gpt-4o(?:-mini)?|o[134](?:-mini)?)$/.test(
        id,
      ),
    )
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
    .map((slug) => {
      const levels: ModelReasoningEffort[] = /^(gpt-[56]|o)/.test(slug)
        ? ["low", "medium", "high"]
        : [];
      return {
        slug,
        description: "OpenAI API · " + slug,
        visibility: "list",
        context_window: 0,
        effective_context_window_percent: 100,
        default_reasoning_level: levels.length ? "medium" : "default",
        supported_reasoning_levels: levels.map((effort) => ({
          effort,
          description: effort + " reasoning effort",
        })),
      };
    });
}

export async function apiModels(key: string) {
  const response = await fetch("https://api.openai.com/v1/models", {
    headers: { Authorization: "Bearer " + key },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok)
    throw Error(
      "Could not load API models (" +
        response.status +
        "). Check OPENAI_API_KEY.",
    );
  return apiCatalog(
    (await response.json()).data.map((m: { id: string }) => m.id),
  );
}
