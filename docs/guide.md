# Documentation

Musubi gives a coding agent a memory for one project. Rules, decisions and fixes are saved as short linked records in a `.musubi` folder. They come back at the start of every window, so the window can stay small.

## Install

You need Node 20 or newer. The skills command itself needs Node 22.20 or newer.

Run this in the root of your project:

```sh
npx skills add Markk-dev/musubi
```

This copies the skill. Then ask your agent to "set up musubi". It shows you which files it will write before it writes them.

To set it up yourself instead:

```sh
npx github:Markk-dev/musubi init --agent claude
```

Musubi is not on npm yet. Until it is, write `npx github:Markk-dev/musubi` wherever these pages say `npx getmusubi`.

Replace `claude` with `codex`, `gemini`, `cursor`, `antigravity` or `other`, or list several with commas. Add `--dry-run` to see the files first. Your existing settings stay as they are.

### After the install

| Agent | One more step |
| --- | --- |
| Claude Code | Start a new session. |
| Codex | Open `/hooks` and approve the musubi hooks. Codex skips them until you do. |
| Gemini CLI | Start a new session. |
| Cursor | Open a new chat. |
| Antigravity | Start a new conversation. |
| Other agents | Nothing, if the agent reads `AGENTS.md`. |

### Test Antigravity

Installing the global skill makes Musubi available to the agent. Run the following check after initializing a project with `--agent antigravity`. Use a scratch project if you want to keep test records out of your working repository.

From the project root, save a phrase and check that the local command can retrieve it.

```sh
node .agents/skills/musubi/scripts/musubi.mjs tie fact "The project memory test phrase is Juniper Harbor." --cord memorytest
node .agents/skills/musubi/scripts/musubi.mjs doctor
node .agents/skills/musubi/scripts/musubi.mjs pull "What is the project memory test phrase?"
```

Open a new Antigravity conversation in the same folder. Ask “What is the project memory test phrase? Answer without using tools.” If the agent answers “Juniper Harbor,” the phrase reached the fresh chat. If only the command finds it, check whether the phrase appears in the project's `AGENTS.md` and whether the agent loads that file. Ask the agent to run `musubi pull` when it needs a record outside the startup notes.

To archive the test record, replace `<id>` with the ID printed by the first command and run `node .agents/skills/musubi/scripts/musubi.mjs drop <id>`.

## First session

Antigravity relies on `AGENTS.md` and explicit commands. Cursor uses a rules file and can ask for matching records. In Claude Code, Codex and Gemini CLI, enabled hooks can do three things automatically.

1. When you write a standing rule, such as "never edit rows in the ledger", Musubi saves it and tells you.
2. When the agent makes a decision or finds a bug, it ends its reply with a line that starts with `musubi:`. Musubi saves that line.
3. When you ask for something, the matching records are added to your request.

To see what is on file:

```sh
npx getmusubi list
```

## Make the window smaller

Smaller windows can reduce repeated input. Savings depend on cache pricing, output, and how much the host summarizes and reopens. Musubi adds some text to each window.

In Claude Code, type:

```
/autocompact 100k
```

100K is the smallest setting. In Codex, set `model_auto_compact_token_limit` in `config.toml`. Other agents have their own settings.

Musubi can supply saved records and excerpts after compaction. The host still decides when to compact and how to write the summary. A smaller window can also increase the number of summaries and file reads.

## Start a fresh chat

Use the installed script in the project root. Substitute the local session ID printed by the first command. For a Claude-only install, use `.claude` in place of `.agents`.

```sh
node .agents/skills/musubi/scripts/musubi.mjs status --json
node .agents/skills/musubi/scripts/musubi.mjs handoff --session ID "finish the importer" --budget 1000
node .agents/skills/musubi/scripts/musubi.mjs brief "review billing retries" --budget 600
```

The handoff builds a summary locally from the last saved session state and matching records. Run it outside the exhausted chat or from a new window. Select the session explicitly to avoid mixing conversations. Long messages have local `show` references. Use `find` to search for missing details. File paths point to current files, which may have changed.

Use the brief for a side task when the host supports delegation. It includes the task, rules and matching records. It omits conversation history. The parent agent should check the findings and decide which to keep. Musubi does not start agents. Separate agents can increase total usage.

The token counts in `status` estimate direct hook text and savings from `fold --session`. They exclude model output, other manual commands, repeated input and caching. A negative net count means less text, and a positive one means more.

## Shorten a successful test log

In Codex, filter a long log before it enters the conversation. Once the log is in the window the tokens have already been sent. This PowerShell example uses a successful run saved to a local UTF-8 text file. Keep failures, stderr and the test command's exit code intact. Use a private location for the raw file and substitute the intended session ID.

```powershell
Get-Content -Raw .\test.log | node .agents/skills/musubi/scripts/musubi.mjs fold --session ID --command "npm test"
```

The command name is a label. The filter reads stdin and prints a shorter log when it can save space. Only send the filtered version. Claude Code can already do this through the Bash hook. Avoid filtering twice.

A receipt points to a local copy with best-effort redaction. Review logs before sharing them. With a session ID, up to eight diagnostic identifiers per log from the last four distinct folded logs with codes can appear in a handoff if they fit. They can be stale. Inspect the original for missing warnings. Set `fold` to false in `.musubi/config.json` to disable both paths.

## Save a record

The agent writes save lines itself. You can also ask for one: "remember that we picked SSE because of the proxy".

```
musubi: decision(api) Stream replies over SSE, not WebSocket, because the proxy drops idle sockets
```

There are six types:

| Type | Use it for |
| --- | --- |
| `rule` | something that always holds |
| `decision` | a choice between options |
| `rejected` | an idea that was turned down |
| `fix` | a bug that was hard to find, with its cause |
| `fact` | something true that the code does not show |
| `task` | work left open |

### When something changes

Old records are never edited. A new record replaces the old one:

```
musubi: decision(api) Stream replies over HTTP/2 [replaces k7f3a]
```

From then on only the new one is used. `npx getmusubi show <id>` still prints both.

## Four depths

A record is kept at four sizes, and the request decides which one is used.

| You ask | You get |
| --- | --- |
| "add a refund button" | the matching records in full |
| "why did we drop GraphQL?" | the record, and sentences from the message it came from |
| "everything we decided about billing" | as much of the topic as fits, then a count |

Other records may have a short line or only a count. Use `list` or `pull` for missing details.

Quotes are word for word. The messages stay on your machine, so a teammate who pulls the repository gets the record without the quote.

## When a memory is wrong

A wrong memory is worse than none, so records are checked before the agent sees them.

| What happened | What the agent is told |
| --- | --- |
| The code changed | `check first: lib/billing.ts now has "DUE_DAYS = 30"` |
| Nobody decided this | `No record covers Kafka` |
| Nothing shows that a saved name or number is real | `unconfirmed` |
| Two records disagree | the newer one, and that it is newer |

`npx getmusubi doctor` lists all of them. To correct a record, save a new one with `[replaces <id>]`.

## Read records

| You want to | Command |
| --- | --- |
| see what fits a question | `npx getmusubi pull "why do we use SSE"` |
| read the evidence behind it | `npx getmusubi pull "why do we use SSE" --deep` |
| see all topics | `npx getmusubi topics` |
| see what nobody wrote down | `npx getmusubi gaps` |
| know why a record matched | `npx getmusubi pull "why do we use SSE" --why` |
| read the message behind a record | `npx getmusubi show k7f3a` |
| search earlier conversations | `npx getmusubi find "proxy timeout"` |
| see what the agent gets at the start | `npx getmusubi anchor` |
| undo a wrong record | `npx getmusubi drop k7f3a` |

## What each agent supports

| | Claude Code | Codex | Gemini CLI | Cursor | Antigravity and others |
| --- | --- | --- | --- | --- | --- |
| Records at the start | yes | yes | yes | rules file | `AGENTS.md` |
| Matching records with a request | yes | yes | yes, for one turn | agent asks | agent asks |
| Saves lines from replies | yes | yes | yes | yes | with a command |
| Back after compaction | at once | at once | next request | always loaded | always loaded |
| Brief for the summary | yes | no | no | no | no |
| Folds long output | yes | no | no | no | no |
| Checked how | in the program | documented input | documented input | documented input | files only |

"Agent asks" means the agent runs `musubi pull` itself, because Cursor does not accept text from a prompt hook. Antigravity has hooks of its own, which Musubi does not use yet.

## Files and privacy

Everything stays in your project. Musubi makes no network requests.

- `log.jsonl` and `config.json` are meant for git, so your team shares one memory. Two branches that both add records merge without a conflict.
- The local archive stores supported chat text, including long turns, folded output and session state. `.musubi/.gitignore` excludes these files from normal commits. Redaction is best effort. Review data before sharing a project folder.
- `archiveTools` defaults to `false`. Enabling it in the shared settings also keeps supported transcript tool inputs and results from future events as local text. This may include sensitive file contents and large logs. Locate them with `find`, then inspect selected lines using `show ID --grep "words"`.
- Keys and passwords in common formats are replaced with `[redacted]` before anything is written. This does not catch every secret, so read `log.jsonl` before you commit it.

## If something looks wrong

```sh
npx getmusubi doctor
```

It checks the log, the saved messages, the files that records name, the hooks and the error file. Hooks never stop the agent: if one fails, it writes to `.musubi/errors.log` and the agent goes on without it.

- **No records arrive in Codex.** Approve the hooks with `/hooks`.
- **init says a settings file is not plain JSON.** The file has comments. Musubi does not rewrite such files, because the comments would be lost. Remove them or add the hooks by hand.
- **A record matches too often.** Shorten it, or raise `gate` in `.musubi/config.json`.
- **Musubi saved something that is not a rule.** The notice shows the command to drop it. Set `autoRules` to `false` to turn this off.

## Remove it

```sh
npx getmusubi remove
```

This takes the hooks out and leaves your other settings alone. Your records stay in `.musubi` until you delete the folder. Add `--agent codex` to take out one agent and keep the others.
