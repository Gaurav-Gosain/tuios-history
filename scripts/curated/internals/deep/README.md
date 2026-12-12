# Deep system pages

One YAML file per system, at deep/<id>.yaml, where <id> is a system id in
data/internals.json. Hand-written. The pipeline does not overwrite these files.

```yaml
id: agents
rev: 1a2b3c4d5        # tuios commit the text was checked against
what: >               # 3 to 5 plain sentences, with an everyday example
why: >                # the problem and the main design choice
how: |                # markdown, 400 to 900 words, ### headings for sections
  Code refs inline as [label](code:path#Symbol), for example
  [Daemon.handleInput](code:internal/session/daemon_handlers.go#Daemon.handleInput).
ties:                 # every system it talks to, both directions
  - {to: daemon, dir: out, over: "verb set-agent-state (JSON line on the unix socket)",
     mode: async, why: "...", critical: true, code: {path: ..., sym: ...}}
surfaces: {commands: [cmd-ids], keys: ["Ctrl+B i"], config: ["agents.sound"], sidebar: [ids], features: [feature ids]}
numbers:              # measured only
  - {what: "binary bytes of its packages", value: "1.2 MB", how: "go tool nm -size on main at <sha>"}
failure: >            # plain prose, may be several paragraphs
history:              # oldest first
  - {date: 2025-10-01, release: v0.3.0, what: "...", pr: 123}
glossary:
  - {term: harness, def: "one line"}
sequences:            # 1 to 3
  - id: agent-state-to-rail
    title: "..."
    participants: [{id: hook, label: "Claude Code hook", system: agents}]
    steps: [{from: hook, to: daemon, msg: "set-agent-state", note: "optional", code: {path: ..., sym: ...}}]
```

A code ref is {path, sym} or {path, grep, label}, as in flows.yaml, so
internals.py can find the line. Every claim is checked against the code at
rev. Public text only.
