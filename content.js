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
let digestButtonHovered = false;
let noteButtonState = "idle";
let noteButtonHovered = false;

const VISTILL_MARK_SVG = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path fill-rule="evenodd" clip-rule="evenodd" d="M2.5 2.5C2.5 1.67 3.17 1 4 1H8.75V4.4C8.75 5.01 9.24 5.5 9.85 5.5H13.5V13.5C13.5 14.33 12.83 15 12 15H4C3.17 15 2.5 14.33 2.5 13.5V2.5ZM6.1 6.75C6.1 6.32 6.57 6.05 6.94 6.27L10.7 8.52C11.06 8.74 11.06 9.26 10.7 9.48L6.94 11.73C6.57 11.95 6.1 11.68 6.1 11.25V6.75Z" fill="currentColor"/><path d="M9.95 1.1L13.4 4.55H10.45C10.17 4.55 9.95 4.33 9.95 4.05V1.1Z" fill="currentColor"/></svg>`;

const FALLBACK_PALETTES = {
  light: {
    bg: "#f7f3ec",
    surface: "#ffffff",
    surfaceRaised: "#fbf8f3",
    surfaceOverlay: "#ffffff",
    border: "#e6dfd3",
    borderStrong: "#948979",
    text: "#2c2822",
    textSecondary: "#5c5349",
    textMuted: "#6e655b",
    accentFill: "#b5563f",
    accentFillHover: "#9d4732",
    onAccent: "#ffffff",
    accentInk: "#984430",
    accentSubtle: "#f6e8e3",
    sageFill: "#4f6346",
    onSage: "#ffffff",
    danger: "#a62e2e",
    shadowMd: "0 6px 20px rgba(58, 46, 32, 0.16)",
    shadowLg: "0 16px 40px rgba(44, 34, 24, 0.24)",
  },
  dark: {
    bg: "#181613",
    surface: "#221f1b",
    surfaceRaised: "#2b2722",
    surfaceOverlay: "#302b25",
    border: "#36312a",
    borderStrong: "#7c7265",
    text: "#f1ece4",
    textSecondary: "#c0b6a8",
    textMuted: "#9c9284",
    accentFill: "#d97b62",
    accentFillHover: "#e38c75",
    onAccent: "#181613",
    accentInk: "#eba08b",
    accentSubtle: "#3a251f",
    sageFill: "#8ea883",
    onSage: "#181613",
    danger: "#f08686",
    shadowMd: "0 8px 24px rgba(0, 0, 0, 0.45)",
    shadowLg: "0 18px 48px rgba(0, 0, 0, 0.58)",
  },
};

const NOTE_BUTTON_STATES = {
  idle: {
    background: "rgba(24, 22, 19, 0.78)",
    hoverBackground: "rgba(24, 22, 19, 0.92)",
    borderColor: "rgba(217, 123, 98, 0.45)",
    hoverBorderColor: "rgba(217, 123, 98, 0.85)",
    color: "#f1ece4",
  },
  saving: {
    background: "rgba(24, 22, 19, 0.86)",
    hoverBackground: "rgba(24, 22, 19, 0.86)",
    borderColor: "rgba(217, 123, 98, 0.65)",
    hoverBorderColor: "rgba(217, 123, 98, 0.65)",
    color: "#f1ece4",
  },
  saved: {
    background: "rgba(79, 99, 70, 0.92)",
    hoverBackground: "rgba(79, 99, 70, 0.92)",
    borderColor: "rgba(142, 168, 131, 0.75)",
    hoverBorderColor: "rgba(142, 168, 131, 0.75)",
    color: "#ffffff",
  },
  retry: {
    background: "rgba(181, 86, 63, 0.92)",
    hoverBackground: "rgba(157, 71, 50, 0.96)",
    borderColor: "rgba(217, 123, 98, 0.85)",
    hoverBorderColor: "rgba(227, 140, 117, 0.95)",
    color: "#ffffff",
  },
};

function uiHelper() {
  return typeof VISTILL_UI !== "undefined" ? VISTILL_UI : null;
}

function uiT(key, fallback, params) {
  const ui = uiHelper();
  return ui ? ui.t("en", key, params) : fallback;
}

function parseRgbLuminanceFallback(color) {
  const match = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/.exec(
    String(color || "").trim(),
  );
  if (!match) return null;
  if (match[4] !== undefined && Number(match[4]) === 0) return null;
  const [r, g, b] = [Number(match[1]), Number(match[2]), Number(match[3])];
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

function isPageDarkMode() {
  const ui = uiHelper();
  if (ui && typeof ui.detectPageDarkMode === "function") {
    return ui.detectPageDarkMode(document, window);
  }
  try {
    const root = document?.documentElement;
    if (root?.hasAttribute?.("dark")) return true;
    if (root?.getAttribute?.("data-theme") === "dark") return true;
    if (document?.querySelector?.("ytd-app[dark], html.dark, body.dark")) return true;
    if (document?.body && typeof window?.getComputedStyle === "function") {
      const bg = window.getComputedStyle(document.body)?.backgroundColor;
      const lum = parseRgbLuminanceFallback(bg);
      if (lum !== null) return lum < 0.35;
    }
  } catch {
    // Fall through to media query check.
  }
  try {
    return Boolean(window?.matchMedia?.("(prefers-color-scheme: dark)")?.matches);
  } catch {
    return false;
  }
}

function getContentPalette(pageDark = isPageDarkMode()) {
  const ui = uiHelper();
  if (ui && typeof ui.getPalette === "function") {
    return ui.getPalette("auto", { pageDark });
  }
  return pageDark ? FALLBACK_PALETTES.dark : FALLBACK_PALETTES.light;
}

function applyDigestButtonTheme(button) {
  if (!button) return;
  const palette = getContentPalette();
  button.style.background = digestButtonHovered ? palette.accentFillHover : palette.accentFill;
  button.style.color = palette.onAccent;
}

function applyNoteButtonStyle(button, state = noteButtonState) {
  noteButtonState = state;
  if (!button) return;
  const spec = NOTE_BUTTON_STATES[state] || NOTE_BUTTON_STATES.idle;
  button.style.background = noteButtonHovered ? spec.hoverBackground : spec.background;
  button.style.borderColor = noteButtonHovered ? spec.hoverBorderColor : spec.borderColor;
  button.style.color = spec.color;
  button.style.transform = noteButtonHovered && state !== "saving" ? "translateY(-1px)" : "translateY(0)";
}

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
        "[Vistill] Player container not found after retries, giving up",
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
  debugLog("[Vistill] Received message:", message.action, message);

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
    } else if (message.cmd === "identify") {
      sendResponse({ success: true, noteId: "note_" + card.capture.captureId });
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
    debugLog("[Vistill] Returning video info:", info);
    sendResponse(info);
    return false; // Synchronous response
  }

  if (message.action === "highlightMoments") {
    // Key moment markers disabled; chapters are shown in the side panel only.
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
    debugLog("[Vistill] Seeking to:", message.seconds);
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
  debugLog("[Vistill] Unknown action:", message.action);
  sendResponse({ success: false, error: "Unknown action" });
  return false;
});

// ============================================================
// DIGEST BUTTON INJECTION
// ============================================================

/**
 * Injects the Vistill button into YouTube's action bar or Bilibili's video toolbar.
 * When clicked, it opens the Vistill side panel.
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
  digestButton.setAttribute("aria-label", uiT("digestButtonAriaLabel", "Open Vistill"));
  const label = uiT("digestButtonLabel", "Vistill");
  digestButton.innerHTML = `${VISTILL_MARK_SVG}<span class="ytd-digest-label">${escapeHtmlForContent(label)}</span>`;

  const palette = getContentPalette();
  const geometry = bilibiliSite
    ? {
        gap: "5px",
        padding: "0 10px",
        height: "28px",
        borderRadius: "7px",
        fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif',
        fontSize: "12.5px",
        marginRight: "12px",
      }
    : {
        gap: "7px",
        padding: "0 16px",
        height: "36px",
        borderRadius: "18px",
        fontFamily: '"Roboto", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
        fontSize: "14px",
        marginRight: "8px",
      };

  // Platform-matched toolbar control without drop shadow so it integrates cleanly
  // into YouTube's action row and Bilibili's compact video toolbar.
  digestButton.style.cssText = `
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: ${geometry.gap};
    padding: ${geometry.padding};
    height: ${geometry.height};
    border: none;
    border-radius: ${geometry.borderRadius};
    background: ${palette.accentFill};
    color: ${palette.onAccent};
    font-family: ${geometry.fontFamily};
    font-size: ${geometry.fontSize};
    font-weight: 600;
    line-height: 1;
    letter-spacing: -0.01em;
    cursor: pointer;
    margin-right: ${geometry.marginRight};
    transition: background 0.18s ease, color 0.18s ease, transform 0.1s ease;
    flex: 0 0 auto;
    align-self: center;
    width: max-content;
    min-width: max-content;
    max-width: max-content;
    white-space: nowrap;
  `;

  digestButtonHovered = false;

  digestButton.addEventListener("mouseenter", () => {
    digestButtonHovered = true;
    applyDigestButtonTheme(digestButton);
    digestButton.style.transform = "scale(1.02)";
  });

  digestButton.addEventListener("mouseleave", () => {
    digestButtonHovered = false;
    applyDigestButtonTheme(digestButton);
    digestButton.style.transform = "scale(1)";
  });

  return digestButton;
}

// Only handle user input on a control created and tracked by this script.
async function handlePlayerControlClick(event) {
  if (!event.isTrusted) return;
  const button = event.target.closest?.("#ytd-note-button, #ytd-digest-button");
  if (!button || (button !== ytdNoteButton && button !== ytdDigestButton) ||
      !chrome.runtime.id || !YTD_SETTINGS.getWatchVideoId(window.location.href)) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  if (button.id === "ytd-note-button") {
    await saveCurrentNote(button);
    return;
  }
  try {
    await chrome.runtime.sendMessage({ action: "openSidePanel" });
  } catch (error) {
    console.error("[Vistill] Failed to open side panel:", error);
  }
}

/**
 * Reconciles the Vistill button with YouTube's currently visible action row.
 * This is intentionally idempotent because YouTube rebuilds its watch page
 * during navigation and at responsive breakpoints.
 */
function injectDigestButton() {
  if (!chrome.runtime.id) return false;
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
    debugLog("[Vistill] Visible actions container not found yet");
    return false;
  }

  const digestButton = ytdDigestButton || createDigestButton();
  ytdDigestButton = digestButton;
  applyDigestButtonTheme(digestButton);

  existingButtons.forEach((button) => {
    if (button !== digestButton) button.remove();
  });

  if (digestButton.parentElement !== actionsContainer) {
    // YouTube turns #actions-inner into a vertical flex column at narrow
    // breakpoints. A direct child there stretches into a full-width second
    // row, so keep Vistill inside the native horizontal button group and
    // prepend it to preserve visibility when space is limited.
    actionsContainer.insertBefore(digestButton, actionsContainer.firstChild);
  }

  debugLog("[Vistill] Digest button reconciled");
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
  if (!chrome.runtime.id || !YTD_SETTINGS.getWatchVideoId(window.location.href)) return;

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
      "[Vistill] Player container not found yet, will retry",
    );
    return;
  }

  // Ensure the player container has relative positioning for absolute children
  if (window.getComputedStyle(playerContainer).position === "static") {
    playerContainer.style.position = "relative";
  }

  debugLog("[Vistill] Injecting note button");

  // Create the note button as a sleek dark translucent scrim pill over the player
  existingButton?.remove();
  const noteButton = document.createElement("button");
  noteButton.type = "button";
  noteButton.id = "ytd-note-button";
  noteButton.disabled = false;
  noteButtonState = "idle";
  noteButtonHovered = false;
  noteButton.innerHTML = `
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M12 20h9"></path>
      <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path>
    </svg>
    <span>${escapeHtmlForContent(uiT("playerNoteLabel", "Note"))}</span>
  `;

  // Translucent scrim pill with subtle warm terracotta edge and blur.
  // Start hidden; visibility is controlled by mouse activity.
  noteButton.style.cssText = `
    position: absolute;
    top: 16px;
    right: 16px;
    z-index: 9999;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 8px 14px;
    background: rgba(24, 22, 19, 0.78);
    color: #f1ece4;
    border: 1px solid rgba(217, 123, 98, 0.45);
    border-radius: 999px;
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
    font-family: system-ui, -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
    font-size: 13px;
    font-weight: 600;
    letter-spacing: 0.01em;
    line-height: 1.2;
    white-space: nowrap;
    cursor: pointer;
    transition: opacity 0.18s ease, transform 0.18s ease, background 0.18s ease, border-color 0.18s ease, box-shadow 0.18s ease;
    opacity: 0;
    pointer-events: none;
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.28);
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

  // Hover effect: deepen scrim and lift slightly
  noteButton.addEventListener("mouseenter", () => {
    noteButtonHovered = true;
    applyNoteButtonStyle(noteButton);
    noteButton.style.boxShadow = "0 6px 18px rgba(0, 0, 0, 0.36)";
  });

  noteButton.addEventListener("mouseleave", () => {
    noteButtonHovered = false;
    applyNoteButtonStyle(noteButton);
    noteButton.style.boxShadow = "0 4px 14px rgba(0, 0, 0, 0.28)";
  });

  if (noteButton.parentElement !== playerContainer) playerContainer.appendChild(noteButton);

  debugLog("[Vistill] Note button injected");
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
  if (!e.isTrusted || !chrome.runtime.id || e.repeat || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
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
    return unavailable(uiT("frameErrorDecoder", "This video decoder cannot share a frame. You can still save a timestamp and your thoughts."));
  }
  if (video.mediaKeys) {
    return unavailable(uiT("frameErrorProtected", "This video uses protected playback. You can still save a timestamp and your thoughts."));
  }
  if (!video.videoWidth || !video.videoHeight || video.readyState < 2) {
    return unavailable(uiT("frameErrorNotReady", "The video frame is not ready. Play the video and open a new note to capture it."));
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
    return unavailable(uiT("frameErrorCompress", "This frame could not be compressed. You can still save your note."));
  } catch {
    return unavailable(uiT("frameErrorBlocked", "The player blocked access to this frame. You can still save a timestamp and your thoughts."));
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
    showNoteToast(null, uiT("toastPlayerTimeUnavailable", "The player time is not available yet. Play the video and try again."));
    return;
  }
  const playbackTime = Math.max(0, Math.floor(time));
  pauseForNote(video);
  const frameCapture = captureVideoFrame(video);
  const videoInfo = extractVideoInfo();
  const visibleCaption = readVisibleCaption(video, videoId);
  const session = crypto.randomUUID();
  const card = {
    session, draftId: crypto.randomUUID(), noteButton, frameCapture, screenshotSeconds: playbackTime,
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
    console.warn("[Vistill] Could not open note editor:", error);
  }
  const outcome = await card.result;
  if (!card.frame) {
    if (playerCard === card) playerCard = null;
    try {
      showNoteToast(outcome.note, outcome.error);
    } catch (error) {
      console.warn("[Vistill] Could not display note feedback:", error);
    }
  }
}

function startPlayerCapture(card) {
  const request = ++playerButtonRequest;
  const button = card.noteButton;
  const label = button?.querySelector("span");
  if (label) {
    button.disabled = true;
    label.textContent = uiT("playerNoteSaving", "Saving...");
    applyNoteButtonStyle(button, "saving");
  }
  card.failed = false;
  card.result = (async () => {
    let result;
    try {
      const response = await chrome.runtime.sendMessage(card.capture);
      if (!response?.success || !response.note) {
        throw new Error(response?.message || response?.error || uiT("couldNotSaveExcerpt", "Could not save the excerpt. Try again."));
      }
      result = { success: true, note: response.note, ...card.frameCapture, screenshotSeconds: card.screenshotSeconds };
    } catch (error) {
      const site = bilibiliSite ? "Bilibili" : "YouTube";
      const message = /extension context invalidated/i.test(error.message)
        ? uiT("toastRefreshTab", `Refresh this ${site} tab, then save the note again.`, { site })
        : error.message || uiT("couldNotSaveExcerpt", "Could not save the excerpt. Try again.");
      card.failed = true;
      result = { success: false, error: message };
    }
    if (label && request === playerButtonRequest) {
      label.textContent = result.success
        ? uiT("playerNoteSaved", "Saved")
        : uiT("playerNoteRetry", "Try again");
      button.title = result.error || "";
      applyNoteButtonStyle(button, result.success ? "saved" : "retry");
      setTimeout(() => {
        if (request !== playerButtonRequest) return;
        label.textContent = uiT("playerNoteLabel", "Note");
        applyNoteButtonStyle(button, "idle");
        button.disabled = false;
      }, 1200);
    }
    return result;
  })();
}

function mountPlayerCard(card) {
  const frame = document.createElement("iframe");
  frame.id = "ytd-note-card";
  frame.title = uiT("noteCardPageTitle", "Edit Vistill note");
  frame.popover = "manual";
  frame.src = chrome.runtime.getURL("note-card.html");
  const pageDark = isPageDarkMode();
  const palette = getContentPalette(pageDark);
  // Send the private routing token, separate draft key, and detected page theme.
  // None are exposed in the host DOM or the frame URL.
  frame.addEventListener("load", () => {
    const origin = chrome.runtime.getURL("").slice(0, -1);
    frame.contentWindow.postMessage(
      { type: "ytd-open-note", session: card.session, draftId: card.draftId, pageDark: isPageDarkMode() },
      origin,
    );
  });
  frame.style.cssText = `
    position: fixed; inset: auto; margin: 0; padding: 0;
    width: min(370px, calc(100vw - 24px)); height: min(465px, calc(100vh - 24px));
    max-width: none; max-height: none; box-sizing: border-box;
    border: 1px solid ${palette.border}; border-radius: 16px; background: ${palette.surface};
    box-shadow: ${palette.shadowLg}; z-index: 2147483647;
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
      if (label) label.textContent = uiT("playerNoteLabel", "Note");
      applyNoteButtonStyle(ytdNoteButton, "idle");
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

  const palette = getContentPalette(isPageDarkMode());
  const toast = document.createElement("div");
  toast.id = "ytd-note-toast";
  toast.setAttribute("role", failure ? "alert" : "status");
  if (failure) {
    toast.textContent = uiT("toastNoteFailed", "Note could not be saved. " + failure, { reason: failure });
  } else {
    const savedHeading = escapeHtmlForContent(uiT("toastNoteSaved", "Note saved"));
    const copyLinkLabel = escapeHtmlForContent(uiT("toastCopyLink", "Copy link"));
    toast.innerHTML = `
    <div style="font-weight: 700; font-size: 13px; margin-bottom: 6px; color: ${palette.accentInk};">${savedHeading}</div>
    <div style="display: flex; align-items: center; gap: 6px; font-size: 12px; color: ${palette.textSecondary}; margin-bottom: 8px;">
      <span style="flex: none; font-family: ui-monospace, 'SF Mono', 'Menlo', 'Consolas', monospace; font-size: 11px; font-weight: 600; color: ${palette.accentInk}; background: ${palette.accentSubtle}; padding: 1px 7px; border-radius: 999px;">${escapeHtmlForContent(note.timestamp)}</span>
      <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${escapeHtmlForContent(note.videoTitle)}</span>
    </div>
    <div style="font-size: 13px; line-height: 1.55; color: ${palette.text}; border-left: 3px solid ${palette.accentFill}; padding-left: 10px;">"${escapeHtmlForContent(note.text)}"</div>
    <div style="margin-top: 8px; font-size: 11.5px;">
      <a href="${escapeHtmlForContent(note.timestampedUrl)}" style="color: ${palette.accentInk}; font-weight: 600; text-decoration: none;">${copyLinkLabel}</a>
    </div>
    `;
    toast.querySelector("a").addEventListener("click", async (e) => {
      e.preventDefault();
      try {
        await navigator.clipboard.writeText(note.timestampedUrl);
        e.target.textContent = uiT("copied", "Copied");
      } catch (err) {
        console.error("[Vistill] Copy failed:", err);
      }
    });
  }

  toast.style.cssText = `
    position: fixed;
    bottom: 20px;
    right: 20px;
    z-index: 999999;
    background: ${palette.surfaceOverlay || palette.surface};
    color: ${palette.text};
    border: 1px solid ${palette.border};
    ${failure ? `border-left: 3px solid ${palette.danger};` : ""}
    border-radius: 16px;
    padding: 14px 18px;
    max-width: 350px;
    box-shadow: ${palette.shadowLg};
    font-family: system-ui, -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
    font-size: 13px;
    line-height: 1.5;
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
 * These are available in the HTML and read directly from the DOM elements.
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

  // Video description can live in a few possible places on YouTube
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
 * Legacy placeholder for progress bar markers.
 * Chapters live only in the side panel.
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
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// ============================================================
// PAGE NAVIGATION DETECTION
// ============================================================

/**
 * YouTube is a "Single Page Application" (SPA). When you click on a new
 * video, the page does not fully reload; YouTube dynamically swaps out the
 * content. Our content script stays alive and detects video changes via
 * `yt-navigate-finish`, then cleans up old controls and re-injects them.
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
  digestButtonHovered = false;
  if (digestButtonReconcileTimer) {
    clearTimeout(digestButtonReconcileTimer);
    digestButtonReconcileTimer = null;
  }

  const existingNoteButton = document.getElementById("ytd-note-button");
  if (existingNoteButton) existingNoteButton.remove();

  // Reset note button state
  ytdNoteButton = null;
  noteButtonState = "idle";
  noteButtonHovered = false;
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
