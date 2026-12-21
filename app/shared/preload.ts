/**
 * Fetches every picture of a test ahead of time, a few at a time, so no question waits to be opened before it loads.
 * A picture that fails is fetched again when its question is shown. Returns a function that stops the loading.
 */
export function preload(paths: string[], get: (path: string) => Promise<string>, batch = 4) {
  let stopped = false;
  void (async () => {
    for (let i = 0; i < paths.length && !stopped; i += batch) {
      await Promise.allSettled(paths.slice(i, i + batch).map(get));
    }
  })();
  return () => {
    stopped = true;
  };
}
