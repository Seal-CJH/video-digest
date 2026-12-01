// Options, the service worker, and all panel documents share this origin lock.
// Hold it only for local storage operations, never while contacting a provider.
const YTD_DIGEST_CACHE = (() => {
  const maxEntries = 20;
  const maxAge = 30 * 24 * 60 * 60 * 1000;

  function exclusive(work) {
    const locks = globalThis.navigator?.locks;
    return locks ? locks.request("ytd-digest-cache", work) : work();
  }

  function fresh(entry) {
    return entry && Date.now() - entry.timestamp <= maxAge;
  }

  async function read(videoId) {
    const key = `digest_${videoId}`;
    const entry = (await chrome.storage.local.get(key))[key];
    return fresh(entry) && Array.isArray(entry.transcript) && entry.transcript.length ? entry : null;
  }

  async function pruneUnlocked() {
    const storage = chrome.storage.local;
    // Skip saved video frames when Chrome supports listing keys without values.
    const stored = storage.getKeys
      ? await storage.get((await storage.getKeys()).filter((key) => key.startsWith("digest_")))
      : await storage.get(null);
    const keys = Object.keys(stored).filter((key) => key.startsWith("digest_"));
    keys.sort((a, b) => stored[b]?.timestamp - stored[a]?.timestamp);
    const expired = keys.filter((key, i) => i >= maxEntries || !fresh(stored[key]));
    if (expired.length) await chrome.storage.local.remove(expired);
  }

  // A reservation is also visible to eviction and the Settings clear button.
  // If either removes it while Supadata works, the response cannot restore it.
  function reserve(videoId, requestId) {
    return exclusive(async () => {
      const saved = await read(videoId);
      if (saved) return saved;
      await chrome.storage.local.set({
        [`digest_${videoId}`]: { requestId, timestamp: Date.now() },
      });
      await pruneUnlocked();
      return null;
    });
  }

  function finish(videoId, requestId, digest) {
    return exclusive(async () => {
      const key = `digest_${videoId}`;
      if ((await chrome.storage.local.get(key))[key]?.requestId !== requestId) return;
      if (digest) await chrome.storage.local.set({ [key]: { ...digest, timestamp: Date.now() } });
      else await chrome.storage.local.remove(key);
    });
  }

  function update(videoId, change) {
    return exclusive(async () => {
      const entry = await read(videoId);
      if (entry) await chrome.storage.local.set({ [`digest_${videoId}`]: change(entry) });
    });
  }

  return { read, reserve, finish, update, exclusive, prune: () => exclusive(pruneUnlocked) };
})();
