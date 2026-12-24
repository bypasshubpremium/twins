import { lstat, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { createLimiter } from './limit.js';

const skippedFolders = new Set(['node_modules', '.git']);

const failure = (message, exitCode) => Object.assign(new Error(message), { exitCode });

async function listRoot(root, files) {
  const refuse = error => {
    throw failure(error.code === 'ENOENT' ? `no such folder: ${root}` : `cannot read ${root} (${error.code})`, 1);
  };
  const info = await files.stat(root).catch(refuse);
  if (!info.isDirectory()) throw failure(`not a folder: ${root}`, 2);
  return files.readdir(root).catch(refuse);
}

/**
 * Walks `root` without following links and returns every non-empty file of at least `minimum` bytes,
 * along with how many entries were unreadable or vanished during the walk.
 */
export async function findFiles(root, { all = false, minimum = 0, concurrency = 32, files = { lstat, readdir, stat }, onFile = () => {} } = {}) {
  const limit = createLimiter(concurrency);
  const found = [];
  const problems = { unreadable: 0, changed: 0 };
  const note = error => void problems[error.code === 'ENOENT' ? 'changed' : 'unreadable']++;
  const visitAll = (folder, names) => Promise.all(names.map(name => visit(join(folder, name), name)));

  async function visit(path, name) {
    const info = await limit(() => files.lstat(path, { bigint: true })).catch(note);
    if (!info || info.isSymbolicLink()) return;
    if (!info.isDirectory()) return keep(path, info);
    if (!all && skippedFolders.has(name)) return;
    const names = await limit(() => files.readdir(path)).catch(note);
    if (names) await visitAll(path, names);
  }

  function keep(path, info) {
    const { size, mtimeNs, dev, ino } = info;
    if (!info.isFile() || !size || size < BigInt(minimum)) return;
    found.push({ path, size, mtimeNs, dev, ino });
    onFile(found.length);
  }

  await visitAll(root, await listRoot(root, files));
  return { found, ...problems };
}

/** Keeps one path, the first in order, for each file that has several hard links. */
export function withoutHardLinks(found) {
  const seen = new Set();
  return found.toSorted((a, b) => a.path < b.path ? -1 : 1).filter(({ dev, ino }) => {
    if (!ino) return true;
    const key = `${dev}:${ino}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
