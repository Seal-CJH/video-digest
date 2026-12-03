/**
 * Shared Vistill UI localization (EN / zh-CN) and theme helpers.
 *
 * Loaded by options.html, sidepanel.html, note-card.html, and content.js.
 * Preserves existing chrome.storage keys so upgrades keep user preferences.
 */
var VISTILL_UI = (() => {
  const BRAND_NAME = "Vistill";
  const THEME_STORAGE_KEY = "ytd_theme";
  const LANGUAGE_STORAGE_KEY = "ytd_options_language";
  const SUPPORTED_THEMES = new Set(["auto", "light", "dark"]);
  const SUPPORTED_LANGUAGES = new Set(["en", "zh-CN"]);

  // Mirrors tokens.css for inline-styled content-script elements.
  const PALETTES = Object.freeze({
    light: Object.freeze({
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
      sageInk: "#44573c",
      sageSubtle: "#eaf0e6",
      danger: "#a62e2e",
      dangerSubtle: "#faeaea",
      shadowMd: "0 6px 20px rgba(58, 46, 32, 0.16)",
      shadowLg: "0 16px 40px rgba(44, 34, 24, 0.24)",
    }),
    dark: Object.freeze({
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
      sageInk: "#a5bd99",
      sageSubtle: "#242e21",
      danger: "#f08686",
      dangerSubtle: "#3c2222",
      shadowMd: "0 8px 24px rgba(0, 0, 0, 0.45)",
      shadowLg: "0 18px 48px rgba(0, 0, 0, 0.58)",
    }),
  });

  const COPY = {
    en: {
      // Brand and shared actions
      brandName: "Vistill",
      brandNameFull: "Vistill",
      settings: "Settings",
      openSettings: "Open Settings",
      openVistillSettings: "Open Vistill settings",
      close: "Close",
      cancel: "Cancel",
      save: "Save",
      saveChanges: "Save changes",
      saveNote: "Save note",
      saving: "Saving...",
      saved: "Saved",
      retry: "Retry",
      tryAgain: "Try Again",
      undo: "Undo",
      copy: "Copy",
      copied: "Copied",
      export: "Export",
      creatorLabel: "Creator",
      platformYouTube: "YT",
      platformBilibili: "B站",

      // Appearance / theme controls
      appearanceTitle: "Appearance",
      appearanceHelp: "Choose Warm Paper Light, Espresso Dark, or match your system.",
      appearanceGroupLabel: "Color theme",
      themeAuto: "Auto",
      themeLight: "Light",
      themeDark: "Dark",

      // Sidepanel header and tabs
      panelTitle: "Vistill",
      tabTranscript: "Transcript",
      tabOverview: "Overview",
      tabNotes: "Notes",
      contentLanguageLabel: "Content language",
      modeOriginal: "Original",
      modeZh: "中文",
      modeBilingual: "双语",
      translating: "Translating",

      // Welcome, loading, and error states
      welcomeTitle: "Ready to Distill",
      welcomeDesc: "Open a YouTube or Bilibili video and click Vistill or the extension icon.",
      loadingFetchingTranscript: "Fetching transcript",
      loadingExtractingCaptions: "Extracting captions from video...",
      errorTitle: "Error",
      errorGeneric: "Something went wrong.",
      errorNoTranscript: "No transcript found",
      errorApiKeysMissing: "API Keys Missing",
      errorApiKeyMissing: "API key missing",
      errorSupadataMissing: "Add your Supadata API key in Vistill Settings.",
      errorKeysMissingBody: ({ keys, plural }) =>
        `Add your ${keys} API key${plural ? "s" : ""} in Vistill Settings.`,
      errorBilibiliNoSubtitles: "No subtitles for this part",
      errorBilibiliLoginRequired: "Bilibili sign-in required",
      errorBilibiliNetwork: "Could not reach Bilibili",
      errorBilibiliFallbackTitle: "Could not load Bilibili subtitles",
      errorBilibiliNotesHint: "You can still use Notes to save a frame or your thoughts.",
      errorLoadVideo: "Could not load this video",
      openNotes: "Open Notes",

      // Transcript tab
      fullTranscript: "Full Transcript",
      searchPlaceholder: "Search words or phrases",
      searchAriaLabel: "Search transcript",
      searchClear: "Clear search",
      searchClearAria: "Clear transcript search",
      searchResultsLabel: "Search results",
      searchPrevTitle: "Previous match (Shift + Enter)",
      searchPrevAria: "Previous transcript match",
      searchNextTitle: "Next match (Enter)",
      searchNextAria: "Next transcript match",
      searchCount: ({ current, total }) => `${current} of ${total}`,
      searchNoMatches: "No matches",
      followPlayback: "Follow playback",
      playFrom: ({ timestamp }) => `Play from ${timestamp}`,
      transcriptActionsLabel: "Transcript actions",
      addNote: "Add note",
      addPassageToNotes: "Add this passage to notes",
      addSelectionToNotes: "Add the selected text to notes",
      explain: "Explain",
      closeExplanation: "Close explanation",
      analyzing: "Analyzing...",
      explainMissingKey: "Add your DeepSeek API key in Vistill Settings to explain this passage.",
      explainFailed: ({ error }) => `Failed to get explanation: ${error}`,
      explainError: ({ error }) => `Error: ${error}`,
      transcriptAlreadyZh: "This subtitle track is already in Chinese. Showing its original text.",
      transcriptNeedKey: "Showing original subtitles. Add your DeepSeek API key in Vistill Settings to translate them.",
      waitingTranslation: "Waiting for translation...",
      retrying: "Retrying...",
      translationUnavailable: "Translation unavailable.",
      exportedBy: "Exported by Vistill",

      // Overview tab
      chapters: "Chapters",
      chaptersPlaceholder: "Chapters will appear here",
      keyQuotes: "Key Quotes",
      quotesPlaceholder: "Preparing key quotes...",
      loadingChapters: "Loading chapters...",
      loadingQuotes: "Loading quotes...",
      overviewNeedKey: "Add your DeepSeek API key in Vistill Settings to generate chapters and key quotes.",
      retryOverview: "Retry overview",
      quoteSaveTitle: "Save this quote as a note",
      quoteCopyTitle: "Copy this quote",
      noteShort: "Note",

      // Notes tab and editor
      savedNotes: "Saved Notes",
      thisVideo: "This Video",
      allNotes: "All Notes",
      topicLabel: "Topic",
      allTopics: "All topics",
      unfiled: "Unfiled",
      exportMd: "Export .md",
      exportZip: "Export .zip",
      exportTooltip: "Export notes as Markdown for Obsidian",
      notesIntroDefault: "Press N in the player, or use Add note on a transcript passage.",
      notesIntroEmpty: "Press N in the player to add a note or save a video frame.",
      notesIntroEmptyTopic: "No notes in this topic.",
      notesIntroUnfiled: "To file an excerpt, open Edit note and choose a topic.",
      preparingScreenshots: "Preparing screenshots...",
      editNote: "Edit note",
      copyText: "Copy",
      copyTimestamp: "Link",
      copyTextTitle: "Copy note text",
      copyLinkTitle: "Copy timestamp link",
      playFromTimestamp: "Play from this timestamp",
      deleteNote: "Delete note",
      noteDeleted: "Note deleted",
      viewScreenshot: "View screenshot",
      loadingScreenshot: "Loading screenshot...",
      fullSizeScreenshot: "Full-size screenshot",
      editorHeadingEdit: "Edit note",
      editorHeadingAdd: "Add note",
      yourThoughts: "Your thoughts",
      thoughtsPlaceholder: "What do you want to remember?",
      topicPlaceholder: "Auto-file or enter a topic",
      autoAssigned: "Auto-assigned",
      savingExcerpt: "Saving excerpt...",
      excerptSaved: "Excerpt saved",
      retrySave: "Retry save",
      couldNotDeleteNote: "Could not delete note.",
      couldNotSaveChanges: "Could not save changes.",
      couldNotSaveExcerpt: "Could not save the excerpt. Try again.",
      couldNotReadNotes: "Could not read saved notes.",
      couldNotReadScreenshot: "Could not read the saved screenshot.",

      // Player note card
      noteCardPageTitle: "Edit Vistill note",
      videoNoteHeading: "Video note",
      closeNote: "Close note",
      videoSourceLabel: "Video source",
      savingNoteEllipsis: "Saving note...",
      attachScreenshot: "Attach screenshot",
      framePreviewAlt: "Video frame to attach to this note",
      retryNote: "Retry note",
      discardPrompt: "Discard your edits?",
      discardChanges: "Discard changes",
      keepEditing: "Keep editing",
      noteCouldNotBeSaved: "Note could not be saved",
      couldNotSaveThisNote: "Could not save this note.",
      couldNotCloseNote: "Could not close the note.",
      screenshotStorageFull: "Screenshot storage is full. Uncheck Attach screenshot to save your text.",

      // Injected content script controls
      digestButtonLabel: "Vistill",
      digestButtonAriaLabel: "Open Vistill",
      playerNoteLabel: "Note",
      playerNoteSaving: "Saving...",
      playerNoteSaved: "Saved",
      playerNoteRetry: "Try again",
      toastNoteSaved: "Note saved",
      toastNoteFailed: ({ reason }) => `Note could not be saved. ${reason}`,
      toastCopyLink: "Copy link",
      toastPlayerTimeUnavailable: "The player time is not available yet. Play the video and try again.",
      toastRefreshTab: ({ site }) => `Refresh this ${site} tab, then save the note again.`,
      frameErrorDecoder: "This video decoder cannot share a frame. You can still save a timestamp and your thoughts.",
      frameErrorProtected: "This video uses protected playback. You can still save a timestamp and your thoughts.",
      frameErrorNotReady: "The video frame is not ready. Play the video and open a new note to capture it.",
      frameErrorCompress: "This frame could not be compressed. You can still save your note.",
      frameErrorBlocked: "The player blocked access to this frame. You can still save a timestamp and your thoughts.",
    },

    "zh-CN": {
      // Brand and shared actions
      brandName: "Vistill",
      brandNameFull: "Vistill (视澄)",
      settings: "设置",
      openSettings: "打开设置",
      openVistillSettings: "打开 Vistill 设置",
      close: "关闭",
      cancel: "取消",
      save: "保存",
      saveChanges: "保存更改",
      saveNote: "保存笔记",
      saving: "正在保存...",
      saved: "已保存",
      retry: "重试",
      tryAgain: "重试",
      undo: "撤销",
      copy: "复制",
      copied: "已复制",
      export: "导出",
      creatorLabel: "UP主",
      platformYouTube: "YT",
      platformBilibili: "B站",

      // Appearance / theme controls
      appearanceTitle: "外观主题",
      appearanceHelp: "选择暖纸浅色、浓缩咖啡深色，或跟随系统外观。",
      appearanceGroupLabel: "外观主题",
      themeAuto: "自动",
      themeLight: "浅色",
      themeDark: "深色",

      // Sidepanel header and tabs
      panelTitle: "Vistill (视澄)",
      tabTranscript: "逐字稿",
      tabOverview: "概览",
      tabNotes: "笔记",
      contentLanguageLabel: "内容语言",
      modeOriginal: "Original",
      modeZh: "中文",
      modeBilingual: "双语",
      translating: "正在翻译",

      // Welcome, loading, and error states
      welcomeTitle: "准备开始精读",
      welcomeDesc: "打开任意 YouTube 或 B 站视频，点击 Vistill 按钮或扩展图标。",
      loadingFetchingTranscript: "正在获取字幕",
      loadingExtractingCaptions: "正在从视频提取字幕...",
      errorTitle: "出错了",
      errorGeneric: "发生了一些问题。",
      errorNoTranscript: "未找到字幕",
      errorApiKeysMissing: "缺少 API 密钥",
      errorApiKeyMissing: "缺少 API 密钥",
      errorSupadataMissing: "请在 Vistill 设置中填写 Supadata API 密钥。",
      errorKeysMissingBody: ({ keys }) => `请在 Vistill 设置中填写 ${keys} API 密钥。`,
      errorBilibiliNoSubtitles: "当前分 P 暂无字幕",
      errorBilibiliLoginRequired: "需要登录 B 站",
      errorBilibiliNetwork: "无法连接 B 站",
      errorBilibiliFallbackTitle: "无法加载 B 站字幕",
      errorBilibiliNotesHint: "你仍可使用「笔记」保存当前画面截图和想法。",
      errorLoadVideo: "无法加载该视频",
      openNotes: "打开笔记",

      // Transcript tab
      fullTranscript: "完整逐字稿",
      searchPlaceholder: "搜索词语或句子",
      searchAriaLabel: "搜索逐字稿",
      searchClear: "清除搜索",
      searchClearAria: "清除逐字稿搜索",
      searchResultsLabel: "搜索结果",
      searchPrevTitle: "上一个匹配项 (Shift + Enter)",
      searchPrevAria: "上一个逐字稿匹配项",
      searchNextTitle: "下一个匹配项 (Enter)",
      searchNextAria: "下一个逐字稿匹配项",
      searchCount: ({ current, total }) => `${current} / ${total}`,
      searchNoMatches: "无匹配",
      followPlayback: "跟随播放",
      playFrom: ({ timestamp }) => `从 ${timestamp} 播放`,
      transcriptActionsLabel: "逐字稿操作",
      addNote: "记笔记",
      addPassageToNotes: "将此段加入笔记",
      addSelectionToNotes: "将选中内容加入笔记",
      explain: "解释",
      closeExplanation: "关闭解释",
      analyzing: "正在分析...",
      explainMissingKey: "请在 Vistill 设置中添加 DeepSeek API 密钥以使用划词解释。",
      explainFailed: ({ error }) => `获取解释失败: ${error}`,
      explainError: ({ error }) => `出错: ${error}`,
      transcriptAlreadyZh: "当前字幕已是中文，直接显示原文。",
      transcriptNeedKey: "当前显示原文字幕。在 Vistill 设置中添加 DeepSeek API 密钥即可翻译。",
      waitingTranslation: "等待翻译...",
      retrying: "正在重试...",
      translationUnavailable: "翻译暂不可用。",
      exportedBy: "由 Vistill 导出",

      // Overview tab
      chapters: "章节",
      chaptersPlaceholder: "章节将显示在这里",
      keyQuotes: "金句摘录",
      quotesPlaceholder: "正在整理金句...",
      loadingChapters: "正在生成章节...",
      loadingQuotes: "正在提取金句...",
      overviewNeedKey: "在 Vistill 设置中添加 DeepSeek API 密钥，即可生成章节概览与金句。",
      retryOverview: "重试概览",
      quoteSaveTitle: "将此金句存为笔记",
      quoteCopyTitle: "复制此金句",
      noteShort: "记笔记",

      // Notes tab and editor
      savedNotes: "已保存笔记",
      thisVideo: "当前视频",
      allNotes: "全部笔记",
      topicLabel: "主题",
      allTopics: "全部主题",
      unfiled: "未归类",
      exportMd: "导出 .md",
      exportZip: "导出 .zip",
      exportTooltip: "导出为 Obsidian Markdown 笔记",
      notesIntroDefault: "在播放器按 N 键，或在逐字稿段落上点击「记笔记」。",
      notesIntroEmpty: "在播放器按 N 键即可记录笔记或保存视频截图。",
      notesIntroEmptyTopic: "该主题下暂无笔记。",
      notesIntroUnfiled: "点击「编辑笔记」并填写主题即可归类摘录。",
      preparingScreenshots: "正在打包截图...",
      editNote: "编辑笔记",
      copyText: "复制",
      copyTimestamp: "链接",
      copyTextTitle: "复制笔记内容",
      copyLinkTitle: "复制时间戳链接",
      playFromTimestamp: "从该时间点播放",
      deleteNote: "删除笔记",
      noteDeleted: "笔记已删除",
      viewScreenshot: "查看截图",
      loadingScreenshot: "正在加载截图...",
      fullSizeScreenshot: "原始尺寸截图",
      editorHeadingEdit: "编辑笔记",
      editorHeadingAdd: "添加笔记",
      yourThoughts: "你的想法",
      thoughtsPlaceholder: "想记住什么要点？",
      topicPlaceholder: "自动归类或输入主题",
      autoAssigned: "自动归类",
      savingExcerpt: "正在保存摘录...",
      excerptSaved: "摘录已保存",
      retrySave: "重试保存",
      couldNotDeleteNote: "无法删除该笔记。",
      couldNotSaveChanges: "无法保存更改。",
      couldNotSaveExcerpt: "无法保存摘录，请重试。",
      couldNotReadNotes: "无法读取已保存的笔记。",
      couldNotReadScreenshot: "无法读取已保存的截图。",

      // Player note card
      noteCardPageTitle: "编辑 Vistill 笔记",
      videoNoteHeading: "视频笔记",
      closeNote: "关闭笔记",
      videoSourceLabel: "视频来源",
      savingNoteEllipsis: "正在保存笔记...",
      attachScreenshot: "附带截图",
      framePreviewAlt: "将附带到本笔记的视频画面",
      retryNote: "重试保存",
      discardPrompt: "放弃未保存的编辑？",
      discardChanges: "放弃更改",
      keepEditing: "继续编辑",
      noteCouldNotBeSaved: "无法保存笔记",
      couldNotSaveThisNote: "无法保存这条笔记。",
      couldNotCloseNote: "无法关闭笔记卡片。",
      screenshotStorageFull: "截图存储空间已满。取消勾选「附带截图」即可保存文字。",

      // Injected content script controls (brand label stays "Vistill" on both platforms)
      digestButtonLabel: "Vistill",
      digestButtonAriaLabel: "打开 Vistill",
      playerNoteLabel: "笔记",
      playerNoteSaving: "保存中...",
      playerNoteSaved: "已保存",
      playerNoteRetry: "重试",
      toastNoteSaved: "笔记已保存",
      toastNoteFailed: ({ reason }) => `无法保存笔记。${reason}`,
      toastCopyLink: "复制链接",
      toastPlayerTimeUnavailable: "暂未获取到播放进度，请先播放视频后再试。",
      toastRefreshTab: ({ site }) => `请刷新当前 ${site} 页面后再保存笔记。`,
      frameErrorDecoder: "当前视频解码器不支持截取画面，你仍可保存时间戳和笔记。",
      frameErrorProtected: "该视频启用了受保护播放，你仍可保存时间戳和笔记。",
      frameErrorNotReady: "视频画面尚未就绪，请播放视频后重新记笔记。",
      frameErrorCompress: "画面压缩失败，你仍可保存文字笔记。",
      frameErrorBlocked: "播放器阻止读取画面，你仍可保存时间戳和笔记。",
    },
  };

  function normalizeTheme(value) {
    return SUPPORTED_THEMES.has(value) ? value : "auto";
  }

  function normalizeLanguage(value) {
    return SUPPORTED_LANGUAGES.has(value) ? value : "en";
  }

  function t(language, key, params = {}) {
    const lang = normalizeLanguage(language);
    const entry = COPY[lang]?.[key] ?? COPY.en[key] ?? "";
    if (typeof entry === "function") return entry(params);
    return String(entry).replace(/\{(\w+)\}/g, (_match, name) =>
      Object.hasOwn(params, name) ? String(params[name]) : "",
    );
  }

  function parseRgbLuminance(color) {
    const match = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/.exec(
      String(color || "").trim(),
    );
    if (!match) return null;
    if (match[4] !== undefined && Number(match[4]) === 0) return null;
    const [r, g, b] = [Number(match[1]), Number(match[2]), Number(match[3])];
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  }

  function detectPageDarkMode(doc, win) {
    const targetDoc = doc || (typeof document !== "undefined" ? document : null);
    const targetWin = win || (typeof window !== "undefined" ? window : null);
    try {
      const root = targetDoc?.documentElement;
      if (root?.hasAttribute?.("dark")) return true;
      if (root?.getAttribute?.("data-theme") === "dark") return true;
      if (targetDoc?.querySelector?.("ytd-app[dark], html.dark, body.dark")) return true;
      if (targetDoc?.body && typeof targetWin?.getComputedStyle === "function") {
        const bg = targetWin.getComputedStyle(targetDoc.body)?.backgroundColor;
        const lum = parseRgbLuminance(bg);
        if (lum !== null) return lum < 0.35;
      }
    } catch {
      // Fall through to media query check.
    }
    try {
      return Boolean(targetWin?.matchMedia?.("(prefers-color-scheme: dark)")?.matches);
    } catch {
      return false;
    }
  }

  function resolveEffectiveTheme(preference, options = {}) {
    const normalized = normalizeTheme(preference);
    if (normalized === "light" || normalized === "dark") return normalized;
    if (typeof options.pageDark === "boolean") {
      return options.pageDark ? "dark" : "light";
    }
    if (typeof options.prefersDark === "boolean") {
      return options.prefersDark ? "dark" : "light";
    }
    const targetWin = options.win || (typeof window !== "undefined" ? window : globalThis);
    try {
      if (targetWin?.matchMedia?.("(prefers-color-scheme: dark)")?.matches) {
        return "dark";
      }
    } catch {
      // Default to light in environments without matchMedia.
    }
    return "light";
  }

  function getPalette(preference, options = {}) {
    const effective = resolveEffectiveTheme(preference, options);
    return PALETTES[effective] || PALETTES.light;
  }

  function applyTheme(doc, preference, options = {}) {
    const normalized = normalizeTheme(preference);
    const effective = resolveEffectiveTheme(normalized, options);
    const root = doc?.documentElement;
    if (root && typeof root.setAttribute === "function") {
      if (normalized === "light" || normalized === "dark") {
        root.setAttribute("data-theme", normalized);
      } else if (typeof options.pageDark === "boolean") {
        root.setAttribute("data-theme", effective);
      } else if (typeof root.removeAttribute === "function") {
        root.removeAttribute("data-theme");
      }
    }
    return { preference: normalized, effective };
  }

  async function readThemePreference(storage) {
    try {
      const stored = await storage?.get?.(THEME_STORAGE_KEY);
      return normalizeTheme(stored?.[THEME_STORAGE_KEY]);
    } catch {
      return "auto";
    }
  }

  async function persistThemePreference(storage, value) {
    const normalized = normalizeTheme(value);
    await storage?.set?.({ [THEME_STORAGE_KEY]: normalized });
    return normalized;
  }

  async function readLanguagePreference(storage) {
    try {
      const stored = await storage?.get?.(LANGUAGE_STORAGE_KEY);
      return normalizeLanguage(stored?.[LANGUAGE_STORAGE_KEY]);
    } catch {
      return "en";
    }
  }

  async function persistLanguagePreference(storage, value) {
    const normalized = normalizeLanguage(value);
    await storage?.set?.({ [LANGUAGE_STORAGE_KEY]: normalized });
    return normalized;
  }

  async function loadAndApplyTheme(storage, doc, options = {}) {
    const preference = await readThemePreference(storage);
    return applyTheme(doc, preference, options);
  }

  function applyI18n(root, language) {
    if (!root || typeof root.querySelectorAll !== "function") return;
    const lang = normalizeLanguage(language);
    for (const el of root.querySelectorAll("[data-i18n]")) {
      const key = el.dataset?.i18n;
      if (key) el.textContent = t(lang, key);
    }
    for (const el of root.querySelectorAll("[data-i18n-placeholder]")) {
      const key = el.dataset?.i18nPlaceholder;
      if (key) el.setAttribute("placeholder", t(lang, key));
    }
    for (const el of root.querySelectorAll("[data-i18n-title]")) {
      const key = el.dataset?.i18nTitle;
      if (key) el.setAttribute("title", t(lang, key));
    }
    for (const el of root.querySelectorAll("[data-i18n-aria-label]")) {
      const key = el.dataset?.i18nAriaLabel;
      if (key) el.setAttribute("aria-label", t(lang, key));
    }
  }

  function watchPreferences(chromeApi, callbacks = {}) {
    const onChanged = chromeApi?.storage?.onChanged;
    if (!onChanged || typeof onChanged.addListener !== "function") {
      return () => {};
    }
    const listener = (changes, area) => {
      if (area !== "local" || !changes) return;
      if (Object.hasOwn(changes, THEME_STORAGE_KEY) && typeof callbacks.onThemeChange === "function") {
        callbacks.onThemeChange(normalizeTheme(changes[THEME_STORAGE_KEY]?.newValue));
      }
      if (Object.hasOwn(changes, LANGUAGE_STORAGE_KEY) && typeof callbacks.onLanguageChange === "function") {
        callbacks.onLanguageChange(normalizeLanguage(changes[LANGUAGE_STORAGE_KEY]?.newValue));
      }
    };
    try {
      onChanged.addListener(listener);
      return () => {
        try {
          onChanged.removeListener?.(listener);
        } catch {
          // Ignore cleanup errors on invalidated contexts.
        }
      };
    } catch {
      return () => {};
    }
  }

  return {
    BRAND_NAME,
    THEME_STORAGE_KEY,
    LANGUAGE_STORAGE_KEY,
    SUPPORTED_THEMES,
    SUPPORTED_LANGUAGES,
    PALETTES,
    COPY,
    normalizeTheme,
    normalizeLanguage,
    t,
    detectPageDarkMode,
    resolveEffectiveTheme,
    getPalette,
    applyTheme,
    readThemePreference,
    persistThemePreference,
    readLanguagePreference,
    persistLanguagePreference,
    loadAndApplyTheme,
    applyI18n,
    watchPreferences,
  };
})();

if (typeof globalThis !== "undefined") {
  globalThis.VISTILL_UI = VISTILL_UI;
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = VISTILL_UI;
}
