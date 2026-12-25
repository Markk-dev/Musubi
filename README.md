# Musubi

Small window. Long memory.

Project memory for coding agents that survives compaction. *Musubi* (結び) is Japanese for a knot, and for the bond it makes.

Musubi saves your project's rules, decisions and fixes as short linked records. They come back at the start of every window, and the ones that match a request join it in full. So you can work in a small window without the agent forgetting what was agreed.

Works with Claude Code, Codex, Gemini CLI, Cursor, Antigravity and agents that read `AGENTS.md`. No dependencies, no network requests, no database. The memory is a text file in your repository.

## Install

```sh
npx skills add Markk-dev/musubi
```

Then ask your agent to "set up musubi". Or run the setup yourself:

```sh
npx github:Markk-dev/musubi init --agent claude
```

Then make the window smaller. In Claude Code:

```
/autocompact 100k
```

The [documentation](docs/guide.md) covers the other agents.

## How it works

The agent ends a reply with a line such as

```
musubi: decision(api) Stream replies over SSE, not WebSocket, because the proxy drops idle sockets
```

and Musubi keeps it in `.musubi/log.jsonl`. After that:

1. **Load.** A new window starts with all records. If they do not fit in 2,000 tokens, the rules stay in full and the others get a short line.
2. **Match.** Records that fit a request join it in full, once per window. The request decides how deep to go: work gets records, "why did we" also gets the words of the time, and "everything about billing" gets the whole topic.
3. **Fold.** Long command output is shortened in Claude Code. Every line that looks like an error stays.
4. **Check.** Before a record is used, its numbers and names are compared with the code. If they no longer fit, the record says what to check. If nothing is on file, the agent is told so, instead of being left to guess.
5. **Bring back.** After a compaction, the records return with your last requests, the edited files and the command that still fails.

The plan comes from how DeepSeek handles long inputs inside its models: a compressed view of everything, plus the best matches in full. [Research notes](docs/research.md)

## Numbers

One generated session with a million tokens of new text:

| Window | Tokens sent | Cost | Records kept |
| --- | --- | --- | --- |
| 1M | 806M | 234% | 91.6% |
| 400K | 329M | 100% | 41.9% |
| 200K | 165M | 54% | 16.8% |
| 100K | 85M | 34% | 11.6% |
| 100K + Musubi | 86M | 34% | 95.5% |

The saving comes from the smaller window. Musubi itself costs 1.7% more than the same window without it. What it adds is that the agent still has the records.

63 new cases try to plant a false memory: a value that changed in the code, a decision nobody made, a record nothing supports. With the checks off, 31 came out right. With them on, 61 did at the first run and 63 after two fixes, with no extra tokens on average.

These tests count tokens and check what is in the window. No live model was asked. [All benchmarks, with assumptions](docs/benchmarks.md)

## Limits

- No live model has been tested on full tasks yet.
- Quotes come from messages on your own machine. A teammate gets the record, but not the quote.
- Matching works on words. A request that shares no word with a record finds only its short line.
- The hooks were checked inside Claude Code. For Codex, Gemini CLI and Cursor they were tested with documented input only. Antigravity reads `AGENTS.md`, and the setup was not tried inside the app.
- Common key formats are removed before saving. Read `log.jsonl` before you commit it.

## Development

```sh
npm test
npm run bench
npm run site
```

`npm run site` builds the website into `site/dist`. `node site/serve.mjs` shows it on port 4173.

MIT licence. The website uses the Geist fonts by Vercel, under the SIL Open Font License.
