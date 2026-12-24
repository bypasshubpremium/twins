import assert from 'node:assert/strict';
import { link, lstat, mkdir, mkdtemp, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { after, before, test } from 'node:test';
import { findFiles, withoutHardLinks } from '../src/scan.js';

let folder;

const names = found => found.map(file => relative(folder, file.path).replaceAll('\\', '/')).sort();
const failWith = code => Object.assign(new Error(code), { code });

before(async () => {
  folder = await mkdtemp(join(tmpdir(), 'twins-scan-'));
  for (const sub of ['inside', 'node_modules', '.git']) await mkdir(join(folder, sub));
  await writeFile(join(folder, 'one.txt'), 'one');
  await writeFile(join(folder, 'empty.txt'), '');
  await writeFile(join(folder, 'inside', 'big.txt'), 'x'.repeat(2000));
  await writeFile(join(folder, 'node_modules', 'module.txt'), 'module');
  await writeFile(join(folder, '.git', 'object'), 'object');
});

after(() => rm(folder, { recursive: true, force: true }));

test('lists files with content, without node_modules and .git', async () => {
  const { found, unreadable, changed } = await findFiles(folder);
  assert.deepEqual(names(found), ['inside/big.txt', 'one.txt']);
  assert.deepEqual([unreadable, changed], [0, 0]);
});

test('all includes node_modules and .git', async () => {
  const { found } = await findFiles(folder, { all: true });
  assert.deepEqual(names(found), ['.git/object', 'inside/big.txt', 'node_modules/module.txt', 'one.txt']);
});

test('minimum leaves out smaller files', async () => {
  const { found } = await findFiles(folder, { minimum: 2000 });
  assert.deepEqual(names(found), ['inside/big.txt']);
});

test('does not follow a junction or a folder link', async () => {
  const link = join(folder, 'loop');
  await symlink(folder, link, 'junction');
  const { found } = await findFiles(folder);
  await rm(link, { recursive: false, force: true });
  assert.deepEqual(names(found), ['inside/big.txt', 'one.txt']);
});

test('does not follow a file link', async context => {
  const path = join(folder, 'pointer.txt');
  const made = await symlink(join(folder, 'one.txt'), path, 'file').then(() => true, error => error.code !== 'EPERM' && Promise.reject(error));
  if (!made) return context.skip('this account cannot create file links');
  const { found } = await findFiles(folder);
  await rm(path);
  assert.deepEqual(names(found), ['inside/big.txt', 'one.txt']);
});

test('hard links to one file are kept once', async () => {
  const path = join(folder, 'zz-same.txt');
  await link(join(folder, 'one.txt'), path);
  const { found } = await findFiles(folder);
  await rm(path);
  assert.equal(found.length, 3);
  assert.deepEqual(names(withoutHardLinks(found)), ['inside/big.txt', 'one.txt']);
});

test('files without an identifier are never merged', () => {
  const found = [{ path: 'b', dev: 1n, ino: 0n }, { path: 'a', dev: 1n, ino: 0n }];
  assert.equal(withoutHardLinks(found).length, 2);
  assert.equal(found[0].path, 'b');
});

test('counts what cannot be read and what vanished, and carries on', async () => {
  const files = {
    stat,
    lstat: (path, options) => path.endsWith('one.txt') ? Promise.reject(failWith('ENOENT')) : lstat(path, options),
    readdir: path => path.endsWith('inside') ? Promise.reject(failWith('EACCES')) : readdir(path),
  };
  const { found, unreadable, changed } = await findFiles(folder, { files });
  assert.deepEqual(names(found), []);
  assert.deepEqual([unreadable, changed], [1, 1]);
});

test('a missing folder is exit code 1, a file is exit code 2', async () => {
  await assert.rejects(findFiles(join(folder, 'nothing')), { exitCode: 1, message: /no such folder/ });
  await assert.rejects(findFiles(join(folder, 'one.txt')), { exitCode: 2, message: /not a folder/ });
});

test('a folder that cannot be listed is exit code 1', async () => {
  const files = { stat, lstat, readdir: () => Promise.reject(failWith('EPERM')) };
  await assert.rejects(findFiles(folder, { files }), { exitCode: 1, message: /cannot read/ });
});
