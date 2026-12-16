// Claude Code for CamelCode: runs the `claude` CLI in a Terminal tab.
// Needs CamelCode plugin API 2.1 (api.terminal) and the "terminal" permission.

const TITLE = "Claude Code";

// ---- shell quoting ----

/** Which kind of shell a terminal runs: "posix", "powershell" or "cmd". */
export function shellKind(shell, isWindows) {
  const name = String(shell || "").trim().split(/[\\/]/).pop().toLowerCase();
  if (/^(pwsh|powershell)(\.exe)?$/.test(name)) return "powershell";
  if (/^cmd(\.exe)?$/.test(name)) return "cmd";
  if (name) return "posix";
  // No shell configured: CamelCode uses %COMSPEC% (cmd.exe) on Windows and $SHELL elsewhere.
  return isWindows ? "cmd" : "posix";
}

/** Quote one argument for the given shell. Line breaks become spaces, so the command stays on one line. */
export function quote(arg, kind) {
  const s = String(arg).replace(/\r?\n|\r/g, " ");
  if (/^[\w+=:./\\-]+$/.test(s)) return s;
  if (kind === "powershell") return `'${s.replace(/'/g, "''")}'`;
  if (kind === "cmd") return `"${s.replace(/"/g, '""')}"`;
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

/**
 * The line typed into the shell to start Claude Code. `command` and `extraArgs` are used as typed.
 * The shell exits with Claude Code, so the tab never turns into a plain shell that a prompt
 * meant for Claude could be typed into.
 */
export function commandLine({ command, extraArgs, args = [], kind }) {
  let cmd = String(command || "claude").trim() || "claude";
  // PowerShell needs the call operator to run a quoted path.
  if (kind === "powershell" && /^['"]/.test(cmd)) cmd = `& ${cmd}`;
  const line = [cmd, String(extraArgs || "").trim(), ...args.map((a) => quote(a, kind))].filter(Boolean).join(" ");
  return kind === "cmd" ? `${line} & exit` : `${line}; exit`;
}

// ---- paths ----

function relativeTo(base, path) {
  if (!base || !path) return path;
  const norm = (p) => p.replace(/\\/g, "/").replace(/\/+$/, "");
  const b = norm(base);
  const p = norm(path);
  const win = /^[A-Za-z]:/.test(b);
  const same = win ? p.toLowerCase().startsWith(b.toLowerCase() + "/") : p.startsWith(b + "/");
  return same ? p.slice(b.length + 1) : path;
}

/** "@lib/Foo.pm" (or with a line range) for a file mention in a Claude Code prompt. */
export function fileMention(path, cwd, selection) {
  let ref = relativeTo(cwd, path).replace(/\\/g, "/");
  if (/\s/.test(ref)) ref = `"${ref}"`;
  let where = "";
  if (selection && selection.text) {
    const start = Number(selection.line) || 1;
    const end = start + (selection.text.replace(/\n$/, "").match(/\n/g) || []).length;
    where = end > start ? ` (lines ${start}-${end})` : ` (line ${start})`;
  }
  return `@${ref}${where}`;
}

// ---- the plugin ----

export async function activate(api) {
  const isWindows = /Windows/i.test((globalThis.navigator && navigator.userAgent) || "");

  if (!api.terminal) {
    const warn = () => api.notifications.show("Claude Code needs CamelCode with plugin API 2.1 or later (terminal support). Update CamelCode, then reload the plugin.", "error");
    for (const id of ["open", "newSession", "continue", "askAboutFile", "openInFolder"]) await api.commands.register(id, warn);
    return;
  }

  /** The Claude Code terminal that "Open Claude Code" reuses: { term, cwd }. */
  let main = null;
  const live = new Map(); // id → { term, cwd }

  await api.terminal.onDidClose((id) => {
    live.delete(id);
    if (main && main.term.id === id) main = null;
  });

  const setting = async (key) => api.settings.get(key);
  const kindOfShell = async () => shellKind(await setting("terminal.shell"), isWindows);

  /** Start Claude Code in a new terminal tab. */
  const start = async ({ cwd, args = [], title = TITLE } = {}) => {
    const root = await api.workspace.root();
    const dir = cwd || root || undefined;
    const term = await api.terminal.create({ title, cwd: dir });
    const entry = { term, cwd: dir };
    live.set(term.id, entry);
    const line = commandLine({ command: await setting("command"), extraArgs: await setting("extraArgs"), args, kind: await kindOfShell() });
    await term.sendText(line);
    await term.show();
    return entry;
  };

  /** Bring the main session to the front, or start it. */
  const open = async ({ args = [], prompt } = {}) => {
    if (main && (await setting("reuseTerminal"))) {
      await main.term.show();
      if (prompt) await main.term.sendText(prompt);
      return main;
    }
    main = await start({ args: prompt ? [...args, prompt] : args });
    return main;
  };

  const run = (fn) => async (arg) => {
    try {
      await fn(arg);
    } catch (e) {
      console.error(e);
      await api.notifications.show(`Could not start Claude Code: ${e && e.message ? e.message : e}`, "error");
    }
  };

  await api.commands.register("open", run(() => open()));

  await api.commands.register("newSession", run(async () => {
    main = await start();
  }));

  await api.commands.register("continue", run(async () => {
    if (main && (await setting("reuseTerminal"))) return main.term.show();
    main = await start({ args: ["--continue"] });
  }));

  await api.commands.register("openInFolder", run(async (arg) => {
    const dir = arg && arg.isDir ? arg.path : await api.workspace.root();
    const name = dir ? String(dir).replace(/[\\/]+$/, "").split(/[\\/]/).pop() : "";
    await start({ cwd: dir, title: name ? `${TITLE}: ${name}` : TITLE });
  }));

  await api.commands.register("askAboutFile", run(async (arg) => {
    const path = (arg && arg.path) || (await api.editor.activeFile());
    if (!path) return api.notifications.show("Open a file first.", "warning");
    // A selection only counts when the command came from the editor showing this file.
    const fromEditor = !arg || "selection" in arg || "word" in arg;
    const sel = fromEditor ? await api.editor.getSelection() : null;
    const reuse = main && (await setting("reuseTerminal"));
    const cwd = reuse ? main.cwd : await api.workspace.root();
    const mention = fileMention(path, cwd, sel && sel.text ? sel : null);
    const question = await api.window.showInput(`Ask Claude Code about ${mention}`, { title: TITLE, value: "" });
    if (question === null || question === undefined) return;
    const prompt = question.trim() ? `${question.trim()} ${mention}` : `Take a look at ${mention}`;
    await open({ prompt: prompt.replace(/\r?\n|\r/g, " ") });
  }));

  // Optionally start with each project.
  let startedFor = null;
  const maybeStart = run(async () => {
    const root = await api.workspace.root();
    if (!root || root === startedFor || !(await setting("openOnStartup"))) return;
    startedFor = root;
    if (!main) await open();
  });
  await api.events.on("projectOpened", maybeStart);
  await maybeStart();

  return () => {
    live.clear();
    main = null;
  };
}
