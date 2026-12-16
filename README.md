# Claude Code for CamelCode

Runs [Claude Code](https://docs.anthropic.com/en/docs/claude-code) in a terminal tab inside
[CamelCode](https://github.com/Xhelphin/CamelCode). Press **Ctrl+Alt+C** (**Cmd+Alt+C** on macOS):
the Terminal panel opens a **Claude Code** tab, and `claude` starts in your project folder.

## Requirements

- CamelCode with **plugin API 2.1** (adds terminal support for plugins). Older versions show a
  message asking you to update.
- Claude Code installed and on your `PATH` (`claude --version` works in a terminal), or its full
  path set under **Settings → Plugins → Claude Code → Claude Code command**.

## Install

1. Download this repository as a `.zip` (or a release zip), or clone it.
2. In CamelCode: **Settings → Plugins → Install from file…** and choose the zip, or the folder.
3. Allow the **Terminal** permission when asked. The plugin needs it to open a terminal tab and
   type the `claude` command into it.

## Commands

| Command | Where | What it does |
|---|---|---|
| **Open Claude Code** | Tools menu, Ctrl/Cmd+Alt+C | Brings the Claude Code tab to the front, or starts `claude` in the project root. |
| **New Claude Code Session** | Command palette | Always starts another session in a new tab. |
| **Continue Last Claude Code Session** | Tools menu | Starts `claude --continue` (or shows the running session). |
| **Ask Claude Code…** | Editor and project-tree right-click menus | Asks for your question and sends it with an `@file` mention (and the selected line range) to Claude Code: to the running session, or to a new one. |
| **Open Claude Code Here** | Project-tree right-click on a folder | Starts a session in that folder. |

The plugin starts your usual shell (the **terminal.shell** setting, or the system shell) and runs
`claude` in it, so your `PATH`, aliases and shell set-up apply. The shell exits when Claude Code
does: the tab then shows *[process exited]*, and the next **Open Claude Code** starts a new
session. Close the tab to end a session.

## Settings

**Settings → Plugins → Claude Code**:

| Setting | Default | |
|---|---|---|
| Claude Code command | `claude` | The program to run. |
| Extra arguments | *(none)* | Added to every launch as typed, e.g. `--model opus`. |
| Reuse the Claude Code terminal | on | **Open Claude Code** shows the running session rather than starting another. |
| Open when a project opens | off | Starts Claude Code whenever you open a project. |

## Development

The plugin is `manifest.json` and `main.js` (CamelCode plugin API v2.1; see CamelCode's
`docs/plugins.md`). Tests use Node's built-in runner and a fake CamelCode API:

```bash
npm test
```

After editing an installed copy, run **Tools: Reload Plugins** in CamelCode.
