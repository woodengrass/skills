import { Database } from "bun:sqlite";
import { existsSync } from "node:fs";

// OpenCode's claude-agent plugin stores the models Claude Code reported, each with its real context window, in the
// kv table. A plugin's keys are "plugin:<plugin ID as UTF-16 hex>:<name>".
const hex = [..."opencode.provider.claude-agent"].map((c) => c.charCodeAt(0).toString(16).padStart(4, "0")).join("");
export const MODELS_KEY = `plugin:${hex}:models`;

// Context window by model ID. Undefined when the database or the entry is missing, or the stored shape is unknown.
export function readWindows(path: string): Map<string, number> | undefined {
  if (!existsSync(path)) return undefined;
  const db = new Database(path, { readonly: true });
  try {
    const row = db.query("select value from kv where key = ?").get(MODELS_KEY) as { value: string } | null;
    const models = row ? JSON.parse(row.value)?.models : undefined;
    if (!Array.isArray(models)) return undefined;
    const windows = new Map<string, number>();
    for (const model of models)
      if (typeof model?.id === "string" && typeof model.contextWindow === "number") windows.set(model.id, model.contextWindow);
    return windows;
  } finally {
    db.close();
  }
}

// The window to use instead of the current one, or undefined to keep the current one. Only raises.
export function restoredContext(model: { id: string; limit: { context: number } }, windows: Map<string, number>) {
  const window = windows.get(model.id);
  return window !== undefined && window > model.limit.context ? window : undefined;
}
