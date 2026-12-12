import { describe, expect, test } from "bun:test";
import { recordProblems, tidyNote } from "./record-check.ts";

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

describe("tidyNote", () => {
  test("names the directory, or the repository root, and the files to reread", () => {
    expect(tidyNote("src/auth", ["src/auth/a.adr.md", "GOALS.md"])).toContain(
      "in src/auth. Before you finish this task, reread these",
    );
    expect(tidyNote("src/auth", ["src/auth/a.adr.md", "GOALS.md"])).toContain(": src/auth/a.adr.md, GOALS.md.");
    expect(tidyNote(".", ["GOALS.md"])).toContain("in the repository root.");
  });
});
