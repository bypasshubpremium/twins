import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { parseArguments, parseSize } from '../src/parse.js';
import { createProgress } from '../src/progress.js';
import { buildReport, formatJson, formatReport, formatSize, printable } from '../src/report.js';

const file = (name, size) => ({ path: join('root', name), size: BigInt(size) });
const groups = [[file('b.txt', 10), file('a.txt', 10)], [file('one', 1000), file('two', 1000), file('three', 1000)]];
const result = { groups, scanned: 9, unreadable: 0, changed: 0 };

test('biggest waste comes first and paths are sorted', () => {
  const report = buildReport('root', result);
  assert.deepEqual(report.groups.map(group => group.wasted), [2000, 10]);
  assert.deepEqual(report.groups[1].files, ['a.txt', 'b.txt']);
  assert.equal(report.wasted, 2010);
});

test('the text report ends with the total', () => {
  assert.equal(formatReport(buildReport('root', result)), [
    '3 files of 1000 B each, 2.0 KB extra',
    '  one',
    '  three',
    '  two',
    '',
    '2 files of 10 B each, 10 B extra',
    '  a.txt',
    '  b.txt',
    '',
    '2 groups of identical files. Copies take 2.0 KB.',
  ].join('\n'));
});

test('says when there is nothing, and counts what was left out', () => {
  const report = buildReport('root', { groups: [], scanned: 0, unreadable: 1, changed: 2 });
  assert.equal(formatReport(report), [
    'No identical files found.',
    '',
    '1 file or folder could not be read and was left out.',
    '2 files changed or disappeared during the scan and were left out.',
  ].join('\n'));
});

test('control and direction characters are escaped', () => {
  assert.equal(printable('a\nb\u001b[31m\u007f\u009b\u202e\u2028\ud800z'), 'a\\u000ab\\u001b[31m\\u007f\\u009b\\u202e\\u2028\\ud800z');
  assert.equal(printable('photos éè 漢字 🎉.jpg'), 'photos éè 漢字 🎉.jpg');
});

test('JSON keeps the real names and has no raw control characters', () => {
  const name = 'x\n\u001b\u007f\u009b\u202e\u2028.txt';
  const report = buildReport('root', { ...result, groups: [[file(name, 1), file('y', 1)]] });
  const json = formatJson(report);
  assert.doesNotMatch(json.replaceAll('\n', ''), /[\p{Cc}\p{Bidi_Control}\u2028\u2029]/u);
  assert.deepEqual(JSON.parse(json), report);
});

test('formatSize', () => {
  assert.equal(formatSize(0), '0 B');
  assert.equal(formatSize(1536), '1.5 KB');
  assert.equal(formatSize(1024 ** 2 - 1), '1.0 MB');
});

test('sizes for --min', () => {
  assert.equal(parseSize('0'), 0);
  assert.equal(parseSize('500'), 500);
  assert.equal(parseSize('1kb'), 1024);
  assert.equal(parseSize('1.5 MB'), 1572864);
  assert.equal(parseSize('2g'), 2147483648);
  for (const bad of ['', 'mb', '1,5mb', '-1', '1e3', '0x10', '1 pb', '9'.repeat(400)]) assert.throws(() => parseSize(bad), /--min/);
});

test('arguments need exactly one folder, unless help is asked for', () => {
  assert.deepEqual(parseArguments(['x', '--min', '1k', '--all']), { path: 'x', minimum: 1024, json: false, all: true, help: false });
  assert.deepEqual(parseArguments(['-h']), { help: true });
  assert.throws(() => parseArguments([]), /give a folder/);
  assert.throws(() => parseArguments(['a', 'b']), /one folder/);
  assert.throws(() => parseArguments(['a', '--delete']), /delete/);
});

test('progress stays silent unless the stream is a terminal', () => {
  const written = [];
  const quiet = createProgress({ isTTY: false, write: text => written.push(text) });
  quiet.update('one');
  quiet.clear();
  assert.deepEqual(written, []);
});

test('progress on a terminal is redrawn at most ten times a second and cleared', () => {
  const written = [];
  let time = 1000;
  const progress = createProgress({ isTTY: true, write: text => written.push(text) }, () => time);
  progress.update('one');
  time += 50;
  progress.update('two');
  time += 50;
  progress.update('three');
  progress.clear();
  const text = written.join('');
  assert.match(text, /one/);
  assert.doesNotMatch(text, /two/);
  assert.match(text, /three/);
  assert.match(written.at(-1), /\u001b\[2K$/);
});
