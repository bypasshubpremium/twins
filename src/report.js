import { relative } from 'node:path';

const units = ['B', 'KB', 'MB', 'GB', 'TB'];

const escapeCharacter = character => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`;
const inOrder = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const counted = (number, one, many) => `${number} ${number === 1 ? one : many}`;

/** Makes a name safe to print: control, direction and broken characters are shown as codes. */
export function printable(text) {
  return text.replace(/[\p{Cc}\p{Cs}\p{Bidi_Control}\u2028\u2029]/gu, escapeCharacter);
}

/** Formats a byte count, counting 1024 to a step. */
export function formatSize(bytes) {
  let value = bytes;
  let unit = 0;
  while (value >= 1023.5 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(unit && value < 99.95 ? 1 : 0)} ${units[unit]}`;
}

/** Orders the groups by the space their copies take, with paths relative to `root`. */
export function buildReport(root, { groups, scanned, unreadable, changed }) {
  const listed = groups.map(group => {
    const size = Number(group[0].size);
    const files = group.map(file => relative(root, file.path)).sort(inOrder);
    return { size, wasted: size * (files.length - 1), files };
  }).sort((a, b) => b.wasted - a.wasted || inOrder(a.files[0], b.files[0]));
  const wasted = listed.reduce((total, group) => total + group.wasted, 0);
  return { path: root, scanned, wasted, unreadable, changed, groups: listed };
}

function notesOf({ unreadable, changed }) {
  return [
    unreadable && `${counted(unreadable, 'file or folder', 'files or folders')} could not be read and ${unreadable === 1 ? 'was' : 'were'} left out.`,
    changed && `${counted(changed, 'file', 'files')} changed or disappeared during the scan and ${changed === 1 ? 'was' : 'were'} left out.`,
  ].filter(Boolean);
}

/** The report for people: every group, then the total. */
export function formatReport(report) {
  const { groups, wasted } = report;
  const blocks = groups.flatMap(group => [
    `${group.files.length} files of ${formatSize(group.size)} each, ${formatSize(group.wasted)} extra`,
    ...group.files.map(file => `  ${printable(file)}`),
    '',
  ]);
  const total = groups.length ? `${counted(groups.length, 'group', 'groups')} of identical files. Copies take ${formatSize(wasted)}.` : 'No identical files found.';
  const notes = notesOf(report);
  return [...blocks, total, ...(notes.length ? ['', ...notes] : [])].join('\n');
}

/** The report for programs. Names are exact; characters a terminal would act on stay escaped. */
export function formatJson(report) {
  return JSON.stringify(report, null, 2).replace(/[\u007f-\u009f\u2028\u2029\p{Bidi_Control}]/gu, escapeCharacter);
}
