/** Returns a function that runs async tasks, never more than `size` of them at once. */
export function createLimiter(size) {
  const waiting = [];
  let active = 0;
  return async task => {
    if (active < size) active++;
    else await new Promise(resume => waiting.push(resume));
    try {
      return await task();
    } finally {
      const resume = waiting.pop();
      if (resume) resume();
      else active--;
    }
  };
}
