// Run with: node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { activate, shellKind, quote, commandLine, fileMention } from "../main.js";

test("shellKind", () => {
  assert.equal(shellKind("", false), "posix");
  assert.equal(shellKind(null, true), "cmd");
  assert.equal(shellKind("C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe", true), "powershell");
  assert.equal(shellKind("pwsh", false), "powershell");
  assert.equal(shellKind("cmd.exe", true), "cmd");
  assert.equal(shellKind("C:\\Program Files\\Git\\bin\\bash.exe", true), "posix");
  assert.equal(shellKind("/usr/bin/zsh", false), "posix");
});

test("quote", () => {
  assert.equal(quote("--continue", "posix"), "--continue");
  assert.equal(quote("it's a @file", "posix"), `'it'\\''s a @file'`);
  assert.equal(quote("it's", "powershell"), `'it''s'`);
  assert.equal(quote("@lib/Foo.pm", "powershell"), `'@lib/Foo.pm'`);
  assert.equal(quote('say "hi"', "cmd"), `"say ""hi"""`);
  assert.equal(quote("a\nb", "posix"), "'a b'");
});

test("commandLine", () => {
  assert.equal(commandLine({ command: "claude", extraArgs: "", args: [], kind: "posix" }), "claude; exit");
  assert.equal(commandLine({ command: "claude", extraArgs: "--model opus", args: ["--continue"], kind: "cmd" }), "claude --model opus --continue & exit");
  assert.equal(commandLine({ command: "'C:\\x y\\claude.exe'", args: ["hi there"], kind: "powershell" }), "& 'C:\\x y\\claude.exe' 'hi there'; exit");
  assert.equal(commandLine({ command: "", kind: "posix" }), "claude; exit");
});

test("fileMention", () => {
  assert.equal(fileMention("/p/lib/Foo.pm", "/p", null), "@lib/Foo.pm");
  assert.equal(fileMention("C:\\p\\lib\\Foo.pm", "c:\\p", null), "@lib/Foo.pm");
  assert.equal(fileMention("/other/x.pl", "/p", null), "@/other/x.pl");
  assert.equal(fileMention("/p/my file.pl", "/p", null), '@"my file.pl"');
  assert.equal(fileMention("/p/a.pl", "/p", { text: "x", line: 4 }), "@a.pl (line 4)");
  assert.equal(fileMention("/p/a.pl", "/p", { text: "x\ny\nz\n", line: 4 }), "@a.pl (lines 4-6)");
});

// A fake CamelCode API that records what the plugin does.
function fakeApi({ settings = {}, terminal = true, input = "Why?", root = "/proj" } = {}) {
  const log = [];
  const commands = new Map();
  let closed = null;
  let nextId = 1;
  const values = { command: "claude", extraArgs: "", reuseTerminal: true, openOnStartup: false, "terminal.shell": "/bin/bash", ...settings };
  const api = {
    commands: { register: async (id, fn) => commands.set(id, fn) },
    settings: { get: async (k) => values[k] },
    workspace: { root: async () => root },
    notifications: { show: async (msg, kind) => log.push(["notify", kind, msg]) },
    window: { showInput: async () => input },
    editor: { activeFile: async () => "/proj/lib/Foo.pm", getSelection: async () => null },
    events: { on: async () => async () => {} },
  };
  if (terminal) {
    api.terminal = {
      create: async (opts) => {
        const id = nextId++;
        log.push(["create", id, opts.title, opts.cwd]);
        return { id, sendText: async (t) => log.push(["send", id, t]), show: async () => log.push(["show", id]), dispose: async () => {} };
      },
      onDidClose: async (fn) => ((closed = fn), async () => {}),
    };
  }
  return { api, log, run: (id, arg) => commands.get(id)(arg), close: (id) => closed(id), values };
}

test("open starts claude in the project root and reuses the tab", async () => {
  const f = fakeApi();
  await activate(f.api);
  await f.run("open");
  assert.deepEqual(f.log, [["create", 1, "Claude Code", "/proj"], ["send", 1, "claude; exit"], ["show", 1]]);
  await f.run("open");
  assert.deepEqual(f.log.at(-1), ["show", 1]);
  assert.equal(f.log.filter((x) => x[0] === "create").length, 1);
  // Once the session ends, the next open starts a new one.
  f.close(1);
  await f.run("open");
  assert.deepEqual(f.log.at(-2), ["send", 2, "claude; exit"]);
});

test("reuseTerminal off starts a new tab each time; continue passes --continue", async () => {
  const f = fakeApi({ settings: { reuseTerminal: false, extraArgs: "--model opus" } });
  await activate(f.api);
  await f.run("open");
  await f.run("continue");
  assert.deepEqual(f.log.filter((x) => x[0] === "send").map((x) => x[2]), ["claude --model opus; exit", "claude --model opus --continue; exit"]);
});

test("askAboutFile starts with the prompt, or types it into the running session", async () => {
  const f = fakeApi();
  await activate(f.api);
  await f.run("askAboutFile");
  assert.deepEqual(f.log.find((x) => x[0] === "send"), ["send", 1, "claude 'Why? @lib/Foo.pm'; exit"]);
  await f.run("askAboutFile", { path: "/proj/t/a.t", isDir: false });
  assert.deepEqual(f.log.at(-1), ["send", 1, "Why? @t/a.t"]);
  const cancelled = fakeApi({ input: null });
  await activate(cancelled.api);
  await cancelled.run("askAboutFile");
  assert.equal(cancelled.log.length, 0);
});

test("openInFolder starts in that folder", async () => {
  const f = fakeApi();
  await activate(f.api);
  await f.run("openInFolder", { path: "/proj/sub", isDir: true });
  assert.deepEqual(f.log[0], ["create", 1, "Claude Code: sub", "/proj/sub"]);
});

test("openOnStartup opens with the project", async () => {
  const f = fakeApi({ settings: { openOnStartup: true } });
  await activate(f.api);
  assert.deepEqual(f.log[0], ["create", 1, "Claude Code", "/proj"]);
});

test("older CamelCode without api.terminal gets a clear message", async () => {
  const f = fakeApi({ terminal: false });
  await activate(f.api);
  await f.run("open");
  assert.equal(f.log[0][0], "notify");
  assert.match(f.log[0][2], /plugin API 2\.1/);
});
