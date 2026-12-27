# Musubi

Small window. Long memory.

Project memory for coding agents that survives compaction. *Musubi* (結び) is Japanese for a knot, and for the bond it makes.

Musubi saves your project's rules, decisions and fixes as short linked records. At the start of a window, Musubi prioritizes rules and open tasks. A matching request can bring the full record back. Anything that does not fit stays searchable.

Works with Claude Code, Codex, Gemini CLI, Cursor, Antigravity and agents that read `AGENTS.md`. No dependencies, no network requests, no database. The memory is a text file in your repository.

## Install

```sh
npx skills add Markk-dev/musubi
```

Then ask your agent to "set up musubi". Or run the setup yourself:

```sh
npx github:Markk-dev/musubi init --agent claude
```

To test a smaller window in Claude Code, use the following setting. Claude Code saves the threshold in user settings.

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

1. **Load.** The starting budget is 2,000 estimated tokens. Rules and tasks have priority. Large projects get shortened entries, counts or a lookup hint.
2. **Match.** The request selects records. History questions can add excerpts and topic questions get a broader view within budget.
3. **Fold.** Claude Code can shorten long command output automatically. Other hosts can use `musubi fold` on saved logs before sending them. A pattern match keeps likely diagnostics. Check the redacted local copy for omitted lines.
4. **Check.** When a record has evidence, Musubi can flag names or numbers that no longer match. It can also flag a question about a missing decision.
5. **Bring back.** On supported hosts, a compact replay includes request excerpts, selected file paths, the latest known unresolved command failure and the last reply.

For a fresh chat, `musubi status --json` lists local session IDs. Run `musubi handoff --session ID` to build a bounded summary from that session without a model call. For a separate agent, `musubi brief "Investigate billing retries"` returns rules and matching records without parent chat. The host handles delegation.

Musubi borrows the idea of combining a compressed overview with selected details. It works on text outside the model and leaves the attention mechanism unchanged. [Research notes](docs/research.md)

## Numbers

One generated session with a million tokens of new text:

| Window | Tokens sent | Cost | Records kept |
| --- | --- | --- | --- |
| 1M | 806M | 234% | 91.6% |
| 400K | 329M | 100% | 41.9% |
| 200K | 165M | 54% | 16.8% |
| 100K | 85M | 34% | 11.6% |
| 100K + Musubi | 86M | 34% | 95.5% |

The saving comes from the smaller window. Musubi itself costs 1.6% more than the same window without it in this simulation. The test checks whether required records appear before a request. It gives summaries no credit for remembering them.

The false-memory regression suite passed 31 of 63 cases with checks off and 63 of 63 with checks on. These are scripted assertions about the text sent to the model.

In a separate [live Codex test](docs/live-benchmark.md), one four-stage coding task with three explicit summaries used 35,512 tokens alone, 37,767 with Musubi and 15,091 with Musubi filtering repetitive logs. All three passed 27 final code checks. Using local handoffs plus filtering took 6,963 tokens after fixing a failed pilot. Codex requires opting in to both steps.

[Simulation and assumptions](docs/benchmarks.md) · [Before and after, including tokenizer counts](docs/usage-audit.md)

## Limits

- The live comparison used one synthetic task with verbose test logs. Billing and general answer quality remain open questions.
- Quotes come from messages on your own machine. A teammate gets the record, but not the quote.
- Matching works on words. A request can miss a record entirely. A short summary cannot guarantee perfect recall.
- The hooks were checked inside Claude Code. The live Codex harness passed hook output to the model directly. Gemini CLI and Cursor used event fixtures. Antigravity reads `AGENTS.md`, and the setup was not tried inside the app.
- Common key formats are removed before saving. Read `log.jsonl` before you commit it.

## Development

```sh
npm test
npm run bench
npm run site
```

`npm run site` builds the website into `site/dist`. `node site/serve.mjs` shows it on port 4173.

MIT licence. The website uses the Geist fonts by Vercel, under the SIL Open Font License.
