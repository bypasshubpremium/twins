import { parseArgs } from 'node:util';

const unitPowers = { b: 0, k: 1, kb: 1, m: 2, mb: 2, g: 3, gb: 3, t: 4, tb: 4 };

/** Turns a size such as `500kb` or `1.5 MB` into bytes, counting 1024 to a step. */
export function parseSize(text) {
  const match = /^(\d+(?:\.\d+)?)\s*(b|kb?|mb?|gb?|tb?)?$/i.exec(text.trim());
  const bytes = match ? Math.ceil(Number(match[1]) * 1024 ** unitPowers[(match[2] ?? 'b').toLowerCase()]) : NaN;
  if (!Number.isSafeInteger(bytes)) throw new Error(`--min needs a size like 500kb or 1mb, not: ${text}`);
  return bytes;
}

/** Reads the command line. Throws on anything that is not understood. */
export function parseArguments(argv) {
  const options = {
    min: { type: 'string', default: '0' },
    json: { type: 'boolean', default: false },
    all: { type: 'boolean', default: false },
    help: { type: 'boolean', default: false, short: 'h' },
  };
  const { values, positionals } = parseArgs({ args: argv, options, allowPositionals: true });
  if (values.help) return { help: true };
  if (positionals.length !== 1) throw new Error(positionals.length ? 'give one folder at a time' : 'give a folder to look in');
  return { path: positionals[0], minimum: parseSize(values.min), json: values.json, all: values.all, help: false };
}
