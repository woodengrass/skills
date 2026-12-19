import { Database } from "bun:sqlite";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readWindows, restoredContext } from "./windows.ts";

// Copied from a real OpenCode 2.5.1 database.
const KEY =
  "plugin:006f00700065006e0063006f00640065002e00700072006f00760069006400650072002e0063006c0061007500640065002d006100670065006e0074:models";

let dir: string;
beforeEach(() => (dir = mkdtempSync(join(tmpdir(), "claude-context-"))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const makeDb = (key: string, value: unknown) => {
  const path = join(dir, "opencode.db");
  const db = new Database(path);
  db.run("create table kv (key text primary key, value text)");
  db.run("insert into kv values (?, ?)", [key, JSON.stringify(value)]);
  db.close();
  return path;
};

test("reads reported windows and skips models without one", () => {
  const windows = readWindows(makeDb(KEY, { models: [{ id: "opus", contextWindow: 1000000 }, { id: "new" }] }));
  expect(windows).toEqual(new Map([["opus", 1000000]]));
});

test("undefined when the database, the key or the known shape is missing", () => {
  expect(readWindows(join(dir, "none.db"))).toBeUndefined();
  expect(readWindows(makeDb("other", {}))).toBeUndefined();
  rmSync(join(dir, "opencode.db"));
  expect(readWindows(makeDb(KEY, { nothing: true }))).toBeUndefined();
});

test("only raises, and leaves unlisted models", () => {
  const windows = new Map([["opus", 1000000]]);
  expect(restoredContext({ id: "opus", limit: { context: 432000 } }, windows)).toBe(1000000);
  expect(restoredContext({ id: "opus", limit: { context: 1000000 } }, windows)).toBeUndefined();
  expect(restoredContext({ id: "opus", limit: { context: 2000000 } }, windows)).toBeUndefined();
  expect(restoredContext({ id: "other", limit: { context: 432000 } }, windows)).toBeUndefined();
});
