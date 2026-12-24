#!/usr/bin/env node
import { findTwins } from './match.js';
import { parseArguments } from './parse.js';
import { createProgress } from './progress.js';
import { buildReport, formatJson, formatReport, printable } from './report.js';
import { findFiles, withoutHardLinks } from './scan.js';

const usage = `usage: twins <folder> [--min SIZE] [--all] [--json]

  --min SIZE   ignore files smaller than this, such as 500kb or 1mb
  --all        also look inside node_modules and .git
  --json       print JSON instead of the list
  -h, --help   show this help

twins only reads. It never deletes, moves or writes anything.`;

const progress = createProgress(process.stderr);

function readArguments(argv) {
  try {
    return parseArguments(argv);
  } catch (error) {
    throw Object.assign(new Error(error.message.split(/\n|\. To specify/)[0]), { exitCode: 2 });
  }
}

async function search({ path, minimum, all }) {
  const walked = await findFiles(path, { minimum, all, onFile: count => progress.update(`Finding files: ${count}`) });
  const found = withoutHardLinks(walked.found);
  const matched = await findTwins(found, { onRead: count => progress.update(`Comparing contents: ${count}`) });
  const unreadable = walked.unreadable + matched.unreadable;
  const changed = walked.changed + matched.changed;
  return buildReport(path, { groups: matched.groups, scanned: found.length, unreadable, changed });
}

async function main(argv) {
  const options = readArguments(argv);
  if (options.help) return console.log(usage);

  const report = await search(options).finally(() => progress.clear());
  console.log(options.json ? formatJson(report) : formatReport(report));
}

process.stdout.on('error', error => {
  if (error.code !== 'EPIPE' && error.code !== 'EOF') throw error;
  process.exit(0);
});

process.on('SIGINT', () => {
  progress.clear();
  process.exit(130);
});

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(`twins: ${printable(error.message)}`);
  process.exitCode = error.exitCode ?? 1;
}
