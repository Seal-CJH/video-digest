/**
 * BACKGROUND SERVICE WORKER
 *
 * This is the "brain" of the extension. It runs in the background and handles:
 * 1. Opening the side panel when the user clicks the extension icon
 * 2. Fetching YouTube transcripts via Supadata API
 * 3. Calling DeepSeek to analyze the transcript
 * 4. Sending results back to the side panel
 *
 * Think of it like a backend server — it does the heavy lifting
 * so the UI (side panel) can stay fast and responsive.
 */

// Import safe defaults and validation helpers. Secret keys live in
// chrome.storage.local and are never part of the extension source.
importScripts("settings.js");
importScripts("bilibili-transcript.js");
importScripts("digest-cache.js");
importScripts("note-topics.js");

const DEBUG = false;
const AI_PROVIDER_IDLE_TIMEOUT_MS = 50_000;
const AI_PROVIDER_HARD_TIMEOUT_MS = 120_000;
const AI_PROVIDER_MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const debugLog = (...args) => {
  if (DEBUG) console.log(...args);
};

// Prevent the YouTube content script from reading API keys or cached data.
// Side panel, options, and service-worker contexts remain trusted.
const privateStorageReady = chrome.storage.local
  .setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" })
  .then(() => true, () => false);

async function getSettings() {
  if (!await privateStorageReady) {
    throw new Error("Could not restrict access to local settings. Reload the extension.");
  }
  const stored = await chrome.storage.local.get(YTD_SETTINGS.STORAGE_KEY);
  return YTD_SETTINGS.normalize(stored[YTD_SETTINGS.STORAGE_KEY]);
}

const promptFileCache = new Map();

async function loadPromptSection(fileName, heading, variables = {}) {
  let markdown = promptFileCache.get(fileName);
  if (!markdown) {
    const response = await fetch(chrome.runtime.getURL(`prompts/${fileName}`));
    if (!response.ok) {
      throw new Error(`Could not load prompt file: ${fileName}`);
    }
    markdown = await response.text();
    promptFileCache.set(fileName, markdown);
  }

  const marker = `## ${heading}`;
  const markerIndex = markdown.indexOf(marker);
  if (markerIndex === -1) {
    throw new Error(`Prompt section not found: ${fileName}#${heading}`);
  }
  const sectionStart = markerIndex + marker.length;
  const nextSection = markdown.indexOf("\n## ", sectionStart);
  const section = markdown.slice(
    sectionStart,
    nextSection === -1 ? markdown.length : nextSection,
  );
  const fenceMatch = section.match(/```(?:[A-Za-z0-9_-]+)?\n([\s\S]*?)\n```/);
  if (!fenceMatch) {
    throw new Error(`Prompt section not found: ${fileName}#${heading}`);
  }

  let prompt = fenceMatch[1];
  for (const [key, value] of Object.entries(variables)) {
    prompt = prompt.split(`{${key}}`).join(String(value ?? ""));
  }
  return prompt;
}

async function requestAiCompletion({
  messages,
  maxTokens,
  temperature,
  responseFormat,
}) {
  const settings = await getSettings();
  if (!settings.aiApiKey) {
    const error = new Error(
      "DeepSeek API key not configured. Open Video Digest Settings.",
    );
    error.code = "NO_AI_KEY";
    throw error;
  }
  const body = {
    model: settings.aiModel,
    max_tokens: maxTokens,
    messages,
  };
  if (typeof temperature === "number") body.temperature = temperature;
  if (responseFormat) {
    body.response_format = responseFormat;
  }
  // Product features need bounded, predictable latency rather than reasoning traces.
  body.thinking = { type: "disabled" };

  const controller = new AbortController();
  let timeoutKind = "";
  let idleTimeoutId;
  let hardTimeoutId;
  const abortForTimeout = (kind) => {
    if (controller.signal.aborted) return;
    timeoutKind = kind;
    controller.abort();
  };
  const resetIdleTimeout = () => {
    clearTimeout(idleTimeoutId);
    idleTimeoutId = setTimeout(
      () => abortForTimeout("idle"),
      AI_PROVIDER_IDLE_TIMEOUT_MS,
    );
  };

  hardTimeoutId = setTimeout(
    () => abortForTimeout("hard"),
    AI_PROVIDER_HARD_TIMEOUT_MS,
  );
  resetIdleTimeout();
  try {
    const response = await fetch(
      YTD_SETTINGS.chatCompletionsUrl(),
      {
        method: "POST",
        redirect: "error",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${settings.aiApiKey}`,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      },
    );
    // Receiving headers proves DeepSeek is still making progress. DeepSeek
    // may then send blank-line body chunks while a non-streaming request queues.
    resetIdleTimeout();

    if (!response.ok) {
      void response.body?.cancel?.().catch(() => {});
      const description = {
        401: "DeepSeek rejected the API key. Check Settings.",
        402: "DeepSeek reports insufficient balance. Check your provider account.",
        403: "DeepSeek denied this request. Check your key and account permissions.",
        429: "DeepSeek rate-limited this request. Try again shortly.",
      };
      const error = new Error(description[response.status] || `DeepSeek request failed (HTTP ${response.status}).`);
      error.status = response.status;
      throw error;
    }
    const data = await readBoundedAiResponse(response, resetIdleTimeout);
    const text = data?.choices?.[0]?.message?.content;
    if (typeof text !== "string" || !text.trim()) {
      const error = new Error("DeepSeek returned an empty response.");
      error.code = "EMPTY_AI_RESPONSE";
      throw error;
    }

    return { text };
  } catch (error) {
    if (timeoutKind === "idle") {
      const timeoutError = new Error(
        "DeepSeek request was inactive for 50 seconds. Please Retry.",
      );
      timeoutError.code = "AI_IDLE_TIMEOUT";
      throw timeoutError;
    }
    if (timeoutKind === "hard") {
      const timeoutError = new Error(
        "DeepSeek request exceeded the 120-second limit. Please Retry.",
      );
      timeoutError.code = "AI_HARD_TIMEOUT";
      throw timeoutError;
    }
    if (error.name === "SyntaxError") throw new Error("DeepSeek returned an unreadable response.");
    if (error.name === "TypeError") throw new Error("Could not complete the request to DeepSeek.");
    throw error;
  } finally {
    clearTimeout(idleTimeoutId);
    clearTimeout(hardTimeoutId);
  }
}

async function readBoundedAiResponse(response, onActivity) {
  const reader = response.body?.getReader?.();
  if (reader) {
    const decoder = new TextDecoder();
    let responseText = "";
    let responseBytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      // Every received chunk is activity, including DeepSeek's blank lines.
      onActivity();
      const byteLength = value?.byteLength ?? 0;
      responseBytes += byteLength;
      if (responseBytes > AI_PROVIDER_MAX_RESPONSE_BYTES) {
        await reader.cancel?.().catch(() => {});
        const error = new Error("DeepSeek response exceeded the 2 MiB limit.");
        error.code = "AI_RESPONSE_TOO_LARGE";
        throw error;
      }
      responseText += decoder.decode(value, { stream: true });
    }
    responseText += decoder.decode();
    return JSON.parse(responseText.trimStart());
  }

  // Some fetch implementations do not expose a readable stream. Preserve a
  // bounded body read for that case.
  if (typeof response.text === "function") {
    const responseText = await response.text();
    onActivity();
    const byteLength = new TextEncoder().encode(responseText).byteLength;
    if (byteLength > AI_PROVIDER_MAX_RESPONSE_BYTES) {
      const error = new Error("DeepSeek response exceeded the 2 MiB limit.");
      error.code = "AI_RESPONSE_TOO_LARGE";
      throw error;
    }
    return JSON.parse(responseText.trimStart());
  }

  // Legacy/test fetch shims may expose only json(). The hard and idle timers
  // still bound this fallback even though chunk-level activity is unavailable.
  const data = await response.json();
  onActivity();
  return data;
}

// ============================================================
// SIDE PANEL SETUP
// ============================================================

// Chrome remembers which tab-specific panel was open and restores it on
// reactivation. A global default panel would also appear on unrelated tabs.
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

function updatePanelForTab(tabId, url) {
  const options = YTD_SETTINGS.getWatchVideoId(url)
    ? { tabId, path: `sidepanel.html?tabId=${tabId}`, enabled: true }
    : { tabId, enabled: false };
  return chrome.sidePanel.setOptions(options).catch(() => {
    // The tab may have closed while Chrome was applying its options.
  });
}

async function reconnectPlayer(tabId) {
  // Manifest content scripts normally start on navigation. A watch page that
  // stayed open through installation can still show the previous buttons.
  const response = await chrome.tabs.sendMessage(tabId, { action: "playerReady" }).catch(() => null);
  if (response?.ready) return;
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ["settings.js", "content.js"],
  });
}

async function configureExistingTabs(reconnect = false) {
  const tabs = await chrome.tabs.query({ url: ["https://www.youtube.com/*", "https://www.bilibili.com/*"] });
  await Promise.all(tabs.map(async (tab) => {
    await updatePanelForTab(tab.id, tab.url);
    if (reconnect && YTD_SETTINGS.getWatchVideoId(tab.url)) {
      await reconnectPlayer(tab.id).catch((error) => debugLog("Could not reconnect player", error));
    }
  }));
}

chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === "install") chrome.runtime.openOptionsPage();
  return configureExistingTabs(true);
});
chrome.runtime.onStartup.addListener(configureExistingTabs);

// Chrome may reset a tab's panel options while a navigation commits.
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  const isNavigation = changeInfo.status === "loading" || changeInfo.status === "complete";
  const url = changeInfo.url || (isNavigation && (tab.pendingUrl || tab.url));
  if (url) return updatePanelForTab(tabId, url);
});

// ============================================================
// MESSAGE HANDLING
// ============================================================

/**
 * Listen for messages from the side panel and content script.
 * This is like a switchboard — different "actions" trigger different handlers.
 */
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const page = sender.id === chrome.runtime.id && sender.url?.split(/[?#]/)[0];
  const isPanel = page === chrome.runtime.getURL("sidepanel.html");
  const isCard = page === chrome.runtime.getURL("note-card.html") && sender.frameId > 0 &&
    Number.isInteger(sender.tab?.id) && YTD_SETTINGS.getWatchVideoId(sender.tab.url);
  if (isCard && ["playerCardCommand", "updateNote", "getNoteTopic", "getNoteTopics"].includes(message.action)) {
    handlePlayerCardMessage(message, sender.tab.id).then(sendResponse)
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }

  const isPlayer = page && sender.frameId === 0 && Number.isInteger(sender.tab?.id) &&
    YTD_SETTINGS.getWatchVideoId(sender.tab.url) && new URL(page).origin === new URL(sender.tab.url).origin;
  const playerAction = isPlayer && (message.action === "openSidePanel" ||
    (message.action === "saveNote" && isCaptureId(message.captureId) &&
      message.videoId === YTD_SETTINGS.getWatchVideoId(sender.tab.url)));
  if ((!isPanel && !playerAction) || (isPanel && message.tabId !== undefined &&
      String(message.tabId) !== new URL(sender.url).searchParams.get("tabId"))) {
    sendResponse({ success: false, error: "This action is unavailable from this page." });
    return false;
  }
  // We need to return true to indicate we'll respond asynchronously
  if (message.action === "fetchTranscript") {
    handleFetchTranscript(message.videoId, message.videoTitle, message.channelName)
      .then(sendResponse)
      .catch((err) => sendResponse({ error: err.message }));
    return true; // Keep the message channel open for async response
  }

  if (message.action === "analyzeTranscript") {
    getVideoOverview(message)
      .then(sendResponse)
      .catch((err) => sendResponse({ error: err.message }));
    return true;
  }

  if (message.action === "explainSelection") {
    // Explain selected text using DeepSeek.
    handleExplainSelection(
      message.selectedText,
      message.transcriptContext,
      message.videoTitle,
    )
      .then(sendResponse)
      .catch((err) => sendResponse({ error: err.message }));
    return true;
  }

  if (message.action === "saveNote") {
    // Save a note at the current timestamp
    handleSaveNote(message, isPlayer ? sender.tab.id : undefined)
      .then(result => {
        if (!isPlayer || !result.success) return result;
        const { id, videoTitle, timestamp, timestampedUrl, text } = result.note;
        return { success: true, note: { id, videoTitle, timestamp, timestampedUrl, text } };
      })
      .then(sendResponse)
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }

  if (message.action === "getNotes") {
    // Get all saved notes
    handleGetNotes(message.videoId)
      .then(sendResponse)
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }

  if (message.action === "updateNote") {
    handleUpdateNote(message)
      .then(sendResponse)
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }

  if (message.action === "getNoteScreenshot") {
    const key = "ytd_screenshot_" + message.noteId;
    chrome.storage.local.get(key).then((stored) => {
      if (!stored[key]) throw new Error("This screenshot is no longer available.");
      sendResponse({ success: true, dataUrl: stored[key] });
    }).catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }

  if (message.action === "deleteNote") {
    // Delete a specific note
    handleDeleteNote(message.noteId)
      .then(sendResponse)
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }

  if (message.action === "getVideoInfo") {
    handleGetVideoInfo(message.tabId, message.videoId)
      .then(sendResponse)
      .catch((err) => sendResponse({ error: err.message }));
    return true;
  }

  // Translation: send content to DeepSeek.
  if (message.action === "translateContent") {
    handleTranslateContent(
      message.content,
      message.contentType,
      message.targetLanguage,
      message.videoTitle,
    )
      .then(sendResponse)
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }

  if (message.action === "checkConfig") {
    getSettings()
      .then((settings) =>
        sendResponse({
          hasSupadataKey: !!settings.supadataApiKey,
          hasAiKey: !!settings.aiApiKey,
        }),
      )
      .catch((error) => sendResponse({ error: error.message }));
    return true;
  }

  if (message.action === "openOptions") {
    chrome.runtime.openOptionsPage();
    sendResponse({ success: true });
    return false;
  }

  if (message.action === "openSidePanel") {
    const tab = sender.tab;
    if (!Number.isInteger(tab?.id) || !YTD_SETTINGS.getWatchVideoId(tab.url)) {
      sendResponse({ success: false, error: "Open a YouTube or Bilibili video first." });
      return false;
    }
    // open() must be called directly in the content button's user gesture.
    chrome.sidePanel.open({ tabId: tab.id })
      .then(() => sendResponse({ success: true }))
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }

  sendResponse({ success: false, error: "Unknown action." });
  return false;
});

async function handlePlayerCardMessage(message, tabId) {
  const cmd = message.action === "playerCardCommand" ? message.cmd : "identify";
  if (!isCaptureId(message.session) ||
      (message.action === "playerCardCommand" && !["read", "retry", "close"].includes(cmd))) {
    throw new Error("This note card is unavailable.");
  }
  // The top frame holds the live editor session, even after the worker restarts.
  const capture = await chrome.tabs.sendMessage(tabId, {
    action: "playerCardCommand", cmd, session: message.session,
  }, { frameId: 0 });
  if (!capture?.success || cmd === "close") return capture;
  const noteId = cmd === "identify" ? capture.noteId : capture.note?.id;
  const { ytd_notes: notes = [] } = await chrome.storage.local.get("ytd_notes");
  const note = notes.find(item => item.id === noteId && item.playerTabId === tabId);
  if (!note) throw new Error("This note is no longer available.");
  if (message.action === "getNoteTopic") {
    return { success: true, topic: note.topic, topicSource: note.topicSource };
  }
  if (message.action === "getNoteTopics") return { success: true, topics: topicNames(notes) };
  if (message.action === "updateNote") {
    return handleUpdateNote({ ...message, noteId }, tabId);
  }
  return { ...capture, note };
}

// Only the worker and full notebook need the storage change payload. Wake any
// open player cards with a content-free signal so each can request its own topic.
chrome.storage.onChanged?.addListener((changes, area) => {
  if (area === "local" && changes.ytd_notes) {
    chrome.runtime.sendMessage({ action: "noteTopicsChanged" }).catch(() => {});
  }
});

/**
 * Reads the current video's full details straight from YouTube's player.
 *
 * Content scripts live in an isolated world and can't touch the page's own
 * JavaScript. But with the "scripting" permission we can run a tiny function
 * in the page's MAIN world, where YouTube's player object lives. Its
 * getPlayerResponse() carries videoDetails with the FULL description —
 * unlike the DOM, which truncates it until the user clicks "...more".
 *
 * Returns null on any failure so callers can fall back to DOM scraping.
 */
async function getPlayerVideoDetails(tabId, videoId) {
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      world: "MAIN",
      args: [videoId],
      func: (expectedVideoId) => {
        try {
          const player = document.getElementById("movie_player");
          const details = player?.getPlayerResponse?.()?.videoDetails;
          if (!details || details.videoId !== expectedVideoId) return null;
          return {
            title: details.title || "",
            channelName: details.author || "",
            description: details.shortDescription || "",
            duration: Number(details.lengthSeconds) || 0,
          };
        } catch (e) {
          return null;
        }
      },
    });
    return results?.[0]?.result || null;
  } catch (e) {
    console.warn("[Video Digest BG] Player details unavailable:", e.message);
    return null;
  }
}

// ============================================================
// TRANSCRIPT FETCHING VIA SUPADATA API
// ============================================================

const pendingTranscripts = new Map();

function handleFetchTranscript(videoId, videoTitle, channelName) {
  if (!pendingTranscripts.has(videoId)) {
    const request = loadOrFetchTranscript(videoId, videoTitle, channelName)
      .finally(() => pendingTranscripts.delete(videoId));
    pendingTranscripts.set(videoId, request);
  }
  return pendingTranscripts.get(videoId);
}

async function loadOrFetchTranscript(videoId, videoTitle = "", channelName = "") {
  YTD_SETTINGS.canonicalVideoUrl(videoId);
  const requestId = crypto.randomUUID();
  try {
    const cached = await YTD_DIGEST_CACHE.reserve(videoId, requestId);
    if (cached) {
      return {
        success: true,
        transcript: cached.transcript,
        transcriptText: cached.transcriptText,
        transcriptTextTimestamped: cached.transcriptTimestamped || cached.transcriptText,
        language: cached.transcriptLanguage,
      };
    }
  } catch (error) {
    console.error("Transcript cache read error:", error);
  }

  const result = YTD_SETTINGS.isBilibiliVideoId(videoId)
    ? await BILI_TRANSCRIPTS.fetchTranscript(videoId)
    : await fetchTranscript(videoId);
  try {
    const digest = result.success ? {
      transcript: result.transcript,
      transcriptText: result.transcriptText,
      transcriptTimestamped: result.transcriptTextTimestamped,
      transcriptLanguage: result.language,
      videoTitle,
      channelName,
    } : null;
    await YTD_DIGEST_CACHE.finish(videoId, requestId, digest);
  } catch (error) {
    console.error("Transcript cache save error:", error);
  }
  return result;
}

async function fetchTranscript(videoId) {
  try {
    const settings = await getSettings();
    if (!settings.supadataApiKey) {
      return {
        success: false,
        error: "NO_SUPADATA_KEY",
        message: "Supadata API key not configured. Open Video Digest Settings.",
      };
    }

    // Share only the canonical watch URL. This strips playlist, referral,
    // timestamp, and other browsing parameters from the active tab URL.
    const canonicalVideoUrl = YTD_SETTINGS.canonicalYouTubeUrl(videoId);
    // Using the universal transcript endpoint with text=false to get timestamped chunks
    const apiUrl = new URL("https://api.supadata.ai/v1/transcript");
    apiUrl.searchParams.set("url", canonicalVideoUrl);
    apiUrl.searchParams.set("text", "false"); // Get timestamped chunks, not plain text
    apiUrl.searchParams.set("lang", "en"); // Prefer English
    // Caption-only product scope: never fall back to paid AI transcription.
    apiUrl.searchParams.set("mode", "native");

    // Make the API request
    const response = await fetch(apiUrl.toString(), {
      method: "GET",
      redirect: "error",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      headers: {
        "x-api-key": settings.supadataApiKey,
      },
    });

    // Handle async jobs (for videos > 20 minutes, Supadata returns a job ID)
    if (response.status === 202) {
      const jobData = await response.json();
      // Poll for the result
      return await pollTranscriptJob(jobData.jobId, settings.supadataApiKey);
    }

    if (response.status === 206) {
      return {
        success: false,
        error: "NO_TRANSCRIPT",
        message: "No native subtitle track is available for this video.",
      };
    }

    if (!response.ok) {
      if (response.status === 401) {
        return {
          success: false,
          error: "INVALID_SUPADATA_KEY",
          message: "Your Supadata API key is invalid. Open Video Digest Settings.",
        };
      }
      if (response.status === 404) {
        return {
          success: false,
          error: "NO_TRANSCRIPT",
          message: "No subtitles found for this video.",
        };
      }
      if (response.status === 429) {
        return {
          success: false,
          error: "RATE_LIMITED",
          message:
            "Supadata rate limit reached. Please wait a minute and try again.",
        };
      }
      throw new Error(`Supadata request failed (HTTP ${response.status}).`);
    }

    return parseTranscript(await response.json());
  } catch (error) {
    if (error.name === "SyntaxError" || error.name === "TypeError") {
      return { success: false, error: "Could not read the transcript from Supadata." };
    }
    return {
      success: false,
      error: error.message || "Failed to fetch transcript",
    };
  }
}

// Immediate and asynchronous responses contain the same timestamped chunks.
function parseTranscript(data) {
  const transcript = [];
  const timestamped = [];
  for (const chunk of Array.isArray(data?.content) ? data.content : []) {
    if (typeof chunk?.text !== "string") continue;
    const text = chunk.text.replace(/>> ?/g, "").trim();
    if (!text) continue;
    const start = Math.floor((chunk.offset || 0) / 1000);
    const time = Math.floor(start / 60) + ":" + String(start % 60).padStart(2, "0");
    transcript.push({
      text, start, duration: Math.floor((chunk.duration || 0) / 1000),
      language: chunk.lang || data.lang || null,
    });
    timestamped.push(`[${time}] ${text}`);
  }
  if (!transcript.length) {
    return {
      success: false, error: "EMPTY_TRANSCRIPT",
      message: "No caption text is available for this video.",
    };
  }
  return {
    success: true, transcript,
    transcriptText: transcript.map((line) => line.text).join(" "),
    transcriptTextTimestamped: timestamped.join("\n"),
    language: typeof data.lang === "string" ? data.lang : null,
  };
}

/**
 * Polls for transcript job completion (for long videos).
 * Supadata processes videos > 20 minutes asynchronously.
 *
 * @param {string} jobId - The job ID returned by the initial request
 * @returns {Object} - Same format as handleFetchTranscript
 */
async function pollTranscriptJob(jobId, supadataApiKey) {
  const maxAttempts = 60; // Max 60 seconds of polling
  const pollInterval = 1000; // Poll every 1 second

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    // Wait before polling
    await new Promise((resolve) => setTimeout(resolve, pollInterval));

    const response = await fetch(
      `https://api.supadata.ai/v1/transcript/${encodeURIComponent(jobId)}`,
      {
        redirect: "error",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        headers: { "x-api-key": supadataApiKey },
      },
    );

    if (!response.ok) {
      throw new Error(`Job polling failed: ${response.status}`);
    }

    const data = await response.json();

    if (data.status === "completed") {
      return parseTranscript(data.result ?? data);
    }

    if (data.status === "failed") {
      throw new Error("Transcript processing failed");
    }

    // Status is 'queued' or 'active' — keep polling
  }

  throw new Error("Transcript processing timed out");
}

// ============================================================
// JSON HELPER
// ============================================================

/**
 * Parses JSON returned by an LLM, tolerating the small mistakes they sometimes
 * make. Some models occasionally emit a trailing
 * comma before a ] or }, or wraps the JSON in prose / code fences. Plain
 * JSON.parse throws on those, which is what caused the "Unexpected token ']'"
 * error on the Overview tab. This function strips fences, isolates the outer
 * JSON object, removes trailing commas, and only then parses.
 *
 * @param {string} text - The raw text from the model
 * @returns {Object} - The parsed object (throws if still unparseable)
 */
function parseLooseJson(text) {
  let cleaned = (text || "").trim();

  // Strip ```json ... ``` style code fences
  if (cleaned.startsWith("```")) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "");
  }

  // Isolate the outermost { ... } in case the model added a sentence around it
  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
    cleaned = cleaned.slice(firstBrace, lastBrace + 1);
  }

  try {
    return JSON.parse(cleaned);
  } catch (firstError) {
    // Most common LLM slip: a trailing comma right before a } or ].
    // e.g. ["a", "b", ]  ->  ["a", "b" ]
    const repaired = cleaned.replace(/,(\s*[}\]])/g, "$1");
    try {
      return JSON.parse(repaired);
    } catch {
      throw new Error("The provider returned unreadable JSON.");
    }
  }
}

// ============================================================
// DEEPSEEK ANALYSIS
// ============================================================

// A tab-specific panel can be destroyed and reopened during generation.
// All panels interested in one video join the same worker-owned request.
const pendingVideoOverviews = new Map();

function getVideoOverview(message) {
  const { videoId } = message;
  if (!pendingVideoOverviews.has(videoId)) {
    const job = loadOrGenerateOverview(message).finally(() => {
      pendingVideoOverviews.delete(videoId);
    });
    pendingVideoOverviews.set(videoId, job);
  }
  return pendingVideoOverviews.get(videoId);
}

async function loadOrGenerateOverview(message) {
  const cached = await YTD_DIGEST_CACHE.read(message.videoId);
  if (cached?.analysis) return { success: true, analysis: cached.analysis };

  const result = await handleAnalyzeTranscript(
    message.transcriptText,
    message.videoTitle,
    message.channelName,
    message.videoDescription,
    message.videoDuration,
  );
  if (result.success) {
    try {
      await YTD_DIGEST_CACHE.update(message.videoId, (entry) => ({
        ...entry, analysis: result.analysis,
      }));
    } catch (error) {
      console.error("Overview cache save error:", error);
    }
  }
  return result;
}

/**
 * Sends the transcript to DeepSeek for analysis.
 *
 * The prompt asks the model to produce chapters covering the whole video
 * and 3-5 key quotes with timestamps.
 *
 * @param {string} transcriptText - The full transcript as plain text
 * @param {string} videoTitle - The video title
 * @param {string} channelName - The channel name
 * @returns {Object} - { success, analysis } or { success: false, error }
 */
async function handleAnalyzeTranscript(
  transcriptText,
  videoTitle,
  channelName,
  videoDescription,
  videoDuration,
) {
  try {
    const settings = await getSettings();
    if (!settings.aiApiKey) {
      return {
        success: false,
        error: "NO_AI_KEY",
        message: "DeepSeek API key not configured. Open Video Digest Settings.",
      };
    }

    // Convert duration to MM:SS format for context
    // The transcript text is already prefixed with [M:SS] markers. Its LAST
    // marker is the most reliable signal of where the content actually ends —
    // more trustworthy than the duration metadata, which is sometimes missing
    // or wrong. We use the larger of (metadata duration, last transcript stamp).
    let lastTranscriptSeconds = 0;
    const stampMatches = transcriptText.match(/\[(\d+):(\d{2})\]/g) || [];
    if (stampMatches.length) {
      const last =
        stampMatches[stampMatches.length - 1].match(/\[(\d+):(\d{2})\]/);
      lastTranscriptSeconds = parseInt(last[1]) * 60 + parseInt(last[2]);
    }

    const effectiveSeconds = Math.max(
      Math.floor(videoDuration || 0),
      lastTranscriptSeconds,
    );
    const durationMinutes = Math.floor(effectiveSeconds / 60);
    const durationSeconds = Math.floor(effectiveSeconds % 60);
    const durationFormatted = `${durationMinutes}:${String(durationSeconds).padStart(2, "0")}`;
    const maxTimestampSeconds = effectiveSeconds;

    // The "last chapter must be after" threshold (75% in) forces the model to
    // cover the WHOLE video instead of front-loading chapters near the start.
    // We do NOT prescribe a chapter count — the model picks the natural splits.
    const lateThresholdSeconds = Math.floor(effectiveSeconds * 0.75);
    const lateThreshold = `${Math.floor(lateThresholdSeconds / 60)}:${String(
      lateThresholdSeconds % 60,
    ).padStart(2, "0")}`;

    const promptVariables = {
      durationFormatted,
      lateThreshold,
      maxTimestampSeconds,
      videoTitle: videoTitle || "Unknown",
      channelName: channelName || "Unknown",
      videoDescription: videoDescription || "No description available",
      transcriptText,
    };
    const systemPrompt = await loadPromptSection(
      "analysis.md",
      "System prompt",
      promptVariables,
    );
    const userPrompt = await loadPromptSection(
      "analysis.md",
      "User prompt",
      promptVariables,
    );

    debugLog("[Video Digest] Requesting video analysis", settings.aiModel);
    const { text: responseText } = await requestAiCompletion({
      maxTokens: 8192,
      responseFormat: { type: "json_object" },
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
    });

    // Parse the JSON, tolerating trailing commas / stray prose
    let analysis = parseLooseJson(responseText);

    // Treat every model response as untrusted data. Rebuild the supported
    // schema and derive display timestamps from validated numeric seconds.
    analysis = validateAndFixTimestamps(analysis, maxTimestampSeconds);

    return {
      success: true,
      analysis: analysis,
    };
  } catch (error) {
    console.error("Analysis error:", error);
    if (error.status === 401) {
      return {
        success: false,
        error: "INVALID_AI_KEY",
        message: "DeepSeek rejected the API key.",
      };
    }
    if (error.status === 429) {
      return {
        success: false,
        error: "RATE_LIMITED",
        message: "DeepSeek rate-limited this request. Try again shortly.",
      };
    }
    return {
      success: false,
      error: error.message || "Failed to analyze transcript",
    };
  }
}

/**
 * Validates all timestamps in the analysis and fixes any that exceed video duration.
 * This is a safety net to prevent hallucinated timestamps from reaching the UI.
 *
 * @param {Object} analysis - The parsed analysis from DeepSeek
 * @param {number} maxSeconds - Maximum valid timestamp in seconds
 * @returns {Object} - Analysis with validated timestamps
 */
function validateAndFixTimestamps(analysis, maxSeconds) {
  const safeMax =
    Number.isFinite(Number(maxSeconds)) && Number(maxSeconds) > 0
      ? Number(maxSeconds)
      : Number.MAX_SAFE_INTEGER;

  // Helper to format seconds as MM:SS
  const formatTimestamp = (seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${String(secs).padStart(2, "0")}`;
  };

  const safeString = (value, maxLength) =>
    typeof value === "string" ? value.trim().slice(0, maxLength) : "";
  const safeSeconds = (value) => {
    const seconds = Number(value);
    if (!Number.isFinite(seconds) || seconds < 0 || seconds > safeMax) {
      return null;
    }
    return Math.floor(seconds);
  };

  const chapters = (Array.isArray(analysis?.chapters) ? analysis.chapters : [])
    .slice(0, 100)
    .map((chapter) => {
      const seconds = safeSeconds(chapter?.timestampSeconds);
      const title = safeString(chapter?.title, 300);
      if (seconds === null || !title) return null;
      return {
        title,
        summary: safeString(chapter?.summary, 1500),
        timestampSeconds: seconds,
        timestamp: formatTimestamp(seconds),
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.timestampSeconds - b.timestampSeconds);

  const keyQuotes = (
    Array.isArray(analysis?.keyQuotes) ? analysis.keyQuotes : []
  )
    .slice(0, 50)
    .map((quote) => {
      const seconds = safeSeconds(quote?.timestampSeconds);
      const text = safeString(quote?.quote, 3000);
      if (seconds === null || !text) return null;
      return {
        quote: text,
        timestampSeconds: seconds,
        timestamp: formatTimestamp(seconds),
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.timestampSeconds - b.timestampSeconds);

  const keyMoments = (
    Array.isArray(analysis?.keyMoments) ? analysis.keyMoments : []
  )
    .map(safeSeconds)
    .filter((seconds) => seconds !== null)
    .slice(0, 100);

  return { chapters, keyQuotes, keyMoments };
}

// ============================================================
// VIDEO INFO EXTRACTION
// ============================================================

// The player has the canonical channel and full description. During SPA
// navigation the old player can briefly outlive its URL.
async function handleGetVideoInfo(tabId, videoId) {
  const tab = await chrome.tabs.get(tabId);
  const expectedId = YTD_SETTINGS.getWatchVideoId(tab.url);
  if (!expectedId || (videoId && expectedId !== videoId)) return {};

  for (let attempt = 0; attempt < 3; attempt++) {
    const [player, page] = await Promise.all([
      YTD_SETTINGS.isBilibiliVideoId(expectedId) ? null : getPlayerVideoDetails(tabId, expectedId),
      chrome.tabs.sendMessage(tabId, { action: "getVideoInfo", videoId: expectedId }).catch(() => null),
    ]);
    if (player?.title || page?.title) {
      return {
        title: player?.title || page.title,
        channelName: player?.channelName || page?.channelName || "",
        duration: player?.duration || page?.duration || 0,
        description: player?.description || page?.description || "",
      };
    }
    if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return {};
}

// ============================================================
// EXPLAIN SELECTION
// ============================================================

/**
 * Explains selected text using DeepSeek.
 * Provides context, definitions, and clarification for complex terms.
 *
 * @param {string} selectedText - The text the user selected
 * @param {string} transcriptContext - Surrounding transcript for context
 * @param {string} videoTitle - Video title for additional context
 * @returns {Object} - { success, explanation } or { success: false, error }
 */
// ============================================================
// NOTE MANAGEMENT
// ============================================================

function noteLocation(videoId, seconds) {
  return {
    timestamp: Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0"),
    timestampSeconds: seconds,
    timestampedUrl: YTD_SETTINGS.timestampedVideoUrl(videoId, seconds),
  };
}

/**
 * Save the excerpt locally before starting optional AI cleanup. Overview
 * quotes already contain exactly the words the user chose.
 */
async function handleSaveNote({
  videoId, timestamp, videoTitle, channelName, quoteText, selectedText, captureId,
  visibleCaption, visibleCaptionTimestamp, playbackSeconds,
}, playerTabId) {
  try {
    YTD_SETTINGS.canonicalVideoUrl(videoId);
    const bilibili = YTD_SETTINGS.isBilibiliVideoId(videoId);
    const hasCaptureId = isCaptureId(captureId);
    const id = "note_" + (hasCaptureId ? captureId : crypto.randomUUID());
    if (hasCaptureId) {
      // A retry can arrive after the note was written but its reply was lost.
      const { ytd_notes } = await chrome.storage.local.get("ytd_notes");
      const existing = ytd_notes?.find(note => note.id === id && note.videoId === videoId);
      if (existing) {
        if (playerTabId !== undefined && existing.playerTabId !== playerTabId) throw new Error("This capture belongs to another editor.");
        return { success: true, note: existing };
      }
    }
    let seconds = Number.isFinite(timestamp) ? Math.max(0, Math.floor(timestamp)) : 0;
    // Quote selections come from the panel. The player supplies only the visible caption.
    const excerpt = quoteText ?? selectedText;
    let text = playerTabId === undefined && typeof excerpt === "string" ? excerpt.trim() : "";
    let context;

    if (!text) {
      const caption = typeof visibleCaption === "string" ? visibleCaption.slice(0, 3000).trim() : "";
      // When the player already provided words, only consult the local cache.
      // Otherwise the normal transcript path reuses cached or in-flight work.
      const result = bilibili || caption
        ? await YTD_DIGEST_CACHE.read(videoId)
        : await handleFetchTranscript(videoId, videoTitle, channelName);
      const lines = result?.transcript || [];
      // In a silent diagram sequence, an earlier Bilibili cue need not
      // describe this frame. Prefer the visible words or a timestamp note.
      const frameTime = Number.isFinite(playbackSeconds) ? playbackSeconds : seconds;
      const index = bilibili
        ? lines.findLastIndex(line => line.start <= frameTime && frameTime < line.start + line.duration)
        : Math.max(0, lines.findLastIndex(line => line.start <= seconds));
      if (lines[index]) {
        text = lines[index].text;
        const words = (from, end) =>
          lines.slice(Math.max(0, from), end).map((line) => line.text).join(" ");
        context = {
          before: words(index - 2, index),
          after: words(index + 1, index + 5),
          full: words(index - 8, index + 13),
        };
      } else if (caption) {
        text = caption;
        if (Number.isFinite(visibleCaptionTimestamp)) {
          seconds = Math.max(0, Math.floor(visibleCaptionTimestamp));
        }
        context = { before: "", after: "", full: caption };
      } else if (Number.isFinite(playbackSeconds)) {
        seconds = Math.max(0, Math.floor(playbackSeconds));
      } else if (!bilibili) {
        return {
          success: false,
          error: result?.error || "NO_TRANSCRIPT",
          message: result?.message || result?.error || "No caption text is available at this timestamp.",
        };
      }
    }

    const note = {
      id,
      ...(playerTabId !== undefined && { playerTabId }),
      videoId,
      videoTitle: typeof videoTitle === "string" ? videoTitle.slice(0, 500) : "Untitled Video",
      channelName: typeof channelName === "string" ? channelName.slice(0, 300) : "",
      ...noteLocation(videoId, seconds),
      text,
      rawText: text,
      annotation: "",
      topic: "",
      ...(!text && { topicSource: "unclassified" }),
      createdAt: Date.now(),
    };
    const stored = await saveNoteToStorage(note);
    if (context && stored === note) {
      // The raw note survives even if Chrome suspends this worker mid-request.
      polishStoredNote(note, context).catch((error) => debugLog("Note polishing failed", error));
    }
    if (needsModelTopic(stored)) startTopicClassification();
    return { success: true, note: stored };
  } catch (error) {
    console.error("[Video Digest] Save note error:", error);
    return { success: false, error: error.message, message: error.message };
  }
}

async function polishStoredNote(note, context) {
  const polished = await cleanupNoteText(
    note.rawText, context.before, context.after, context.full, note.videoTitle,
  );
  if (!polished || polished === note.rawText) return;
  await changeStoredNotes((notes) => {
    const saved = notes.find((item) => item.id === note.id);
    if (!saved || saved.text !== note.rawText) return;
    saved.text = polished;
    return notes;
  });
}

/**
 * Cleans up transcript lines using DeepSeek.
 * Takes the target line plus buffer sentences (1 before, 1 after).
 * Uses JSON output to prevent any preambles from appearing.
 */
async function cleanupNoteText(
  targetText,
  beforeText,
  afterText,
  fullContext,
  videoTitle,
) {
  const settings = await getSettings();
  if (!settings.aiApiKey) {
    return targetText;
  }

  try {
    debugLog("[Video Digest] Requesting note cleanup");
    const variables = {
      videoTitle: videoTitle || "Unknown",
      fullContext,
      beforeText: beforeText || "(none)",
      targetText,
      afterText: afterText || "(none)",
    };
    const systemPrompt = await loadPromptSection(
      "note-cleanup.md",
      "System prompt",
      variables,
    );
    const userPrompt = await loadPromptSection(
      "note-cleanup.md",
      "User prompt",
      variables,
    );
    const { text: resultText } = await requestAiCompletion({
      maxTokens: 512,
      responseFormat: { type: "json_object" },
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
    });

    let result = resultText.trim() || targetText;

    // Parse the JSON response (tolerating trailing commas / fences).
    try {
      const parsed = parseLooseJson(result);
      if (typeof parsed?.quote === "string" && parsed.quote.trim()) {
        return parsed.quote.trim().slice(0, 3000);
      }
      return targetText;
    } catch (parseError) {
      console.warn(
        "[Video Digest] JSON parse failed for note, stripping preambles:",
        parseError,
      );
      result = result.replace(
        /^(Here'?s?( the)?( cleaned)?( version)?:?\s*)/i,
        "",
      );
      result = result.replace(
        /^(The cleaned (quote|text|version)( is)?:?\s*)/i,
        "",
      );
      result = result.replace(/^(I will.*?:?\s*)/i, "");
      result = result.replace(/^(Cleaned:?\s*)/i, "");
      result = result.replace(/^["']|["']$/g, "");
    }

    return result.slice(0, 3000);
  } catch (e) {
    console.error("[Video Digest] Cleanup error:", e);
  }

  return targetText;
}

// Every panel and player writes the same array. Serialize its read/modify/write
// in the service worker so saving one video cannot erase edits from another.
let noteWrites = Promise.resolve();

function changeStoredNotes(change, attachments = {}) {
  const write = noteWrites.then(() => YTD_DIGEST_CACHE.exclusive(async () => {
    const { ytd_notes: notes = [] } = await chrome.storage.local.get("ytd_notes");
    const changed = change(notes);
    if (changed) {
      const values = { ...attachments, ytd_notes: changed };
      const removedKeys = [];
      if (notes !== changed) {
        const kept = new Set(changed.map(note => note.id));
        for (const note of notes) {
          if (!note.hasScreenshot || kept.has(note.id)) continue;
          const key = "ytd_screenshot_" + note.id;
          // Clear pixels and their reference in the same write, even if the
          // worker stops before removing the empty key.
          values[key] = null;
          removedKeys.push(key);
        }
      }
      await chrome.storage.local.set(values);
      if (removedKeys.length) {
        await chrome.storage.local.remove(removedKeys).catch(error => debugLog("Could not remove empty screenshot keys", error));
      }
    }
    return { success: true };
  }));
  noteWrites = write.catch(() => {});
  return write;
}

function isCaptureId(id) {
  return typeof id === "string" &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(id);
}

async function saveNoteToStorage(note) {
  let existing;
  await changeStoredNotes((notes) => {
    existing = notes.find((item) => item.id === note.id);
    if (!existing) {
      const topic = YTD_NOTE_TOPICS.local(note, topicNames(notes));
      if (topic) Object.assign(note, { topic, topicSource: "auto" });
      return [note, ...notes].slice(0, 100);
    }
    if (existing.videoId !== note.videoId || existing.playerTabId !== note.playerTabId) {
      throw new Error("This capture belongs to another editor.");
    }
  });
  return existing || note;
}

async function handleUpdateNote({ noteId, annotation, topic, previous, topicEdited, screenshot, screenshotSeconds }, playerTabId) {
  let updated;
  const attachments = {};
  if (screenshot !== undefined) {
    if (typeof screenshot !== "string" || screenshot.length > 3 * 1024 * 1024 ||
        !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(screenshot) ||
        !Number.isSafeInteger(screenshotSeconds) || screenshotSeconds < 0) {
      throw new Error("The captured frame could not be saved. Uncheck Attach screenshot to save your text.");
    }
    attachments["ytd_screenshot_" + noteId] = screenshot;
  }
  await changeStoredNotes((notes) => {
    const note = notes.find((item) => item.id === noteId);
    if (!note || (playerTabId !== undefined && note.playerTabId !== playerTabId)) {
      throw new Error("This note is no longer available.");
    }
    const label = topic.trim().replace(/\s+/g, " ").normalize("NFC");
    const thoughts = annotation.trim();
    const editTopic = topicEdited ?? (label !== previous.topic);
    const editThoughts = thoughts !== previous.annotation;
    const manual = note.topicSource === "manual" || (note.topic && !note.topicSource);
    if ((editTopic && manual && (note.topic || "") !== previous.topic && note.topic !== label) ||
        (editThoughts && (note.annotation || "") !== previous.annotation && note.annotation !== thoughts)) {
      throw new Error("This note was edited in another panel. Copy your draft and reopen the note to see the latest changes.");
    }
    if (editThoughts) note.annotation = thoughts;
    if (editTopic) {
      note.topic = label;
      note.topicSource = "manual";
      delete note.topicRetryAt;
    }
    if (screenshot !== undefined) {
      Object.assign(note, { hasScreenshot: true }, noteLocation(note.videoId, screenshotSeconds));
    }
    updated = note;
    return notes;
  }, attachments);
  return { success: true, note: updated };
}

// Previous versions stored unfiled notes without a topic source. Assign local
// matches when the notebook is opened, leaving user-assigned labels untouched.
async function handleGetNotes(videoId) {
  try {
    let all;
    await changeStoredNotes((notes) => {
      all = notes;
      if (assignLocalTopics(notes)) return notes;
    });
    if (all.some(needsModelTopic)) startTopicClassification();
    return { success: true, notes: videoId ? all.filter((note) => note.videoId === videoId) : all };
  } catch (error) {
    return { success: false, error: error.message };
  }
}

/**
 * Deletes a note by ID
 */
function handleDeleteNote(noteId) {
  return changeStoredNotes((notes) => notes.filter((note) => note.id !== noteId));
}

async function handleExplainSelection(
  selectedText,
  transcriptContext,
  videoTitle,
) {
  try {
    const settings = await getSettings();
    if (!settings.aiApiKey) {
      return {
        success: false,
        error: "NO_AI_KEY",
        message: "DeepSeek API key not configured.",
      };
    }

    const variables = {
      videoTitle: videoTitle || "Unknown",
      selectedText,
      transcriptContext: transcriptContext || "None",
    };
    const systemPrompt = await loadPromptSection(
      "explain.md",
      "System prompt",
      variables,
    );
    const userPrompt = await loadPromptSection(
      "explain.md",
      "User prompt",
      variables,
    );

    debugLog("[Video Digest] Requesting selection explanation");
    const { text: explanation } = await requestAiCompletion({
      maxTokens: 1024,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
    });

    return {
      success: true,
      explanation: explanation.trim(),
    };
  } catch (error) {
    console.error("Explain selection error:", error);
    return {
      success: false,
      error: error.message || "Failed to explain selection",
    };
  }
}

// ============================================================
// TRANSLATION — Translate transcript batches into Simplified Chinese
// ============================================================
// Uses a low temperature for consistent, natural translations.

/**
 * Shared base rules that every translation prompt includes.
 * These ensure translations sound natural rather than machine-translated.
 *
 * @param {string} targetLanguage - Must be 'zh'
 * @returns {Promise<string>} - The base translation rules
 */
async function getTranslationBaseRules(targetLanguage) {
  if (targetLanguage !== "zh") {
    throw new Error(`Unsupported translation target: ${targetLanguage}`);
  }
  const langName = "Simplified Chinese";
  const langSpecific = await loadPromptSection(
    "translation.md",
    "Chinese rules",
  );
  return loadPromptSection("translation.md", "Shared base rules", {
    langName,
    langSpecific,
  });
}

function validateTranscriptBatchRequest(content) {
  const segments = content?.segments;
  if (!Array.isArray(segments) || segments.length < 1 || segments.length > 4) {
    throw new Error("Transcript translation requires 1 to 4 segments");
  }

  const seenIds = new Set();
  let totalCharacters = 0;
  const normalized = segments.map((segment) => {
    const id = typeof segment?.id === "string" ? segment.id.trim() : "";
    const text = typeof segment?.text === "string" ? segment.text.trim() : "";
    if (!/^[A-Za-z0-9:_-]{1,128}$/.test(id) || seenIds.has(id)) {
      throw new Error("Transcript translation segment IDs must be unique and stable");
    }
    if (!text || text.length > 4000) {
      throw new Error("Transcript translation segment text is invalid or too long");
    }
    seenIds.add(id);
    totalCharacters += text.length;
    return { id, text };
  });
  if (totalCharacters > 12000) {
    throw new Error("Transcript translation batch is too large");
  }
  return normalized;
}

function looksLikeChineseTranslation(text, sourceText) {
  const latinLetters = (sourceText.match(/[A-Za-z]/g) || []).length;
  if (latinLetters < 20) return true;
  return /[\u3400-\u9fff]/.test(text);
}

/**
 * Aligns untrusted model output by exact stable ID. Missing, duplicated,
 * unknown, empty, or clearly non-Chinese values become explicit row errors.
 */
function normalizeTranslatedSegmentBatch(parsed, sourceSegments) {
  const candidates = Array.isArray(parsed?.segments) ? parsed.segments : [];
  const sourceById = new Map(sourceSegments.map((segment) => [segment.id, segment]));
  const translatedById = new Map();

  candidates.forEach((candidate) => {
    if (
      typeof candidate?.id !== "string" ||
      typeof candidate?.text !== "string" ||
      !sourceById.has(candidate.id) ||
      translatedById.has(candidate.id)
    ) {
      return;
    }
    const text = candidate.text.trim();
    const source = sourceById.get(candidate.id);
    if (text && looksLikeChineseTranslation(text, source.text)) {
      translatedById.set(candidate.id, text);
    }
  });

  return {
    segments: sourceSegments.map((source) => ({
      id: source.id,
      text: translatedById.get(source.id) || "",
      error: translatedById.has(source.id)
        ? ""
        : "Missing or invalid Chinese translation",
    })),
  };
}

/**
 * Translates content using DeepSeek.
 * @param {Object} content - JSON object containing semantic transcript segments
 * @param {string} contentType - 'transcriptBatch' or 'interfaceBatch'
 * @param {string} targetLanguage - 'zh' for Simplified Chinese
 * @param {string} videoTitle - The video title (for context)
 * @returns {Object} - { success, translatedContent } or { success: false, error }
 */
async function handleTranslateContent(
  content,
  contentType,
  targetLanguage,
  videoTitle,
) {
  try {
    if (targetLanguage !== "zh") {
      return {
        success: false,
        error: `Unsupported translation target: ${String(targetLanguage)}`,
      };
    }
    if (!["transcriptBatch", "interfaceBatch"].includes(contentType)) {
      return {
        success: false,
        error: `Unsupported translation content type: ${String(contentType)}`,
      };
    }

    const settings = await getSettings();
    if (!settings.aiApiKey) {
      return { success: false, error: "DeepSeek API key not configured" };
    }

    const sourceSegments = validateTranscriptBatchRequest(content);
    const langName = "Simplified Chinese";
    const baseRules = await getTranslationBaseRules(targetLanguage);
    const promptSection =
      contentType === "transcriptBatch"
        ? "Transcript batch translation"
        : "Interface content translation";
    const systemPrompt = await loadPromptSection(
      "translation.md",
      promptSection,
      {
        langName,
        videoTitle: videoTitle || "Unknown",
        baseRules,
      },
    );
    const userContent = JSON.stringify({ segments: sourceSegments });
    const translationOptions = {
      temperature: 0.2,
      maxTokens: 1536,
      responseFormat: { type: "json_object" },
    };
    let result = await callAiTranslation(
      systemPrompt,
      userContent,
      translationOptions,
    );

    // DeepSeek JSON mode can rarely return an empty content string. The prompt
    // already requires JSON, so retry once without response_format.
    if (!result.success && result.code === "EMPTY_AI_RESPONSE") {
      result = await callAiTranslation(systemPrompt, userContent, {
        temperature: translationOptions.temperature,
        maxTokens: translationOptions.maxTokens,
      });
    }
    if (!result.success) return result;

    const parsed = parseLooseJson(result.text);
    const aligned = normalizeTranslatedSegmentBatch(parsed, sourceSegments);
    if (!aligned.segments.some((segment) => segment.text)) {
      return {
        success: false,
        error: "Translation returned no valid Chinese segments",
      };
    }
    return { success: true, translatedContent: aligned };
  } catch (error) {
    console.error("[Video Digest] Translation error:", error);
    return { success: false, error: error.message || "Translation failed" };
  }
}

/**
 * Makes a single DeepSeek call for translation.
 * Uses temperature 0.3 for consistent, predictable translations.
 *
 * @param {string} systemPrompt - The system-level instructions
 * @param {string} userContent - The user message (content to translate)
 * @returns {Object} - { success, text } or { success: false, error }
 */
async function callAiTranslation(
  systemPrompt,
  userContent,
  { temperature = 0.3, maxTokens = 8192, responseFormat } = {},
) {
  try {
    const { text } = await requestAiCompletion({
      temperature,
      maxTokens,
      responseFormat,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userContent },
      ],
    });

    return { success: true, text };
  } catch (error) {
    if (error.status === 429) {
      return {
        success: false,
        error: "Rate limited — try again in a moment",
        code: "RATE_LIMITED",
      };
    }
    return { success: false, error: error.message, code: error.code };
  }
}

// Pure validators are exposed for the repository's Node tests only.
globalThis.__YTD_TRANSLATION_TESTING__ = {
  requestAiCompletion,
  callAiTranslation,
  validateTranscriptBatchRequest,
  normalizeTranslatedSegmentBatch,
  handleSaveNote,
  handleTranslateContent,
};
