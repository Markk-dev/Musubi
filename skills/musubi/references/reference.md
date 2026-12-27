# Musubi reference

## Commands

| Command | What it does |
| --- | --- |
| `init --agent claude,codex` | Adds hooks and copies the skill into the project. `--dry-run` only lists the files. |
| `remove` | Takes the hooks out. Records stay. |
| `tie <type> "<text>"` | Saves a record. `--cord <topic>`, `--replaces <id>`, `--needs <id>`, `--because <id>`, `--about <id>`, `--key <word>`, `--importance <0..1>` |
| `pull "<question>"` | Shows matching records. `--deep` quotes the messages they came from. `--why` prints the score and the reason. `--budget <tokens>` |
| `topics` | Every topic, with a count for each type. |
| `show <id>` | One record, its source message and what it replaced. For folded output, `--grep "<text>"` |
| `list [type or topic]` | Records in force. `--all` adds replaced and archived ones. |
| `find "<words>"` | Searches earlier conversations on this machine. |
| `drop <id>` / `restore <id>` | Archives a record, or brings it back. Nothing is deleted. |
| `anchor` | Prints the text loaded at the start of a window. |
| `status` | Estimated hook tokens and counts. `--json` includes local session IDs, added tokens, folded tokens and net tokens. |
| `fold [--session ID] [--command NAME]` | Filters a long log from stdin. The command label helps skip reads and is never executed. Giving a session records savings and recent diagnostic IDs. |
| `handoff --session ID [task]` | Local summary for a fresh chat. Defaults to 1,000 estimated tokens. The optional task helps select paths and records. |
| `brief "<task>"` | Rules and matching records for an isolated side task. Defaults to 600 estimated tokens. Both commands accept `--budget N`. |
| `gaps` | Questions about the past that had no record. |
| `doctor` | Checks the log, the saved messages and the setup. Lists records that no longer fit the code, that nothing confirms, or that disagree. |

`pull`, `topics`, `list`, `show` and `status` accept `--json`.

## Four depths

One record can be shown at four sizes. Musubi picks the size from the request. The smaller ones always point to the full record by its id or topic.

| Depth | Holds | Used for |
| --- | --- | --- |
| index | the topic and a count | records that do not fit at the start of a window |
| line | the start of the text | the rest of the memory, at the start of a window |
| record | full text and links | rules, and matches for a request to do something |
| source | whole sentences from the message it came from, word for word | questions about the past: why, what happened, again |

Topic requests expand as many records as fit, followed by short lines or a count. The agent can use `list` to inspect the rest.

A quoted message has to fit the checksum in its record.

## Checks

All checks are plain code. They cost tokens only when there is something to say.

| Check | When | What the agent sees |
| --- | --- | --- |
| Proof | A record is saved with the line of code that shows its number or name. The line is read again before the record is used. | `check first: lib/billing.ts now has "DUE_DAYS = 30"` |
| Source | A record is saved. Its names and numbers must appear in a message from the user, a file or an output. | `unconfirmed: …` |
| Conflict | Two records say the same with another value. | The newer one, with `newer record: …` when it is not certain |
| Gap | A question about a decision names something that no record holds. | `No record covers Kafka (musubi). …` |
| Edit | A change makes a record wrong. | `Out of date: …`, in the same turn |
| Distance | A rule was last shown more than `farTokens` ago. | `Still in force: …` |

A record that was changed on purpose is saved again with `[replaces <id>]`. Set `check` to `false` to turn all of this off.

## Links

| Link | Meaning | Effect |
| --- | --- | --- |
| `replaces` | this record holds now, the other one no longer does | the old one is never shown again on its own |
| `needs` | this only makes sense with the other one | a match brings both |
| `because` | the other one is the reason | a match usually brings both |
| `about` | same subject | a strong match brings both |

## Files in `.musubi/`

| File | Shared in git | Holds |
| --- | --- | --- |
| `log.jsonl` | yes | every record and change, one JSON object a line, append only |
| `config.json` | yes | settings |
| `source.jsonl` | no | the message each record came from |
| `gaps.jsonl` | no | questions about the past that had no record |
| `turns.jsonl` | no | earlier requests and replies, for `find` |
| `blobs/` | no | redacted folded output, long messages and optional tool text |
| `state/` | no | what each session's window already holds |
| `errors.log` | no | hook failures |

Keys, tokens and passwords with a known shape are replaced with `[redacted]` before anything is written. That catches common formats, not every secret.

## Settings in `config.json`

| Setting | Default | Meaning |
| --- | --- | --- |
| `anchorTokens` | 2000 | cap for the text at the start of a window |
| `pullTokens` | 450 | cap for records added to one request |
| `pullMax` | 5 | most records added to one request |
| `sourceTokens` | 150 | cap for words quoted from earlier messages |
| `topicTokens` | 700 | cap when a request asks about a whole topic |
| `replayTokens` | 700 | cap for the replay after a compaction |
| `gate` | 0.27 | weakest match that is still added, from 0 to 1 |
| `fold` | true | shorten long command output through the Claude Code hook or explicit `fold` command |
| `archiveTools` | false | store supported transcript tool inputs and results in local blobs for `find` and `show` |
| `foldTokens` | 1500 | output below this is left alone |
| `autoRules` | true | save standing rules found in the user's own messages |
| `check` | true | compare records with the code, with their source and with each other |
| `farTokens` | 40000 | after this many tokens a matching rule is repeated briefly |

## Reading a handoff

Use `status --json` to choose a session ID. `handoff` uses that session's saved state. `brief` excludes session history and source quotes. The commands require enough room for the task and active rules. They do not change the host window, launch a subagent or call a model. Treat old excerpts and diagnostics as historical data. Verify current requirements and code.

`archiveTools` applies to future supported transcript events. It can retain sensitive file contents and increase disk use. The setting is shared in config.json. Check local policy before enabling it. Binary files, sidechains, unsupported formats and omitted events cannot be reconstructed. The archive stores text that the host exposed. It cannot reproduce a whole filesystem.

All budgets use an estimate. `use.netTokens` is added hook text minus removed stdout, including the fold notice in the replacement. A negative value means less text. Counts include the expected Claude replay at compact start and explicit `fold --session` savings. They exclude repeat sends, model output, other manual commands, host formatting, cache pricing and account limits. Older sessions can lack fields.

## Ranking

`S(n) = R + 0.6 D + 0.12 I + 0.05 F + 0.08 C`

`R` is how well the record matches the request, `D` how strongly a matching record links to it, `I` importance, `F` freshness, `C` confidence. A record needs `R` or `D` above `gate`. Importance, freshness and confidence only order records that already match.
