# Readapod CLI & MCP Reference

## Public Tools (No API Token)

| MCP Tool | CLI Command | Purpose |
|---|---|---|
| `resolve_link` | `readapod resolve <url> --json` | Resolve Apple Podcasts, Spotify, RSS, YouTube or Vimeo links |
| `cite_episode` | `readapod cite <url> [--at 12:34] --json` | Generate APA 7, MLA 9 and Chicago 17 citations |

## Read Tools (`read` scope)

| MCP Tool | CLI Command | Purpose |
|---|---|---|
| `list_library` | `readapod library [--q ...] [--starred] [--meta] --json` | Browse episodes, folders and tags |
| `search_library` | `readapod search "<query>" --json` | Full-text search across transcripts and notes |
| `get_episode` | `readapod episode <id> [--transcript] --json` | Summary, chapters, close reading, notes and highlights |
| `get_transcript` | `readapod transcript <id> [--from 05:00 --to 15:00] [--lang ...] --json` | Bounded timestamped transcript slice or saved translation |
| `get_studio_artifact` | `readapod studio <id> <mindmap\|flashcards\|quiz\|slides\|expressions> [--format markdown\|json\|anki]` | Read generated Studio documents (read-only) |
| `list_notebook` | `readapod notebook [--tab all\|notes\|ai] [--q ...] --json` | Browse Notebook feed |
| `list_notes` | `readapod notes list [--item <id>] [--folder <id\|root>] [--q ...] --json` | List Markdown notes |
| `get_note` | `readapod notes get <noteId> --json` | Read one note with full Markdown body and version |
| `list_highlights` | `readapod highlights list <episodeId> --json` | List episode highlights with deep links |
| `list_vocab` | `readapod vocab [--status learning\|known] [--anki] --json` | List saved words or export Anki CSV |
| `list_subscriptions` | `readapod subs [--new-only] --json` | List subscribed shows and recent episodes |
| — | `readapod sync --dir ./podcasts [--format obsidian\|markdown] [--transcript] [--since 7d]` | Export library into local Markdown / Obsidian Vault |

## Write Tools (`write:notes` / `write:library` scope)

| MCP Tool | CLI Command | Scope | Purpose |
|---|---|---|---|
| `create_note` | `readapod notes create --body "..." [--title "..."] [--item <id>] [--file note.md]` | `write:notes` | Create episode or standalone Markdown note |
| `update_note` | `readapod notes update <noteId> [--title "..."] [--body "..."] [--file note.md]` | `write:notes` | Replace note (previous version kept in revision history) |
| `append_note` | `readapod notes append <noteId> --body "..." [--file more.md]` | `write:notes` | Append Markdown section without overwriting |
| `create_highlight` | `readapod highlights add <episodeId> --quote "..." [--near 754] [--note "..."] [--color yellow]` | `write:notes` | Anchor a highlight to verbatim transcript text |
| `organize_episode` | `readapod organize <episodeId> [--star\|--unstar] [--title "..."] [--folder <id\|root>]` | `write:library` | Organize library metadata (never deletes) |
