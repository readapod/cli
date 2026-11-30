import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export const DEFAULT_MCP_URL = 'https://readapod.com/api/mcp';

async function loadSavedCredentials() {
  try {
    const xdg = process.env.XDG_CONFIG_HOME;
    const file = path.join(xdg || path.join(os.homedir(), '.config'), 'readapod', 'credentials.json');
    const parsed = JSON.parse(await readFile(file, 'utf8'));
    return {
      token: typeof parsed?.token === 'string' ? parsed.token : null,
      baseUrl: typeof parsed?.baseUrl === 'string' ? parsed.baseUrl : null,
    };
  } catch {
    return { token: null, baseUrl: null };
  }
}

export async function resolveMcpConfig(env = process.env) {
  const saved = await loadSavedCredentials();
  const token = env.READAPOD_API_KEY || saved.token || null;
  const endpoint =
    env.READAPOD_MCP_URL ||
    (env.READAPOD_URL ? `${env.READAPOD_URL.replace(/\/+$/, '')}/api/mcp` : null) ||
    (saved.baseUrl ? `${saved.baseUrl.replace(/\/+$/, '')}/api/mcp` : null) ||
    DEFAULT_MCP_URL;
  return { token, endpoint };
}

/**
 * Forwards a single JSON-RPC 2.0 message to Readapod's Remote Streamable HTTP MCP endpoint.
 * Returns the parsed JSON-RPC response object, or null for notifications (HTTP 202).
 */
export async function forwardJsonRpc(
  message,
  { endpoint = DEFAULT_MCP_URL, token = null, fetchImpl = fetch } = {},
) {
  const headers = {
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
    'user-agent': 'readapod-mcp-stdio/0.1.0',
  };
  if (token) headers.authorization = `Bearer ${token}`;

  try {
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(message),
    });
    if (response.status === 202 || response.status === 204) return null;
    const data = await response.json().catch(() => null);
    if (data && typeof data === 'object' && data.jsonrpc === '2.0') {
      return data;
    }
    if (message?.id === undefined) return null;
    return {
      jsonrpc: '2.0',
      id: message.id,
      error: {
        code: -32000,
        message: data?.error?.message || `Remote MCP server returned HTTP ${response.status}.`,
      },
    };
  } catch (error) {
    if (message?.id === undefined) return null;
    return {
      jsonrpc: '2.0',
      id: message.id,
      error: {
        code: -32000,
        message: `Could not reach Readapod MCP server at ${endpoint}: ${error instanceof Error ? error.message : String(error)}`,
      },
    };
  }
}

/**
 * Runs a newline-delimited JSON-RPC 2.0 stdio loop (MCP stdio transport specification).
 * Diagnostic output goes strictly to stderr so stdout carries only valid JSON-RPC frames.
 */
export function startStdioBridge({
  input = process.stdin,
  output = process.stdout,
  stderr = process.stderr,
  endpoint = DEFAULT_MCP_URL,
  token = null,
  fetchImpl = fetch,
} = {}) {
  let buffer = '';
  let pending = Promise.resolve();

  const processLine = async (rawLine) => {
    const line = rawLine.trim();
    if (!line) return;
    let parsed;
    try {
      parsed = JSON.parse(line);
    } catch {
      output.write(
        `${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })}\n`,
      );
      return;
    }
    const response = await forwardJsonRpc(parsed, { endpoint, token, fetchImpl });
    if (response !== null) {
      output.write(`${JSON.stringify(response)}\n`);
    }
  };

  input.setEncoding('utf8');
  input.on('data', (chunk) => {
    buffer += chunk;
    let newlineIndex = buffer.indexOf('\n');
    while (newlineIndex !== -1) {
      const line = buffer.slice(0, newlineIndex);
      buffer = buffer.slice(newlineIndex + 1);
      pending = pending.then(() => processLine(line)).catch((error) => {
        stderr.write(`[readapod-mcp] ${error instanceof Error ? error.message : String(error)}\n`);
      });
      newlineIndex = buffer.indexOf('\n');
    }
  });

  return new Promise((resolve) => {
    input.on('end', () => {
      if (buffer.trim()) {
        pending = pending.then(() => processLine(buffer));
      }
      pending.finally(() => resolve());
    });
  });
}
