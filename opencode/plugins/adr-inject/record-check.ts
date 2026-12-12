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

// Shown once per directory per session, the first time the agent writes a record or GOALS.md there, so the
// tidy happens in the same turn while the agent is still working on records. `files` are the records in that
// directory and every directory above it, and GOALS.md, relative to the repository root.
export function tidyNote(dir: string, files: string[]): string {
  const where = dir === "." ? "the repository root" : dir;
  return [
    `Decision records changed in ${where}. Before you finish this task, reread these and apply the adr skill's "Keeping records current" and "What never goes in a record" to them: ${files.join(", ")}.`,
    "Also check that a record citing the user as its source holds what the user actually said.",
    "Tell the user in one sentence per record you changed or deleted; if nothing needed changing, do not mention it.",
  ].join(" ");
}
