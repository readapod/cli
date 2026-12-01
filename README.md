# Readapod CLI

[![npm](https://img.shields.io/npm/v/readapod)](https://www.npmjs.com/package/readapod)

Official command-line tool for [Readapod](https://readapod.com): search podcast and YouTube transcripts, read close readings and Studio mind maps, sync Markdown notes with playable timestamps into **Obsidian**, generate APA/MLA/Chicago citations, and write Markdown notes back to Readapod.

- **Zero runtime dependencies · Node.js >= 20 · MIT License**
- **Free account included** — public `cite` and `resolve` commands even work with no account
- Also bundles the Readapod [Agent Skill](https://github.com/readapod/skill) (`readapod skill install`) and stdio [MCP bridge](https://github.com/readapod/mcp) (`readapod mcp`)

> Documentation: [readapod.com/docs/cli](https://readapod.com/docs/cli) · Create a token: [readapod.com/account#api](https://readapod.com/account#api)

## Try It Now (No Account Needed)

```bash
# APA 7, MLA 9 & Chicago 17 citations with timestamp
npx -y readapod cite "https://podcasts.apple.com/us/podcast/houston-we-have-a-podcast/id1262594123" --at 12:34

# Inspect episodes and check for free publisher transcripts
npx -y readapod resolve "https://podcasts.apple.com/us/podcast/houston-we-have-a-podcast/id1262594123"
```

## Install & Sign In

```bash
npm install --global readapod
readapod login
```

Or pass a token via `READAPOD_API_KEY` from [readapod.com/account#api](https://readapod.com/account#api). Credentials are saved to `~/.config/readapod/credentials.json` (`0600`).

## Common Workflows

```bash
# Browse and search transcripts + notes across your whole library
readapod library
readapod search "pricing models" --json

# Read summary, chapters, close reading, notes & highlights for an episode
readapod episode <id>
readapod transcript <id> --from 05:00 --to 15:00

# Sync your Readapod library into Obsidian (YAML frontmatter + clickable timestamps)
readapod sync --dir ~/Vault/Podcasts --format obsidian

# Save or append a Markdown note back to Readapod (with playable [12:34] jumps)
readapod notes create --item <episodeId> --title "Key takeaways" --body "- Core insight at [12:34]"
readapod notes append <noteId> --body "## Follow-ups\n- Revisit [24:10]"

# Export Studio artifacts or Learn-mode vocabulary to Anki CSV
readapod studio <episodeId> mindmap
readapod vocab --anki > readapod-vocab.csv

# Install the bundled Agent Skill for Claude Code, Codex or Cursor
readapod skill install
```

## Testing

```bash
npm test
```

## License

[MIT](./LICENSE) © 2026 Veya Labs LLC ([Readapod](https://readapod.com))
