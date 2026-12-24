import { clearLine, cursorTo } from 'node:readline';

/** A single status line that redraws itself. It writes nothing unless the stream is a terminal. */
export function createProgress(stream, now = Date.now) {
  if (!stream.isTTY) return { update: () => {}, clear: () => {} };
  let shownAt = -Infinity;

  const clear = () => {
    cursorTo(stream, 0);
    clearLine(stream, 0);
  };

  const update = text => {
    if (now() - shownAt < 100) return;
    shownAt = now();
    clear();
    stream.write(text);
  };

  return { update, clear };
}
