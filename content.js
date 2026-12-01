/**
 * CONTENT SCRIPT
 *
 * Connects the YouTube and Bilibili players to the extension's notes and panel.
 */

const DEBUG = false;
const debugLog = (...args) => {
  if (DEBUG) console.log(...args);
};

// ============================================================
// GLOBAL STATE
// ============================================================

let ytdNoteButton = null;
let playerCard = null;
const suspendedCards = new Map();
let playerButtonRequest = 0;
let ytdNoteButtonTimer = null;
let playerControlsListening = false;
let ytdNoteButtonRetryTimer = null;
let ytdDigestButton = null;
let digestButtonObserver = null;
let digestButtonReconcileTimer = null;
let digestButtonResizeListenerAdded = false;

const bilibiliSite = window.location.origin === "https://www.bilibili.com";
const bilibiliPlayerSelector = ".bpx-player-video-area, .bpx-player-container, #bilibili-player, .bilibili-player";

function findVideo() {
  if (!bilibiliSite) return document.querySelector("video.html5-main-video");
  const player = document.querySelector(bilibiliPlayerSelector);
  return player?.querySelector(".bpx-player-video-wrap :is(video, bwp-video)") ||
    player?.querySelector("video, bwp-video") || null;
}

function findPlayerContainer() {
  if (!bilibiliSite) return document.querySelector("#movie_player.html5-video-player, #movie_player, .html5-video-player");
  return document.querySelector(".bpx-player-video-area") || document.querySelector(bilibiliPlayerSelector);
}

function isDisplayedVideo(video, videoId) {
  if (!video || !videoId || videoId !== YTD_SETTINGS.getWatchVideoId(window.location.href)) return false;
  const displayedId = bilibiliSite
    ? YTD_SETTINGS.getWatchVideoId(document.querySelector("#multi_page .list-box li.on a[href]")?.href)
    : video.closest("ytd-watch-flexy[video-id]")?.getAttribute("video-id");
  return !displayedId || displayedId === videoId;
}

function pauseForNote(video) {
  if (video.paused === true || video.ended === true) return true;
  if (typeof video.pause === "function") {
    try {
      video.pause();
      return true;
    } catch {
      // Some custom decoders expose controls only through the site's UI.
    }
  }
  if (!bilibiliSite || video.localName !== "bwp-video") return false;
  const player = video.closest(".bpx-player-container, #bilibili-player, .bilibili-player");
  const button = player?.querySelector(".bpx-player-ctrl-play");
  const label = button?.getAttribute("aria-label") || button?.getAttribute("data-title") || button?.title || "";
  if (!/^(?:暂停|暫停|pause)(?:\s*[(（][^()（）]*[)）])?$/i.test(label.trim())) return false;
  button.click();
  return true;
}

// The WASM player can expose its clock only in the rendered controls when
// viewed from Chrome's isolated content-script world.
function readPlayerClock(video, property, selector) {
  if (Number.isFinite(video?.[property])) return video[property];
  if (!bilibiliSite) return null;
  const clock = document.querySelector(selector)?.textContent.trim();
  if (!clock || !/^\d+(?::[0-5]\d){1,2}$/.test(clock)) return null;
  return clock.split(":").reduce((total, unit) => total * 60 + Number(unit), 0);
}

// ============================================================
// INITIALIZATION
// ============================================================

/**
 * When the page loads, inject our Digest button and Note button.
 * We wait a bit for YouTube's UI to fully render.
 */
function init() {
  // A reloaded extension cannot use an editor left by its previous instance.
  if (!playerCard) document.getElementById("ytd-note-card")?.remove();
  // Register the global "n" keyboard shortcut once
  if (!playerControlsListening) {
    // Capture before the page and any keyboard listener from an unloaded
    // extension instance that still belongs to this document.
    window.addEventListener("keydown", handleNoteKeyboardShortcut, true);
    document.addEventListener("click", handlePlayerControlClick, true);
    playerControlsListening = true;
  }

  // Try to inject the buttons immediately
  injectDigestButton();
  tryInjectNoteButton();

  // Also set up an observer to handle YouTube's dynamic content loading
  // (YouTube is an SPA, so elements appear/disappear as you navigate)
  setupButtonObserver();
  setupDigestButtonResizeListener();
  if (bilibiliSite) {
    let previousVideo = YTD_SETTINGS.getWatchVideoId(window.location.href);
    const onNavigate = () => {
      const video = YTD_SETTINGS.getWatchVideoId(window.location.href);
      if (video === previousVideo) return;
      previousVideo = video;
      reconcileBilibiliCard(video);
      if (!video) {
        ytdNoteButton?.remove();
        ytdNoteButton = null;
      }
      injectDigestButton();
      tryInjectNoteButton();
    };
    window.navigation?.addEventListener("currententrychange", onNavigate);
    window.addEventListener("popstate", onNavigate);
  }
}

/**
 * Attempts to inject the note button. If the player container isn't ready yet,
 * retry a few times with a short delay. YouTube renders the player asynchronously
 * after navigation, so a single immediate attempt can miss it.
 */
function tryInjectNoteButton() {
  if (!YTD_SETTINGS.getWatchVideoId(window.location.href)) return;

  // Clear any existing retry so we don't stack timers
  if (ytdNoteButtonRetryTimer) {
    clearInterval(ytdNoteButtonRetryTimer);
    ytdNoteButtonRetryTimer = null;
  }

  let attempts = 0;
  const maxAttempts = 30; // ~3 seconds of retrying

  function attempt() {
    attempts++;
    const playerContainer = findPlayerContainer();

    if (playerContainer) {
      injectNoteButton();
      if (ytdNoteButtonRetryTimer) {
        clearInterval(ytdNoteButtonRetryTimer);
        ytdNoteButtonRetryTimer = null;
      }
      return;
    }

    if (attempts >= maxAttempts) {
      debugLog(
        "[Video Digest Content] Player container not found after retries, giving up",
      );
      if (ytdNoteButtonRetryTimer) {
        clearInterval(ytdNoteButtonRetryTimer);
        ytdNoteButtonRetryTimer = null;
      }
    }
  }

  attempt();
  if (!ytdNoteButton || !ytdNoteButton.isConnected) {
    ytdNoteButtonRetryTimer = setInterval(attempt, 100);
  }
}

// Run init when DOM is ready
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}

// ============================================================
// MESSAGE HANDLING
// ============================================================

/**
 * Listen for messages from the side panel or background script.
 * When they ask for video info, we read it from the page.
 * When they send key moments, we highlight them on the progress bar.
 */
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  debugLog("[Video Digest Content] Received message:", message.action, message);

  if (message.action === "playerCardCommand") {
    const card = playerCard?.session === message.session ? playerCard :
      Array.from(suspendedCards.values()).find(item => item.session === message.session);
    if (sender.id !== chrome.runtime.id || !card) {
      sendResponse({ success: false, error: "This capture has closed." });
      return false;
    }
    if (message.cmd === "close") {
      sendResponse({ success: true });
      dismissPlayerCard(card);
    } else if (message.cmd === "read" || message.cmd === "retry") {
      if (message.cmd === "retry" && card.failed) startPlayerCapture(card);
      card.result.then(sendResponse);
      return true;
    } else {
      sendResponse({ success: false, error: "Unknown card action." });
    }
    return false;
  }

  if (message.action === "playerReady") {
    sendResponse({ ready: true });
    return false;
  }

  if (message.videoId && message.videoId !== YTD_SETTINGS.getWatchVideoId(window.location.href)) {
    sendResponse(null);
    return false;
  }

  if (message.action === "getVideoInfo") {
    // Read video title and channel name from the page
    const displayedId = document.querySelector("ytd-watch-flexy[video-id]")?.getAttribute("video-id");
    if (displayedId && message.videoId && displayedId !== message.videoId) {
      sendResponse(null);
      return false;
    }
    const info = extractVideoInfo();
    debugLog("[Video Digest Content] Returning video info:", info);
    sendResponse(info);
    return false; // Synchronous response
  }

  if (message.action === "highlightMoments") {
    // Key moment markers disabled — chapters are shown in the side panel only.
    sendResponse({ success: true });
    return false;
  }

  if (message.action === "getCurrentTime") {
    // Return the current video playback time (used by auto-scroll)
    const video = findVideo();
    sendResponse({
      currentTime: Math.floor(readPlayerClock(video, "currentTime", ".bpx-player-ctrl-time-current") || 0),
      paused: video ? video.paused : true,
    });
    return false;
  }

  if (message.action === "pauseForNote") {
    const video = findVideo();
    sendResponse({ success: isDisplayedVideo(video, message.videoId) && pauseForNote(video) });
    return false;
  }

  if (message.action === "seekTo") {
    // Jump the video to a specific timestamp
    debugLog("[Video Digest Content] Seeking to:", message.seconds);
    sendResponse({ success: seekToTimestamp(message.seconds) });
    return false;
  }

  if (message.action === "showNoteSavedFeedback") {
    // Show brief feedback that note was saved
    showNoteToast(message.note);
    sendResponse({ success: true });
    return false;
  }

  // Unknown action - still send a response to prevent hanging
  debugLog("[Video Digest Content] Unknown action:", message.action);
  sendResponse({ success: false, error: "Unknown action" });
  return false;
});

// ============================================================
// DIGEST BUTTON INJECTION
// ============================================================

/**
 * Injects a "Digest" button into YouTube's action bar.
 * The button appears next to Share, Save, etc. below the video.
 *
 * When clicked, it opens the Video Digest side panel.
 */
function isVisibleDigestHost(element) {
  if (!element || !element.isConnected) return false;

  const rect = element.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;

  const style = window.getComputedStyle(element);
  return style.display !== "none" && style.visibility !== "hidden";
}

/**
 * YouTube keeps hidden copies of its responsive action toolbar in the DOM.
 * querySelector() can return one of those 0x0 copies before the toolbar the
 * viewer can actually see, so inspect every candidate and resolve the native
 * button group inside the visible action row for the current video.
 */
function findDigestButtonHost() {
  if (bilibiliSite) {
    const hosts = document.querySelectorAll(".video-toolbar-left-main, .video-toolbar-left, #arc_toolbar_report .ops");
    return Array.from(hosts).find(isVisibleDigestHost) || null;
  }
  const primaryActionRows = Array.from(
    document.querySelectorAll("ytd-watch-metadata #actions-inner"),
  );

  for (const actionRow of primaryActionRows) {
    if (!isVisibleDigestHost(actionRow)) continue;

    const visibleButtonGroup = Array.from(
      actionRow.querySelectorAll("#top-level-buttons-computed"),
    ).find(isVisibleDigestHost);
    if (visibleButtonGroup) return visibleButtonGroup;
  }

  const fallbackCandidates = Array.from(
    document.querySelectorAll(
      "ytd-watch-metadata #actions #top-level-buttons-computed, " +
        "ytd-watch-metadata #top-level-buttons-computed, " +
        "#primary #actions #top-level-buttons-computed",
    ),
  );

  return (
    fallbackCandidates.find(
      (candidate) =>
        isVisibleDigestHost(candidate) &&
        (candidate.closest("ytd-watch-metadata") ||
          candidate.closest("#primary")),
    ) || null
  );
}

function createDigestButton() {
  const digestButton = document.createElement("button");
  digestButton.id = "ytd-digest-button";
  digestButton.type = "button";
  digestButton.setAttribute("aria-label", "Open Video Digest");
  digestButton.innerHTML = `
    <span class="ytd-digest-icon" style="font-size: 11px;">▶</span>
    <span class="ytd-digest-label">Digest</span>
  `;

  // Style the button — rounded pill in our terracotta accent, sized to sit
  // comfortably among YouTube's native action buttons.
  digestButton.style.cssText = `
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 0 18px;
    height: 36px;
    border: none;
    border-radius: 18px;
    background: #c8674f;
    color: white;
    font-family: "Roboto", "Arial", sans-serif;
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
    margin-right: 8px;
    transition: background 0.2s, transform 0.1s, box-shadow 0.2s;
    box-shadow: 0 2px 8px rgba(200, 103, 79, 0.3);
    flex: 0 0 auto;
    align-self: center;
    width: max-content;
    min-width: max-content;
    max-width: max-content;
    white-space: nowrap;
  `;

  // Hover effects
  digestButton.addEventListener("mouseenter", () => {
    digestButton.style.background = "#b25742";
    digestButton.style.transform = "scale(1.02)";
  });

  digestButton.addEventListener("mouseleave", () => {
    digestButton.style.background = "#c8674f";
    digestButton.style.transform = "scale(1)";
  });

  return digestButton;
}

// Handle the current DOM node immediately, including one just recreated by
// YouTube or by an older content script whose extension has been unloaded.
async function handlePlayerControlClick(event) {
  const button = event.target.closest?.("#ytd-note-button, #ytd-digest-button");
  if (!button || !chrome.runtime.id || !YTD_SETTINGS.getWatchVideoId(window.location.href)) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  if (button.id === "ytd-note-button") {
    await saveCurrentNote(button);
    return;
  }
  try {
    await chrome.runtime.sendMessage({ action: "openSidePanel" });
  } catch (error) {
    console.error("[Video Digest] Failed to open side panel:", error);
  }
}

/**
 * Reconciles the Digest button with YouTube's currently visible action row.
 * This is intentionally idempotent because YouTube rebuilds its watch page
 * during navigation and at responsive breakpoints.
 */
function injectDigestButton() {
  const existingButtons = Array.from(
    document.querySelectorAll("#ytd-digest-button"),
  );

  if (!YTD_SETTINGS.getWatchVideoId(window.location.href)) {
    existingButtons.forEach((button) => button.remove());
    ytdDigestButton = null;
    return false;
  }

  const actionsContainer = findDigestButtonHost();
  if (!actionsContainer) {
    debugLog("[Video Digest Content] Visible actions container not found yet");
    return false;
  }

  let digestButton = existingButtons.find(
    (button) => button === ytdDigestButton,
  );

  if (!digestButton) {
    // An older observer can still own a button on an open watch page. Adopt
    // the visible node so it does not keep replacing ours after DOM changes.
    digestButton = existingButtons.find((button) => button.parentElement === actionsContainer)
      || createDigestButton();
    ytdDigestButton = digestButton;
  }

  existingButtons.forEach((button) => {
    if (button !== digestButton) button.remove();
  });

  if (digestButton.parentElement !== actionsContainer) {
    // YouTube turns #actions-inner into a vertical flex column at narrow
    // breakpoints. A direct child there stretches into a full-width second
    // row, so keep Digest inside the native horizontal button group and
    // prepend it to preserve visibility when space is limited.
    actionsContainer.insertBefore(digestButton, actionsContainer.firstChild);
  }

  debugLog("[Video Digest Content] Digest button reconciled");
  return true;
}

function scheduleDigestButtonReconciliation(delay = 80) {
  if (digestButtonReconcileTimer) return;

  digestButtonReconcileTimer = setTimeout(() => {
    digestButtonReconcileTimer = null;
    injectDigestButton();
  }, delay);
}

function setupDigestButtonResizeListener() {
  if (digestButtonResizeListenerAdded) return;

  window.addEventListener("resize", () => {
    scheduleDigestButtonReconciliation(120);
  });
  digestButtonResizeListenerAdded = true;
}

/**
 * Sets up a MutationObserver to watch for YouTube's dynamic content changes.
 * When the action buttons container appears (after navigation), we inject our button.
 */
function setupButtonObserver() {
  if (digestButtonObserver) return;

  digestButtonObserver = new MutationObserver(() => {
    // Check if we need to inject the buttons
    if (YTD_SETTINGS.getWatchVideoId(window.location.href)) {
      scheduleDigestButtonReconciliation();
      if (!ytdNoteButton || !ytdNoteButton.isConnected) {
        tryInjectNoteButton();
      }
    }
  });

  // Watch the entire body for changes (YouTube rebuilds large chunks of the DOM)
  digestButtonObserver.observe(document.body, {
    childList: true,
    subtree: true,
  });
}

// ============================================================
// NOTE BUTTON (Overlay on Video Player)
// ============================================================

/**
 * Injects a "Note" button overlay on top of the YouTube video player.
 * The button appears when the mouse enters or moves over the player and hides
 * after the cursor stays still for more than 2 seconds or leaves the player.
 */
function injectNoteButton() {
  // Don't inject if we're not on a video page
  if (!YTD_SETTINGS.getWatchVideoId(window.location.href)) return;

  // Don't inject if button already exists and is properly tracked.
  // If a stale button exists (e.g., from a previous content-script instance),
  // remove it and re-inject so event listeners are attached to the live one.
  const existingButton = document.getElementById("ytd-note-button");
  if (existingButton && ytdNoteButton === existingButton && existingButton.isConnected) return;

  // Find the video player container. YouTube rebuilds this dynamically, so
  // we try the most common selectors.
  const playerContainer = findPlayerContainer();

  if (!playerContainer) {
    debugLog(
      "[Video Digest Content] Player container not found yet, will retry",
    );
    return;
  }

  // Ensure the player container has relative positioning for absolute children
  if (window.getComputedStyle(playerContainer).position === "static") {
    playerContainer.style.position = "relative";
  }

  debugLog("[Video Digest Content] Injecting note button");

  // Create the note button — a soft rounded pill that floats over the player
  const noteButton = existingButton || document.createElement("button");
  noteButton.id = "ytd-note-button";
  noteButton.disabled = false;
  noteButton.innerHTML = `
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" style="margin-right: 7px;">
      <path d="M12 20h9"></path>
      <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path>
    </svg>
    <span>Note</span>
  `;

  // Soft rounded pill in the terracotta accent, with a gentle shadow.
  // Start hidden; visibility is controlled by mouse activity.
  noteButton.style.cssText = `
    position: absolute;
    top: 16px;
    right: 16px;
    z-index: 9999;
    display: flex;
    align-items: center;
    padding: 9px 16px;
    background: #c8674f;
    color: white;
    border: none;
    border-radius: 999px;
    font-family: system-ui, -apple-system, "Roboto", sans-serif;
    font-size: 13px;
    font-weight: 600;
    letter-spacing: 0.2px;
    cursor: pointer;
    transition: opacity 0.18s ease, transform 0.18s ease, background 0.18s ease, box-shadow 0.18s ease;
    opacity: 0;
    pointer-events: none;
    box-shadow: 0 4px 14px rgba(0,0,0,0.3);
  `;

  ytdNoteButton = noteButton;

  // Show button when mouse enters or moves over the player.
  // Hide after 2 seconds of idle or when the mouse leaves.
  playerContainer.addEventListener("mouseenter", () => {
    showNoteButton();
    resetNoteButtonTimer();
  });

  playerContainer.addEventListener("mousemove", () => {
    showNoteButton();
    resetNoteButtonTimer();
  });

  playerContainer.addEventListener("mouseleave", () => {
    clearTimeout(ytdNoteButtonTimer);
    ytdNoteButtonTimer = null;
    hideNoteButton();
  });

  // Hover effect — lift slightly
  noteButton.addEventListener("mouseenter", () => {
    noteButton.style.background = "#b25742";
    noteButton.style.boxShadow = "0 6px 18px rgba(0,0,0,0.35)";
    noteButton.style.transform = "translateY(-1px)";
  });

  noteButton.addEventListener("mouseleave", () => {
    noteButton.style.background = "#c8674f";
    noteButton.style.boxShadow = "0 4px 14px rgba(0,0,0,0.3)";
    noteButton.style.transform = "translateY(0)";
  });

  if (noteButton.parentElement !== playerContainer) playerContainer.appendChild(noteButton);

  debugLog("[Video Digest Content] Note button injected");
}

function showNoteButton() {
  if (!ytdNoteButton) return;
  ytdNoteButton.style.opacity = "1";
  ytdNoteButton.style.pointerEvents = "auto";
}

function hideNoteButton() {
  if (!ytdNoteButton) return;
  ytdNoteButton.style.opacity = "0";
  ytdNoteButton.style.pointerEvents = "none";
}

function resetNoteButtonTimer() {
  clearTimeout(ytdNoteButtonTimer);
  ytdNoteButtonTimer = setTimeout(() => {
    hideNoteButton();
  }, 2000);
}

/**
 * Handles the "n" keyboard shortcut for saving a note.
 * Only triggers on YouTube watch pages and when the user is not typing
 * in an input field.
 */
function handleNoteKeyboardShortcut(e) {
  if (!chrome.runtime.id || e.repeat || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
  if (!YTD_SETTINGS.getWatchVideoId(window.location.href)) return;
  if (e.key !== "n" && e.key !== "N") return;

  // Ignore if the user is typing in an input/textarea/contenteditable
  const active = document.activeElement;
  if (
    active &&
    (active.tagName === "INPUT" ||
      active.tagName === "TEXTAREA" ||
      active.isContentEditable)
  ) {
    return;
  }

  // Prevent YouTube's own "n" shortcut (e.g. next video in playlist)
  e.preventDefault();
  e.stopPropagation();

  // Show brief visual feedback on the button, then save
  showNoteButton();
  resetNoteButtonTimer();
  saveCurrentNote();
}

function readVisibleCaption(video, videoId) {
  const player = video.closest(bilibiliSite ? bilibiliPlayerSelector : "#movie_player, .html5-video-player");
  if (!player || player.matches(".ad-showing, .ad-interrupting")) return "";
  const displayedId = video.closest("ytd-watch-flexy[video-id]")?.getAttribute("video-id");
  if (displayedId && displayedId !== videoId) return "";
  const segments = player.querySelectorAll(bilibiliSite
    ? ".bpx-player-subtitle-wrap .bpx-player-subtitle-item, .bili-subtitle-x-subtitle-panel-text, .bilibili-player-video-subtitle .subtitle-item"
    : ".ytp-caption-window-container .ytp-caption-segment");
  return Array.from(segments)
    .filter((segment) => segment.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }))
    .map((segment) => segment.textContent.trim())
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .slice(0, 3000);
}

function captureVideoFrame(video) {
  const unavailable = (reason) => ({ screenshot: null, screenshotError: reason });
  if (video.localName === "bwp-video") {
    return unavailable("This video decoder cannot share a frame. You can still save a timestamp and your thoughts.");
  }
  if (video.mediaKeys) {
    return unavailable("This video uses protected playback. You can still save a timestamp and your thoughts.");
  }
  if (!video.videoWidth || !video.videoHeight || video.readyState < 2) {
    return unavailable("The video frame is not ready. Play the video and open a new note to capture it.");
  }
  try {
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.82, 0.65, 0.45]) {
      const image = canvas.toDataURL("image/jpeg", quality);
      if (image.startsWith("data:image/jpeg;base64,") && image.length <= 700000) {
        return { screenshot: image, screenshotError: "" };
      }
    }
    return unavailable("This frame could not be compressed. You can still save your note.");
  } catch {
    return unavailable("The player blocked access to this frame. You can still save a timestamp and your thoughts.");
  }
}

/**
 * Captures the current timestamp and saves it as a note.
 */
async function saveCurrentNote(noteButton = ytdNoteButton) {
  const videoId = YTD_SETTINGS.getWatchVideoId(window.location.href);
  if (bilibiliSite) reconcileBilibiliCard(videoId);
  if (playerCard?.frame) {
    if (!playerCard.frame.isConnected) syncPlayerCard();
    playerCard.frame.focus();
    return;
  }
  if (noteButton?.disabled) return;
  const video = findVideo();
  if (!isDisplayedVideo(video, videoId)) return;
  const time = readPlayerClock(video, "currentTime", ".bpx-player-ctrl-time-current");
  if (time === null) {
    showNoteToast(null, "The player time is not available yet. Play the video and try again.");
    return;
  }
  const playbackTime = Math.max(0, Math.floor(time));
  pauseForNote(video);
  const frameCapture = captureVideoFrame(video);
  const videoInfo = extractVideoInfo();
  const visibleCaption = readVisibleCaption(video, videoId);
  const session = crypto.randomUUID();
  const card = {
    session, noteButton, frameCapture, screenshotSeconds: playbackTime,
    capture: {
      action: "saveNote", captureId: crypto.randomUUID(), videoId,
      // Capture what the viewer heard just before reaching for Note.
      timestamp: bilibiliSite ? playbackTime : Math.max(0, playbackTime - 3),
      playbackSeconds: time,
      videoTitle: videoInfo.title, channelName: videoInfo.channelName,
      ...(visibleCaption && { visibleCaption, visibleCaptionTimestamp: playbackTime }),
    },
  };
  playerCard = card;
  startPlayerCapture(card);
  try {
    mountPlayerCard(card);
  } catch (error) {
    card.frame?.remove();
    card.frame = null;
    console.warn("[Video Digest] Could not open note editor:", error);
  }
  const outcome = await card.result;
  if (!card.frame) {
    if (playerCard === card) playerCard = null;
    try {
      showNoteToast(outcome.note, outcome.error);
    } catch (error) {
      console.warn("[Video Digest] Could not display note feedback:", error);
    }
  }
}

function startPlayerCapture(card) {
  const request = ++playerButtonRequest;
  const button = card.noteButton;
  const label = button?.querySelector("span");
  if (label) {
    button.disabled = true;
    label.textContent = "SAVING...";
  }
  card.failed = false;
  card.result = (async () => {
    let result;
    try {
      const response = await chrome.runtime.sendMessage(card.capture);
      if (!response?.success || !response.note) {
        throw new Error(response?.message || response?.error || "Could not save this excerpt. Try again.");
      }
      result = { success: true, note: response.note, ...card.frameCapture, screenshotSeconds: card.screenshotSeconds };
    } catch (error) {
      const message = /extension context invalidated/i.test(error.message)
        ? `Refresh this ${bilibiliSite ? "Bilibili" : "YouTube"} tab, then save the note again.`
        : error.message || "Could not save this excerpt. Try again.";
      card.failed = true;
      result = { success: false, error: message };
    }
    if (label && request === playerButtonRequest) {
      label.textContent = result.success ? "SAVED" : "TRY AGAIN";
      button.title = result.error || "";
      button.style.background = result.success ? "#7c8b6f" : "#c8674f";
      setTimeout(() => {
        if (request !== playerButtonRequest) return;
        label.textContent = "Note";
        button.style.background = "#c8674f";
        button.disabled = false;
      }, 1200);
    }
    return result;
  })();
}

function mountPlayerCard(card) {
  const frame = document.createElement("iframe");
  frame.id = "ytd-note-card";
  frame.title = "Edit Video Digest note";
  frame.popover = "manual";
  frame.src = chrome.runtime.getURL("note-card.html");
  // Deliver only a routing token to this specific extension frame. The host
  // cannot recover the token by inspecting the iframe element or its URL.
  frame.addEventListener("load", () => {
    const origin = chrome.runtime.getURL("").slice(0, -1);
    frame.contentWindow.postMessage({ type: "ytd-open-note", session: card.session }, origin);
  });
  frame.style.cssText = `
    position: fixed; inset: auto; margin: 0; padding: 0;
    width: min(370px, calc(100vw - 24px)); height: min(465px, calc(100vh - 24px));
    max-width: none; max-height: none; box-sizing: border-box;
    border: 1px solid #ddd4c4; border-radius: 14px; background: #fff;
    box-shadow: 0 12px 40px rgba(30, 24, 16, .28); z-index: 2147483647;
  `;
  card.frame = frame;
  (document.fullscreenElement || document.body).appendChild(frame);
  frame.showPopover();
  positionPlayerCard();
  window.addEventListener("resize", positionPlayerCard);
  window.addEventListener("scroll", positionPlayerCard, true);
  document.addEventListener("fullscreenchange", syncPlayerCard);
  frame.focus();
}

function positionPlayerCard() {
  const frame = playerCard?.frame;
  if (!frame?.isConnected) return;
  const anchor = ytdNoteButton?.getBoundingClientRect();
  const width = frame.offsetWidth;
  const height = frame.offsetHeight;
  const right = anchor?.width ? anchor.right : window.innerWidth - 12;
  const below = anchor?.height ? anchor.bottom + 8 : 12;
  frame.style.left = Math.max(12, Math.min(window.innerWidth - width - 12, right - width)) + "px";
  frame.style.top = Math.max(12, Math.min(window.innerHeight - height - 12, below)) + "px";
}

function syncPlayerCard() {
  const frame = playerCard?.frame;
  if (!frame) return;
  // An iframe outside the fullscreen subtree can paint but cannot receive
  // pointer events. moveBefore preserves its document on recent Chrome.
  // Older versions restore the draft in the iframe after reparenting.
  if (frame.isConnected) frame.hidePopover();
  const parent = document.fullscreenElement || document.body;
  if (frame.parentElement !== parent) {
    if (parent.moveBefore && frame.isConnected) parent.moveBefore(frame, null);
    else parent.appendChild(frame);
  }
  if (YTD_SETTINGS.getWatchVideoId(window.location.href)) {
    frame.showPopover();
    positionPlayerCard();
  }
}

// Bilibili switches parts without leaving the document. Keep the old editor's
// private iframe alive so that unsaved text survives a round trip to another part.
function reconcileBilibiliCard(videoId) {
  if (playerCard && playerCard.capture.videoId !== videoId) {
    const previous = playerCard;
    if (previous.frame) {
      if (previous.frame.isConnected) previous.frame.hidePopover();
      previous.frame.id = "";
      suspendedCards.set(previous.capture.videoId, previous);
    }
    playerCard = null;
    playerButtonRequest++;
    if (ytdNoteButton) {
      ytdNoteButton.disabled = false;
      const label = ytdNoteButton.querySelector("span");
      if (label) label.textContent = "Note";
      ytdNoteButton.style.background = "#c8674f";
    }
  }
  if (!playerCard && suspendedCards.has(videoId)) {
    playerCard = suspendedCards.get(videoId);
    suspendedCards.delete(videoId);
    playerCard.frame.id = "ytd-note-card";
    syncPlayerCard();
  }
}

function dismissPlayerCard(card) {
  const active = card === playerCard;
  if (active) playerCard = null;
  else suspendedCards.delete(card.capture.videoId);
  if (!playerCard && !suspendedCards.size) {
    window.removeEventListener("resize", positionPlayerCard);
    window.removeEventListener("scroll", positionPlayerCard, true);
    document.removeEventListener("fullscreenchange", syncPlayerCard);
  }
  card.frame?.remove();
  if (active && card.noteButton?.isConnected) {
    card.noteButton.disabled = false;
    card.noteButton.focus({ preventScroll: true });
  }
}

/**
 * Shows the saved passage or the reason the player could not save it.
 */
function showNoteToast(note, failure) {
  // Remove existing toast
  const existing = document.getElementById("ytd-note-toast");
  if (existing) existing.remove();

  const toast = document.createElement("div");
  toast.id = "ytd-note-toast";
  toast.setAttribute("role", failure ? "alert" : "status");
  if (failure) {
    toast.textContent = "Note could not be saved. " + failure;
  } else {
    toast.innerHTML = `
    <div style="font-weight: 700; margin-bottom: 6px; color: #c8674f;">📝 Note saved</div>
    <div style="font-size: 12px; color: #6b6258; margin-bottom: 8px;">${escapeHtmlForContent(note.timestamp)} — ${escapeHtmlForContent(note.videoTitle)}</div>
    <div style="font-size: 13px; line-height: 1.55; color: #2e2a24;">"${escapeHtmlForContent(note.text)}"</div>
    <div style="margin-top: 4px; font-size: 11px;">
      <a href="${escapeHtmlForContent(note.timestampedUrl)}" style="color: #c8674f; font-weight: 600; text-decoration: none;">🔗 Copy link</a>
    </div>
    `;
    toast.querySelector("a").addEventListener("click", async (e) => {
      e.preventDefault();
      try {
        await navigator.clipboard.writeText(note.timestampedUrl);
        e.target.textContent = "✓ Copied!";
      } catch (err) {
        console.error("Copy failed:", err);
      }
    });
  }

  toast.style.cssText = `
    position: fixed;
    bottom: 20px;
    right: 20px;
    z-index: 999999;
    background: #ffffff;
    color: #2e2a24;
    border: 1px solid #ece5d9;
    border-radius: 14px;
    padding: 16px 20px;
    max-width: 350px;
    box-shadow: 0 12px 32px rgba(50, 42, 32, 0.2);
    font-family: system-ui, -apple-system, "Roboto", sans-serif;
    animation: ytdSlideIn 0.3s ease;
  `;

  // Add animation keyframes
  const style = document.createElement("style");
  style.textContent = `
    @keyframes ytdSlideIn {
      from { transform: translateX(100%); opacity: 0; }
      to { transform: translateX(0); opacity: 1; }
    }
  `;
  document.head.appendChild(style);

  document.body.appendChild(toast);

  // Auto-dismiss after 5 seconds
  setTimeout(() => {
    toast.style.animation = "ytdSlideIn 0.3s ease reverse";
    setTimeout(() => {
      toast.remove();
      style.remove();
    }, 300);
  }, 5000);
}

// ============================================================
// VIDEO INFO EXTRACTION
// ============================================================

/**
 * Reads the video title, channel name, and description directly from YouTube's page.
 * These are just sitting in the HTML — we grab them from the DOM elements.
 */
function extractVideoInfo() {
  if (bilibiliSite) {
    const title = document.querySelector("h1.video-title, #viewbox_report h1, h1")?.textContent.trim() ||
      document.title.replace(/\s*[_-]\s*哔哩哔哩.*$/, "").trim();
    const part = document.querySelector("#multi_page .list-box li.on .part")?.textContent.trim();
    return {
      title: part && part !== title ? `${title} · ${part}` : title,
      channelName: document.querySelector(".up-info-container .up-name, #v_upinfo .username, .up-name")?.textContent.trim() || "",
      duration: readPlayerClock(findVideo(), "duration", ".bpx-player-ctrl-time-duration") || 0,
      description: document.querySelector("#v_desc .desc-info-text")?.textContent.trim() || "",
    };
  }
  // The video title is in an h1 element inside the #title container
  const titleElement = document.querySelector(
    "h1.ytd-watch-metadata yt-formatted-string, #title h1 yt-formatted-string",
  );

  // The channel name is in the channel info section
  const channelElement = document.querySelector(
    "#channel-name yt-formatted-string a, ytd-channel-name yt-formatted-string a",
  );

  // Video duration from the video element
  const videoElement = document.querySelector("video.html5-main-video");

  // Video description — YouTube has this in a few possible places
  const descriptionElement = document.querySelector(
    "#description-inner, " +
      "ytd-watch-metadata #description yt-attributed-string, " +
      "#description yt-formatted-string, " +
      "ytd-expander#description yt-attributed-string",
  );

  return {
    title: titleElement?.textContent?.trim() || "",
    channelName: channelElement?.textContent?.trim() || "",
    duration: videoElement?.duration || 0,
    description: descriptionElement?.textContent?.trim() || "",
  };
}

// ============================================================
// PROGRESS BAR KEY MOMENTS
// ============================================================

/**
 * Adds colored marker dots to YouTube's video progress bar
 * at the positions of key moments identified by the AI provider.
 *
 * How it works:
 * - YouTube's progress bar is a <div> element with a known class
 * - We calculate each moment's position as a percentage of total duration
 * - We inject small colored <div> elements at those positions
 * - The markers are absolutely positioned on top of the progress bar
 *
 * This is a "bonus feature" — it gives you a visual preview
 * of where the good stuff is in the video.
 */
function highlightKeyMoments(moments, videoDuration) {
  // Disabled: no timeline markers. Chapters live only in the side panel.
  return;
}

// ============================================================
// SEEK TO TIMESTAMP
// ============================================================

/**
 * Jumps the YouTube video to a specific timestamp (in seconds).
 * This is called when the user clicks a timestamp in the side panel.
 *
 * We simply set the video element's .currentTime property,
 * which is the standard HTML5 way to seek in a video.
 */
function seekToTimestamp(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return false;
  const video = findVideo();
  if (!video) return false;
  if (bilibiliSite && !Number.isFinite(video.currentTime)) {
    const videoId = YTD_SETTINGS.getWatchVideoId(window.location.href);
    if (!videoId) return false;
    window.location.assign(YTD_SETTINGS.timestampedVideoUrl(videoId, seconds));
    return true;
  }
  video.currentTime = seconds;
  // Also play the video if it's paused
  if (video.paused) {
    video.play?.()?.catch(() => {}); // Ignore autoplay errors
  }
  return true;
}

function escapeHtmlForContent(text) {
  const div = document.createElement("div");
  div.textContent = text || "";
  return div.innerHTML;
}

// ============================================================
// PAGE NAVIGATION DETECTION
// ============================================================

/**
 * YouTube is a "Single Page Application" (SPA). This means when you
 * click on a new video, the page doesn't fully reload — YouTube
 * dynamically swaps out the content. So our content script stays alive
 * but needs to detect when the video changes.
 *
 * We watch for URL changes using the `yt-navigate-finish` event,
 * which YouTube fires after navigation completes. When that happens,
 * we clean up old markers and re-inject the button.
 */
document.addEventListener("yt-navigate-finish", () => {
  syncPlayerCard();
  // Clean up old key moment markers when navigating to a new video
  const existingMarkers = document.querySelectorAll(".ytd-key-moment-markers");
  existingMarkers.forEach((m) => m.remove());

  // Remove old buttons (they will be re-injected for the new video)
  document
    .querySelectorAll("#ytd-digest-button")
    .forEach((button) => button.remove());
  ytdDigestButton = null;
  if (digestButtonReconcileTimer) {
    clearTimeout(digestButtonReconcileTimer);
    digestButtonReconcileTimer = null;
  }

  const existingNoteButton = document.getElementById("ytd-note-button");
  if (existingNoteButton) existingNoteButton.remove();

  // Reset note button state
  ytdNoteButton = null;
  clearTimeout(ytdNoteButtonTimer);
  ytdNoteButtonTimer = null;
  if (ytdNoteButtonRetryTimer) {
    clearInterval(ytdNoteButtonRetryTimer);
    ytdNoteButtonRetryTimer = null;
  }

  // Remove any toasts
  const existingToast = document.getElementById("ytd-note-toast");
  if (existingToast) existingToast.remove();

  // Re-inject buttons for the new video (with a small delay for YouTube to render)
  setTimeout(() => {
    scheduleDigestButtonReconciliation(0);
    tryInjectNoteButton();
  }, 500);
});
