import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { createLimiter } from './limit.js';

const edgeSize = 64 * 1024;
const readSize = 1024 * 1024;
const readOnly = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);

const changedWhileReading = () => Object.assign(new Error('changed while reading'), { code: 'CHANGED' });

function groupBy(items, keyOf) {
  const groups = new Map();
  for (const item of items) {
    const key = keyOf(item);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return [...groups.values()].filter(group => group.length > 1);
}

async function hashRange(handle, hash, buffer, [start, end]) {
  let position = start;
  while (position < end) {
    const { bytesRead } = await handle.read(buffer, 0, Math.min(buffer.length, end - position), position);
    if (!bytesRead) throw changedWhileReading();
    hash.update(buffer.subarray(0, bytesRead));
    position += bytesRead;
  }
}

async function hashFile(file, ranges, openFile) {
  const handle = await openFile(file.path, readOnly);
  try {
    const hash = createHash('sha256');
    const buffer = Buffer.allocUnsafe(Math.min(readSize, Number(file.size)));
    for (const range of ranges) await hashRange(handle, hash, buffer, range);
    const now = await handle.stat({ bigint: true });
    if (now.size !== file.size || now.mtimeNs !== file.mtimeNs) throw changedWhileReading();
    return hash.digest('hex');
  } finally {
    await handle.close();
  }
}

/**
 * Narrows files down to groups with identical content: by size, then by a hash of both ends,
 * then by SHA-256 of the whole file. Files that fail or change are left out and counted.
 */
export async function findTwins(found, { concurrency = 8, openFile = open, onRead = () => {} } = {}) {
  const limit = createLimiter(concurrency);
  const problems = { unreadable: 0, changed: 0 };
  let read = 0;
  const note = error => void problems[['ENOENT', 'CHANGED'].includes(error.code) ? 'changed' : 'unreadable']++;

  async function split(group, ranges) {
    const hashed = await Promise.all(group.map(file => limit(async () => {
      const digest = await hashFile(file, ranges, openFile);
      onRead(++read);
      return { file, digest };
    }).catch(note)));
    return groupBy(hashed.filter(Boolean), item => item.digest).map(same => same.map(item => item.file));
  }

  async function compare(group) {
    const size = Number(group[0].size);
    const whole = [[0, size]];
    if (size <= 2 * edgeSize) return split(group, whole);
    const alike = await split(group, [[0, edgeSize], [size - edgeSize, size]]);
    return (await Promise.all(alike.map(candidates => split(candidates, whole)))).flat();
  }

  const groups = (await Promise.all(groupBy(found, file => file.size).map(compare))).flat();
  return { groups, ...problems };
}
