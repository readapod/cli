import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { parseArgv, runCli } from '../src/cli.mjs';
import { linkTimestamps, parseSince, renderEpisodeMarkdown, slugifyFilename } from '../src/obsidian.mjs';
import { installBundledSkill } from '../src/skill-install.mjs';

function captureStream() {
  let text = '';
  return {
    stream: {
      write(chunk) {
        text += String(chunk);
      },
    },
    output: () => text,
  };
}

test('parseArgv handles flags, equals syntax, and positionals', () => {
  const parsed = parseArgv(['sync', '--dir', './vault', '--format=obsidian', '--transcript', '--json']);
  assert.deepEqual(parsed.positionals, ['sync']);
  assert.equal(parsed.flags.dir, './vault');
  assert.equal(parsed.flags.format, 'obsidian');
  assert.equal(parsed.flags.transcript, true);
  assert.equal(parsed.flags.json, true);
});

test('linkTimestamps converts [mm:ss] and [h:mm:ss] without double-linking existing markdown links', () => {
  const input = 'See [12:34] and [1:02:03] and existing [0:10](https://example.com).';
  const out = linkTimestamps(input, 'https://readapod.com/t/job123');
  assert.equal(
    out,
    'See [12:34](https://readapod.com/t/job123?t=754) and [1:02:03](https://readapod.com/t/job123?t=3723) and existing [0:10](https://example.com).',
  );
});

test('renderEpisodeMarkdown builds Obsidian frontmatter and sections cleanly', () => {
  const md = renderEpisodeMarkdown(
    {
      itemId: 'item-1',
      jobId: 'job-1',
      title: 'CHAPEA 2: Audio Log 4',
      show: 'Houston We Have a Podcast',
      author: 'NASA',
      kind: 'podcast',
      publishedAt: '2026-10-23T13:28:00.000Z',
      durationSec: 2294,
      sourceUrl: 'https://www.nasa.gov/podcasts/houston-we-have-a-podcast/chapea-2-audio-log-4/',
      readapodUrl: 'https://readapod.com/t/job-1',
      starred: true,
      folderPath: [{ id: 'f1', name: 'Science' }],
      tags: [{ id: 't1', name: 'Mars Mission', color: 'sky' }],
      summary: 'Crew log from Mars analog habitat [4:15].',
      chapters: [{ startSec: 255, clock: '4:15', title: 'Daily routines', url: 'https://readapod.com/t/job-1?t=255' }],
      closeReading: { title: 'CHAPEA 2', markdown: '### Operations\n\nKey detail at [18:40].' },
      highlights: [
        {
          id: 'hl-1',
          clock: '18:40',
          quote: 'Every procedure is logged.',
          comment: 'Great operational lesson',
          readapodUrl: 'https://readapod.com/t/job-1?t=1120&hl=hl-1',
        },
      ],
      notes: [{ id: 'n-1', title: 'Takeaways', body: 'Check experiment at [4:15].' }],
    },
    { format: 'obsidian' },
  );

  assert.match(md, /^---\ntitle: "CHAPEA 2: Audio Log 4"/);
  assert.match(md, /  - "mars-mission"/);
  assert.match(md, /\[4:15\]\(https:\/\/readapod\.com\/t\/job-1\?t=255\)/);
  assert.match(md, /\[18:40\]\(https:\/\/readapod\.com\/t\/job-1\?t=1120\)/);
  assert.match(md, /## Highlights/);
  assert.match(md, /## My Notes/);
  assert.equal(slugifyFilename('A/B:C? "Test"'), 'A B C Test');
  assert.ok(parseSince('7d', new Date('2026-11-30T00:00:00Z')).toISOString().startsWith('2026-11-23'));
});

test('installBundledSkill copies SKILL.md into selected project directory', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'readapod-skill-test-'));
  try {
    const installed = await installBundledSkill({ target: 'claude', project: true, cwd: dir });
    assert.equal(installed.length, 1);
    const skillMd = await readFile(path.join(installed[0].path, 'SKILL.md'), 'utf8');
    assert.match(skillMd, /^---\nname: readapod/m);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('runCli cite works without a token and sync writes Obsidian files via mocked API', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'readapod-cli-test-'));
  try {
    const requests = [];
    const fetchImpl = async (url, init) => {
      const u = new URL(String(url));
      requests.push({ path: u.pathname, method: init.method, auth: init.headers.authorization });
      if (u.pathname === '/api/v1/ext/public/cite') {
        return new Response(
          JSON.stringify({
            show: { title: 'NASA Show' },
            episode: { title: 'Ep 1' },
            citations: [{ style: 'apa', label: 'APA 7', reference: 'NASA. (2026). Ep 1.', inText: '(NASA, 2026, 12:34)' }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (u.pathname === '/api/v1/ext/library') {
        return new Response(
          JSON.stringify({
            items: [{ id: 'item-1', jobId: 'job-1', status: 'done', addedAt: '2026-11-29T00:00:00Z' }],
            total: 1,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (u.pathname === '/api/v1/ext/episodes/item-1') {
        return new Response(
          JSON.stringify({
            itemId: 'item-1',
            jobId: 'job-1',
            title: 'Test Episode',
            show: 'Demo Show',
            kind: 'podcast',
            readapodUrl: 'https://readapod.com/t/job-1',
            summary: 'Summary at [1:00].',
            chapters: [],
            highlights: [],
            notes: [{ id: 'n1', title: 'My Note', body: 'Body at [2:00].' }],
            tags: [],
            folderPath: [],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ code: 'not_found', message: 'Not found' }), { status: 404 });
    };

    const citeOut = captureStream();
    const citeErr = captureStream();
    const citeCode = await runCli(
      ['cite', 'https://example.com/feed.xml', '--at', '12:34', '--base-url', 'https://readapod.test'],
      { stdout: citeOut.stream, stderr: citeErr.stream, fetchImpl },
    );
    assert.equal(citeCode, 0);
    assert.match(citeOut.output(), /APA 7:/);
    assert.equal(requests[0].auth, undefined);

    const syncOut = captureStream();
    const syncErr = captureStream();
    const syncCode = await runCli(
      ['sync', '--dir', dir, '--format', 'obsidian', '--token', 'rp_live_testtoken', '--base-url', 'https://readapod.test', '--json'],
      { stdout: syncOut.stream, stderr: syncErr.stream, fetchImpl },
    );
    assert.equal(syncCode, 0);
    const result = JSON.parse(syncOut.output());
    assert.equal(result.count, 1);
    const written = await readFile(result.files[0].path, 'utf8');
    assert.match(written, /# Test Episode/);
    assert.match(written, /\[2:00\]\(https:\/\/readapod\.com\/t\/job-1\?t=120\)/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
