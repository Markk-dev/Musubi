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

## First session

Work as usual. Three things now happen on their own:

1. When you write a standing rule, such as "never edit rows in the ledger", Musubi saves it and tells you.
2. When the agent makes a decision or finds a bug, it ends its reply with a line that starts with `musubi:`. Musubi saves that line.
3. When you ask for something, the matching records are added to your request.

To see what is on file:

```sh
npx getmusubi list
```

## Make the window smaller

This is where the saving comes from. Every request sends the whole window again, so a window a quarter of the size costs about a quarter as much.

In Claude Code, type:

```
/autocompact 100k
```

100K is the smallest setting. In Codex, set `model_auto_compact_token_limit` in `config.toml`. Other agents have their own settings.

Without Musubi, a small window means that the agent forgets more often. With it, the records come back after every compaction, along with your last requests, the files edited so far and the command that still fails.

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
| "everything we decided about billing" | every record on that topic |

The rest of the memory stays in the window as short lines. Each one ends with … when something was left out.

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
- Conversation text, folded output and session state stay on your machine. The `.gitignore` inside `.musubi` takes care of that.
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
