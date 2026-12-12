# Deep system pages

One YAML file per system, at deep/<id>.yaml, where <id> is a system id in
data/internals.json. Hand-written. The pipeline does not overwrite these files.

This is the one agreed shape. The site reads these field names, so a file
that uses other names (text for def, metric for what, version for release,
system for to, a list for how) shows blanks or [object Object].

```yaml
id: agents
rev: 1a2b3c4d5        # tuios commit the text was checked against
what: >               # string: 3 to 5 plain sentences, with an everyday example
why: >                # string: the problem and the main design choice
how: |                # string: markdown, 400 to 900 words, ### headings for sections
  Code refs inline as [label](code:path#Symbol), for example
  [Daemon.handleInput](code:internal/session/daemon_handlers.go#Daemon.handleInput).
ties:                 # list: every system it talks to, both directions
  - to: daemon        # system id
    dir: out          # out | in | both
    over: set-agent-state   # the real message, verb or call names, comma separated
    mode: async       # sync | async
    why: "one sentence"
    critical: true    # on the hot path of a keystroke, a frame or pane output
    code: {path: internal/..., sym: Type.Method}
surfaces:             # map of lists of feature ids from internals.json
  commands: [cmd-...]
  keys: [key-...]
  config: [cfg-...]
  sidebar: []
  features: [verb-..., mode-..., pane-...]
numbers:              # list, measured only; value is a string with its unit
  - what: "binary bytes of its packages"
    value: "1.2 MB"
    how: "go tool nm -size on main at <sha>, the machine and load"
failure:              # list: one entry per way it goes wrong
  - when: "What happens, from the outside."
    then: "What tuios does about it."
    recover: "What the person does, or how it recovers by itself."
history:              # list, oldest first; release and pr only when known
  - {date: 2025-10-01, release: v0.3.0, what: "one sentence", pr: 123}
glossary:             # list
  - {term: harness, def: "one line"}
sequences:            # list, 1 to 3
  - id: agent-state-to-rail
    title: "..."
    participants: [{id: hook, label: "Claude Code hook", system: agents}]
    steps:
      - {from: hook, to: daemon, msg: "under 30 chars", note: "optional, the long text", code: {path: ..., sym: ...}}
```

Optional: refs, a list of {path, line, sym, why}. The site's md() uses it to
put line numbers on backtick refs in how and failure.

A code ref is {path, sym} or {path, grep, label}, as in flows.yaml, so
internals.py can find the line. Every claim is checked against the code at
rev. Public text only.
