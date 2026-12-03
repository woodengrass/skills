import { dirname, join } from "node:path";
import { adrFiles } from "./adr.ts";

const MAX_BODY = 10;
const MAX_DEAD_END_BODY = 15;
const MAX_PER_DIRECTORY = 20;
const META = /^(Date|Source|From|Status):/;

// Format problems a program can see in a record the agent just wrote. The adr skill holds the rules.
export function recordProblems(text: string, recordsInDirectory: number): string[] {
  const lines = text.split("\n").map((line) => line.trim());
  const problems: string[] = [];
  if (lines.some((line) => line.startsWith("Status:")) || lines.includes("## Context"))
    problems.push("It uses the old format (`Status:` or `## Context`); rewrite it in the format the adr skill shows.");
  if (!lines.some((line) => line.startsWith("Date:"))) problems.push("It has no `Date:` line.");
  if (!lines.some((line) => line.startsWith("Source:"))) problems.push("It has no `Source:` line.");
  const deadEnd = lines.includes("## Tried");
  const limit = deadEnd ? MAX_DEAD_END_BODY : MAX_BODY;
  const body = lines.filter((line) => line !== "" && !line.startsWith("#") && !META.test(line)).length;
  if (body > limit)
    problems.push(
      `Its body has ${body} lines; the limit is ${limit}. Keep only what the code cannot show, and leave out how the code works.`,
    );
  if (recordsInDirectory > MAX_PER_DIRECTORY)
    problems.push(
      `Its directory has ${recordsInDirectory} records; merge, delete or move records down until it has about ${MAX_PER_DIRECTORY}.`,
    );
  return problems;
}

export function problemNote(path: string, problems: string[]): string {
  return [`Decision record check for ${path}:`, ...problems.map((problem) => `- ${problem}`)].join("\n");
}

// Directories whose records need a second look after a turn, from `git diff --name-status` lines relative to the
// repository root: where a record or GOALS.md changed, and where a file was deleted beside records.
export function tidyDirs(top: string, changes: string[]): string[] {
  const dirs = new Set<string>();
  for (const change of changes) {
    const [status, path] = [change.slice(0, 1), change.slice(2)];
    if (path === "GOALS.md" || path.endsWith(".adr.md")) dirs.add(dirname(path));
    else if (status === "D" && adrFiles(join(top, dirname(path))).length > 0) dirs.add(dirname(path));
  }
  return [...dirs].sort();
}

export function tidyMessage(dirs: string[]): string {
  const list = dirs.map((dir) => `- ${dir === "." ? "the repository root" : dir}`).join("\n");
  return [
    "Decision records were changed in this session, or files were deleted beside them, in:",
    list,
    "",
    "Load the `adr` skill. For each directory above, reread its records, the records in every directory above it up to the repository root, and GOALS.md. Apply \"Keeping records current\" and \"What never goes in a record\" to them, and change only what those sections call for. Tell the user in one sentence per record you changed or deleted; if nothing needed changing, say nothing about it.",
  ].join("\n");
}

export interface TidyDeps {
  snapshot(top: string): string | undefined;
  changes(top: string, before: string, after: string): string[];
  send(sessionID: string, text: string): Promise<void>;
}

// Per top-level session: the working tree as of the last idle, and whether the last idle asked for a tidy.
// The turn that answers a tidy request is not checked again, so a tidy never triggers another.
export class TidyLoop {
  private sessions = new Map<string, { top: string; baseline: string; pending: boolean }>();

  constructor(private deps: TidyDeps) {}

  start(sessionID: string, top: string): void {
    if (this.sessions.has(sessionID)) return;
    const baseline = this.deps.snapshot(top);
    if (baseline !== undefined) this.sessions.set(sessionID, { top, baseline, pending: false });
  }

  async idle(sessionID: string): Promise<boolean> {
    const current = this.sessions.get(sessionID);
    if (current === undefined) return false;
    const now = this.deps.snapshot(current.top);
    if (now === undefined) return false;
    const changes = this.deps.changes(current.top, current.baseline, now);
    current.baseline = now;
    if (current.pending) {
      current.pending = false;
      return false;
    }
    const dirs = tidyDirs(current.top, changes);
    if (dirs.length === 0) return false;
    current.pending = true;
    await this.deps.send(sessionID, tidyMessage(dirs));
    return true;
  }
}
