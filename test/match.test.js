import assert from 'node:assert/strict';
import { appendFile, mkdtemp, open, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { createLimiter } from '../src/limit.js';
import { findTwins } from '../src/match.js';
import { findFiles } from '../src/scan.js';

let folder;

const save = (name, content) => writeFile(join(folder, name), content);
const scanned = async () => (await findFiles(folder)).found;
const named = groups => groups.map(group => group.map(file => basename(file.path)).sort()).sort();

const patterned = (length, changeAt) => {
  const bytes = Buffer.alloc(length, 7);
  if (changeAt !== undefined) bytes[changeAt] = 8;
  return bytes;
};

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'twins-match-'));
});

afterEach(() => rm(folder, { recursive: true, force: true }));

test('groups files with the same content, whatever their names', async () => {
  await Promise.all([save('a', 'same'), save('b.log', 'same'), save('c', 'diff'), save('d', 'longer text')]);
  const { groups, unreadable, changed } = await findTwins(await scanned());
  assert.deepEqual(named(groups), [['a', 'b.log']]);
  assert.deepEqual([unreadable, changed], [0, 0]);
});

test('large files with the same ends but another middle are not twins', async () => {
  const length = 400000;
  await Promise.all([save('a', patterned(length)), save('b', patterned(length, 200000)), save('c', patterned(length))]);
  const { groups } = await findTwins(await scanned());
  assert.deepEqual(named(groups), [['a', 'c']]);
});

test('a difference at any edge of the compared pieces is seen', async () => {
  for (const changeAt of [0, 65535, 65536, 131071, 131072]) {
    const length = 131073;
    await Promise.all([save('a', patterned(length)), save('b', patterned(length, changeAt))]);
    const { groups } = await findTwins(await scanned());
    assert.deepEqual(groups, [], `changed byte ${changeAt}`);
  }
});

test('a file that changed or vanished after the walk is left out and counted', async () => {
  await Promise.all([save('a', 'same'), save('b', 'same'), save('c', 'same'), save('d', 'same')]);
  const found = await scanned();
  await appendFile(join(folder, 'c'), 'more');
  await rm(join(folder, 'd'));
  const { groups, unreadable, changed } = await findTwins(found);
  assert.deepEqual(named(groups), [['a', 'b']]);
  assert.deepEqual([unreadable, changed], [0, 2]);
});

test('a file that grows while being read is left out', async () => {
  await Promise.all([save('a', 'same'), save('b', 'same')]);
  const openFile = async (path, flags) => {
    const handle = await open(path, flags);
    if (basename(path) === 'b') await appendFile(path, 'more');
    return handle;
  };
  const { groups, changed } = await findTwins(await scanned(), { openFile });
  assert.deepEqual(groups, []);
  assert.equal(changed, 1);
});

test('a file that cannot be opened is counted, the rest still compared', async () => {
  await Promise.all([save('a', 'same'), save('b', 'same'), save('locked', 'same')]);
  const openFile = (path, flags) => basename(path) === 'locked' ? Promise.reject(Object.assign(new Error('no'), { code: 'EACCES' })) : open(path, flags);
  const { groups, unreadable } = await findTwins(await scanned(), { openFile });
  assert.deepEqual(named(groups), [['a', 'b']]);
  assert.equal(unreadable, 1);
});

test('files with a size of their own are never opened', async () => {
  await Promise.all([save('a', 'one'), save('b', 'three')]);
  const openFile = () => assert.fail('opened a file that could not have a twin');
  assert.deepEqual((await findTwins(await scanned(), { openFile })).groups, []);
});

test('never keeps more files open than the limit, and closes every one', async () => {
  await Promise.all(Array.from({ length: 30 }, (_, index) => save(`f${index}`, 'same')));
  let active = 0;
  let most = 0;
  const openFile = async (path, flags) => {
    most = Math.max(most, ++active);
    const handle = await open(path, flags);
    const close = () => handle.close().then(() => active--);
    return { read: (...args) => handle.read(...args), stat: options => handle.stat(options), close };
  };
  const { groups } = await findTwins(await scanned(), { openFile, concurrency: 3 });
  assert.equal(groups[0].length, 30);
  assert.equal(most, 3);
  assert.equal(active, 0);
});

test('the limiter runs every task and passes failures on', async () => {
  const limit = createLimiter(2);
  const results = await Promise.allSettled([1, 2, 3, 4, 5].map(value => limit(async () => {
    if (value === 3) throw new Error('three');
    return value;
  })));
  assert.deepEqual(results.map(result => result.value ?? result.reason.message), [1, 2, 'three', 4, 5]);
});
