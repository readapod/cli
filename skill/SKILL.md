---
name: readapod
description: Search, read and sync podcast and YouTube transcripts, close readings, highlights, Studio mind maps and Markdown notes from Readapod into Obsidian, local folders or AI research workflows, and write structured notes with playable timestamps back into Readapod. Use when the user asks about podcast episodes, transcripts, show notes, podcast citations, Obsidian podcast sync, or their Readapod library and Notebook.
---

# Readapod Skill

Use Readapod to work with podcast and YouTube transcripts, close readings, highlights, Studio study artifacts, saved vocabulary and Markdown notes.

## Choose the Right Interface

- **Prefer MCP tools** (`readapod` MCP server) when they are available in your tool list.
- **Otherwise use the CLI** (`npx -y readapod ... --json` or `readapod ... --json`).
- **No token yet?** Public commands work without signing in:
  - `npx -y readapod resolve "<url>" --json`
  - `npx -y readapod cite "<url>" --at 12:34 --json`
- For private library, transcript and note commands, ask the user to create a scoped personal access token at `https://readapod.com/account#api` and run `npx -y readapod login` (or set `READAPOD_API_KEY`). Never ask users to paste a token into chat history.

## Core Workflows

### 1. Cross-Episode Research & Verified Quotes

1. Call `search_library` (CLI: `readapod search "<query>" --json`) to locate matching episodes and notes.
2. Inspect the episode metadata, summary and close reading first via `get_episode` (CLI: `readapod episode <id> --json`).
3. Pull only the relevant time windows using `get_transcript` with `from` and `to` (CLI: `readapod transcript <id> --from 12:00 --to 20:00`).
4. Preserve exact speaker names, `[mm:ss]` timestamps and clickable Readapod links (`https://readapod.com/t/<jobId>?t=<sec>`). Quote verbatim when using quotation marks.

### 2. Sync Podcast Knowledge into Obsidian or Local Markdown

1. Run `readapod sync --dir <vault-folder> --format obsidian` (add `--transcript` for full transcripts, `--since 7d` for recent episodes, or `--starred` for starred items).
2. Each episode writes a Markdown file with YAML frontmatter (`title`, `show`, `published`, `source`, `readapod_url`, `tags`), summary, chapters, close reading, highlights and personal notes—with every timestamp converted into a playable Readapod link.

### 3. Write Structured Notes & Highlights Back to Readapod

1. Save takeaways or outlines back into Readapod with `create_note` (or `append_note` to add onto an existing note without overwriting).
2. Include `[mm:ss]` timestamps (e.g. `[14:22]`) so Readapod renders them as clickable playback jumps.
3. Highlight a verbatim spoken passage using `create_highlight` with exact words copied from `get_transcript` and an optional `comment`.

### 4. Study Materials & Vocabulary

- Read existing mind maps, flashcards, quizzes, slides or expression cards with `get_studio_artifact` (CLI: `readapod studio <id> mindmap`). Read-only; never spends credits.
- Export saved vocabulary for Anki with `list_vocab` (`format: "anki"`) or `readapod vocab --anki > vocab.csv`.

## Safety Boundaries

- Readapod API tokens never spend credits and never delete episodes or accounts.
- Never fabricate quotes or timestamps: every quote must come directly from `get_transcript`, `get_episode` or `list_highlights`.
- Never claim YouTube or Vimeo audio downloads are supported; Readapod transcribes public links only.

See `references/commands.md` for the full command and MCP tool reference.
