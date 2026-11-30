import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export const DEFAULT_BASE_URL = 'https://readapod.com';

export function configDir() {
  const xdg = process.env.XDG_CONFIG_HOME;
  return path.join(xdg || path.join(os.homedir(), '.config'), 'readapod');
}

export function credentialsPath() {
  return path.join(configDir(), 'credentials.json');
}

export async function loadCredentials() {
  try {
    const raw = await readFile(credentialsPath(), 'utf8');
    const parsed = JSON.parse(raw);
    return {
      token: typeof parsed?.token === 'string' ? parsed.token : null,
      baseUrl: typeof parsed?.baseUrl === 'string' ? parsed.baseUrl : null,
    };
  } catch {
    return { token: null, baseUrl: null };
  }
}

export async function saveCredentials({ token, baseUrl }) {
  const dir = configDir();
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const file = credentialsPath();
  await writeFile(
    file,
    `${JSON.stringify({ token, baseUrl: baseUrl || DEFAULT_BASE_URL }, null, 2)}\n`,
    { encoding: 'utf8', mode: 0o600 },
  );
  await chmod(file, 0o600).catch(() => undefined);
  return file;
}

export async function clearCredentials() {
  await rm(credentialsPath(), { force: true });
}

export async function resolveConnection(overrides = {}) {
  const saved = await loadCredentials();
  const token = overrides.token ?? process.env.READAPOD_API_KEY ?? saved.token ?? null;
  const baseUrl = (
    overrides.baseUrl ??
    process.env.READAPOD_URL ??
    saved.baseUrl ??
    DEFAULT_BASE_URL
  ).replace(/\/+$/, '');
  return { token, baseUrl };
}

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export function createClient({ baseUrl = DEFAULT_BASE_URL, token = null, fetchImpl = fetch } = {}) {
  const root = baseUrl.replace(/\/+$/, '');

  async function request(pathname, { method = 'GET', query, body, auth = true } = {}) {
    const url = new URL(`${root}${pathname}`);
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value === undefined || value === null || value === '') continue;
        url.searchParams.set(key, String(value));
      }
    }
    const headers = {
      accept: 'application/json',
      'user-agent': 'readapod-cli/0.1.0',
    };
    if (auth && token) {
      headers.authorization = `Bearer ${token}`;
    }
    let payload;
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const response = await fetchImpl(url, { method, headers, body: payload });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const code = data?.code || 'http_error';
      const message =
        data?.message ||
        (response.status === 401
          ? 'Sign in required. Run `readapod login` with a token from https://readapod.com/account#api.'
          : `Request failed with HTTP ${response.status}.`);
      throw new ApiError(response.status, code, message);
    }
    return data;
  }

  return {
    baseUrl: root,
    hasToken: Boolean(token),
    me: () => request('/api/v1/ext/me'),
    resolveLink: (link, limit) =>
      request('/api/v1/ext/public/resolve', { method: 'POST', body: { link, limit }, auth: false }),
    citeLink: (link, { at, episodeKey } = {}) =>
      request('/api/v1/ext/public/cite', {
        method: 'POST',
        body: { link, at, episodeKey },
        auth: false,
      }),
    listLibrary: (query) => request('/api/v1/ext/library', { query }),
    search: (q, limit) => request('/api/v1/ext/search', { query: { q, limit } }),
    getEpisode: (id, query) => request(`/api/v1/ext/episodes/${encodeURIComponent(id)}`, { query }),
    getTranscript: (id, query) =>
      request(`/api/v1/ext/episodes/${encodeURIComponent(id)}/transcript`, { query }),
    getStudio: (id, kind, query) =>
      request(`/api/v1/ext/episodes/${encodeURIComponent(id)}/studio/${encodeURIComponent(kind)}`, {
        query,
      }),
    listNotebook: (query) => request('/api/v1/ext/notebook', { query }),
    listNotes: (query) => request('/api/v1/ext/notes', { query }),
    getNote: (id) => request(`/api/v1/ext/notes/${encodeURIComponent(id)}`),
    createNote: (body) => request('/api/v1/ext/notes', { method: 'POST', body }),
    updateNote: (id, body) =>
      request(`/api/v1/ext/notes/${encodeURIComponent(id)}`, { method: 'PATCH', body }),
    listHighlights: (id) =>
      request(`/api/v1/ext/episodes/${encodeURIComponent(id)}/highlights`),
    createHighlight: (id, body) =>
      request(`/api/v1/ext/episodes/${encodeURIComponent(id)}/highlights`, {
        method: 'POST',
        body,
      }),
    organizeEpisode: (id, body) =>
      request(`/api/v1/ext/episodes/${encodeURIComponent(id)}`, { method: 'PATCH', body }),
    listVocab: (query) => request('/api/v1/ext/vocab', { query }),
    listSubscriptions: (query) => request('/api/v1/ext/subscriptions', { query }),
  };
}
