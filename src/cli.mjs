import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { resolveMcpConfig, startStdioBridge } from './bridge.mjs';
import {
  ApiError,
  clearCredentials,
  createClient,
  DEFAULT_BASE_URL,
  resolveConnection,
  saveCredentials,
} from './client.mjs';
import { syncLibraryToDir } from './obsidian.mjs';
import { installBundledSkill } from './skill-install.mjs';

export const CLI_VERSION = '0.1.0';

const HELP = `readapod v${CLI_VERSION} — Official CLI for Readapod transcripts, close readings, highlights & notes

Usage:
  readapod <command> [arguments] [options]

Public commands (no API token required):
  resolve <url>                   Resolve an Apple Podcasts, Spotify, RSS, YouTube or Vimeo link
  cite <url> [--at 12:34]         Generate APA 7, MLA 9 and Chicago 17 citations

Account & Agent commands:
  login [--token <rp_live_...>]   Save a Readapod personal access token (from readapod.com/account#api)
  logout                          Remove saved local credentials
  whoami                          Show signed-in account, plan, credits and token scopes
  mcp                             Run the Readapod stdio MCP bridge (connects to /api/mcp)
  skill install [--target all]    Install the bundled Readapod Agent Skill (claude|codex|cursor|agents|all)

Library, Transcripts & Notes:
  library [--q ...] [--starred]   List episodes in your library
  search <query>                  Search across transcripts (with timestamps) and notes
  episode <id> [--transcript]     Read summary, chapters, close reading, notes & highlights
  transcript <id> [--from 05:00]  Read timestamped transcript slice (--to, --lang, --max-chars)
  studio <id> <kind>              Read generated Studio artifact (mindmap|flashcards|quiz|slides|expressions)
  notebook [--tab all|notes|ai]   List your Notebook feed
  notes list [--item <id>] [--q]  List Markdown notes
  notes get <noteId>              Read a full Markdown note
  notes create --body "..."       Create a Markdown note (--item <id>, --title, --file)
  notes update <noteId>           Replace note title/body (--title, --body, --file)
  notes append <noteId>           Append Markdown to an existing note (--body, --file)
  highlights list <episodeId>     List highlights on an episode
  highlights add <episodeId>      Highlight a verbatim quote (--quote "...", --note, --color)
  organize <episodeId>            Star, rename or file an episode (--star/--unstar, --title, --folder)
  vocab [--status] [--anki]       List saved vocabulary or export Anki CSV
  subs [--new-only]               List subscribed shows and recent episodes
  sync --dir ./podcasts           Export episodes, close readings, highlights & notes to Obsidian/Markdown

Global options:
  --json                          Print raw JSON output (ideal for scripts & AI agents)
  --base-url <url>                Override Readapod server URL (default: ${DEFAULT_BASE_URL})
  -h, --help                      Show help
  -v, --version                   Show version
`;

export function parseArgv(argv) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--') {
      positionals.push(...argv.slice(i + 1));
      break;
    }
    if (arg === '-h' || arg === '--help') {
      flags.help = true;
    } else if (arg === '-v' || arg === '--version') {
      flags.version = true;
    } else if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      if (eq !== -1) {
        flags[arg.slice(2, eq)] = arg.slice(eq + 1);
      } else {
        const key = arg.slice(2);
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('-')) {
          flags[key] = next;
          i += 1;
        } else {
          flags[key] = true;
        }
      }
    } else {
      positionals.push(arg);
    }
  }
  return { positionals, flags };
}

async function readBodyInput(flags) {
  if (typeof flags.file === 'string') return readFile(flags.file, 'utf8');
  if (typeof flags.body === 'string') return flags.body;
  return undefined;
}

function outJson(stdout, data) {
  stdout.write(`${JSON.stringify(data, null, 2)}\n`);
}

function printCitations(stdout, data, styleFilter) {
  stdout.write(`${data.episode.title} — ${data.show.title}\n\n`);
  for (const c of data.citations || []) {
    if (styleFilter && styleFilter !== 'all' && c.style !== styleFilter) continue;
    stdout.write(`${c.label}:\n  ${c.reference}\n  In-text: ${c.inText}\n\n`);
  }
}

export async function runCli(
  argv,
  { stdout = process.stdout, stderr = process.stderr, fetchImpl = fetch } = {},
) {
  const { positionals, flags } = parseArgv(argv);
  if (flags.version) {
    stdout.write(`${CLI_VERSION}\n`);
    return 0;
  }
  if (flags.help || positionals.length === 0) {
    stdout.write(HELP);
    return 0;
  }

  const json = Boolean(flags.json);
  const [command, sub, third] = positionals;
  const conn = await resolveConnection({
    token: typeof flags.token === 'string' ? flags.token : undefined,
    baseUrl: typeof flags['base-url'] === 'string' ? flags['base-url'] : undefined,
  });
  const client = createClient({ baseUrl: conn.baseUrl, token: conn.token, fetchImpl });

  try {
    switch (command) {
      case 'mcp': {
        const mcpConfig = await resolveMcpConfig({
          ...process.env,
          ...(conn.token ? { READAPOD_API_KEY: conn.token } : {}),
          ...(conn.baseUrl ? { READAPOD_URL: conn.baseUrl } : {}),
        });
        await startStdioBridge({ ...mcpConfig, fetchImpl });
        return 0;
      }

      case 'skill': {
        if (sub !== 'install') {
          stderr.write('Usage: readapod skill install [--target claude|codex|cursor|agents|all] [--project]\n');
          return 1;
        }
        const installed = await installBundledSkill({
          target: typeof flags.target === 'string' ? flags.target : 'all',
          project: Boolean(flags.project),
        });
        if (json) {
          outJson(stdout, { installed });
        } else {
          stdout.write(`Installed Readapod Agent Skill to ${installed.length} location(s):\n`);
          for (const entry of installed) stdout.write(`  - ${entry.target}: ${entry.path}\n`);
        }
        return 0;
      }

      case 'login': {
        let token = typeof flags.token === 'string' ? flags.token.trim() : '';
        if (!token) {
          const rl = createInterface({ input: process.stdin, output: stderr });
          try {
            stderr.write(`Create a token at ${conn.baseUrl}/account#api\n`);
            token = (await rl.question('Paste your Readapod token (rp_live_...): ')).trim();
          } finally {
            rl.close();
          }
        }
        if (!token) {
          stderr.write('No token provided.\n');
          return 1;
        }
        const testClient = createClient({ baseUrl: conn.baseUrl, token, fetchImpl });
        const me = await testClient.me();
        const file = await saveCredentials({ token, baseUrl: conn.baseUrl });
        if (json) {
          outJson(stdout, { savedTo: file, ...me });
        } else {
          stdout.write(
            `Signed in as ${me.user.email} (${me.user.planName}, ${me.user.creditsBalance} credits).\nCredentials saved to ${file}\n`,
          );
        }
        return 0;
      }

      case 'logout': {
        await clearCredentials();
        if (json) outJson(stdout, { ok: true });
        else stdout.write('Removed saved Readapod credentials.\n');
        return 0;
      }

      case 'whoami': {
        const me = await client.me();
        if (json) {
          outJson(stdout, me);
        } else {
          stdout.write(
            `${me.user.displayName ? `${me.user.displayName} <${me.user.email}>` : me.user.email}\n` +
              `Plan: ${me.user.planName} · Credits: ${me.user.creditsBalance} · Library: ${me.user.libraryCount}${me.user.libraryLimit ? `/${me.user.libraryLimit}` : ''}\n` +
              (me.token ? `Token: ${me.token.name} (${me.token.prefix}…) · Scopes: ${me.token.scopes.join(', ')}\n` : ''),
          );
        }
        return 0;
      }

      case 'resolve': {
        if (!sub) {
          stderr.write('Usage: readapod resolve <url> [--limit 25]\n');
          return 1;
        }
        const data = await client.resolveLink(sub, flags.limit ? Number(flags.limit) : undefined);
        if (json) {
          outJson(stdout, data);
        } else {
          stdout.write(`${data.show.title} (${data.kind}, ${data.totalEpisodes} episode(s))\n`);
          for (const ep of data.episodes) {
            const mins = ep.minutes ? `${ep.minutes}m` : '?';
            const pub = ep.hasPublisherTranscript ? ' [free publisher transcript]' : '';
            stdout.write(`- ${ep.title} (${mins})${pub}\n`);
          }
        }
        return 0;
      }

      case 'cite': {
        if (!sub) {
          stderr.write('Usage: readapod cite <url> [--at 12:34] [--style apa|mla|chicago|all]\n');
          return 1;
        }
        const data = await client.citeLink(sub, {
          at: typeof flags.at === 'string' ? flags.at : undefined,
          episodeKey: typeof flags.episode === 'string' ? flags.episode : undefined,
        });
        if (json) outJson(stdout, data);
        else printCitations(stdout, data, typeof flags.style === 'string' ? flags.style : 'all');
        return 0;
      }

      case 'library': {
        const data = await client.listLibrary({
          q: typeof flags.q === 'string' ? flags.q : undefined,
          folder: typeof flags.folder === 'string' ? flags.folder : undefined,
          starred: flags.starred ? '1' : undefined,
          sort: typeof flags.sort === 'string' ? flags.sort : undefined,
          limit: flags.limit ? Number(flags.limit) : undefined,
          offset: flags.offset ? Number(flags.offset) : undefined,
          with: flags.meta ? 'meta' : undefined,
        });
        if (json) {
          outJson(stdout, data);
        } else if (!data.items?.length) {
          stdout.write('No episodes found in your library.\n');
        } else {
          for (const item of data.items) {
            const star = item.starred ? '★ ' : '';
            const show = item.show ? ` · ${item.show}` : '';
            stdout.write(
              `${star}${item.title}${show}\n  id: ${item.id} | job: ${item.jobId} | notes: ${item.notes} | highlights: ${item.highlights}\n  ${item.readapodUrl}\n`,
            );
          }
        }
        return 0;
      }

      case 'search': {
        const query = positionals.slice(1).join(' ').trim();
        if (!query) {
          stderr.write('Usage: readapod search <query> [--limit 15]\n');
          return 1;
        }
        const data = await client.search(query, flags.limit ? Number(flags.limit) : undefined);
        if (json) {
          outJson(stdout, data);
        } else {
          if (data.episodes?.length) {
            stdout.write(`Episodes matching "${data.query}":\n`);
            for (const ep of data.episodes) {
              stdout.write(`\n## ${ep.title}${ep.show ? ` (${ep.show})` : ''} [${ep.jobId}]\n`);
              for (const m of ep.matches || []) {
                stdout.write(`  [${m.clock}]${m.speaker ? ` ${m.speaker}:` : ''} ${m.text}\n`);
              }
            }
          }
          if (data.notes?.length) {
            stdout.write(`\nNotes matching "${data.query}":\n`);
            for (const n of data.notes) {
              stdout.write(`- ${n.title || 'Untitled'} (${n.id}): ${n.preview}\n`);
            }
          }
          if (!data.episodes?.length && !data.notes?.length) {
            stdout.write(`No matches for "${data.query}".\n`);
          }
        }
        return 0;
      }

      case 'episode': {
        if (!sub) {
          stderr.write('Usage: readapod episode <id> [--transcript] [--lang <language>]\n');
          return 1;
        }
        const data = await client.getEpisode(sub, {
          transcript: flags.transcript ? '1' : undefined,
          lang: typeof flags.lang === 'string' ? flags.lang : undefined,
        });
        if (json) {
          outJson(stdout, data);
        } else {
          stdout.write(`# ${data.title}\n`);
          if (data.show) stdout.write(`Show: ${data.show}\n`);
          stdout.write(`URL: ${data.readapodUrl}\n\n`);
          if (data.summary) stdout.write(`## Summary\n${data.summary}\n\n`);
          if (data.chapters?.length) {
            stdout.write(`## Chapters\n${data.chapters.map((c) => `- [${c.clock}] ${c.title}`).join('\n')}\n\n`);
          }
          if (data.closeReading?.markdown) {
            stdout.write(`## Close Reading\n${data.closeReading.markdown}\n\n`);
          }
          if (data.highlights?.length) {
            stdout.write(`## Highlights (${data.highlights.length})\n`);
            for (const h of data.highlights) {
              stdout.write(`- [${h.clock}] "${h.quote}"${h.comment ? ` — ${h.comment}` : ''}\n`);
            }
            stdout.write('\n');
          }
          if (data.notes?.length) {
            stdout.write(`## Notes (${data.notes.length})\n`);
            for (const n of data.notes) {
              stdout.write(`- ${n.title || 'Untitled'} (${n.id})\n`);
            }
          }
        }
        return 0;
      }

      case 'transcript': {
        if (!sub) {
          stderr.write('Usage: readapod transcript <id> [--from 05:00] [--to 15:00] [--lang <language>]\n');
          return 1;
        }
        const data = await client.getTranscript(sub, {
          from: typeof flags.from === 'string' ? flags.from : undefined,
          to: typeof flags.to === 'string' ? flags.to : undefined,
          lang: typeof flags.lang === 'string' ? flags.lang : undefined,
          maxChars: flags['max-chars'] ? Number(flags['max-chars']) : undefined,
        });
        if (json) {
          outJson(stdout, data);
        } else {
          stdout.write(`${data.text}\n`);
          if (data.truncated) {
            stderr.write(
              `\n(Truncated at ${data.returnedParagraphs}/${data.totalParagraphs} paragraphs. Continue with --from ${data.nextFromSec})\n`,
            );
          }
        }
        return 0;
      }

      case 'studio': {
        if (!sub || !third) {
          stderr.write('Usage: readapod studio <episodeId> <mindmap|flashcards|quiz|slides|expressions|listening> [--format markdown|json|anki]\n');
          return 1;
        }
        const data = await client.getStudio(sub, third, {
          lang: typeof flags.lang === 'string' ? flags.lang : undefined,
          format: typeof flags.format === 'string' ? flags.format : undefined,
        });
        if (json) outJson(stdout, data);
        else if (data.status !== 'done') stdout.write(`No generated ${third} found for this episode.\n`);
        else if (data.ankiCsv) stdout.write(data.ankiCsv);
        else if (data.markdown) stdout.write(`${data.markdown}\n`);
        else outJson(stdout, data);
        return 0;
      }

      case 'notebook': {
        const data = await client.listNotebook({
          tab: typeof flags.tab === 'string' ? flags.tab : undefined,
          q: typeof flags.q === 'string' ? flags.q : undefined,
          before: typeof flags.before === 'string' ? flags.before : undefined,
        });
        if (json) {
          outJson(stdout, data);
        } else {
          for (const item of data.items || []) {
            stdout.write(`[${item.kind}] ${item.title} (${item.id})\n`);
            if (item.line) stdout.write(`  ${item.line}\n`);
          }
        }
        return 0;
      }

      case 'notes': {
        if (sub === 'list' || !sub) {
          const data = await client.listNotes({
            item: typeof flags.item === 'string' ? flags.item : undefined,
            folder: typeof flags.folder === 'string' ? flags.folder : undefined,
            q: typeof flags.q === 'string' ? flags.q : undefined,
            limit: flags.limit ? Number(flags.limit) : undefined,
          });
          if (json) outJson(stdout, data);
          else {
            for (const n of data.notes || []) {
              const ep = n.episodeTitle ? ` (${n.episodeTitle})` : '';
              stdout.write(`- ${n.title || 'Untitled'}${ep}\n  id: ${n.id} | updated: ${n.updatedAt}\n`);
            }
          }
          return 0;
        }
        if (sub === 'get') {
          if (!third) {
            stderr.write('Usage: readapod notes get <noteId>\n');
            return 1;
          }
          const data = await client.getNote(third);
          if (json) outJson(stdout, data);
          else stdout.write(`# ${data.note.title || 'Untitled'}\n\n${data.note.body}\n`);
          return 0;
        }
        if (sub === 'create') {
          const body = await readBodyInput(flags);
          if (!body) {
            stderr.write('Usage: readapod notes create --body "..." [--title "..."] [--item <id>] [--file note.md]\n');
            return 1;
          }
          const data = await client.createNote({
            itemId: typeof flags.item === 'string' ? flags.item : undefined,
            folderId: typeof flags.folder === 'string' ? flags.folder : undefined,
            title: typeof flags.title === 'string' ? flags.title : '',
            body,
          });
          if (json) outJson(stdout, data);
          else stdout.write(`Created note ${data.note.id}\n${data.note.readapodUrl}\n`);
          return 0;
        }
        if (sub === 'update' || sub === 'append') {
          if (!third) {
            stderr.write(`Usage: readapod notes ${sub} <noteId> --body "..." [--title "..."] [--file note.md]\n`);
            return 1;
          }
          const body = await readBodyInput(flags);
          const data = await client.updateNote(third, {
            title: typeof flags.title === 'string' ? flags.title : undefined,
            body,
            mode: sub === 'append' ? 'append' : 'replace',
          });
          if (json) outJson(stdout, data);
          else stdout.write(`Updated note ${data.note.id} (v${data.note.version})\n${data.note.readapodUrl}\n`);
          return 0;
        }
        stderr.write(`Unknown notes subcommand "${sub}". Use list, get, create, update or append.\n`);
        return 1;
      }

      case 'highlights': {
        if (sub === 'list') {
          if (!third) {
            stderr.write('Usage: readapod highlights list <episodeId>\n');
            return 1;
          }
          const data = await client.listHighlights(third);
          if (json) outJson(stdout, data);
          else {
            for (const h of data.highlights || []) {
              stdout.write(`- [${h.clock}] "${h.quote}"${h.comment ? ` — ${h.comment}` : ''}\n  ${h.readapodUrl}\n`);
            }
          }
          return 0;
        }
        if (sub === 'add') {
          if (!third || typeof flags.quote !== 'string') {
            stderr.write('Usage: readapod highlights add <episodeId> --quote "..." [--note "..."] [--color yellow]\n');
            return 1;
          }
          const data = await client.createHighlight(third, {
            quote: flags.quote,
            nearSec: flags.near ? Number(flags.near) : undefined,
            color: typeof flags.color === 'string' ? flags.color : undefined,
            comment: typeof flags.note === 'string' ? flags.note : undefined,
          });
          if (json) outJson(stdout, data);
          else stdout.write(`Saved highlight [${data.highlight.clock}] ${data.highlight.readapodUrl}\n`);
          return 0;
        }
        stderr.write('Usage: readapod highlights <list|add> <episodeId>\n');
        return 1;
      }

      case 'organize': {
        if (!sub) {
          stderr.write('Usage: readapod organize <episodeId> [--star|--unstar] [--title "..."] [--folder <id|root>]\n');
          return 1;
        }
        const payload = {};
        if (flags.star) payload.starred = true;
        if (flags.unstar) payload.starred = false;
        if (typeof flags.title === 'string') payload.title = flags.title;
        if (typeof flags.folder === 'string') payload.folderId = flags.folder === 'root' ? null : flags.folder;
        const data = await client.organizeEpisode(sub, payload);
        if (json) outJson(stdout, data);
        else stdout.write(`Updated episode ${data.itemId} (${data.readapodUrl})\n`);
        return 0;
      }

      case 'vocab': {
        const format = flags.anki ? 'anki' : 'json';
        const data = await client.listVocab({
          job: typeof flags.job === 'string' ? flags.job : undefined,
          status: typeof flags.status === 'string' ? flags.status : undefined,
          limit: flags.limit ? Number(flags.limit) : undefined,
          format,
        });
        if (json) outJson(stdout, data);
        else if (data.ankiCsv) stdout.write(data.ankiCsv);
        else {
          for (const item of data.items || []) {
            stdout.write(`- ${item.text}${item.meaning ? ` — ${item.meaning}` : ''} (${item.status})\n`);
          }
        }
        return 0;
      }

      case 'subs': {
        const data = await client.listSubscriptions({
          newOnly: flags['new-only'] ? '1' : undefined,
          limit: flags.limit ? Number(flags.limit) : undefined,
        });
        if (json) outJson(stdout, data);
        else {
          stdout.write(`Subscribed shows (${data.subscriptions.length}):\n`);
          for (const s of data.subscriptions) {
            stdout.write(`- ${s.title} (${s.kind}${s.fresh ? `, ${s.fresh} new` : ''})\n`);
          }
          if (data.recentEpisodes?.length) {
            stdout.write('\nRecent episodes:\n');
            for (const ep of data.recentEpisodes) {
              const mark = ep.transcribedJobId ? '✓' : '·';
              stdout.write(`${mark} ${ep.show}: ${ep.title}\n`);
            }
          }
        }
        return 0;
      }

      case 'sync': {
        const dir = typeof flags.dir === 'string' ? flags.dir : './readapod-notes';
        const format = flags.format === 'markdown' ? 'markdown' : 'obsidian';
        const result = await syncLibraryToDir(client, {
          dir,
          format,
          includeTranscript: Boolean(flags.transcript),
          limit: flags.limit ? Number(flags.limit) : 50,
          since: typeof flags.since === 'string' ? flags.since : null,
          folder: typeof flags.folder === 'string' ? flags.folder : null,
          starred: Boolean(flags.starred),
          dryRun: Boolean(flags['dry-run']),
        });
        if (json) {
          outJson(stdout, result);
        } else {
          stdout.write(
            `${result.dryRun ? '[dry-run] ' : ''}Synced ${result.count} episode(s) to ${result.dir} (${result.format}).\n`,
          );
          for (const f of result.files) stdout.write(`  - ${f.path}\n`);
        }
        return 0;
      }

      default:
        stderr.write(`Unknown command "${command}". Run "readapod --help" to see available commands.\n`);
        return 1;
    }
  } catch (error) {
    if (error instanceof ApiError) {
      if (json) outJson(stderr, { error: { code: error.code, status: error.status, message: error.message } });
      else stderr.write(`Error (${error.code}): ${error.message}\n`);
      return 1;
    }
    const msg = error instanceof Error ? error.message : String(error);
    if (json) outJson(stderr, { error: { code: 'cli_error', message: msg } });
    else stderr.write(`Error: ${msg}\n`);
    return 1;
  }
}
