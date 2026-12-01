// Fetch the subtitle track offered by the Bilibili player for one video part.
const BILI_TRANSCRIPTS = (() => {
  const maxTrackRequests = 3;
  const errors = {
    BILIBILI_LOGIN_REQUIRED: "Sign in to Bilibili in this browser, then retry the transcript.",
    BILIBILI_NO_SUBTITLES: "Bilibili returned no subtitle track for this video part.",
    BILIBILI_NETWORK: "Could not reach Bilibili. Check the connection and retry.",
    BILIBILI_UNAVAILABLE: "Bilibili could not provide subtitles for this video part.",
  };

  function failure(code) {
    return { success: false, error: code, message: errors[code] };
  }

  function requestFailure(error) {
    return failure(Object.hasOwn(errors, error?.error) ? error.error : "BILIBILI_NETWORK");
  }

  async function readJson(url, credentials) {
    const response = await fetch(url, {
      credentials, redirect: "error", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) {
      if (response.status === 412 || response.status === 429) {
        throw { ...failure("BILIBILI_UNAVAILABLE"), stopRequests: true };
      }
      if (response.status === 401 && credentials === "include") throw failure("BILIBILI_LOGIN_REQUIRED");
      throw failure(response.status >= 500 ? "BILIBILI_NETWORK" : "BILIBILI_UNAVAILABLE");
    }
    try {
      return await response.json();
    } catch (error) {
      if (error?.name === "SyntaxError") throw failure("BILIBILI_UNAVAILABLE");
      throw error;
    }
  }

  async function playerApi(path, params) {
    const url = new URL(path, "https://api.bilibili.com");
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    const result = await readJson(url, "include");
    if (result?.code === -101) throw failure("BILIBILI_LOGIN_REQUIRED");
    if (result?.code !== 0 || !result.data) throw failure("BILIBILI_UNAVAILABLE");
    return result.data;
  }

  function trackUrl(track) {
    if (typeof track?.subtitle_url !== "string" || !track.subtitle_url) return null;
    try {
      const url = new URL(track.subtitle_url.startsWith("//") ? "https:" + track.subtitle_url : track.subtitle_url);
      if (!["https:", "http:"].includes(url.protocol) || url.port || url.username || url.password) return null;
      const subtitleHost = ["aisubtitle.hdslb.com", "subtitle.bilibili.com"].includes(url.hostname);
      const legacySubtitle = url.hostname === "i0.hdslb.com" && /^\/bfs\/subtitle\/[a-fA-F0-9]{40}\.json$/.test(url.pathname);
      if (!subtitleHost && !legacySubtitle) return null;
      url.protocol = "https:";
      url.hash = "";
      return url;
    } catch {
      return null;
    }
  }

  function trackRank(track) {
    // Choose a creator track first. Within either group prefer Chinese.
    const automatic = /^ai-/i.test(track.lan) || Number(track.ai_type) > 0;
    const chinese = /^(ai-)?zh($|[-_])/i.test(track.lan);
    return (automatic ? 2 : 0) + (chinese ? 0 : 1);
  }

  function parseCues(body, language) {
    const transcript = [];
    for (const cue of body) {
      if (!Number.isFinite(cue?.from) || !Number.isFinite(cue.to) || cue.from < 0 ||
          cue.to <= cue.from || typeof cue.content !== "string") continue;
      const text = cue.content.trim();
      if (text) transcript.push({ start: cue.from, duration: cue.to - cue.from, text, language });
    }
    transcript.sort((a, b) => a.start - b.start);
    if (!transcript.length) return null;
    const timestamped = transcript.map(({ text, start }) => {
      const seconds = Math.floor(start);
      const time = Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
      return "[" + time + "] " + text;
    });
    return { success: true, transcript, transcriptText: transcript.map(line => line.text).join(" "),
      transcriptTextTimestamped: timestamped.join("\n"), language };
  }

  async function fetchTranscript(videoId) {
    const match = /^bili:(BV[A-Za-z0-9]{10}):p([1-9]\d{0,8})$/.exec(videoId);
    if (!match) return failure("BILIBILI_UNAVAILABLE");
    const [, bvid, part] = match;
    try {
      const view = await playerApi("/x/web-interface/view", { bvid });
      if (view.bvid !== bvid) return failure("BILIBILI_UNAVAILABLE");
      const cid = view.pages?.find(page => page?.page === Number(part))?.cid;
      if (!Number.isSafeInteger(cid) || cid <= 0) return failure("BILIBILI_UNAVAILABLE");
      const player = await playerApi("/x/player/wbi/v2", { bvid, cid });
      if ((player.bvid && player.bvid !== bvid) || (player.cid && player.cid !== cid)) return failure("BILIBILI_UNAVAILABLE");
      const tracks = player.subtitle?.subtitles;
      const available = [];
      for (const track of Array.isArray(tracks) ? tracks : []) {
        const url = trackUrl(track);
        if (url) available.push({ track, url });
      }
      if (!available.length) {
        if (player.need_login_subtitle) return failure("BILIBILI_LOGIN_REQUIRED");
        return failure(Array.isArray(tracks) && !tracks.length ? "BILIBILI_NO_SUBTITLES" : "BILIBILI_UNAVAILABLE");
      }
      available.sort((a, b) => trackRank(a.track) - trackRank(b.track));
      const attempted = new Set();
      let firstFailure;
      for (const { track, url } of available) {
        if (attempted.has(url.href)) continue;
        if (attempted.size >= maxTrackRequests) return firstFailure || failure("BILIBILI_UNAVAILABLE");
        attempted.add(url.href);
        // Track URLs can be signed. Never log, persist or send them to another provider.
        try {
          const captions = await readJson(url, "omit");
          if (!Array.isArray(captions?.body)) throw failure("BILIBILI_UNAVAILABLE");
          if (!captions.body.length) continue;
          const result = parseCues(captions.body, typeof track.lan === "string" ? track.lan : null);
          if (result) return result;
          throw failure("BILIBILI_UNAVAILABLE");
        } catch (error) {
          if (error?.stopRequests) throw error;
          firstFailure ??= requestFailure(error);
        }
      }
      if (firstFailure) return firstFailure;
      return failure(available.length === tracks.length ? "BILIBILI_NO_SUBTITLES" : "BILIBILI_UNAVAILABLE");
    } catch (error) {
      return requestFailure(error);
    }
  }

  return { fetchTranscript };
})();

if (typeof module !== "undefined" && module.exports) module.exports = BILI_TRANSCRIPTS;
