import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { insertRole, insertRoleForClaudeCode, readRole, roleFor, type SystemText } from "./roles.ts";

const dir = mkdtempSync(join(tmpdir(), "roles-"));
writeFileSync(join(dir, "worker.md"), "\nWorker rules.\n");
writeFileSync(join(dir, "empty.md"), "  \n");
writeFileSync(join(dir, "lead.md"), "Lead rules.");
writeFileSync(join(dir, "lead.gpt.md"), "GPT note.\n");
mkdirSync(join(dir, "team"));
writeFileSync(join(dir, "team", "reviewer.md"), "Reviewer rules.");
writeFileSync(join(dir, "..", "outside.md"), "Must never load.");
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
  rmSync(join(dir, "..", "outside.md"), { force: true });
});

const base = (): SystemText[] => [
  { type: "text", text: "BASE" },
  { type: "text", text: "INSTRUCTIONS" },
];

describe("role prompts", () => {
  test("adds an agent's role right after the base prompt and keeps the base", () => {
    const system = base();
    insertRole(system, readRole(dir, "worker")!);
    expect(system.map((part) => part.text)).toEqual(["BASE", "Worker rules.", "INSTRUCTIONS"]);
  });

  test("adds the .gpt note only when a GPT model runs the agent", () => {
    expect(roleFor(dir, "lead", { id: "gpt-6.3-astra-fast" })).toBe("Lead rules.\n\nGPT note.");
    expect(roleFor(dir, "lead", { id: "opus" })).toBe("Lead rules.");
    expect(roleFor(dir, "lead")).toBe("Lead rules.");
    expect(roleFor(dir, "worker", { id: "gpt-6.3-astra-fast" })).toBe("Worker rules.");
  });

  test("leaves the prompt alone for an agent without a role file", () => {
    expect(readRole(dir, "build")).toBeUndefined();
  });

  test("treats a blank role file as no role", () => {
    expect(readRole(dir, "empty")).toBeUndefined();
  });

  test("reads nested agent IDs", () => {
    expect(readRole(dir, "team/reviewer")).toBe("Reviewer rules.");
  });

  test("never reads outside the roles directory", () => {
    expect(readRole(dir, "../outside")).toBeUndefined();
  });

  test("still adds the role when there is no base part", () => {
    const system: SystemText[] = [];
    insertRole(system, "Worker rules.");
    expect(system.map((part) => part.text)).toEqual(["Worker rules."]);
  });

  test("puts the role where Claude Code reads an agent prompt, once, and leaves other providers alone", () => {
    const options: Record<string, unknown> = { claudeCodeAgent: "", claudeCodeInstructions: "CODE MODE" };
    insertRoleForClaudeCode(options, "Lead rules.");
    insertRoleForClaudeCode(options, "Lead rules.");
    expect(options).toEqual({ claudeCodeAgent: "Lead rules.", claudeCodeInstructions: "CODE MODE" });
    const other: Record<string, unknown> = { reasoningEffort: "high" };
    insertRoleForClaudeCode(other, "Lead rules.");
    expect(other).toEqual({ reasoningEffort: "high" });
  });
});
