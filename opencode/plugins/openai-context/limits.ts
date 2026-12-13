import { Database } from "bun:sqlite";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

export type Limit = { context: number; input?: number; output: number };

// OpenCode keeps the models.dev catalog in its own database under models-dev:v<N>:catalog. The number changes
// with OpenCode updates, so the highest one present is used.
const CATALOG_KEY_PATTERN = /^models-dev:v(\d+):catalog$/;

export function defaultDatabasePath(env: Record<string, string | undefined> = process.env): string {
  return join(env.XDG_DATA_HOME || join(homedir(), ".local", "share"), "opencode", "opencode.db");
}

export function newestCatalogKey(keys: string[]): string | undefined {
  let best: { key: string; version: number } | undefined;
  for (const key of keys) {
    const match = CATALOG_KEY_PATTERN.exec(key);
    if (match && (best === undefined || Number(match[1]) > best.version)) best = { key, version: Number(match[1]) };
  }
  return best?.key;
}

// The catalog's limits for one provider, by model ID. Undefined when the database or the entry is missing,
// or the stored shape is one this plugin does not know.
export function readCatalogLimits(path: string, provider: string): Map<string, Limit> | undefined {
  if (!existsSync(path)) return undefined;
  const db = new Database(path, { readonly: true });
  try {
    const keys = db.query("select key from kv where key like 'models-dev:v%:catalog'").all() as { key: string }[];
    const key = newestCatalogKey(keys.map((row) => row.key));
    if (key === undefined) return undefined;
    const row = db.query("select value from kv where key = ?").get(key) as { value: string };
    return catalogLimits(JSON.parse(row.value), provider);
  } finally {
    db.close();
  }
}

type Entry = { id?: string; limit?: Limit };

// Two stored shapes are known:
// v3: { body: { [provider]: { models: { [id]: { limit } } } } }, body possibly a JSON string.
// v7: { base: base64 gzip of [{ info: { id }, models: [{ id, limit }] }] }.
export function catalogLimits(stored: unknown, provider: string): Map<string, Limit> | undefined {
  const record = stored as { body?: unknown; base?: unknown } | null;
  let entries: [string, Entry][] | undefined;
  if (typeof record?.base === "string") {
    const providers = JSON.parse(gunzipSync(Buffer.from(record.base, "base64")).toString());
    const found = Array.isArray(providers) ? providers.find((p) => p?.info?.id === provider) : undefined;
    if (Array.isArray(found?.models)) entries = (found.models as Entry[]).map((model) => [model?.id ?? "", model]);
  } else {
    const catalog = typeof record?.body === "string" ? JSON.parse(record.body) : record?.body;
    const models = catalog?.[provider]?.models;
    if (models !== null && typeof models === "object") entries = Object.entries(models as Record<string, Entry>);
  }
  if (entries === undefined) return undefined;
  const limits = new Map<string, Limit>();
  for (const [id, model] of entries) {
    const limit = model?.limit;
    if (id && typeof limit?.context === "number" && typeof limit.output === "number") limits.set(id, limit);
  }
  return limits;
}

// The catalog limit to use instead of the current one, or undefined to keep the current one. Only raises.
export function restoredLimit(model: { id: string; modelID?: string; limit: Limit }, catalog: Map<string, Limit>) {
  const names = [model.modelID, model.id, model.id.replace(/-fast$/, "")].filter((name): name is string => !!name);
  const limit = names.map((name) => catalog.get(name)).find((found) => found !== undefined);
  if (limit === undefined) return undefined;
  const size = (l: Limit) => l.input ?? l.context;
  return size(limit) > size(model.limit) ? { ...limit } : undefined;
}
