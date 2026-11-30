import { cp, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const BUNDLED_SKILL_DIR = path.join(PACKAGE_ROOT, 'skill');

const TARGET_PATHS = {
  claude: { global: ['.claude', 'skills', 'readapod'], project: ['.claude', 'skills', 'readapod'] },
  codex: { global: ['.codex', 'skills', 'readapod'], project: ['.codex', 'skills', 'readapod'] },
  cursor: { global: ['.cursor', 'skills', 'readapod'], project: ['.cursor', 'skills', 'readapod'] },
  agents: { global: ['.agents', 'skills', 'readapod'], project: ['.agents', 'skills', 'readapod'] },
};

export async function installBundledSkill({
  target = 'all',
  project = false,
  cwd = process.cwd(),
  home = os.homedir(),
} = {}) {
  const keys =
    target === 'all'
      ? Object.keys(TARGET_PATHS)
      : target in TARGET_PATHS
        ? [target]
        : null;
  if (!keys) {
    throw new Error(`Unknown skill target "${target}". Use claude, codex, cursor, agents or all.`);
  }
  const base = project ? cwd : home;
  const installed = [];
  for (const key of keys) {
    const dest = path.join(base, ...(project ? TARGET_PATHS[key].project : TARGET_PATHS[key].global));
    await mkdir(path.dirname(dest), { recursive: true });
    await cp(BUNDLED_SKILL_DIR, dest, { recursive: true, force: true });
    installed.push({ target: key, path: dest });
  }
  return installed;
}
