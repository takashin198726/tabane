// Bookkeeping for watch.mjs, free of browsers and clocks: which browser saw what the extension
// holds change, and how long that was after the managed preference files changed and after that
// browser's own last policy reload. It reports times, not causes: a change a few seconds after a
// reload came from the reload, one long after it (or with no reload) from the browser itself.
export function createTimeline() {
  let filesChangedAt = null;
  const browsers = new Map();
  const stateOf = (name) => {
    if (!browsers.has(name)) {
      browsers.set(name, { seen: null, reloadedAt: null });
    }
    return browsers.get(name);
  };
  const secondsSince = (then, now) => (then === null ? null : Math.round((now - then) / 1000));
  // The count of onChanged events is left out: it says nothing about what the extension holds.
  const signature = (storage) => (typeof storage === 'string' ? storage : JSON.stringify({ ...storage, changes: undefined }));

  return {
    filesChanged(now) {
      filesChangedAt = now;
    },
    reloaded(name, now) {
      stateOf(name).reloadedAt = now;
    },
    // storage: what the extension reports (or the text of an error). Returns null for a browser's
    // first reading and while nothing changed, else { secondsAfterFilesChanged, secondsAfterReload }.
    observe(name, storage, now) {
      const state = stateOf(name);
      const before = state.seen;
      state.seen = signature(storage);
      if (before === null || before === state.seen) {
        return null;
      }
      return { secondsAfterFilesChanged: secondsSince(filesChangedAt, now), secondsAfterReload: secondsSince(state.reloadedAt, now) };
    },
    forget(name) {
      browsers.delete(name);
    },
  };
}
