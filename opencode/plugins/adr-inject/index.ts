import { existsSync, readFileSync } from "node:fs";
import { dirname, relative } from "node:path";
import { Plugin } from "@opencode/plugin";
import { withNote } from "../comment-checker/comments.ts";
import { changedFiles, repoTop, snapshot } from "../evidence-ledger/ledger.ts";
import { adrFiles, entriesFor, LIST_HINT, resolvePath, toolPaths } from "./adr.ts";
import { problemNote, recordProblems, TidyLoop } from "./tidy.ts";

const EDIT_TOOLS = new Set(["edit", "write", "patch"]);

interface SessionState {
  cwd: string;
  fullKeys: Set<string>;
  last: Map<string, string>;
}

// Records go into session instruction entries rather than tool output: they reach the model even when the
// call ran inside Code Mode, and OpenCode keeps them in the baseline after compaction.
export default Plugin.define({
  id: "local.adr-inject",
  async setup(ctx) {
    const states = new Map<string, Promise<SessionState>>();
    const queues = new Map<string, Promise<void>>();

    const state = (sessionID: string) => {
      let existing = states.get(sessionID);
      if (existing === undefined) {
        existing = (async () => {
          const session = await ctx.session.get({ sessionID });
          const entries = await ctx.session.instructions.entry.list({ sessionID });
          const last = new Map<string, string>();
          const fullKeys = new Set<string>();
          for (const entry of entries) {
            if (typeof entry.value !== "string") continue;
            if (entry.key.startsWith("adr.") || entry.key.startsWith("goals.")) last.set(entry.key, entry.value);
            if (entry.key.startsWith("adr.") && !entry.value.includes(LIST_HINT))
              fullKeys.add(entry.key);
          }
          return { cwd: session.location.directory, fullKeys, last };
        })();
        existing.catch(() => states.delete(sessionID));
        states.set(sessionID, existing);
      }
      return existing;
    };

    const sync = async (sessionID: string, paths: string[]) => {
      const current = await state(sessionID);
      for (const path of paths) {
        const file = resolvePath(path, current.cwd);
        if (file === undefined) continue;
        for (const entry of entriesFor(file, current.fullKeys)) {
          if (entry.value === undefined) {
            if (!current.last.has(entry.key)) continue;
            await ctx.session.instructions.entry.remove({ sessionID, key: entry.key });
            current.last.delete(entry.key);
            current.fullKeys.delete(entry.key);
            continue;
          }
          if (entry.full) current.fullKeys.add(entry.key);
          if (current.last.get(entry.key) === entry.value) continue;
          await ctx.session.instructions.entry.put({ sessionID, key: entry.key, value: entry.value });
          current.last.set(entry.key, entry.value);
        }
      }
    };

    const tidy = new TidyLoop({
      snapshot,
      changes: changedFiles,
      send: async (sessionID, text) => {
        await ctx.session.synthetic({ sessionID, text, metadata: { source: "adr-tidy" } });
      },
    });
    const started = new Set<string>();

    await ctx.tool.hook("execute.before", async (event) => {
      if (started.has(event.sessionID)) return;
      started.add(event.sessionID);
      try {
        const session = await ctx.session.get({ sessionID: event.sessionID });
        if (session.parentID !== undefined) return;
        const top = repoTop(session.location.directory);
        if (top !== undefined) tidy.start(event.sessionID, top);
      } catch (error) {
        console.error("[adr-inject] tidy start:", error);
      }
    });

    // After a turn that changed records or deleted files beside them, ask the agent once to tidy those records.
    await ctx.session.hook("experimental.idle", async (event) => {
      if (event.background.some((work) => work.sessionID === event.sessionID)) return;
      await tidy.idle(event.sessionID).catch((error) => console.error("[adr-inject] tidy:", error));
    });

    await ctx.tool.hook("execute.after", async (event) => {
      if (event.status !== "completed") return;
      const paths = toolPaths(event.tool, event.input);
      if (paths.length === 0) return;
      if (EDIT_TOOLS.has(event.tool)) {
        try {
          const cwd = (await state(event.sessionID)).cwd;
          const notes: string[] = [];
          for (const path of paths) {
            const file = resolvePath(path, cwd);
            if (file === undefined || !file.endsWith(".adr.md") || !existsSync(file)) continue;
            const problems = recordProblems(readFileSync(file, "utf8"), adrFiles(dirname(file)).length);
            if (problems.length > 0) notes.push(problemNote(relative(repoTop(cwd) ?? cwd, file), problems));
          }
          if (notes.length > 0)
            event.result = {
              ...event.result,
              content: withNote(event.result.content, event.result.output, notes.join("\n\n")) as typeof event.result.content,
            };
        } catch (error) {
          console.error("[adr-inject] record check:", error); // a bug here must not break edits
        }
      }
      // One session's updates run in order so parallel calls do not race on the same entry.
      const previous = queues.get(event.sessionID) ?? Promise.resolve();
      const next = previous
        .then(() => sync(event.sessionID, paths))
        .catch((error) => console.error("[adr-inject]", error));
      queues.set(event.sessionID, next);
      return next;
    });
  },
});
