/**
 * SIDE PANEL LOGIC
 *
 * Handles the UI for Video Digest: video detection, transcript analysis,
 * rendering results, and export features.
 */

const DEBUG = false;
const debugLog = (...args) => {
  if (DEBUG) console.log(...args);
};

// ============================================================
// STATE
// ============================================================

let currentVideoId = null;
let currentVideoUrl = null;
let currentAnalysis = null;
let currentTranscript = null;
let currentTranscriptText = null; // Plain text (for display/export)
let currentTranscriptTimestamped = null; // With timestamps for AI analysis
let currentTranscriptLanguage = null;
let currentVideoTitle = "";
let currentChannelName = "";
let currentVideoDescription = "";
let currentVideoDuration = 0;
let pendingOverview = null;
let youtubeTabId = null;
let digestGeneration = 0;
let panelConfig = null;
let errorAction = null;
let digestState = "welcome";
let activePanelTab = "transcript";

// --- Translation state ---
// The public transcript control intentionally supports only the original
// subtitles, Chinese, and an aligned source + Chinese view.
let currentTranscriptMode = "original";
let translationGeneration = 0; // Invalidates responses from older UI modes/videos.
let translationWorkCount = 0;
let transcriptScrollObserver = null;
// Stable keys include the video, source mode, language, and semantic segment ID.
let transcriptParagraphCache = new Map();
const TRANSLATION_MESSAGE_TIMEOUT_MS = 130_000;

/**
 * Prevent a stopped service worker or dead message channel from leaving the
 * transcript queue stuck forever. The underlying Chrome message cannot be
 * cancelled, so settled guards deliberately ignore any late response.
 */
function sendTranslationMessage(message) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let timeoutId;
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      callback(value);
    };

    timeoutId = setTimeout(() => {
      finish(
        reject,
        new Error(
          "Translation request timed out after 130 seconds. Please Retry.",
        ),
      );
    }, TRANSLATION_MESSAGE_TIMEOUT_MS);

    let messagePromise;
    try {
      messagePromise = chrome.runtime.sendMessage(message);
    } catch (error) {
      finish(reject, error);
      return;
    }

    Promise.resolve(messagePromise).then(
      (result) => finish(resolve, result),
      (error) => finish(reject, error),
    );
  });
}

// --- Auto-scroll state (follow video playback in transcript) ---
let autoScrollEnabled = true; // True = scroll transcript to follow video playback
let autoScrollInterval = null; // setInterval ID for polling video time
let lastAutoScrollTime = 0; // Timestamp of last programmatic scroll (ignores scroll events within 1s)

// ============================================================
// TRANSCRIPT GROUPING
// ============================================================

const TRANSCRIPT_SEGMENT_LIMITS = Object.freeze({
  minChars: 60,
  idealChars: 180,
  maxChars: 320,
  maxSeconds: 20,
});

function normalizeCaptionText(text) {
  return String(text || "")
    .replace(/\s+/g, " ")
    .replace(/([\u3400-\u9fff])\s+([\u3400-\u9fff])/g, "$1$2")
    .replace(/([，。；：！？])\s+(?=[\u3400-\u9fff])/g, "$1")
    .replace(/\s+([,.;:!?，。；：！？])/g, "$1")
    .trim();
}

/**
 * Splits a single oversized thought at the strongest nearby punctuation.
 * Word boundaries are the final safety valve for captions with no punctuation.
 */
function splitOversizedThought(text, maxChars) {
  const parts = [];
  let rest = normalizeCaptionText(text);

  while (rest.length > maxChars) {
    const windowText = rest.slice(0, maxChars + 1);
    const lowerBound = Math.floor(maxChars * 0.55);
    let cut = -1;

    for (const pattern of [/[;:；：]\s*/g, /[,，]\s*/g, /\s/g]) {
      pattern.lastIndex = 0;
      let match;
      while ((match = pattern.exec(windowText))) {
        if (match.index >= lowerBound) cut = match.index + match[0].length;
      }
      if (cut > 0) break;
    }

    if (cut <= 0) cut = maxChars;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }

  if (rest) parts.push(rest);
  return parts;
}

/**
 * Reconstructs complete sentences across raw caption boundaries. Each segment
 * keeps the timestamp of the first caption that contributed text. Character
 * and time limits prevent a malformed Supadata entry from becoming one giant
 * row while punctuation remains the preferred boundary.
 */
function groupTranscriptEntries(entries, limits = TRANSCRIPT_SEGMENT_LIMITS) {
  if (!Array.isArray(entries) || entries.length === 0) return [];

  const pieces = [];
  entries.forEach((entry, entryIndex) => {
    const text = normalizeCaptionText(entry?.text);
    if (!text) return;
    const start = Number.isFinite(Number(entry.start)) ? Number(entry.start) : 0;
    const duration = Math.max(0, Number(entry.duration) || 0);
    const sentenceParts =
      text.match(/[^.!?;:,。！？；：，]+(?:[.!?;:,。！？；：，]+["')\]”’）】」』]*|$)/g) ||
      [text];
    let consumedChars = 0;

    sentenceParts.forEach((sentencePart) => {
      const cleanPart = normalizeCaptionText(sentencePart);
      if (!cleanPart) return;
      const oversizedParts = splitOversizedThought(cleanPart, limits.maxChars);
      oversizedParts.forEach((part, partIndex) => {
        const ratio = text.length ? Math.min(1, consumedChars / text.length) : 0;
        pieces.push({
          text: part,
          start: start + duration * ratio,
          semanticEnd:
            /[.!?。！？]["')\]”’）】」』]*$/.test(part) ||
            oversizedParts.length > 1,
          clauseEnd: /[;:,；：，]["')\]”’）】」』]*$/.test(part),
          sourceOrder: `${entryIndex}:${partIndex}`,
        });
        consumedChars += part.length + 1;
      });
    });
  });

  const grouped = [];
  let current = null;

  const flush = () => {
    if (!current || !current.text.trim()) return;
    const index = grouped.length;
    const text = normalizeCaptionText(current.text);
    grouped.push({
      id: `segment-${index}-${Math.round(current.start * 1000)}`,
      start: current.start,
      text,
      texts: [text],
    });
    current = null;
  };

  pieces.forEach((piece) => {
    if (!current) current = { start: piece.start, text: "" };
    current.text = normalizeCaptionText(`${current.text} ${piece.text}`);
    const elapsed = Math.max(0, piece.start - current.start);
    const comfortablySized = current.text.length >= limits.minChars;
    const reachedIdeal = current.text.length >= limits.idealChars;
    const atNaturalBoundary =
      piece.semanticEnd ||
      (piece.clauseEnd &&
        (reachedIdeal ||
          current.text.length >= limits.maxChars ||
          elapsed >= limits.maxSeconds));
    const reachedGuardrail =
      atNaturalBoundary &&
      (current.text.length >= limits.maxChars || elapsed >= limits.maxSeconds);
    const reachedHardGuardrail =
      current.text.length >= Math.round(limits.maxChars * 1.2) ||
      elapsed >= limits.maxSeconds + 5;

    if (
      (atNaturalBoundary && (comfortablySized || elapsed >= 8)) ||
      (atNaturalBoundary && reachedIdeal) ||
      reachedGuardrail ||
      reachedHardGuardrail
    ) {
      flush();
    }
  });
  flush();

  return grouped;
}

// ============================================================
// INITIALIZATION
// ============================================================

document.addEventListener("DOMContentLoaded", async () => {
  const tabParam = new URL(window.location.href).searchParams.get("tabId");
  if (!tabParam || !/^\d+$/.test(tabParam)) return;
  youtubeTabId = Number(tabParam);
  setupEventListeners();
  await YTD_DIGEST_CACHE.prune().catch((error) => debugLog("Cache cleanup failed:", error));

  const configStatus = await chrome.runtime.sendMessage({
    action: "checkConfig",
  });

  // A settings save received during startup is newer than this initial read.
  if (panelConfig === null) await applyPanelConfig(configStatus);
});

async function applyPanelConfig(configStatus) {
  const previous = panelConfig;
  if (previous && previous.hasAiKey === configStatus.hasAiKey &&
      previous.hasSupadataKey === configStatus.hasSupadataKey) return;
  panelConfig = configStatus;
  if (currentVideoId) {
    if (previous?.hasAiKey === configStatus.hasAiKey && YTD_SETTINGS.isBilibiliVideoId(currentVideoId)) return;
    return startDigest(currentVideoId, currentVideoUrl);
  }
  const generation = digestGeneration;
  try {
    const tab = await chrome.tabs.get(youtubeTabId);
    if (generation === digestGeneration && configStatus === panelConfig) {
      await handleVideoUrl(tab.url);
    }
  } catch (error) {
    if (generation === digestGeneration) showState("welcome");
  }
}

// A panel belongs to the tab encoded in its path. Chrome hides or restores
// the panel when the active tab changes. Only navigation inside its own tab
// changes what this document should display, including YouTube SPA navigation.
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (panelConfig !== null && tabId === youtubeTabId && changeInfo.url) handleVideoUrl(changeInfo.url);
});

function handleVideoUrl(url) {
  const videoId = YTD_SETTINGS.getWatchVideoId(url);
  if (videoId !== currentVideoId) return startDigest(videoId, url);
}

function setupEventListeners() {
  // Tab switching
  document.querySelectorAll(".tab").forEach((tab) => {
    tab.addEventListener("click", () => switchTab(tab.dataset.tab));
  });

  // Error retry
  document.getElementById("errorBtn").addEventListener("click", () => {
    if (errorAction) {
      errorAction();
      return;
    }
    if (currentVideoId) {
      startDigest(currentVideoId, currentVideoUrl);
    }
  });

  document.getElementById("settingsBtn")?.addEventListener("click", () => {
    chrome.runtime.sendMessage({ action: "openOptions" });
  });

  // Transcript actions
  document
    .getElementById("copyTranscriptBtn")
    ?.addEventListener("click", copyTranscript);
  document
    .getElementById("exportTranscriptBtn")
    ?.addEventListener("click", exportTranscript);
  document.querySelectorAll(".transcript-mode-btn").forEach((button) => {
    button.addEventListener("click", () => {
      handleTranscriptModeChange(button.dataset.transcriptMode);
    });
  });

  // Follow playback button — re-enables auto-scroll after user scrolled away
  document
    .getElementById("followPlaybackBtn")
    ?.addEventListener("click", () => {
      autoScrollEnabled = true;
      document.getElementById("followPlaybackBtn").style.display = "none";
      // Jump straight back to the line currently being spoken. We scroll
      // directly (not via playbackTrackingTick) because the tick skips
      // entries that are already highlighted — and the current line almost
      // always IS highlighted, which made this button appear to do nothing.
      if (!scrollToActiveEntry()) {
        playbackTrackingTick(); // No highlight yet — let a tick establish one
      }
    });

  // Notes filter buttons
  document.getElementById("notesFilterThis")?.addEventListener("click", () => {
    setNotesFilter(false);
  });
  document.getElementById("notesFilterAll")?.addEventListener("click", () => {
    setNotesFilter(true);
  });
  document.getElementById("notesTopicFilter").addEventListener("change", (event) => {
    selectedNoteTopic = JSON.parse(event.target.value);
    renderNotes();
  });
  document.getElementById("exportNotesBtn").addEventListener("click", exportNotes);
  document.getElementById("noteEditForm").addEventListener("submit", submitNoteEdit);
  const noteEditor = document.getElementById("noteEditor");
  noteEditor.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && !event.isComposing) {
      event.preventDefault();
      if (!document.getElementById("saveNoteEdit").disabled) {
        document.getElementById("noteEditForm").requestSubmit();
      }
    }
  });
  noteEditor.addEventListener("close", () => {
    if (noteEditor.open) return;
    const trigger = noteEditorSession?.trigger;
    noteEditorSession = null;
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
  });
  document.getElementById("cancelNoteEdit").addEventListener("click", () => {
    noteEditor.close();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    const settingsChange = changes[YTD_SETTINGS.STORAGE_KEY];
    if (settingsChange) {
      const settings = YTD_SETTINGS.normalize(settingsChange.newValue);
      void applyPanelConfig({
        hasSupadataKey: Boolean(settings.supadataApiKey),
        hasAiKey: Boolean(settings.aiApiKey),
      });
    }
    if (changes.ytd_notes) {
      notesReadGeneration++;
      savedNotes = changes.ytd_notes.newValue || [];
      const session = noteEditorSession;
      if (session?.note.id) {
        const updated = savedNotes.find(item => item.id === session.note.id);
        if (updated?.topicSource === "auto" || updated?.topicSource === "unclassified") {
          session.note = { ...session.note, topic: updated.topic, topicSource: updated.topicSource };
          noteTopicInput.apply(session.note);
        }
      }
      renderNotes();
    }
  });
}

function setNotesFilter(showAll) {
  allNotesScope = showAll;
  const thisVideoButton = document.getElementById("notesFilterThis");
  const allNotesButton = document.getElementById("notesFilterAll");
  thisVideoButton?.classList.toggle("active", !showAll);
  thisVideoButton?.setAttribute("aria-pressed", String(!showAll));
  allNotesButton?.classList.toggle("active", showAll);
  allNotesButton?.setAttribute("aria-pressed", String(showAll));
  renderNotes();
}

// ============================================================
// DIGEST PIPELINE
// ============================================================

async function startDigest(videoId, videoUrl) {
  hideTranscriptActions();
  closeExplanation();
  // Invalidate old results before looking up metadata or the saved digest.
  const generation = ++digestGeneration;
  const isCurrent = () => generation === digestGeneration;
  translationGeneration += 1;
  transcriptScrollObserver?.disconnect();
  transcriptScrollObserver = null;
  pendingOverview = null;
  errorAction = null;
  currentVideoId = videoId;
  currentVideoUrl = videoUrl;
  currentTranscript = null;
  currentTranscriptText = null;
  currentTranscriptTimestamped = null;
  currentTranscriptLanguage = null;
  currentAnalysis = null;
  currentVideoTitle = "";
  currentChannelName = "";
  currentVideoDescription = "";
  currentVideoDuration = 0;
  document.getElementById("videoInfo").style.display = "none";

  if (!videoId) {
    showState("welcome");
    return;
  }

  const isBilibili = YTD_SETTINGS.isBilibiliVideoId(videoId);
  void loadNotes();
  if (!isBilibili && panelConfig && (!panelConfig.hasSupadataKey || !panelConfig.hasAiKey)) {
    showConfigError(panelConfig);
    return;
  }
  showState("loading");
  updateLoading("Fetching transcript", "");
  document.getElementById("transcriptModeNotice").textContent = "";

  try {
    const [cached, info] = await Promise.all([
      YTD_DIGEST_CACHE.read(videoId).catch(() => null),
      chrome.runtime.sendMessage({
        action: "getVideoInfo",
        tabId: youtubeTabId,
        videoId,
      }).catch(() => null),
    ]);
    if (!isCurrent()) return;

    currentVideoTitle = info?.title || cached?.videoTitle || "";
    currentChannelName = info?.channelName || cached?.channelName || "";
    currentVideoDescription = info?.description || "";
    currentVideoDuration = info?.duration || 0;
    if (currentVideoTitle || currentChannelName) {
      document.getElementById("videoTitle").textContent = currentVideoTitle;
      document.getElementById("videoChannel").textContent = currentChannelName;
      document.getElementById("videoInfo").style.display = "block";
    }

    if (cached?.transcript) {
      currentAnalysis = cached.analysis || null;
      currentTranscript = cached.transcript;
      currentTranscriptText = cached.transcriptText;
      currentTranscriptTimestamped = cached.transcriptTimestamped || cached.transcriptText;
      currentTranscriptLanguage = cached.transcriptLanguage || null;
      for (const [key, value] of Object.entries(cached.paragraphCache || {})) {
        transcriptParagraphCache.set(key, value);
      }
    } else {
      const result = await chrome.runtime.sendMessage({
        action: "fetchTranscript", videoId, tabId: youtubeTabId,
        videoTitle: currentVideoTitle, channelName: currentChannelName,
      });
      if (!isCurrent()) return;
      if (!result.success) {
        if (result.error === "NO_SUPADATA_KEY") {
          showError("API key missing", "Add your Supadata API key in Video Digest Settings.");
        } else if (isBilibili) {
          const titles = {
            BILIBILI_NO_SUBTITLES: "No subtitles for this part",
            BILIBILI_LOGIN_REQUIRED: "Bilibili sign-in required",
            BILIBILI_NETWORK: "Could not reach Bilibili",
          };
          showError(titles[result.error] || "Could not load Bilibili subtitles",
            [result.message, "You can still use Notes to save a frame or your thoughts."].filter(Boolean).join(" "));
        } else {
          showError("No transcript found", result.message || result.error);
        }
        return;
      }
      currentTranscript = result.transcript;
      currentTranscriptText = result.transcriptText;
      currentTranscriptTimestamped = result.transcriptTextTimestamped;
      currentTranscriptLanguage = result.language || null;
    }

    renderTranscript();
    showState("results");
    setupExplainFeature();
    if (currentTranscriptMode !== "original") translateTranscript();

    if (currentAnalysis) {
      renderAnalysisResults(currentAnalysis);
      highlightMomentsOnPage(currentAnalysis.keyMoments);
    } else {
      void triggerAnalysis();
    }
  } catch (error) {
    if (isCurrent()) showError("Could not load this video", error.message);
  }
}

// ============================================================
// RENDERING
// ============================================================

/**
 * Renders the analysis results into the Overview tab.
 * Shows chapters and key quotes only.
 */
function renderAnalysisResults(analysis) {
  // Chapters
  const chapterList = document.getElementById("chapterList");
  chapterList.innerHTML = "";
  (analysis.chapters || []).forEach((chapter) => {
    const li = document.createElement("li");
    li.className = "chapter-item";
    li.dataset.seconds = chapter.timestampSeconds;
    li.innerHTML = `
      <span class="chapter-timestamp">${escapeHtml(chapter.timestamp)}</span>
      <div class="chapter-content">
        <span class="chapter-title">${escapeHtml(chapter.title)}</span>
        <span class="chapter-summary">${escapeHtml(chapter.summary || "")}</span>
      </div>
    `;
    li.addEventListener("click", () => {
      debugLog(
        "[Video Digest Panel] Chapter clicked:",
        chapter.timestamp,
        chapter.timestampSeconds,
      );
      seekTo(chapter.timestampSeconds);
    });
    chapterList.appendChild(li);
  });

  // Quotes - sort by timestamp (chronological order)
  const quotesList = document.getElementById("quotesList");
  quotesList.innerHTML = "";
  const sortedQuotes = [...(analysis.keyQuotes || [])].sort(
    (a, b) => (a.timestampSeconds || 0) - (b.timestampSeconds || 0),
  );
  sortedQuotes.forEach((quote) => {
    const div = document.createElement("div");
    div.className = "quote-item";
    div.dataset.seconds = quote.timestampSeconds;
    div.innerHTML = `
      <div class="quote-text">${escapeHtml(quote.quote)}</div>
      <div class="quote-meta">
        <span class="quote-timestamp">${escapeHtml(quote.timestamp)}</span>
        <div class="quote-actions">
          <button class="quote-save-note-btn" title="Save this quote as a note">📝 Note</button>
          <button class="quote-copy-btn" title="Copy this quote">⧉ Copy</button>
        </div>
      </div>
    `;
    div.addEventListener("click", () => {
      debugLog(
        "[Video Digest Panel] Quote clicked:",
        quote.timestamp,
        quote.timestampSeconds,
      );
      seekTo(quote.timestampSeconds);
    });

    const quoteCopyBtn = div.querySelector(".quote-copy-btn");
    quoteCopyBtn.addEventListener("click", async (e) => {
      e.stopPropagation();
      try {
        await navigator.clipboard.writeText(quote.quote);
        quoteCopyBtn.textContent = "✓ Copied";
        setTimeout(() => {
          quoteCopyBtn.textContent = "⧉ Copy";
        }, 1500);
      } catch (err) {
        console.error("Copy failed:", err);
      }
    });

    const quoteSaveNoteBtn = div.querySelector(".quote-save-note-btn");
    quoteSaveNoteBtn.addEventListener("click", async (e) => {
      e.stopPropagation();
      await openExcerptNote({ text: quote.quote, seconds: quote.timestampSeconds, trigger: quoteSaveNoteBtn });
    });

    quotesList.appendChild(div);
  });
}

/**
 * Legacy function for backwards compatibility with cached data.
 * Renders both transcript and analysis.
 */
function renderResults(analysis) {
  renderAnalysisResults(analysis);

  renderTranscript();

  document.getElementById("tabsNav").style.display = "flex";

  // Setup explain feature for text selection
  setupExplainFeature();
}

/**
 * Returns true while the user has a range of text selected.
 * Transcript row clicks must not seek in that state: the click emitted after
 * selection mouseup belongs to the selection/explain interaction, not playback.
 */
function hasNonCollapsedTextSelection() {
  const selection = window.getSelection();
  return Boolean(
    selection && selection.rangeCount > 0 && !selection.isCollapsed,
  );
}

/**
 * Preserves normal row-click seeking while keeping text selection inert.
 */
function seekFromTranscriptEntryClick(event, seconds) {
  if (hasNonCollapsedTextSelection()) {
    event.preventDefault();
    event.stopPropagation();
    return;
  }

  if (event.pointerType === "touch" && !event.target.closest(".transcript-time")) {
    transcriptActions?.showPassage(event.currentTarget);
    return;
  }
  seekTo(seconds);
}

const captionSelector =
  ".transcript-text, .transcript-original, .transcript-translation:not(.translation-pending):not(.translation-error)";

// Clip the selection against caption elements. Row controls, timestamps and
// translation errors can lie between the endpoints of a multi-row selection.
function transcriptRowText(row, selectionRange) {
  const lines = [];
  for (const caption of row.querySelectorAll(captionSelector)) {
    if (selectionRange && !selectionRange.intersectsNode(caption)) continue;
    const part = document.createRange();
    part.selectNodeContents(caption);
    if (selectionRange) {
      if (part.compareBoundaryPoints(Range.START_TO_START, selectionRange) < 0)
        part.setStart(selectionRange.startContainer, selectionRange.startOffset);
      if (part.compareBoundaryPoints(Range.END_TO_END, selectionRange) > 0)
        part.setEnd(selectionRange.endContainer, selectionRange.endOffset);
    }
    const content = part.cloneContents();
    for (const br of content.querySelectorAll("br")) br.replaceWith("\n");
    const text = content.textContent.trim();
    if (text) lines.push(text);
  }
  return lines.join("\n");
}

function transcriptTimeButton(timestamp) {
  return `<button class="transcript-time" type="button" aria-label="Play from ${timestamp}" title="Play from ${timestamp}">${timestamp}</button>`;
}

function passageExcerpt(row) {
  const text = transcriptRowText(row);
  if (!text) return null;
  return { text, seconds: Number(row.dataset.seconds), trigger: row.querySelector(".transcript-time") };
}

function renderTranscript() {
  if (!currentTranscript) return;

  const transcriptList = document.getElementById("transcriptList");
  hideTranscriptActions();
  transcriptList.innerHTML = "";

  // Show a small badge indicating the transcript came from the video's
  // existing subtitles. (We no longer AI-transcribe audio, so subtitles
  // are the only source.)
  const existingBadge = document.getElementById("transcriptSourceBadge");
  if (existingBadge) existingBadge.remove();

  const badge = document.createElement("div");
  badge.id = "transcriptSourceBadge";
  badge.className = "transcript-source-badge";
  badge.innerHTML = `<span class="source-dot source-dot--subs"></span> From video subtitles · ${escapeHtml(getOriginalTranscriptLabel())}`;
  transcriptList.parentElement.insertBefore(badge, transcriptList);

  // Group entries using smart sentence-boundary + time-guardrail logic
  const grouped = groupTranscriptEntries(currentTranscript);

  grouped.forEach((group) => {
    const div = document.createElement("div");
    div.className = "transcript-entry";
    div.dataset.seconds = group.start;

    const minutes = Math.floor(group.start / 60);
    const seconds = Math.floor(group.start % 60);
    const timestamp = `${minutes}:${String(seconds).padStart(2, "0")}`;

    div.innerHTML = `
      ${transcriptTimeButton(timestamp)}
      <span class="transcript-text">${renderSubtitleInlineMarkup(group.text)}</span>
    `;
    div.addEventListener("click", (event) =>
      seekFromTranscriptEntryClick(event, group.start),
    );
    transcriptList.appendChild(div);
  });

  // Start tracking video playback for auto-scroll
  startPlaybackTracking();
}

function copyTranscript() {
  copyToClipboardWithFeedback(currentTranscriptText || "", "copyTranscriptBtn");
}

function exportTranscript() {
  const transcriptContent = currentTranscriptText || "";
  const videoUrl = YTD_SETTINGS.canonicalVideoUrl(currentVideoId);

  let exportText = "";
  exportText += `TRANSCRIPT\n`;
  exportText += `${"=".repeat(60)}\n\n`;
  exportText += `Title: ${currentVideoTitle || "Unknown"}\n`;
  exportText += `Channel: ${currentChannelName || "Unknown"}\n`;
  exportText += `URL: ${videoUrl}\n`;
  exportText += `\n${"—".repeat(60)}\n\n`;

  if (currentVideoDescription) {
    exportText += `DESCRIPTION:\n${currentVideoDescription}\n`;
    exportText += `\n${"—".repeat(60)}\n\n`;
  }

  exportText += `TRANSCRIPT:\n\n${transcriptContent}\n`;
  exportText += `\n${"—".repeat(60)}\n`;
  exportText += `Exported by Video Digest\n`;

  const filename = `${sanitizeFilename(currentVideoTitle)}-transcript.txt`;
  downloadTextFile(exportText, filename);
}

// ============================================================
// UI STATE MANAGEMENT
// ============================================================

function showState(state) {
  digestState = state;
  // Saved notes remain available while this video's captions load or fail.
  const visibleState = activePanelTab === "notes" && currentVideoId ? "results" : state;
  document.getElementById("welcomeState").style.display =
    visibleState === "welcome" ? "flex" : "none";
  document.getElementById("loadingState").style.display =
    visibleState === "loading" ? "block" : "none";
  document.getElementById("errorState").style.display =
    visibleState === "error" ? "block" : "none";
  document.getElementById("resultsState").style.display =
    visibleState === "results" ? "block" : "none";
  document.getElementById("tabsNav").style.display = currentVideoId ? "flex" : "none";

  if (state !== "results" || activePanelTab !== "transcript") {
    stopPlaybackTracking();
  }
}

function updateLoading(title, subtitle) {
  document.getElementById("loadingText").textContent = title;
  document.getElementById("loadingSubtext").textContent = subtitle;
}

function showError(title, message) {
  errorAction = null;
  showState("error");
  document.getElementById("errorTitle").textContent = title;
  document.getElementById("errorMessage").textContent = message;
  document.getElementById("errorBtn").textContent = "Try Again";
}

function showConfigError(configStatus) {
  const missingKeys = [];
  if (!configStatus.hasSupadataKey) missingKeys.push("Supadata");
  if (!configStatus.hasAiKey) missingKeys.push("AI provider");

  showState("error");
  document.getElementById("errorTitle").textContent = "API Keys Missing";
  document.getElementById("errorMessage").textContent =
    `Add your ${missingKeys.join(" and ")} API key${missingKeys.length === 1 ? "" : "s"} in Video Digest Settings.`;
  document.getElementById("errorBtn").textContent = "Open Settings";
  errorAction = () => chrome.runtime.sendMessage({ action: "openOptions" });
}

// ============================================================
// TAB SWITCHING
// ============================================================

function switchTab(tabName) {
  hideTranscriptActions();
  if (tabName !== "transcript") closeExplanation();
  activePanelTab = tabName;
  document.querySelectorAll(".tab").forEach((tab) => {
    tab.classList.toggle("active", tab.dataset.tab === tabName);
  });

  document.querySelectorAll(".tab-panel").forEach((panel) => {
    panel.classList.toggle("active", panel.dataset.panel === tabName);
  });

  showState(digestState);
  if (tabName === "transcript" && digestState === "results") {
    startPlaybackTracking();
  }
}

async function triggerAnalysis() {
  const videoId = currentVideoId;
  const generation = digestGeneration;
  if (!currentTranscriptTimestamped || pendingOverview === generation || currentAnalysis) return;
  const chapterList = document.getElementById("chapterList");
  const quotesList = document.getElementById("quotesList");
  if (panelConfig && !panelConfig.hasAiKey) {
    const item = document.createElement("li");
    item.className = "chapter-item";
    item.textContent = "Add your DeepSeek API key in Settings to generate chapters and key quotes.";
    chapterList.replaceChildren(item);
    quotesList.replaceChildren();
    return;
  }
  pendingOverview = generation;

  if (chapterList)
    chapterList.innerHTML =
      '<li class="chapter-item" style="color: var(--text-muted); border: none;">Loading chapters...</li>';
  if (quotesList)
    quotesList.innerHTML =
      '<div class="quote-item" style="color: var(--text-muted); border-left-color: var(--border);">Loading quotes...</div>';

  try {
    const analysisResult = await chrome.runtime.sendMessage({
      action: "analyzeTranscript",
      videoId,
      transcriptText: currentTranscriptTimestamped,
      videoTitle: currentVideoTitle,
      channelName: currentChannelName,
      videoDescription: currentVideoDescription,
      videoDuration: currentVideoDuration,
    });

    if (generation !== digestGeneration) return;
    if (!analysisResult?.success) {
      throw new Error(
        analysisResult?.message || analysisResult?.error || "Analysis failed.",
      );
    }

    currentAnalysis = analysisResult.analysis;
    renderAnalysisResults(currentAnalysis);
    highlightMomentsOnPage(currentAnalysis.keyMoments);
  } catch (error) {
    if (generation !== digestGeneration) return;
    quotesList.replaceChildren();
    const item = document.createElement("li");
    item.className = "chapter-item";
    item.textContent = error.message;
    const retry = document.createElement("button");
    retry.className = "enhance-btn";
    retry.textContent = "Retry overview";
    retry.addEventListener("click", () => void triggerAnalysis());
    item.appendChild(retry);
    chapterList.replaceChildren(item);
  } finally {
    if (pendingOverview === generation) pendingOverview = null;
  }
}

// ============================================================
// TIMESTAMP / SEEK
// ============================================================

async function seekTo(seconds) {
  if (seconds == null || youtubeTabId == null) return;
  try {
    await chrome.tabs.sendMessage(youtubeTabId, {
      action: "seekTo", seconds: Number(seconds), videoId: currentVideoId,
    });
  } catch (error) {
    debugLog("Cannot seek in this video tab:", error.message);
  }
}

/**
 * Plays a saved note at its timestamp.
 * - If the note belongs to the video currently open, we seek the player in place.
 * - If it belongs to a DIFFERENT video (e.g. viewing "All Notes"), seeking the
 *   current player would jump to the wrong content, so we open that video in a
 *   new tab at the right timestamp instead.
 */
function playNote(note) {
  if (note.videoId && note.videoId === currentVideoId) {
    seekTo(note.timestampSeconds);
  } else {
    chrome.tabs.create({ url: note.timestampedUrl });
  }
}

async function highlightMomentsOnPage(moments) {
  if (!moments || !moments.length) return;

  try {
    await chrome.tabs.sendMessage(youtubeTabId, {
      action: "highlightMoments",
      videoId: currentVideoId,
      moments,
      videoDuration: currentVideoDuration,
    });
  } catch (error) {
    console.error("Highlight error:", error);
  }
}

// ============================================================
// UTILITY
// ============================================================

function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text || "";
  return div.innerHTML;
}

/**
 * Renders the small subset of inline formatting commonly present in subtitle
 * tracks and model translations. Everything is escaped first; only exact,
 * attribute-free allowlisted tags are restored as markup afterwards.
 */
function renderSubtitleInlineMarkup(text) {
  return escapeHtml(text).replace(
    /&lt;(\/?)(i|em|b|strong|u)&gt;|&lt;br(?:\s*\/)?&gt;/gi,
    (_match, closing, tagName) =>
      tagName ? `<${closing}${tagName.toLowerCase()}>` : "<br>",
  );
}

async function copyToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (error) {
    console.error("Copy failed:", error);
    return false;
  }
}

async function copyToClipboardWithFeedback(text, buttonId) {
  const btn = document.getElementById(buttonId);
  const original = btn.textContent;

  const success = await copyToClipboard(text);
  if (success) {
    btn.textContent = "✓ Copied";
    setTimeout(() => {
      btn.textContent = original;
    }, 2000);
  }
}

function downloadTextFile(text, filename, type = "text/plain;charset=utf-8") {
  downloadBlob(new Blob([text], { type }), filename);
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function sanitizeFilename(str) {
  return (str || "untitled")
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s+/g, "-")
    .substring(0, 50)
    .toLowerCase();
}

// ============================================================
// TRANSCRIPT SELECTION ACTIONS
// ============================================================

function selectedTranscriptExcerpt(list, range) {
  if (range.collapsed || !list.contains(range.startContainer) || !list.contains(range.endContainer)) {
    return null;
  }

  const rowFor = (node) => {
    const element = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
    return element?.closest(".transcript-entry");
  };
  const first = rowFor(range.startContainer) || list.firstElementChild;
  const last = rowFor(range.endContainer) || list.lastElementChild;
  const paragraphs = [];
  let firstCaptionRow;
  for (let row = first; row; row = row.nextElementSibling) {
    if (range.intersectsNode(row)) {
      const text = transcriptRowText(row, range);
      if (text) {
        if (!firstCaptionRow) firstCaptionRow = row;
        paragraphs.push(text);
      }
    }
    if (row === last) break;
  }
  if (!firstCaptionRow) return null;
  return {
    text: paragraphs.join("\n"),
    seconds: Number(firstCaptionRow.dataset.seconds),
    // The floating selection action disappears when the editor opens. Return
    // keyboard focus to the persistent control for the same passage.
    trigger: firstCaptionRow.querySelector(".transcript-time"),
  };
}

let transcriptActions = null;

function hideTranscriptActions() {
  transcriptActions?.dismiss();
}

function setupExplainFeature() {
  const list = document.getElementById("transcriptList");
  if (!list || transcriptActions) return;
  const viewport = document.getElementById("contentArea");
  const tooltip = document.createElement("div");
  tooltip.id = "explainTooltip";
  tooltip.className = "explain-tooltip";
  tooltip.setAttribute("role", "group");
  tooltip.setAttribute("aria-label", "Transcript actions");
  tooltip.innerHTML = `<button type="button" class="selection-note-btn"><span class="passage-bookmark" aria-hidden="true"></span>Add note</button>
    <button type="button" class="explain-btn">Explain</button>`;
  const addNote = tooltip.querySelector(".selection-note-btn");
  const explain = tooltip.querySelector(".explain-btn");
  tooltip.hidden = true;
  document.body.appendChild(tooltip);

  let excerpt = null;
  let activeRow = null;
  let hoverRow = null;
  let hoverTimer = null;
  let dragging = false;

  function clearTimer() {
    clearTimeout(hoverTimer);
    hoverTimer = null;
  }

  function dismiss() {
    clearTimer();
    activeRow?.classList.remove("has-passage-actions");
    activeRow = null;
    hoverRow = null;
    excerpt = null;
    tooltip.hidden = true;
  }

  function available() {
    return activePanelTab === "transcript" && digestState === "results" &&
      !document.querySelector("dialog[open], #explainModal");
  }

  function positionToolbar() {
    const frame = viewport.getBoundingClientRect();
    const bounds = tooltip.getBoundingClientRect();
    const gap = 5;
    let left, top;
    if (activeRow) {
      const row = activeRow.getBoundingClientRect();
      if (row.bottom <= frame.top || row.top >= frame.bottom) return dismiss();
      // Center on the whitespace between passages, keeping words and times clear.
      const half = bounds.height / 2;
      const edge = row.top >= frame.top + half ? row.top : row.bottom;
      top = edge - half;
      left = row.right - bounds.width - 5;
    } else {
      const selection = window.getSelection();
      if (!selection.rangeCount || selection.isCollapsed) return dismiss();
      const range = selection.getRangeAt(0);
      const edge = range.cloneRange();
      edge.collapse(selection.focusNode === range.startContainer && selection.focusOffset === range.startOffset);
      const rect = edge.getBoundingClientRect();
      const anchor = rect.height ? rect : range.getBoundingClientRect();
      if (!anchor.height || anchor.bottom <= frame.top || anchor.top >= frame.bottom) return dismiss();
      left = anchor.left - bounds.width / 2;
      top = anchor.bottom + gap + bounds.height <= frame.bottom
        ? anchor.bottom + gap : anchor.top - bounds.height - gap;
    }
    tooltip.style.left = Math.max(gap, Math.min(window.innerWidth - bounds.width - gap, left)) + "px";
    tooltip.style.top = Math.max(frame.top + gap, Math.min(frame.bottom - bounds.height - gap, top)) + "px";
  }

  function showPassage(row) {
    if (!available() || !list.contains(row) || hasNonCollapsedTextSelection()) return;
    dismiss();
    hoverRow = row;
    excerpt = passageExcerpt(row);
    if (!excerpt) return; // A pending translation may make this passage available later.
    activeRow = row;
    row.classList.add("has-passage-actions");
    tooltip.dataset.mode = "passage";
    addNote.title = "Add this passage to notes";
    explain.hidden = true;
    tooltip.hidden = false;
    positionToolbar();
  }

  function captureSelection() {
    const selection = window.getSelection();
    if (!selection.rangeCount || selection.isCollapsed) {
      if (!tooltip.hidden && !activeRow) dismiss();
      return;
    }
    if (!available()) return dismiss();
    const selected = selectedTranscriptExcerpt(list, selection.getRangeAt(0));
    dismiss();
    if (!selected) return;
    excerpt = selected;
    tooltip.dataset.mode = "selection";
    addNote.title = "Add the selected text to notes";
    explain.hidden = false;
    tooltip.hidden = false;
    positionToolbar();
  }

  transcriptActions = {
    dismiss, showPassage,
    isReading: () => Boolean(hoverTimer || !tooltip.hidden),
    refreshTranslation(row) {
      if (dragging || hoverTimer) return;
      if (row === hoverRow) showPassage(row);
      else if (!tooltip.hidden) {
        if (activeRow) positionToolbar();
        else captureSelection();
      }
    },
  };

  list.addEventListener("pointermove", (event) => {
    if (event.pointerType === "touch" || dragging || event.buttons || hasNonCollapsedTextSelection()) return;
    const row = event.target.closest(".transcript-entry");
    if (!row || row === hoverRow) return;
    clearTimer();
    hoverRow = row;
    hoverTimer = setTimeout(() => showPassage(row), 350);
  });

  function leavePassage(event) {
    if (event.pointerType === "touch" || (!tooltip.hidden && !activeRow)) return;
    if (tooltip.contains(event.relatedTarget) || activeRow?.contains(event.relatedTarget)) {
      clearTimer();
      hoverRow = activeRow;
      return;
    }
    clearTimer();
    hoverRow = null;
    // Allow the pointer to cross the narrow gap between the row and the floating control.
    hoverTimer = setTimeout(dismiss, 180);
  }
  list.addEventListener("pointerleave", leavePassage);
  tooltip.addEventListener("pointerleave", leavePassage);
  tooltip.addEventListener("pointerenter", () => {
    clearTimer();
    hoverRow = activeRow;
  });

  list.addEventListener("focusin", (event) => {
    if (!dragging && event.target.matches(".transcript-time")) {
      showPassage(event.target.closest(".transcript-entry"));
    }
  });
  document.addEventListener("focusin", (event) => {
    if (!list.contains(event.target) && !tooltip.contains(event.target)) dismiss();
  });

  tooltip.addEventListener("mousedown", (event) => {
    event.preventDefault();
    event.stopPropagation();
  });
  tooltip.addEventListener("mouseup", (event) => {
    event.stopPropagation();
  });
  document.addEventListener("pointerdown", (event) => {
    dragging = list.contains(event.target);
    if (!tooltip.contains(event.target)) dismiss();
  });
  const finishDrag = () => { dragging = false; };
  document.addEventListener("pointerup", finishDrag);
  document.addEventListener("pointercancel", finishDrag);
  document.addEventListener("mouseup", captureSelection);
  document.addEventListener("selectionchange", () => {
    if (!dragging && !tooltip.contains(document.activeElement)) captureSelection();
  });

  document.addEventListener("keydown", (event) => {
    if (tooltip.hidden) return;
    const focused = document.activeElement;
    const origin = excerpt?.trigger;
    if (event.key === "Escape") {
      if (tooltip.contains(focused)) origin?.focus({ preventScroll: true });
      dismiss();
    } else if (event.key === "Tab") {
      if (!event.shiftKey && !tooltip.contains(focused) && (!activeRow || focused === origin)) {
        event.preventDefault();
        addNote.focus({ preventScroll: true });
      } else if ((event.shiftKey && focused === addNote) ||
                 (!event.shiftKey && focused === (activeRow ? addNote : explain))) {
        // Continue tabbing in transcript order when leaving the body-level floating control.
        if (event.shiftKey) event.preventDefault();
        origin?.focus({ preventScroll: true });
        if (!event.shiftKey) dismiss();
      }
    }
  });
  viewport.addEventListener("scroll", () => {
    if (!tooltip.hidden && (!activeRow || excerpt.trigger.matches(":focus-visible"))) positionToolbar();
    else dismiss();
  }, { passive: true });
  window.addEventListener("resize", () => {
    if (!tooltip.hidden) positionToolbar();
  });

  tooltip.addEventListener("click", async (event) => {
    event.preventDefault();
    event.stopPropagation();
    const button = event.target.closest("button");
    if (!button || tooltip.hidden || !available()) return;
    // Read translated passages again in case the translation finished while hovering.
    const chosen = activeRow ? passageExcerpt(activeRow) : excerpt;
    dismiss();
    if (!chosen) return;
    if (button === addNote) openExcerptNote(chosen);
    else await showExplanation(chosen.text);
  });
}

let activeExplanationModal = null;

function closeExplanation(modal = activeExplanationModal) {
  modal?.remove();
  if (activeExplanationModal === modal) activeExplanationModal = null;
}

/**
 * Shows the explanation modal and fetches it from the configured AI provider.
 */
async function showExplanation(selectedText) {
  closeExplanation();
  const modal = document.createElement("div");
  modal.id = "explainModal";
  modal.className = "explain-modal-overlay";
  modal.innerHTML = `
    <div class="explain-modal">
      <div class="explain-modal-header">
        <div class="explain-modal-title">Explain</div>
        <button class="explain-modal-close" id="closeExplain" aria-label="Close explanation">✕</button>
      </div>
      <div class="explain-selected-text">"${escapeHtml(selectedText.substring(0, 200))}${selectedText.length > 200 ? "..." : ""}"</div>
      <div class="explain-modal-content" id="explanationContent">
        <div class="explain-loading">
          <div class="loading-bar"></div>
          <span>Analyzing...</span>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(modal);
  activeExplanationModal = modal;
  const contentDiv = modal.querySelector(".explain-modal-content");

  modal.querySelector(".explain-modal-close").addEventListener("click", () => closeExplanation(modal));
  modal.addEventListener("click", (e) => {
    if (e.target === modal) closeExplanation(modal);
  });

  if (panelConfig && !panelConfig.hasAiKey) {
    contentDiv.textContent = "Add your DeepSeek API key in Settings to explain this passage.";
    return;
  }

  // Get some context around the selection from the transcript
  const transcriptContext = getTranscriptContext(selectedText);

  // Fetch explanation
  try {
    const result = await chrome.runtime.sendMessage({
      action: "explainSelection",
      selectedText: selectedText,
      transcriptContext: transcriptContext,
      videoTitle: currentVideoTitle,
    });

    if (!modal.isConnected) return;
    if (result.success) {
      contentDiv.innerHTML = `<div class="explain-text">${escapeHtml(result.explanation).replace(/\n\n/g, "</p><p>").replace(/\n/g, "<br>")}</div>`;
    } else {
      contentDiv.innerHTML = `<div class="explain-error">Failed to get explanation: ${escapeHtml(result.error)}</div>`;
    }
  } catch (error) {
    if (!modal.isConnected) return;
    contentDiv.innerHTML = `<div class="explain-error">Error: ${escapeHtml(error.message)}</div>`;
  }
}

/**
 * Gets surrounding context from the transcript for the selected text.
 */
function getTranscriptContext(selectedText) {
  const fullText = currentTranscriptText || "";
  const index = fullText.indexOf(selectedText);

  if (index === -1) return "";

  // Get 200 chars before and after
  const start = Math.max(0, index - 200);
  const end = Math.min(fullText.length, index + selectedText.length + 200);

  return fullText.substring(start, end);
}

// ============================================================
// CACHING
// ============================================================

// The worker already owns the transcript and overview. Merge only completed
// translations into the existing digest, respecting eviction or a manual clear.
async function updateCache() {
  const videoId = currentVideoId;
  if (!videoId || !currentTranscript) return;
  const paragraphCache = Object.fromEntries(
    [...transcriptParagraphCache].filter(([key]) => key.startsWith(`${videoId}:`)),
  );
  try {
    await YTD_DIGEST_CACHE.update(videoId, (entry) => ({
      ...entry,
      paragraphCache: { ...entry.paragraphCache, ...paragraphCache },
      timestamp: Date.now(),
    }));
  } catch (error) {
    console.error("Translation cache save error:", error);
  }
}

// ============================================================
// NOTES
// ============================================================

let savedNotes = [];
let allNotesScope = false;
let selectedNoteTopic = null;
let noteEditorSession = null;
let noteTopicInput = null;
let notesReadGeneration = 0;

async function loadNotes() {
  const generation = ++notesReadGeneration;
  try {
    const result = await chrome.runtime.sendMessage({ action: "getNotes" });
    if (generation !== notesReadGeneration) return;
    if (!result?.success) throw new Error(result?.error || "Could not read saved notes.");
    savedNotes = result.notes;
    renderNotes();
  } catch (error) {
    if (generation === notesReadGeneration) {
      document.getElementById("notesStatus").textContent = error.message;
    }
  }
}

function notesInView() {
  if (!allNotesScope) return savedNotes.filter((note) => note.videoId === currentVideoId);
  if (selectedNoteTopic === null) return savedNotes;
  return savedNotes.filter((note) => YTD_NOTE_EXPORT.topicKey(note.topic) === selectedNoteTopic);
}

let exportingNotes = false;
async function exportNotes() {
  const notes = notesInView();
  if (!allNotesScope || !notes.length || exportingNotes) return;
  const topic = selectedNoteTopic === null ? null : (notes[0].topic || "");
  const button = document.getElementById("exportNotesBtn");
  const status = document.getElementById("notesStatus");
  exportingNotes = true;
  button.disabled = true;
  try {
    status.textContent = notes.some(note => note.hasScreenshot) ? "Preparing screenshots…" : "";
    await YTD_NOTE_EXPORT.download(notes, { topic, readScreenshot });
    status.textContent = "";
  } catch (error) {
    status.textContent = error.message;
  } finally {
    exportingNotes = false;
    button.disabled = !allNotesScope || !notesInView().length;
  }
}

async function readScreenshot(noteId) {
  const result = await chrome.runtime.sendMessage({ action: "getNoteScreenshot", noteId });
  if (!result?.success || !result.dataUrl?.startsWith("data:image/jpeg;base64,")) {
    throw new Error(result?.error || "Could not read the saved screenshot.");
  }
  return result.dataUrl;
}

function renderNotes() {
  const notesList = document.getElementById("notesList");
  if (!notesList) return;

  const topics = new Map();
  for (const note of savedNotes) {
    const key = YTD_NOTE_EXPORT.topicKey(note.topic);
    if (!topics.has(key)) topics.set(key, note.topic || "Unfiled");
  }
  const orderedTopics = [...topics].sort(([a], [b]) => {
    if (!a) return 1;
    if (!b) return -1;
    return a.localeCompare(b);
  });

  const suggestions = document.getElementById("noteTopicSuggestions");
  const topicSelect = document.getElementById("notesTopicFilter");
  topicSelect.replaceChildren(new Option("All topics", "null"));
  suggestions.replaceChildren();
  // Keep an emptied selection until the user chooses another topic. Moving the
  // last note out of a topic should never silently switch export to all notes.
  if (selectedNoteTopic !== null && !topics.has(selectedNoteTopic)) {
    orderedTopics.push([selectedNoteTopic, selectedNoteTopic || "Unfiled"]);
  }
  for (const [key, name] of orderedTopics) {
    topicSelect.add(new Option(name, JSON.stringify(key)));
    if (key && topics.has(key)) suggestions.append(new Option(name, name));
  }
  topicSelect.value = JSON.stringify(selectedNoteTopic);

  const notes = notesInView();
  document.getElementById("notesTools").hidden = !allNotesScope;
  const exportButton = document.getElementById("exportNotesBtn");
  exportButton.disabled = exportingNotes || !notes.length || !allNotesScope;
  exportButton.textContent = notes.some(note => note.hasScreenshot) ? "Export .zip" : "Export .md";
  if (!exportingNotes) document.getElementById("notesStatus").textContent = "";
  const notesIntro = document.getElementById("notesIntro");
  const viewingUnfiled = allNotesScope && selectedNoteTopic === "";
  notesIntro.hidden = notes.length > 0 && !viewingUnfiled;
  if (!notes.length) {
    notesIntro.textContent = allNotesScope && selectedNoteTopic !== null
      ? "No notes in this topic."
      : "Press N in the player to add a note or save a video frame.";
  } else if (viewingUnfiled) {
    notesIntro.textContent = "To file an excerpt, open Edit note and choose a topic.";
  }

  notesList.replaceChildren();
  if (allNotesScope && selectedNoteTopic === null) {
    for (const [key, name] of orderedTopics) {
      const heading = document.createElement("h3");
      heading.className = "note-topic-heading";
      heading.textContent = name;
      notesList.append(heading);
      for (const note of notes.filter((item) => YTD_NOTE_EXPORT.topicKey(item.topic) === key)) {
        notesList.append(renderNoteCard(note));
      }
    }
  } else {
    for (const note of notes) notesList.append(renderNoteCard(note));
  }
}

function renderNoteCard(note) {
  const card = document.createElement("article");
  card.className = "note-item";
  card.innerHTML = `
    <div class="note-header">
      <button class="note-timestamp" type="button" title="Play from this timestamp">${escapeHtml(note.timestamp)}</button>
      <span class="note-video-title">${escapeHtml(note.videoTitle)}</span>
      <button class="note-delete" type="button" aria-label="Delete note" title="Delete note">✕</button>
    </div>
    ${!allNotesScope && note.topic ? `<p class="note-topic">${escapeHtml(note.topic)}</p>` : ""}
    ${note.annotation ? `<p class="note-annotation">${escapeHtml(note.annotation)}</p>` : ""}
    ${note.text || note.rawText ? `<blockquote class="note-text">${escapeHtml(note.text || note.rawText)}</blockquote>` : ""}
    ${note.hasScreenshot ? `<details class="note-screenshot"><summary>View screenshot</summary><div class="screenshot-view"></div></details>` : ""}
    <div class="note-actions">
      <button class="note-action-btn note-edit" type="button">Edit note</button>
      <button class="note-action-btn note-copy-text" type="button">Copy text</button>
      <button class="note-action-btn note-copy-link" type="button">Copy timestamp</button>
    </div>
  `;
  card.querySelector(".note-timestamp").addEventListener("click", () => playNote(note));
  if (note.hasScreenshot) setupScreenshotViewer(card.querySelector(".note-screenshot"), note);
  card.querySelector(".note-edit").addEventListener("click", (event) => openNoteEditor(note, event.currentTarget));
  card.querySelector(".note-delete").addEventListener("click", async () => {
    try {
      const result = await chrome.runtime.sendMessage({ action: "deleteNote", noteId: note.id });
      if (!result?.success) throw new Error(result?.error || "Could not delete note.");
    } catch (error) {
      document.getElementById("notesStatus").textContent = error.message;
    }
  });

  for (const [selector, text] of [
    [".note-copy-text", [note.annotation, note.text || note.rawText].filter(Boolean).join("\n\n")],
    [".note-copy-link", note.timestampedUrl],
  ]) {
    const btn = card.querySelector(selector);
    if (!text) {
      btn.hidden = true;
      continue;
    }
    const label = btn.textContent;
    btn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(text);
        btn.textContent = "Copied!";
        setTimeout(() => { btn.textContent = label; }, 1500);
      } catch (error) {
        document.getElementById("notesStatus").textContent = error.message;
      }
    });
  }
  return card;
}

function setupScreenshotViewer(details, note) {
  const view = details.querySelector(".screenshot-view");
  let loading = false;
  details.addEventListener("toggle", async () => {
    if (!details.open || loading || view.childElementCount) return;
    loading = true;
    view.textContent = "Loading screenshot…";
    try {
      const url = await readScreenshot(note.id);
      const image = document.createElement("img");
      image.alt = `Video frame at ${note.timestamp} in ${note.videoTitle}`;
      image.src = url;
      const zoom = document.createElement("button");
      zoom.type = "button";
      zoom.className = "screenshot-zoom";
      zoom.setAttribute("aria-label", "Full-size screenshot");
      zoom.setAttribute("aria-pressed", "false");
      zoom.addEventListener("click", () => {
        zoom.setAttribute("aria-pressed", String(zoom.classList.toggle("full-size")));
      });
      zoom.append(image);
      view.replaceChildren(zoom);
    } catch (error) {
      view.textContent = error.message;
    } finally {
      loading = false;
    }
  });
}

function openNoteEditor(note, trigger, capture = null) {
  const dialog = document.getElementById("noteEditor");
  if (dialog.open) return null;
  const session = { note, trigger, capture };
  noteEditorSession = session;
  document.getElementById("noteEditorHeading").textContent = capture ? "Add note" : "Edit note";
  document.getElementById("cancelNoteEdit").textContent = capture ? "Close" : "Cancel";
  document.getElementById("noteEditorQuote").textContent = note.text || note.rawText || "";
  document.getElementById("noteEditorSource").textContent = [note.videoTitle, note.timestamp].filter(Boolean).join(" · ");
  const topic = document.getElementById("noteTopic");
  const thoughts = document.getElementById("noteAnnotation");
  noteTopicInput ??= new NoteTopicInput(topic, document.getElementById("noteTopicOrigin"));
  noteTopicInput.reset(note);
  thoughts.value = note.annotation || "";
  topic.readOnly = thoughts.readOnly = false;
  document.getElementById("noteEditorStatus").textContent = capture ? "Saving excerpt…" : "";
  const saveButton = document.getElementById("saveNoteEdit");
  saveButton.textContent = "Save changes";
  saveButton.disabled = Boolean(capture);
  dialog.showModal();
  thoughts.focus();
  return session;
}

async function captureExcerpt(session) {
  const result = await chrome.runtime.sendMessage(session.capture);
  if (!result?.success || !result.note) {
    throw new Error(result?.message || result?.error || "Could not save the excerpt. Try again.");
  }
  session.note = result.note;
  session.capture = null;
  if (session === noteEditorSession) {
    const stored = savedNotes.find(item => item.id === session.note.id);
    if (stored?.topicSource === "auto") session.note = { ...session.note, topic: stored.topic, topicSource: "auto" };
    noteTopicInput.apply(session.note);
  }
}

async function openExcerptNote({ text, seconds, trigger }) {
  const excerpt = text?.trim();
  if (!currentVideoId || !excerpt || !Number.isFinite(seconds)) return;
  const timestamp = Math.max(0, Math.floor(seconds));
  const note = {
    text: excerpt, videoTitle: currentVideoTitle,
    timestamp: Math.floor(timestamp / 60) + ":" + String(timestamp % 60).padStart(2, "0"),
  };
  const session = openNoteEditor(note, trigger, {
    action: "saveNote", captureId: crypto.randomUUID(), videoId: currentVideoId,
    videoTitle: currentVideoTitle, channelName: currentChannelName, timestamp, quoteText: excerpt,
  });
  if (!session) return;
  if (youtubeTabId !== null) {
    chrome.tabs.sendMessage(youtubeTabId, {
      action: "pauseForNote", videoId: session.capture.videoId,
    }, { frameId: 0 }).catch(error => debugLog("Cannot pause this video:", error.message));
  }
  const status = document.getElementById("noteEditorStatus");
  const saveButton = document.getElementById("saveNoteEdit");
  try {
    await captureExcerpt(session);
    if (noteEditorSession === session) status.textContent = "Excerpt saved";
  } catch (error) {
    if (noteEditorSession === session) {
      status.textContent = error.message;
      saveButton.textContent = "Retry save";
    }
  } finally {
    if (noteEditorSession === session) saveButton.disabled = false;
  }
}

async function submitNoteEdit(event) {
  event.preventDefault();
  const session = noteEditorSession;
  const saveButton = document.getElementById("saveNoteEdit");
  if (!session || saveButton.disabled) return;
  saveButton.disabled = true;
  const dialog = document.getElementById("noteEditor");
  const topicField = document.getElementById("noteTopic");
  const thoughtsField = document.getElementById("noteAnnotation");
  try {
    if (session.capture) await captureExcerpt(session);
    if (noteEditorSession !== session || !dialog.open) return;
    const note = session.note;
    const topic = topicField.value;
    const annotation = thoughtsField.value;
    const previous = { annotation: note.annotation || "", topic: note.topic || "" };
    if (noteTopicInput.edited || annotation !== previous.annotation) {
      topicField.readOnly = thoughtsField.readOnly = true;
      const result = await chrome.runtime.sendMessage({
        action: "updateNote", noteId: note.id, topic, annotation, previous, topicEdited: noteTopicInput.edited,
      });
      if (!result?.success) throw new Error(result?.error || "Could not save changes.");
    }
    if (noteEditorSession === session && dialog.open) dialog.close();
  } catch (error) {
    if (noteEditorSession === session) document.getElementById("noteEditorStatus").textContent = error.message;
  } finally {
    if (noteEditorSession === session) {
      topicField.readOnly = thoughtsField.readOnly = false;
      saveButton.disabled = false;
    }
  }
}

// ============================================================
// AUTO-SCROLL — Follow video playback in transcript
// ============================================================
// While a video plays, the transcript automatically scrolls to show which
// 30-second chunk is currently being spoken. If the user manually scrolls
// (e.g., to read ahead), auto-scroll pauses and a "Follow playback" button
// appears so they can resume it. Highlight always stays active regardless.

/**
 * Starts polling the video's current time and highlighting/scrolling
 * to the matching transcript entry.
 */
function startPlaybackTracking() {
  if (!currentTranscript || !currentTranscript.length) return;

  // Don't restart if already tracking (preserves user's auto-scroll state)
  if (autoScrollInterval) return;

  autoScrollEnabled = true;
  document.getElementById("followPlaybackBtn").style.display = "none";

  // Poll video time every 500ms
  autoScrollInterval = setInterval(() => playbackTrackingTick(), 500);

  // Listen for manual scrolls on the content area
  const contentArea = document.getElementById("contentArea");
  contentArea.removeEventListener("scroll", onContentAreaScroll);
  contentArea.addEventListener("scroll", onContentAreaScroll);
}

/**
 * Stops playback tracking entirely. Called when leaving transcript tab,
 * starting a new digest, or leaving results state.
 */
function stopPlaybackTracking() {
  if (autoScrollInterval) {
    clearInterval(autoScrollInterval);
    autoScrollInterval = null;
  }
  autoScrollEnabled = true; // Reset for next time
  lastAutoScrollTime = 0;
  document.getElementById("followPlaybackBtn").style.display = "none";

  // Remove active highlights
  document
    .querySelectorAll(".transcript-entry.active-playback")
    .forEach((el) => {
      el.classList.remove("active-playback");
    });
}

/**
 * One tick of the playback tracker. Gets current video time from the
 * YouTube tab and highlights + scrolls to the matching transcript entry.
 */
async function playbackTrackingTick() {
  try {
    const generation = digestGeneration;
    const response = await chrome.tabs.sendMessage(youtubeTabId, {
      action: "getCurrentTime", videoId: currentVideoId,
    });
    if (response && generation === digestGeneration) highlightActiveEntry(response.currentTime || 0);
  } catch (error) {
    // Silently ignore — YouTube tab might be closed or navigated away
  }
}

/**
 * Scrolls the transcript to the entry currently being spoken (the one
 * carrying the active-playback highlight). Returns false if nothing is
 * highlighted yet. Stamps lastAutoScrollTime BEFORE scrolling so the scroll
 * events from our own smooth animation aren't mistaken for the user
 * scrolling away (which would re-disable auto-scroll immediately).
 */
function scrollToActiveEntry() {
  const activeEntry = document.querySelector(
    "#transcriptList .transcript-entry.active-playback",
  );
  if (!activeEntry) return false;

  lastAutoScrollTime = Date.now();
  activeEntry.scrollIntoView({ behavior: "smooth", block: "center" });
  return true;
}

/**
 * Finds the transcript entry matching the current playback time,
 * highlights it, and scrolls to it (if auto-scroll is enabled).
 *
 * @param {number} currentSeconds - Current video playback time in seconds
 */
function highlightActiveEntry(currentSeconds) {
  const transcriptList = document.getElementById("transcriptList");
  if (!transcriptList) return;

  const entries = transcriptList.querySelectorAll(".transcript-entry");
  if (entries.length === 0) return;

  // Find the entry whose time range contains the current playback time
  let activeEntry = null;
  entries.forEach((entry, index) => {
    const entrySeconds = parseInt(entry.dataset.seconds);
    const nextEntry = entries[index + 1];
    const nextSeconds = nextEntry
      ? parseInt(nextEntry.dataset.seconds)
      : Infinity;

    if (currentSeconds >= entrySeconds && currentSeconds < nextSeconds) {
      activeEntry = entry;
    }
  });

  if (!activeEntry) return;

  // Skip if this entry is already highlighted (no DOM thrashing)
  if (activeEntry.classList.contains("active-playback")) return;

  // Remove old highlight, add new one
  entries.forEach((e) => e.classList.remove("active-playback"));
  activeEntry.classList.add("active-playback");

  // Only scroll if auto-scroll is enabled
  if (autoScrollEnabled && !transcriptActions?.isReading() &&
      !hasNonCollapsedTextSelection() && !document.querySelector("dialog[open], #explainModal")) {
    lastAutoScrollTime = Date.now();
    activeEntry.scrollIntoView({ behavior: "smooth", block: "center" });
  }
}

/**
 * Scroll event handler for the content area.
 * Detects manual scrolling and disables auto-scroll so the user
 * can read at their own pace without being yanked back.
 */
function onContentAreaScroll() {
  // Ignore scroll events within 1 second of a programmatic scroll
  // (smooth scroll animations can last longer than a simple boolean flag)
  if (Date.now() - lastAutoScrollTime < 1000) return;

  // User scrolled manually — disable auto-scroll and show the button
  if (autoScrollEnabled && autoScrollInterval) {
    autoScrollEnabled = false;
    document.getElementById("followPlaybackBtn").style.display = "block";
  }
}

// ============================================================
// TRANSCRIPT MODE UI — Original / Chinese / aligned bilingual
// ============================================================

function getOriginalTranscriptLabel() {
  const language = String(currentTranscriptLanguage || "").trim();
  return /^[A-Za-z0-9-]{1,20}$/.test(language)
    ? `Original (${language})`
    : "Original";
}

function getActiveTranscriptSegments() {
  return groupTranscriptEntries(currentTranscript || []);
}

function transcriptTranslationCacheKey(segment) {
  return `${currentVideoId}:zh:semantic:${segment.id}`;
}

function setTranscriptModeButtons(mode) {
  document.querySelectorAll(".transcript-mode-btn").forEach((button) => {
    const active = button.dataset.transcriptMode === mode;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
}

async function handleTranscriptModeChange(mode) {
  if (!["original", "zh", "bilingual"].includes(mode)) return;
  if (mode === currentTranscriptMode) return;

  hideTranscriptActions();
  currentTranscriptMode = mode;
  translationGeneration += 1;
  translationWorkCount = 0;
  setTranslatingSpinner(false);
  if (transcriptScrollObserver) transcriptScrollObserver.disconnect();
  transcriptScrollObserver = null;
  setTranscriptModeButtons(mode);
  document.getElementById("transcriptModeNotice").textContent = "";

  if (mode === "original") {
    renderTranscript();
    return;
  }

  await translateTranscript();
}

function renderTranscriptSegmentContent(segment, mode, translated, error) {
  const original = renderSubtitleInlineMarkup(segment.text);
  let translationHtml = "";
  if (translated) {
    translationHtml = renderSubtitleInlineMarkup(translated);
  } else if (error) {
    translationHtml = `${escapeHtml(error)}<button class="translation-retry-btn" type="button">Retry</button>`;
  } else {
    translationHtml = "Waiting for translation…";
  }

  if (mode === "bilingual") {
    return `<span class="transcript-copy"><span class="transcript-original">${original}</span><span class="transcript-translation ${translated ? "" : error ? "translation-error" : "translation-pending"}">${translationHtml}</span></span>`;
  }

  return `<span class="transcript-copy"><span class="transcript-translation ${translated ? "" : error ? "translation-error" : "translation-pending"}">${translationHtml}</span></span>`;
}

function renderTranscriptModeRows(segments, mode) {
  const transcriptList = document.getElementById("transcriptList");
  if (!transcriptList) return [];
  hideTranscriptActions();
  transcriptList.innerHTML = "";

  const existingBadge = document.getElementById("transcriptSourceBadge");
  if (existingBadge) existingBadge.remove();
  const badge = document.createElement("div");
  badge.id = "transcriptSourceBadge";
  badge.className = "transcript-source-badge";
  const originalLabel = getOriginalTranscriptLabel();
  const modeLabel =
    mode === "bilingual"
      ? `${originalLabel} + 简体中文`
      : `简体中文 · translated from ${originalLabel}`;
  badge.innerHTML = `<span class="source-dot source-dot--subs"></span> From video subtitles · ${modeLabel}`;
  transcriptList.parentElement.insertBefore(badge, transcriptList);

  const rows = [];
  segments.forEach((segment, index) => {
    const div = document.createElement("div");
    const cached = transcriptParagraphCache.get(
      transcriptTranslationCacheKey(segment),
    );
    div.className = `transcript-entry ${cached ? "translated" : "translating"}`;
    div.dataset.seconds = segment.start;
    div.dataset.segmentId = segment.id;
    div.dataset.segmentIndex = index;

    const minutes = Math.floor(segment.start / 60);
    const seconds = Math.floor(segment.start % 60);
    const timestamp = `${minutes}:${String(seconds).padStart(2, "0")}`;
    div.innerHTML = `
      ${transcriptTimeButton(timestamp)}
      ${renderTranscriptSegmentContent(segment, mode, cached, "")}
    `;
    div.addEventListener("click", (event) =>
      seekFromTranscriptEntryClick(event, segment.start),
    );
    transcriptList.appendChild(div);
    rows.push(div);
  });

  startPlaybackTracking();
  return rows;
}

/**
 * Rebuilds a provider response in source order. Unknown IDs are ignored and
 * missing IDs remain explicit errors, never positional guesses.
 */
function alignTranslatedSegmentBatch(sourceSegments, responseSegments) {
  const translatedById = new Map();
  if (Array.isArray(responseSegments)) {
    responseSegments.forEach((item) => {
      if (!item || typeof item.id !== "string" || typeof item.text !== "string")
        return;
      const text = item.text.trim();
      if (text && !translatedById.has(item.id)) {
        translatedById.set(item.id, text);
      }
    });
  }

  return sourceSegments.map((segment) => ({
    id: segment.id,
    text: translatedById.get(segment.id) || "",
    error: translatedById.has(segment.id) ? "" : "Translation unavailable.",
  }));
}

function updateTranslatedRow(segment, index, alignedItem, generation) {
  if (generation !== translationGeneration) return;
  const row = document.querySelector(
    `.transcript-entry[data-segment-id="${CSS.escape(segment.id)}"]`,
  );
  if (!row) return;

  if (alignedItem.text) {
    transcriptParagraphCache.set(
      transcriptTranslationCacheKey(segment),
      alignedItem.text,
    );
  }

  const copy = row.querySelector(".transcript-copy");
  if (copy) {
    copy.outerHTML = renderTranscriptSegmentContent(
      segment,
      currentTranscriptMode,
      alignedItem.text,
      alignedItem.error,
    );
  }
  row.classList.toggle("translated", !!alignedItem.text);
  row.classList.toggle("translating", false);
  row.classList.toggle("translation-failed", !alignedItem.text);
  transcriptActions?.refreshTranslation(row);

  const retry = row.querySelector(".translation-retry-btn");
  if (retry) {
    ["mousedown", "mouseup"].forEach((eventName) => {
      retry.addEventListener(eventName, (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
    });
    retry.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      retryTranslationSegment(index, generation);
    });
  }
}

let activeTranslationQueue = null;

async function requestTranscriptTranslationBatch(
  indices,
  segments,
  generation,
  videoId,
  mode,
) {
  const sourceBatch = indices.map((index) => segments[index]);
  setTranslatingSpinner(true);
  try {
    const result = await sendTranslationMessage({
      action: "translateContent",
      content: {
        segments: sourceBatch.map(({ id, text }) => ({ id, text })),
      },
      contentType: "transcriptBatch",
      targetLanguage: "zh",
      videoTitle: currentVideoTitle,
    });

    const isStale =
      generation !== translationGeneration ||
      videoId !== currentVideoId ||
      mode !== currentTranscriptMode;
    if (isStale) return;

    const responseSegments = result?.success
      ? result.translatedContent?.segments
      : [];
    const aligned = alignTranslatedSegmentBatch(sourceBatch, responseSegments);
    aligned.forEach((item, batchIndex) => {
      if (!result?.success) {
        item.error = result?.error || "Translation failed.";
      }
      updateTranslatedRow(
        sourceBatch[batchIndex],
        indices[batchIndex],
        item,
        generation,
      );
    });
    await updateCache();
  } catch (error) {
    if (generation !== translationGeneration) return;
    sourceBatch.forEach((segment, batchIndex) => {
      updateTranslatedRow(
        segment,
        indices[batchIndex],
        { id: segment.id, text: "", error: error.message || "Translation failed." },
        generation,
      );
    });
  } finally {
    setTranslatingSpinner(false);
  }
}

function retryTranslationSegment(index, generation) {
  if (generation !== translationGeneration || !activeTranslationQueue) return;
  const row = document.querySelector(
    `.transcript-entry[data-segment-index="${index}"]`,
  );
  if (row) {
    row.classList.add("translating");
    row.classList.remove("translation-failed");
    const translation = row.querySelector(".transcript-translation");
    if (translation) {
      translation.className = "transcript-translation translation-pending";
      translation.textContent = "Retrying…";
    }
  }
  activeTranslationQueue.enqueue(index, true);
}

/**
 * Renders immediately, translates the first small batch, then observes the
 * remaining rows. Batches are sequential so the provider is never flooded.
 */
async function translateTranscript() {
  const segments = getActiveTranscriptSegments();
  if (!segments.length || currentTranscriptMode === "original") return;

  translationGeneration += 1;
  const generation = translationGeneration;
  const videoId = currentVideoId;
  const mode = currentTranscriptMode;
  if (transcriptScrollObserver) transcriptScrollObserver.disconnect();
  const nativeChinese = /^(?:ai-)?zh(?:$|-(?:hans|cn|sg)(?:-|$))/i.test(currentTranscriptLanguage || "");
  if (nativeChinese || (panelConfig && !panelConfig.hasAiKey)) {
    renderTranscript();
    document.getElementById("transcriptModeNotice").textContent = nativeChinese
      ? "This subtitle track is already in Chinese. Showing its original text."
      : "Showing original subtitles. Add your DeepSeek API key in Settings to translate them.";
    return;
  }

  const rows = renderTranscriptModeRows(segments, mode);
  const queue = [];
  const queued = new Set();
  let processing = false;

  const processNext = async () => {
    if (processing || queue.length === 0 || generation !== translationGeneration)
      return;
    processing = true;
    const indices = queue.splice(0, 3);
    indices.forEach((index) => queued.delete(index));
    try {
      await requestTranscriptTranslationBatch(
        indices,
        segments,
        generation,
        videoId,
        mode,
      );
    } finally {
      processing = false;
      if (queue.length && generation === translationGeneration) processNext();
    }
  };

  const enqueue = (index, force = false) => {
    if (!Number.isInteger(index) || !segments[index]) return;
    const cached = transcriptParagraphCache.has(
      transcriptTranslationCacheKey(segments[index]),
    );
    if ((!force && cached) || queued.has(index)) return;
    queue.push(index);
    queued.add(index);
    // Let all entries reported in the same viewport turn collect before the
    // worker starts, producing one small contextual multi-segment request.
    Promise.resolve().then(processNext);
  };
  activeTranslationQueue = { enqueue };

  transcriptScrollObserver = new IntersectionObserver(
    (observerEntries) => {
      observerEntries
        .filter((entry) => entry.isIntersecting)
        .sort(
          (a, b) =>
            Number(a.target.dataset.segmentIndex) -
            Number(b.target.dataset.segmentIndex),
        )
        .forEach((entry) => enqueue(Number(entry.target.dataset.segmentIndex)));
    },
    {
      root: document.getElementById("contentArea"),
      rootMargin: "320px 0px",
      threshold: 0,
    },
  );

  rows.forEach((row, index) => {
    if (!row.classList.contains("translated")) transcriptScrollObserver.observe(row);
    if (index < 3) enqueue(index);
  });
}

function setTranslatingSpinner(show) {
  if (show) translationWorkCount += 1;
  else translationWorkCount = Math.max(0, translationWorkCount - 1);
  const isTranslating = translationWorkCount > 0;
  const spinner = document.getElementById("langSpinner");
  if (spinner) spinner.classList.toggle("visible", isTranslating);
}

// Pure helpers are exposed for the repository's Node tests. The extension does
// not read this object at runtime.
globalThis.__YTD_TRANSCRIPT_TESTING__ = {
  sendTranslationMessage,
  groupTranscriptEntries,
  splitOversizedThought,
  alignTranslatedSegmentBatch,
  renderSubtitleInlineMarkup,
  renderTranscriptSegmentContent,
};
