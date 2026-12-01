# CLI and TUI

## Commands that run and exit

- Build once, then run the real binary or entry point with the arguments a
  user would type.
- Capture stdout, stderr and the exit code:
  `./app args >.agent/evidence/<task>/out.txt 2>&1; echo "exit $?"`, then
  read the output as a user would: is it clear what happened and what to do
  next?
- Try what users get wrong: a missing argument, a bad value, a file that
  does not exist. Each should give a message a user understands and a
  non-zero exit code.
- Check files the command should have written or changed.
- Use a temporary directory for its data so runs do not touch the user's
  real files: `HOME`, config or data paths pointed at `mktemp -d` when the
  program allows it.

## Interactive programs

The shell cannot type into a program that waits for input, so run it in tmux:

```
tmux new-session -d -s qa-<task> -x 120 -y 40 './app'
tmux send-keys -t qa-<task> 'text to type' Enter
tmux capture-pane -t qa-<task> -p -e > .agent/evidence/<task>/screen-1.txt
tmux kill-session -t qa-<task>
```

- After each key sequence, poll `capture-pane` until the expected text
  appears, with a timeout, instead of sleeping a fixed time. Then read the
  whole captured screen, not only the line you waited for.
- `-e` keeps colors as escape codes; check that highlights and error colors
  land where they should.
- Try a narrow and a wide terminal (`tmux resize-window -t qa-<task> -x 60
  -y 20`), and resize while the program runs.
- Use a unique session name and kill only that session.

### Mouse

If the program takes mouse input, users will click, so click too: every
control the change touches, and the ones a user would reach by mouse rather
than by key. Send the click as an SGR mouse sequence, a press (`M`) then a
release (`m`), at column `X` and row `Y` of the pane, counted from 1:

```
tmux send-keys -t qa-<task> -l $'\e[<0;X;YM\e[<0;X;Ym'
```

Use `0` for the left button, `2` for the right, `64`/`65` for wheel up/down
(press only). Find `X` and `Y` from a `capture-pane` of the current screen,
then capture again to see what the click did.

### The user's own terminal

tmux is a terminal too, and it sends keys its own way: legacy bytes, as if
typed on a U.S. layout. Other terminals send different bytes for the same
key, for example when the program turns on the Kitty keyboard protocol, and
the user's keyboard layout or input method changes them again (Ctrl+q on a
Zhuyin layout can arrive as Ctrl+ㄆ). Passing in tmux shows only that it
works in tmux.

When the change touches shortcuts, key handling or mouse input, also try
those keys in the terminal the user actually uses, with the input source
active on this machine. Ghostty on macOS can be driven by its own
AppleScript, which types through the current layout (System Events is
usually denied):

```
tell application "Ghostty"
  set cfg to new surface configuration
  set command of cfg to "/absolute/path/to/app"
  set wait after command of cfg to true
  set t to terminal 1 of (new window with configuration cfg)
  send key "q" modifiers "control" to t
  perform action "write_screen_file:copy,plain" on t
  close t
end tell
```

`write_screen_file` saves the screen to a temporary file and puts its path
on the clipboard: read it with `cat "$(pbpaste)"`.

For a terminal you cannot drive, say in the report which ones were not
tried and give the user the exact keys to press there.
