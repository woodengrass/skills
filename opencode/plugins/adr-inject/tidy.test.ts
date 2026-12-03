import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { changedFiles, snapshot } from "../evidence-ledger/ledger.ts";
import { recordProblems, TidyLoop } from "./tidy.ts";

const record = (body: string[], extra: string[] = []) =>
  ["# Title", "", "Date: 2026-12-04", "Source: user", ...extra, "", ...body].join("\n");
const lines = (count: number) => Array.from({ length: count }, (_, index) => `line ${index + 1}`);

describe("recordProblems", () => {
  test("accepts a record in the current format within the length limit", () => {
    expect(recordProblems(record(lines(10)), 3)).toEqual([]);
  });

  test("flags the old Status and Context format", () => {
    expect(recordProblems(record(["x"], ["Status: active"]), 1).join(" ")).toContain("old format");
    expect(recordProblems(record(["## Context", "x"]), 1).join(" ")).toContain("old format");
  });

  test("flags a body over ten lines, but allows fifteen in a dead-end record", () => {
    expect(recordProblems(record(lines(11)), 1).join(" ")).toContain("11 lines");
    const deadEnd = record(["## Need", ...lines(3), "## Tried", ...lines(12)]);
    expect(recordProblems(deadEnd, 1)).toEqual([]);
    const tooLong = record(["## Need", ...lines(4), "## Tried", ...lines(12)]);
    expect(recordProblems(tooLong, 1).join(" ")).toContain("16 lines");
  });

  test("flags a directory with more than twenty records", () => {
    expect(recordProblems(record(lines(1)), 20)).toEqual([]);
    expect(recordProblems(record(lines(1)), 21).join(" ")).toContain("21 records");
  });
});

describe("TidyLoop", () => {
  let repo: string;
  let sent: string[];
  let loop: TidyLoop;
  const write = (path: string, text = "x\n") => {
    mkdirSync(join(repo, path, ".."), { recursive: true });
    writeFileSync(join(repo, path), text);
  };

  beforeEach(() => {
    repo = realpathSync(mkdtempSync(join(tmpdir(), "adr-tidy-")));
    execFileSync("git", ["init", "-q"], { cwd: repo });
    write("GOALS.md", "# Goals\n");
    write("src/auth/no-jwt.adr.md");
    write("src/auth/session.ts");
    write("src/ui/view.ts");
    write("src/ui/old.ts");
    sent = [];
    loop = new TidyLoop({
      snapshot,
      changes: changedFiles,
      send: async (_sessionID, text) => {
        sent.push(text);
      },
    });
    loop.start("s", repo);
  });

  afterEach(() => rmSync(repo, { recursive: true, force: true }));

  test("asks for a tidy of the directory whose record changed", async () => {
    write("src/auth/no-jwt.adr.md", "changed\n");
    expect(await loop.idle("s")).toBe(true);
    expect(sent[0]).toContain("- src/auth");
  });

  test("names the repository root when GOALS.md changed", async () => {
    write("GOALS.md", "# Goals\n- new\n");
    await loop.idle("s");
    expect(sent[0]).toContain("- the repository root");
  });

  test("asks when a file is deleted beside records, not when one is deleted elsewhere", async () => {
    rmSync(join(repo, "src/ui/old.ts"));
    expect(await loop.idle("s")).toBe(false);
    rmSync(join(repo, "src/auth/session.ts"));
    expect(await loop.idle("s")).toBe(true);
    expect(sent[0]).toContain("- src/auth");
  });

  test("does not ask when only code changed", async () => {
    write("src/auth/session.ts", "changed\n");
    expect(await loop.idle("s")).toBe(false);
  });

  test("the turn answering a tidy request does not trigger another, but the turn after it can", async () => {
    write("src/auth/no-jwt.adr.md", "changed\n");
    await loop.idle("s");
    write("src/auth/no-jwt.adr.md", "tidied\n");
    expect(await loop.idle("s")).toBe(false);
    write("src/auth/no-jwt.adr.md", "changed again\n");
    expect(await loop.idle("s")).toBe(true);
    expect(sent.length).toBe(2);
  });

  test("checks each change once: an idle after an unrelated turn does not ask again", async () => {
    write("src/auth/no-jwt.adr.md", "changed\n");
    await loop.idle("s");
    await loop.idle("s");
    write("src/ui/view.ts", "changed\n");
    expect(await loop.idle("s")).toBe(false);
    expect(sent.length).toBe(1);
  });
});
