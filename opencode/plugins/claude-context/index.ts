import { Plugin } from "@opencode/plugin";
import { defaultDatabasePath } from "../openai-context/limits.ts";
import { readWindows, restoredContext } from "./windows.ts";

// OpenCode's built-in claude-context-caps plugin cuts every Claude model to 432K context. This restores the window
// Claude Code itself reported for each Claude Agent model. It only raises limits.
export default Plugin.define({
  id: "local.claude-context",
  async setup(ctx) {
    await ctx.model.transform((editor) => {
      let windows;
      try {
        windows = readWindows(defaultDatabasePath());
      } catch (error) {
        console.error("[claude-context] could not read the reported windows:", error);
        return;
      }
      if (windows === undefined) {
        console.error("[claude-context] no reported windows found; Claude limits left as they are");
        return;
      }
      for (const model of editor.list("claude-agent")) {
        const context = restoredContext(model, windows);
        if (context !== undefined)
          editor.update(model.providerID, model.id, (draft) => {
            draft.limit = { ...draft.limit, context };
          });
      }
    });
  },
});
