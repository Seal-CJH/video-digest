/**
 * Shared, non-secret configuration helpers.
 *
 * API keys are stored in chrome.storage.local by options.js. This file contains
 * defaults and validation only, so it is safe to publish.
 */
var YTD_SETTINGS = (() => {
  const STORAGE_KEY = "ytd_settings";
  const DEFAULTS = Object.freeze({
    provider: "deepseek",
    aiApiKey: "",
    aiBaseUrl: "https://api.deepseek.com",
    aiModel: "deepseek-v4-flash",
    supadataApiKey: "",
  });

  function isLegacyCustom(input) {
    return !!input && input.provider === "custom";
  }

  function normalize(input = {}) {
    return {
      provider: DEFAULTS.provider,
      aiApiKey: isLegacyCustom(input)
        ? ""
        : typeof input.aiApiKey === "string"
          ? input.aiApiKey.trim()
          : "",
      aiBaseUrl: DEFAULTS.aiBaseUrl,
      aiModel: DEFAULTS.aiModel,
      supadataApiKey:
        typeof input.supadataApiKey === "string"
          ? input.supadataApiKey.trim()
          : "",
    };
  }

  function migrateLegacyCustom(input = {}) {
    return {
      settings: normalize(input),
      migrated: isLegacyCustom(input),
    };
  }

  function chatCompletionsUrl() {
    return `${DEFAULTS.aiBaseUrl}/chat/completions`;
  }

  const videoIdPattern = /^[A-Za-z0-9_-]{6,20}$/;
  const bilibiliIdPattern = /^bili:(BV[0-9A-Za-z]{10}):p([1-9]\d{0,8})$/;

  function isBilibiliVideoId(videoId) {
    return typeof videoId === "string" && bilibiliIdPattern.test(videoId);
  }

  function getWatchVideoId(url) {
    try {
      const page = new URL(url);
      if (page.origin === "https://www.bilibili.com") {
        const video = /^\/video\/(BV[0-9A-Za-z]{10})\/?$/.exec(page.pathname);
        const part = page.searchParams.get("p") ?? "1";
        return video && /^[1-9]\d{0,8}$/.test(part) ? `bili:${video[1]}:p${part}` : null;
      }
      if (page.origin !== "https://www.youtube.com" || page.pathname !== "/watch") return null;
      const id = page.searchParams.get("v") || "";
      return videoIdPattern.test(id) ? id : null;
    } catch {
      return null;
    }
  }

  function canonicalYouTubeUrl(videoId) {
    const normalized = String(videoId || "").trim();
    if (!videoIdPattern.test(normalized)) {
      throw new Error("Invalid YouTube video ID.");
    }
    return `https://www.youtube.com/watch?v=${normalized}`;
  }

  function canonicalVideoUrl(videoId) {
    const bili = bilibiliIdPattern.exec(videoId);
    if (bili) return `https://www.bilibili.com/video/${bili[1]}/?p=${bili[2]}`;
    return canonicalYouTubeUrl(videoId);
  }

  function timestampedVideoUrl(videoId, seconds) {
    const time = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
    return `${canonicalVideoUrl(videoId)}&t=${time}${isBilibiliVideoId(videoId) ? "" : "s"}`;
  }

  return {
    STORAGE_KEY,
    DEFAULTS,
    isLegacyCustom,
    normalize,
    migrateLegacyCustom,
    chatCompletionsUrl,
    canonicalYouTubeUrl,
    canonicalVideoUrl,
    timestampedVideoUrl,
    isBilibiliVideoId,
    getWatchVideoId,
  };
})();

if (typeof module !== "undefined" && module.exports) {
  module.exports = YTD_SETTINGS;
}
