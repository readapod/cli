import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Formats a Readapod episode bundle into clean Obsidian / Markdown files with YAML frontmatter
 * and clickable Readapod timestamp links (`https://readapod.com/t/<jobId>?t=<sec>`).
 */

export function slugifyFilename(title, fallback = 'episode') {
  const cleaned = String(title || '')
    .normalize('NFKD')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 90);
  return cleaned || fallback;
}

function yamlString(value) {
  return JSON.stringify(String(value ?? ''));
}

function yamlList(items) {
  if (!items.length) return '[]';
  return `\n${items.map((item) => `  - ${yamlString(item)}`).join('\n')}`;
}

/** Replaces `[12:34]` or `[1:02:03]` markers in Markdown text with clickable Readapod links. */
export function linkTimestamps(markdown, readapodUrl) {
  if (!markdown || !readapodUrl) return markdown || '';
  return markdown.replace(/\[(\d{1,2}:\d{2}(?::\d{2})?)\](?!\()/g, (match, clock) => {
    const parts = clock.split(':').map(Number);
    const sec =
      parts.length === 3
        ? parts[0] * 3600 + parts[1] * 60 + parts[2]
        : parts[0] * 60 + parts[1];
    if (!Number.isFinite(sec)) return match;
    const join = readapodUrl.includes('?') ? '&' : '?';
    return `[${clock}](${readapodUrl}${join}t=${sec})`;
  });
}

export function renderEpisodeMarkdown(episode, { format = 'obsidian', includeTranscript = false } = {}) {
  const tags = [
    ...(format === 'obsidian' ? ['readapod', episode.kind === 'youtube' ? 'youtube' : 'podcast'] : []),
    ...(episode.tags || []).map((t) => t.name.toLowerCase().replace(/\s+/g, '-')),
  ];
  const uniqueTags = [...new Set(tags)];
  const folder = (episode.folderPath || []).map((f) => f.name).join('/');
  const frontmatter = [
    '---',
    `title: ${yamlString(episode.title)}`,
    ...(episode.show ? [`show: ${yamlString(episode.show)}`] : []),
    ...(episode.author ? [`author: ${yamlString(episode.author)}`] : []),
    ...(episode.publishedAt ? [`published: ${yamlString(episode.publishedAt.slice(0, 10))}`] : []),
    ...(episode.durationSec ? [`duration_sec: ${episode.durationSec}`] : []),
    ...(folder ? [`folder: ${yamlString(folder)}`] : []),
    ...(episode.sourceUrl ? [`source: ${yamlString(episode.sourceUrl)}`] : []),
    `readapod_url: ${yamlString(episode.readapodUrl)}`,
    `readapod_id: ${yamlString(episode.itemId)}`,
    `readapod_job: ${yamlString(episode.jobId)}`,
    `starred: ${Boolean(episode.starred)}`,
    `tags: ${yamlList(uniqueTags)}`,
    '---',
  ];

  const sections = [frontmatter.join('\n'), '', `# ${episode.title}`];
  const metaParts = [
    episode.show ? `**Show:** ${episode.show}` : null,
    episode.publishedAt ? `**Published:** ${episode.publishedAt.slice(0, 10)}` : null,
    `[Open in Readapod](${episode.readapodUrl})`,
  ].filter(Boolean);
  sections.push('', metaParts.join(' · '));

  if (episode.summary) {
    sections.push('', '## Summary', '', linkTimestamps(episode.summary, episode.readapodUrl));
  }

  if (episode.chapters?.length) {
    sections.push(
      '',
      '## Chapters',
      '',
      ...episode.chapters.map((ch) => `- [${ch.clock}](${ch.url}) ${ch.title}`),
    );
  }

  if (episode.closeReading?.markdown) {
    sections.push(
      '',
      '## Close Reading',
      '',
      linkTimestamps(episode.closeReading.markdown, episode.readapodUrl),
    );
  } else if (episode.keyPoints?.length) {
    sections.push(
      '',
      '## Key Points',
      '',
      ...episode.keyPoints.map((kp) => {
        if (typeof kp === 'string') return `- ${linkTimestamps(kp, episode.readapodUrl)}`;
        const stamp = kp.clock && kp.url ? ` [${kp.clock}](${kp.url})` : kp.clock ? ` [${kp.clock}]` : '';
        return `- ${linkTimestamps(kp.text || '', episode.readapodUrl)}${stamp}`;
      }),
    );
  }

  if (episode.highlights?.length) {
    sections.push('', '## Highlights', '');
    for (const hl of episode.highlights) {
      sections.push(`> "${hl.quote}" — [${hl.clock}](${hl.readapodUrl})`);
      if (hl.comment) sections.push(`>\n> *Note:* ${hl.comment}`);
      sections.push('');
    }
  }

  if (episode.notes?.length) {
    sections.push('', '## My Notes', '');
    for (const note of episode.notes) {
      const heading = note.title?.trim() || 'Untitled Note';
      sections.push(`### ${heading}`, '');
      sections.push(linkTimestamps(note.body, episode.readapodUrl), '');
    }
  }

  if (includeTranscript && episode.transcript?.text) {
    sections.push('', '## Transcript', '', episode.transcript.text);
  }

  return `${sections.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd()}\n`;
}

export async function syncLibraryToDir(
  client,
  {
    dir,
    format = 'obsidian',
    includeTranscript = false,
    limit = 50,
    since = null,
    folder = null,
    starred = false,
    dryRun = false,
  },
) {
  const outDir = path.resolve(dir);
  const cutoff = since ? parseSince(since) : null;
  const page = await client.listLibrary({
    limit,
    folder: folder || undefined,
    starred: starred ? '1' : undefined,
    sort: 'recent',
  });
  const written = [];
  if (!dryRun) await mkdir(outDir, { recursive: true });

  for (const row of page.items || []) {
    if (row.status !== 'done') continue;
    if (cutoff && row.addedAt && new Date(row.addedAt).getTime() < cutoff.getTime()) continue;
    const bundle = await client.getEpisode(row.id, {
      transcript: includeTranscript ? '1' : undefined,
    });
    const showDir = bundle.show ? path.join(outDir, slugifyFilename(bundle.show, 'Show')) : outDir;
    const fileName = `${slugifyFilename(bundle.title, bundle.jobId)}.md`;
    const target = format === 'obsidian' ? path.join(showDir, fileName) : path.join(outDir, fileName);
    const content = renderEpisodeMarkdown(bundle, { format, includeTranscript });
    if (!dryRun) {
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, content, 'utf8');
    }
    written.push({
      id: bundle.itemId,
      jobId: bundle.jobId,
      title: bundle.title,
      path: target,
      bytes: Buffer.byteLength(content, 'utf8'),
    });
  }

  return { dir: outDir, format, dryRun, count: written.length, files: written };
}

export function parseSince(spec, now = new Date()) {
  const trimmed = String(spec).trim();
  const rel = /^(\d+)([dhm])$/i.exec(trimmed);
  if (rel) {
    const n = Number(rel[1]);
    const unit = rel[2].toLowerCase();
    const mult = unit === 'd' ? 86_400_000 : unit === 'h' ? 3_600_000 : 60_000;
    return new Date(now.getTime() - n * mult);
  }
  const date = new Date(trimmed);
  return Number.isNaN(date.getTime()) ? null : date;
}
