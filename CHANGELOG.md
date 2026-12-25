# Changelog

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [0.2.0] - 2026-12-25

Khipu is now called Musubi. The folder is `.musubi`, the command is `musubi` and save lines start with `musubi:`.

### Added

- Four depths for every record: index, line, record and source. The request decides which one is used.
- Questions about the past get whole sentences from the message a record came from, word for word.
- Questions about a whole topic get every record on it.
- Each record carries a checksum of its message. A message that no longer fits is not quoted.
- Checks against wrong memories. A record keeps the line of code that proves it and says `check first` when that line changes, moves or disappears.
- A question about something nobody recorded is answered with "No record covers …", so the agent does not have to guess.
- A saved line with a name or number that appears in no message, file or output is marked `unconfirmed`.
- When two records disagree, the newer one counts and says so. What the agent wrote never overrules what the user said.
- An edit that breaks a record is reported in the same turn.
- Rules are repeated briefly when they were last seen far back in the window.
- 126 cases for all of this, each run in a real project folder.
- `pull --deep`, `topics`, `gaps`, and `remove --agent` to take out a single agent.
- `init --agent antigravity`, which writes the project rules to `AGENTS.md`.
- Tests for details, whole topics and projects with 3,000 unrelated records.
- A stress test with broken input, very long input and a full session for each agent.

### Fixed

- Removing one of two agents that share `AGENTS.md` leaves the text for the other.

### Changed

- Weak fourth and fifth matches stay out, so an ordinary request carries fewer tokens.
- Shortened lines always show that something was left out.
- Replies are kept up to 8,000 characters behind a record, instead of 2,000.

## [0.1.0] - 2026-12-25

First version, under the name Khipu.

### Added

- Records in an append-only log: rules, decisions, facts, fixes, rejected ideas and tasks, with links between them.
- Anchor: every record in full when they fit in 2,000 tokens, otherwise all rules in full and a short line for each other record.
- Pull: the full text of matching records joins a request, once per window.
- Replay and brief: the last stretch of work comes back after a compaction, and the summary skips what is on file.
- Folding: long command output is shortened in Claude Code. Lines that look like errors stay, and the full text is kept on disk.
- Standing rules in the user's own messages are saved, with a notice and a way to undo it.
- Setup for Claude Code, Codex, Gemini CLI, Cursor and agents that read `AGENTS.md`.
- Common key and password formats are removed before anything is written.
- Benchmarks for matching and for a session with a million tokens of new text.

### Known limits

- Matching works on words. A request that shares no word with a record only finds its short line in the anchor.
- Cursor does not accept text from a prompt hook, so it uses a rules file and the agent looks up details itself.
