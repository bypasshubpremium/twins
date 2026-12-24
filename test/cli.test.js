import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { link, mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));
let folder;

const twins = (...args) => new Promise(resolve => {
  execFile(process.execPath, [cli, ...args], (error, stdout, stderr) => resolve({ code: error?.code ?? 0, stdout, stderr }));
});

async function snapshot(path) {
  const names = (await readdir(path, { recursive: true })).sort();
  return Promise.all(names.map(async name => {
    const info = await stat(join(path, name), { bigint: true });
    const content = info.isFile() ? (await readFile(join(path, name))).toString('base64') : '';
    return [name, info.size, info.mtimeNs, info.ino, info.nlink, content];
  }));
}

before(async () => {
  folder = await mkdtemp(join(tmpdir(), 'twins-cli-'));
  for (const sub of ['copies', 'node_modules']) await mkdir(join(folder, sub));
  await writeFile(join(folder, 'photo.bin'), Buffer.alloc(3000, 1));
  await writeFile(join(folder, 'copies', 'photo.bin'), Buffer.alloc(3000, 1));
  await writeFile(join(folder, 'note.txt'), 'hello');
  await writeFile(join(folder, 'copies', 'note\u202egpj.txt'), 'hello');
  await writeFile(join(folder, 'node_modules', 'note.txt'), 'hello');
  await link(join(folder, 'photo.bin'), join(folder, 'photo-hard-link.bin'));
  await writeFile(join(folder, 'empty-a'), '');
  await writeFile(join(folder, 'empty-b'), '');
  await symlink(join(folder, 'copies'), join(folder, 'shortcut'), 'junction');
});

after(() => rm(folder, { recursive: true, force: true }));

test('lists twins, biggest first, with the total', async () => {
  const { code, stdout, stderr } = await twins(folder);
  assert.equal(code, 0);
  assert.equal(stderr, '');
  assert.equal(stdout, [
    '2 files of 2.9 KB each, 2.9 KB extra',
    `  ${join('copies', 'photo.bin')}`,
    '  photo-hard-link.bin',
    '',
    '2 files of 5 B each, 5 B extra',
    `  ${join('copies', 'note\\u202egpj.txt')}`,
    '  note.txt',
    '',
    '2 groups of identical files. Copies take 2.9 KB.',
    '',
  ].join('\n'));
});

test('--json, --all and --min', async () => {
  const report = JSON.parse((await twins(folder, '--json', '--all', '--min', '1kb')).stdout);
  assert.equal(report.wasted, 3000);
  assert.equal(report.groups.length, 1);
  const all = JSON.parse((await twins(folder, '--json', '--all')).stdout);
  assert.equal(all.groups[1].files.length, 3);
  assert.equal(all.groups[1].files.includes(join('copies', 'note\u202egpj.txt')), true);
});

test('changes nothing: names, sizes, times, links and content stay as they were', async () => {
  const before = await snapshot(folder);
  await twins(folder, '--all');
  await twins(folder, '--json');
  assert.deepEqual(await snapshot(folder), before);
});

test('the source never calls anything that writes', async () => {
  const sources = fileURLToPath(new URL('../src/', import.meta.url));
  const code = await Promise.all((await readdir(sources)).map(name => readFile(join(sources, name), 'utf8')));
  assert.doesNotMatch(code.join('\n'), /\b(unlink|rm|rmdir|rename|writeFile|appendFile|truncate|mkdir|copyFile|utimes|chmod|createWriteStream|O_WRONLY|O_RDWR|O_CREAT)\b/);
});

test('--help exits 0', async () => {
  const { code, stdout } = await twins('--help');
  assert.equal(code, 0);
  assert.match(stdout, /usage: twins <folder>/);
});

test('wrong usage exits 2 with one line', async () => {
  for (const args of [[], [folder, folder], [folder, '--delete'], [folder, '--min', 'lots'], [folder, '--min', '-1'], [join(folder, 'note.txt')]]) {
    const { code, stdout, stderr } = await twins(...args);
    assert.equal(code, 2, args.join(' '));
    assert.equal(stdout, '');
    assert.match(stderr, /^twins: [^\n]+\n$/, args.join(' '));
  }
});

test('a folder that cannot be read exits 1, with its name escaped', async () => {
  const { code, stderr } = await twins(join(folder, 'no\u202ething'));
  assert.equal(code, 1);
  assert.match(stderr, /^twins: no such folder: .*no\\u202ething\n$/);
});

test('a closed pipe ends quietly', async () => {
  const child = spawn(process.execPath, [cli, folder], { stdio: ['ignore', 'pipe', 'pipe'] });
  const errors = [];
  child.stderr.on('data', chunk => errors.push(chunk));
  child.stdout.destroy();
  const [code] = await once(child, 'close');
  assert.equal(Buffer.concat(errors).toString(), '');
  assert.equal(code, 0);
});

test('progress goes to a terminal on stderr and is cleared, stdout stays the same', async () => {
  const args = ['--import', 'data:text/javascript,process.stderr.isTTY=true', cli, folder];
  const { stdout, stderr } = await new Promise(resolve => {
    execFile(process.execPath, args, (error, stdout, stderr) => resolve({ stdout, stderr }));
  });
  assert.equal(stdout, (await twins(folder)).stdout);
  assert.match(stderr, /Finding files: \d+/);
  assert.match(stderr, /\u001b\[2K$/);
});

test('Ctrl+C exits 130 without output', async () => {
  const press = 'process.on("newListener", name => name === "SIGINT" && process.nextTick(() => process.emit("SIGINT")))';
  const args = ['--import', `data:text/javascript,${encodeURIComponent(press)}`, cli, folder];
  const { code, stdout } = await new Promise(resolve => {
    execFile(process.execPath, args, (error, stdout) => resolve({ code: error?.code ?? 0, stdout }));
  });
  assert.equal(code, 130);
  assert.equal(stdout, '');
});
