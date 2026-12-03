const YTD_OPTIONS = (() => {
  const LANGUAGE_STORAGE_KEY = "ytd_options_language";
  const THEME_STORAGE_KEY = "ytd_theme";
  const PREVIEW_STORAGE_PREFIX = "youtubeDigestPreview:";
  const SUPPORTED_LANGUAGES = new Set(["en", "zh-CN"]);
  const SUPPORTED_THEMES = new Set(["auto", "light", "dark"]);
  const PREVIEW_ALLOWED_KEYS = new Set([LANGUAGE_STORAGE_KEY, THEME_STORAGE_KEY]);

  const COPY = {
    en: {
      pageTitle: "Vistill Settings",
      brandEyebrow: "Vistill",
      languageGroupLabel: "Interface language",
      heading: "Bring your own API keys",
      lede:
        "Keys stay in this Chrome profile and are sent only to DeepSeek and Supadata. This open-source extension has no developer server or analytics.",
      aiProvider: "AI provider",
      providerSummaryLabel: "Supported AI provider",
      providerBadge: "Supported in this version",
      deepseekApiKeyLabel: "DeepSeek API key",
      aiApiKeyPlaceholder: "Paste your DeepSeek key",
      deepseekHelp:
        "Vistill uses DeepSeek V4 Flash on both YouTube and Bilibili for overviews, explanations, translation, note polishing, and topic classification. ",
      deepseekLink: "Create a DeepSeek API key",
      deepseekHelpSuffix: ".",
      privacyNote:
        "With a DeepSeek key, the side panel automatically sends the transcript and video context to generate an overview when one is missing from the cache. For notes that need a topic, it can send the video title and excerpt. Review DeepSeek's terms and pricing before saving.",
      transcriptProvider: "YouTube captions",
      supadataScopeNote:
        "YouTube only. Bilibili works automatically without a key.",
      supadataApiKeyLabel: "Supadata API key",
      supadataApiKeyPlaceholder: "Paste your Supadata key",
      supadataHelp: "Optional if you only watch Bilibili. ",
      supadataLink: "Create a Supadata account and key",
      supadataHelpSuffix:
        ". Supadata generates the key during onboarding.",
      saveSettings: "Save settings",
      appearanceTitle: "Appearance",
      appearanceHelp:
        "Choose Warm Paper Light, Espresso Dark, or match your system.",
      appearanceGroupLabel: "Color theme",
      themeAuto: "Auto",
      themeLight: "Light",
      themeDark: "Dark",
      localRemix: "Local remix",
      customizationTitle: "Want to use another AI model?",
      customizationPurpose: "Edit and copy a safe prompt for your coding agent",
      agentBadge: "Coding agent ready",
      customizationIntro:
        "You can edit the prompt directly. Complete these three steps before copying:",
      customizationStepFolder:
        "Open the extracted Vistill project folder in your coding agent.",
      customizationStepReplace:
        "Replace [PROVIDER] and [MODEL] with the service and model you want to use.",
      customizationStepKeys:
        "Never include API keys in the prompt or chat. Enter them yourself after the code is ready.",
      customizationPromptLabel: "Editable customization prompt",
      customizationReminderLabel: "Prompt reminder",
      customizationReminder:
        "Before copying, replace [PROVIDER] and [MODEL] with the provider and model you want to use.",
      customizationPrompt:
        "Customize this local Vistill workspace to use [PROVIDER] with [MODEL]. Work only in the current workspace. Before editing, verify that it contains manifest.json and that the manifest name is Vistill. If verification fails, stop and ask me to open the extracted Vistill project folder in my coding agent. Do not search other folders, edit a guessed copy, assume an installation path, or claim Chrome can reveal the absolute OS source path. Update the provider's API endpoint, request format, and minimum Chrome host permissions. Preserve bring-your-own-key and local Chrome storage. Never put API keys in source code, commits, logs, screenshots, this prompt, or chat; after the code is ready, tell me where to enter the key myself. Keep DeepSeek-only request fields and retry behavior isolated to DeepSeek. Handle provider-specific rules separately so one provider does not affect another. Update README.md, README.zh-CN.md, PRIVACY.md, SECURITY.md, and tests. Run npm test, npm run check, and npm run package. Then explain how to reload the unpacked extension and test it on YouTube and Bilibili videos.",
      copyCustomizationPrompt: "Copy edited prompt",
      localData: "Local data",
      localDataHelp:
        "Digests, translations, notes, and saved video frames are stored in this Chrome profile. Deleting notes also deletes their screenshots.",
      clearCache: "Clear cached digests",
      deleteNotes: "Delete all notes",
      resetData: "Reset extension data",
      originalProject: "Original project by Zara Zhang (YouTube Digest)",
      forkMaintainer: "Fork maintained by Seal-CJH (Vistill)",
      forkFeatures:
        "This fork adds Bilibili subtitles, notes with screenshots, and Markdown export.",
      footer:
        'Read <a href="PRIVACY.md" target="_blank">PRIVACY.md</a> in the repository for the complete data-flow description.',
      migrationWarning:
        "Custom provider settings were removed safely. Your Supadata key was kept, but the AI key was cleared. Enter a DeepSeek API key to continue.",
      saving: "Saving…",
      saved: "Saved. Reopen Vistill to use these settings.",
      saveFailed: "Could not save settings. Please try again.",
      previewKeys:
        "To enter API keys, open Settings from the installed Vistill extension.",
      copying: "Copying…",
      promptCopied: "Edited prompt copied.",
      copyFailed:
        "Could not copy the prompt. Select the prompt text and copy it manually.",
      clearedDigests: ({ count }) =>
        `Cleared ${count} cached digest${count === 1 ? "" : "s"}.`,
      notesDeleted: "Deleted all saved notes.",
      resetConfirm:
        "Delete API keys, cached digests, translations, and saved notes from this Chrome profile?",
      allDataDeleted: "All Vistill data was deleted.",
      settingsLoadFailed:
        "Could not load saved settings. You can still preview this page.",
    },
    "zh-CN": {
      pageTitle: "Vistill 设置",
      brandEyebrow: "Vistill (视澄)",
      languageGroupLabel: "界面语言",
      heading: "使用你自己的 API 密钥",
      lede:
        "密钥仅保存在当前 Chrome 个人资料中，只会发送给 DeepSeek 和 Supadata。本开源扩展没有开发者服务器，也不使用分析服务。",
      aiProvider: "AI 服务",
      providerSummaryLabel: "支持的 AI 服务",
      providerBadge: "当前版本支持",
      deepseekApiKeyLabel: "DeepSeek API 密钥",
      aiApiKeyPlaceholder: "粘贴你的 DeepSeek 密钥",
      deepseekHelp:
        "Vistill 在 YouTube 和 B 站上均使用 DeepSeek V4 Flash 生成概览、解释内容、翻译字幕、润色摘录和识别主题。",
      deepseekLink: "创建 DeepSeek API 密钥",
      deepseekHelpSuffix: "。",
      privacyNote:
        "配置 DeepSeek 密钥后，如果本地尚未缓存概览，侧边栏会自动将字幕和视频信息发送给 DeepSeek 生成概览。遇到本地无法归类的笔记，还可能发送视频标题和摘录以识别主题。保存前请查看 DeepSeek 的服务条款和价格。",
      transcriptProvider: "YouTube 字幕",
      supadataScopeNote:
        "仅 YouTube 字幕需要，B站自动提取无需配置 Key。",
      supadataApiKeyLabel: "Supadata API 密钥",
      supadataApiKeyPlaceholder: "粘贴你的 Supadata 密钥",
      supadataHelp: "仅观看 B 站视频时可留空。",
      supadataLink: "创建 Supadata 账号并获取密钥",
      supadataHelpSuffix: "。Supadata 会在引导流程中生成密钥。",
      saveSettings: "保存设置",
      appearanceTitle: "外观主题",
      appearanceHelp: "选择暖纸浅色、浓缩咖啡深色，或跟随系统外观。",
      appearanceGroupLabel: "外观主题",
      themeAuto: "自动",
      themeLight: "浅色",
      themeDark: "深色",
      localRemix: "本地改造",
      customizationTitle: "想使用其他 AI 模型？",
      customizationPurpose: "编辑并复制一段可安全交给编程 Agent 的提示词",
      agentBadge: "可交给编程 Agent",
      customizationIntro: "你可以直接编辑提示词。复制前完成以下三步：",
      customizationStepFolder:
        "在编程 Agent 中打开 Vistill 解压后的项目文件夹。",
      customizationStepReplace:
        "把 [PROVIDER] 和 [MODEL] 替换成你想使用的服务和模型。",
      customizationStepKeys:
        "不要在提示词或聊天中加入 API 密钥。代码准备好后，请自行填写。",
      customizationPromptLabel: "可编辑的自定义提示词",
      customizationReminderLabel: "提示词提醒",
      customizationReminder:
        "复制前，请先把 [PROVIDER] 和 [MODEL] 替换成你想使用的服务和模型。",
      customizationPrompt:
        "请把当前本地 Vistill 工作区改为使用 [PROVIDER] 提供的 [MODEL]。只在当前工作区中操作。编辑前，先确认其中包含 manifest.json，且 manifest 中的 name 是 Vistill。如果验证失败，请停止，并让我在编程 Agent 中打开 Vistill 解压后的项目文件夹。不要搜索其他文件夹，不要编辑猜测的副本，不要假设安装路径，也不要声称 Chrome 可以显示操作系统中的绝对源码路径。更新该服务的 API endpoint、请求格式和最少的 Chrome host permissions。保留用户自带密钥模式和 Chrome 本地存储。不要把 API 密钥写入源代码、提交记录、日志、截图、这段提示词或聊天；代码准备好后，请告诉我应该在哪里自行填写密钥。DeepSeek 专用的请求参数和重试逻辑继续只用于 DeepSeek。新服务的专属规则请单独处理，避免相互影响。更新 README.md、README.zh-CN.md、PRIVACY.md、SECURITY.md 和测试。运行 npm test、npm run check 和 npm run package。最后，说明如何重新加载已解压的扩展，并在 YouTube 和 B 站视频上测试。",
      copyCustomizationPrompt: "复制编辑后的提示词",
      localData: "本地数据",
      localDataHelp:
        "摘要、翻译、笔记和视频截图保存在当前 Chrome 个人资料中。删除笔记会同时删除附带的截图。",
      clearCache: "清除缓存的摘要",
      deleteNotes: "删除全部笔记",
      resetData: "重置扩展数据",
      originalProject: "Zara Zhang 的原作 YouTube Digest",
      forkMaintainer: "Seal-CJH 维护的衍生版 Vistill (视澄)",
      forkFeatures: "衍生版增加了 B 站字幕、截图笔记和 Markdown 导出。",
      footer:
        '完整数据流说明请参阅仓库中的 <a href="PRIVACY.md" target="_blank">PRIVACY.md</a>。',
      migrationWarning:
        "已安全移除自定义服务设置。Supadata 密钥已保留，AI 密钥已清除。请输入 DeepSeek API 密钥以继续使用。",
      saving: "正在保存…",
      saved: "已保存。请重新打开 Vistill 以使用这些设置。",
      saveFailed: "无法保存设置，请重试。",
      previewKeys: "请从已安装的 Vistill 扩展打开设置，再填写 API 密钥。",
      copying: "正在复制…",
      promptCopied: "已复制编辑后的提示词。",
      copyFailed: "无法复制提示词。请选中提示词文本并手动复制。",
      clearedDigests: ({ count }) => `已清除 ${count} 条缓存摘要。`,
      notesDeleted: "已删除全部已保存的笔记。",
      resetConfirm:
        "要从当前 Chrome 个人资料中删除 API 密钥、缓存摘要、翻译和已保存的笔记吗？",
      allDataDeleted: "已删除全部 Vistill 数据。",
      settingsLoadFailed: "无法加载已保存的设置，但你仍可预览此页面。",
    },
  };

  function getUi(root = globalThis) {
    return root?.VISTILL_UI || null;
  }

  function normalizeLanguage(language) {
    return SUPPORTED_LANGUAGES.has(language) ? language : "en";
  }

  function normalizeTheme(theme, root = globalThis) {
    const ui = getUi(root);
    if (ui && typeof ui.normalizeTheme === "function") {
      return ui.normalizeTheme(theme);
    }
    return SUPPORTED_THEMES.has(theme) ? theme : "auto";
  }

  function translate(language, key, params = {}) {
    const normalizedLanguage = normalizeLanguage(language);
    const value = COPY[normalizedLanguage][key] ?? COPY.en[key] ?? "";
    return typeof value === "function" ? value(params) : value;
  }

  function createStorageAdapter(chromeApi, fallbackStorage) {
    const chromeStorage = chromeApi?.storage?.local;
    if (chromeStorage) {
      return {
        get: (keys) => chromeStorage.get(keys),
        set: (items) => chromeStorage.set(items),
        remove: (keys) => chromeStorage.remove(keys),
        clear: () => chromeStorage.clear(),
        async getKeys() {
          return chromeStorage.getKeys
            ? chromeStorage.getKeys()
            : Object.keys(await chromeStorage.get(null));
        },
      };
    }

    // The ordinary web preview only remembers non-secret UI preferences
    // (language and theme). Remove settings written by older previews without
    // reading their credential values.
    const languageKey = PREVIEW_STORAGE_PREFIX + LANGUAGE_STORAGE_KEY;
    const themeKey = PREVIEW_STORAGE_PREFIX + THEME_STORAGE_KEY;
    const preferences = {};
    try {
      fallbackStorage?.removeItem(PREVIEW_STORAGE_PREFIX + "ytd_settings");
      const savedLanguage = fallbackStorage?.getItem(languageKey);
      if (savedLanguage) {
        preferences[LANGUAGE_STORAGE_KEY] = normalizeLanguage(
          JSON.parse(savedLanguage),
        );
      }
      const savedTheme = fallbackStorage?.getItem(themeKey);
      if (savedTheme) {
        preferences[THEME_STORAGE_KEY] = normalizeTheme(JSON.parse(savedTheme));
      }
    } catch {
      // A file preview may have no localStorage access.
    }

    function readKeysList(keys) {
      if (keys == null) return [...PREVIEW_ALLOWED_KEYS];
      if (typeof keys === "string") return [keys];
      if (Array.isArray(keys)) return keys;
      if (typeof keys === "object") return Object.keys(keys);
      return [];
    }

    return {
      async get(keys) {
        const result = {};
        for (const key of readKeysList(keys)) {
          if (PREVIEW_ALLOWED_KEYS.has(key) && Object.hasOwn(preferences, key)) {
            result[key] = preferences[key];
          }
        }
        return result;
      },
      async set(items) {
        const entries = Object.entries(items || {});
        if (
          entries.length === 0 ||
          entries.some(([key]) => !PREVIEW_ALLOWED_KEYS.has(key))
        ) {
          throw new Error("Open the installed extension to save settings.");
        }
        for (const [key, rawValue] of entries) {
          const normalized =
            key === LANGUAGE_STORAGE_KEY
              ? normalizeLanguage(rawValue)
              : normalizeTheme(rawValue);
          preferences[key] = normalized;
          const storageKey =
            key === LANGUAGE_STORAGE_KEY ? languageKey : themeKey;
          try {
            fallbackStorage?.setItem(storageKey, JSON.stringify(normalized));
          } catch {
            /* session only */
          }
        }
      },
      async getKeys() {
        return Object.keys(preferences);
      },
      async remove(keys) {
        for (const key of [].concat(keys)) {
          if (!PREVIEW_ALLOWED_KEYS.has(key)) continue;
          delete preferences[key];
          const storageKey =
            key === LANGUAGE_STORAGE_KEY ? languageKey : themeKey;
          try {
            fallbackStorage?.removeItem(storageKey);
          } catch {
            /* session only */
          }
        }
      },
      async clear() {
        delete preferences[LANGUAGE_STORAGE_KEY];
        delete preferences[THEME_STORAGE_KEY];
        try {
          fallbackStorage?.removeItem(languageKey);
          fallbackStorage?.removeItem(themeKey);
        } catch {
          /* session only */
        }
      },
    };
  }

  async function readPreferredLanguage(storage) {
    const stored = await storage.get(LANGUAGE_STORAGE_KEY);
    return normalizeLanguage(stored[LANGUAGE_STORAGE_KEY]);
  }

  async function persistPreferredLanguage(storage, language) {
    const normalizedLanguage = normalizeLanguage(language);
    await storage.set({ [LANGUAGE_STORAGE_KEY]: normalizedLanguage });
    return normalizedLanguage;
  }

  async function readPreferredTheme(storage, root = globalThis) {
    const ui = getUi(root);
    if (ui && typeof ui.readThemePreference === "function") {
      return ui.readThemePreference(storage);
    }
    try {
      const stored = await storage.get(THEME_STORAGE_KEY);
      return normalizeTheme(stored?.[THEME_STORAGE_KEY], root);
    } catch {
      return "auto";
    }
  }

  async function persistPreferredTheme(storage, theme, root = globalThis) {
    const ui = getUi(root);
    if (ui && typeof ui.persistThemePreference === "function") {
      return ui.persistThemePreference(storage, theme);
    }
    const normalizedTheme = normalizeTheme(theme, root);
    await storage.set({ [THEME_STORAGE_KEY]: normalizedTheme });
    return normalizedTheme;
  }

  function applyPreferredTheme(doc, theme, root = globalThis) {
    const ui = getUi(root);
    const normalizedTheme = normalizeTheme(theme, root);
    if (ui && typeof ui.applyTheme === "function") {
      return ui.applyTheme(doc, normalizedTheme, { win: root });
    }
    const docRoot = doc?.documentElement;
    if (docRoot && typeof docRoot.setAttribute === "function") {
      if (normalizedTheme === "light" || normalizedTheme === "dark") {
        docRoot.setAttribute("data-theme", normalizedTheme);
      } else if (typeof docRoot.removeAttribute === "function") {
        docRoot.removeAttribute("data-theme");
      }
    }
    return {
      preference: normalizedTheme,
      effective: normalizedTheme === "auto" ? "light" : normalizedTheme,
    };
  }

  function updateLanguageButtonState(buttons, language) {
    const normalizedLanguage = normalizeLanguage(language);
    for (const button of buttons) {
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.language === normalizedLanguage),
      );
    }
  }

  function updateThemeButtonState(buttons, theme, root = globalThis) {
    const normalizedTheme = normalizeTheme(theme, root);
    for (const button of buttons) {
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.theme === normalizedTheme),
      );
    }
  }

  function updateLocalizedPrompt(textarea, prompt) {
    const selectionStart = textarea.selectionStart;
    const selectionEnd = textarea.selectionEnd;
    const selectionDirection = textarea.selectionDirection;
    const scrollTop = textarea.scrollTop;
    const scrollLeft = textarea.scrollLeft;

    textarea.value = prompt;

    if (
      Number.isInteger(selectionStart) &&
      Number.isInteger(selectionEnd) &&
      typeof textarea.setSelectionRange === "function"
    ) {
      textarea.setSelectionRange(
        Math.min(selectionStart, prompt.length),
        Math.min(selectionEnd, prompt.length),
        selectionDirection || "none",
      );
    }
    textarea.scrollTop = scrollTop;
    textarea.scrollLeft = scrollLeft;
  }

  function createPromptDrafts() {
    return {
      en: translate("en", "customizationPrompt"),
      "zh-CN": translate("zh-CN", "customizationPrompt"),
    };
  }

  function switchPromptDraft(
    drafts,
    currentLanguage,
    nextLanguage,
    currentValue,
  ) {
    const normalizedCurrentLanguage = normalizeLanguage(currentLanguage);
    const normalizedNextLanguage = normalizeLanguage(nextLanguage);
    drafts[normalizedCurrentLanguage] = String(currentValue ?? "");
    if (typeof drafts[normalizedNextLanguage] !== "string") {
      drafts[normalizedNextLanguage] = translate(
        normalizedNextLanguage,
        "customizationPrompt",
      );
    }
    return {
      language: normalizedNextLanguage,
      prompt: drafts[normalizedNextLanguage],
    };
  }

  async function copyPromptValue(clipboard, value) {
    await clipboard.writeText(value);
  }

  function getSafeLocalStorage(root) {
    try {
      return root.localStorage;
    } catch (_error) {
      return null;
    }
  }

  function initialize(root = globalThis) {
    const doc = root.document;
    const settingsApi = root.YTD_SETTINGS;
    if (!doc || !settingsApi) return;

    const inExtension =
      root.location?.protocol === "chrome-extension:" &&
      Boolean(root.chrome?.storage?.local);
    const storage = createStorageAdapter(
      inExtension ? root.chrome : null,
      getSafeLocalStorage(root),
    );
    const form = doc.getElementById("settingsForm");
    const aiApiKeyInput = doc.getElementById("aiApiKey");
    const supadataApiKeyInput = doc.getElementById("supadataApiKey");
    const saveButton = doc.getElementById("saveKeysBtn");
    const customizationPrompt = doc.getElementById("customizationPrompt");
    const copyCustomizationPromptBtn = doc.getElementById(
      "copyCustomizationPromptBtn",
    );
    const copyStatus = doc.getElementById("copyStatus");
    const saveStatus = doc.getElementById("saveStatus");
    const dataStatus = doc.getElementById("dataStatus");
    const languageButtons = [...doc.querySelectorAll("[data-language]")];
    const themeButtons = [...doc.querySelectorAll("button[data-theme]")];
    const statusStates = new Map();
    const promptDrafts = createPromptDrafts();
    let currentLanguage = "en";
    let currentTheme = "auto";

    function renderStatus(element) {
      const state = statusStates.get(element);
      element.textContent = state
        ? translate(currentLanguage, state.key, state.params)
        : "";
    }

    function setStatus(element, key, params = {}) {
      statusStates.set(element, { key, params });
      renderStatus(element);
    }

    function applyThemeChoice(theme) {
      currentTheme = normalizeTheme(theme, root);
      applyPreferredTheme(doc, currentTheme, root);
      updateThemeButtonState(themeButtons, currentTheme, root);
    }

    function applyLanguage(language) {
      const nextDraft = switchPromptDraft(
        promptDrafts,
        currentLanguage,
        language,
        customizationPrompt?.value ?? "",
      );
      currentLanguage = nextDraft.language;
      if (doc.documentElement) {
        doc.documentElement.lang = currentLanguage;
      }
      doc.title = translate(currentLanguage, "pageTitle");

      for (const element of doc.querySelectorAll("[data-i18n]")) {
        element.textContent = translate(
          currentLanguage,
          element.dataset.i18n,
        );
      }
      for (const element of doc.querySelectorAll("[data-i18n-html]")) {
        element.innerHTML = translate(
          currentLanguage,
          element.dataset.i18nHtml,
        );
      }
      for (const element of doc.querySelectorAll("[data-i18n-aria-label]")) {
        element.setAttribute(
          "aria-label",
          translate(currentLanguage, element.dataset.i18nAriaLabel),
        );
      }
      for (const element of doc.querySelectorAll("[data-i18n-placeholder]")) {
        element.setAttribute(
          "placeholder",
          translate(currentLanguage, element.dataset.i18nPlaceholder),
        );
      }

      if (customizationPrompt) {
        updateLocalizedPrompt(customizationPrompt, nextDraft.prompt);
      }
      updateLanguageButtonState(languageButtons, currentLanguage);
      for (const element of statusStates.keys()) renderStatus(element);
    }

    async function loadSettings() {
      for (const input of [aiApiKeyInput, supadataApiKeyInput]) {
        input.disabled = true;
        input.value = "";
      }
      saveButton.disabled = true;
      if (!inExtension) {
        setStatus(saveStatus, "previewKeys");
        return;
      }
      try {
        await root.chrome.storage.local.setAccessLevel({
          accessLevel: "TRUSTED_CONTEXTS",
        });
        const stored = await storage.get(settingsApi.STORAGE_KEY);
        const migration = settingsApi.migrateLegacyCustom(
          stored[settingsApi.STORAGE_KEY],
        );
        const settings = migration.settings;

        if (migration.migrated) {
          await storage.set({ [settingsApi.STORAGE_KEY]: settings });
          setStatus(saveStatus, "migrationWarning");
        }
        aiApiKeyInput.value = settings.aiApiKey;
        supadataApiKeyInput.value = settings.supadataApiKey;
        aiApiKeyInput.disabled = false;
        supadataApiKeyInput.disabled = false;
        saveButton.disabled = false;
      } catch (_error) {
        setStatus(saveStatus, "settingsLoadFailed");
      }
    }

    async function loadOptions() {
      try {
        applyLanguage(await readPreferredLanguage(storage));
      } catch (_error) {
        applyLanguage("en");
      }
      try {
        applyThemeChoice(await readPreferredTheme(storage, root));
      } catch (_error) {
        applyThemeChoice("auto");
      }
      await loadSettings();
    }

    async function saveSettings(event) {
      event.preventDefault();
      if (!inExtension || saveButton.disabled) return;
      setStatus(saveStatus, "saving");

      const settings = settingsApi.normalize({
        aiApiKey: aiApiKeyInput.value,
        supadataApiKey: supadataApiKeyInput.value,
      });

      try {
        await storage.set({ [settingsApi.STORAGE_KEY]: settings });
        setStatus(saveStatus, "saved");
      } catch (_error) {
        setStatus(saveStatus, "saveFailed");
      }
    }

    async function copyCustomizationPrompt() {
      setStatus(copyStatus, "copying");
      try {
        await copyPromptValue(
          root.navigator.clipboard,
          customizationPrompt.value,
        );
        setStatus(copyStatus, "promptCopied");
      } catch (_error) {
        setStatus(copyStatus, "copyFailed");
      }
    }

    async function clearCachedDigests() {
      const count = await YTD_DIGEST_CACHE.exclusive(async () => {
        const keys = (await storage.getKeys()).filter((key) =>
          key.startsWith("digest_"),
        );
        if (keys.length) await storage.remove(keys);
        return keys.length;
      });
      setStatus(dataStatus, "clearedDigests", { count });
    }

    async function clearNotes() {
      await YTD_DIGEST_CACHE.exclusive(async () => {
        const images = (await storage.getKeys()).filter((key) =>
          key.startsWith("ytd_screenshot_"),
        );
        await storage.remove(["ytd_notes", ...images]);
      });
      setStatus(dataStatus, "notesDeleted");
    }

    async function resetAllData() {
      const confirmed = root.confirm(
        translate(currentLanguage, "resetConfirm"),
      );
      if (!confirmed) return;

      await YTD_DIGEST_CACHE.exclusive(() => storage.clear());
      await persistPreferredLanguage(storage, currentLanguage);
      await persistPreferredTheme(storage, currentTheme, root);
      await loadSettings();
      setStatus(dataStatus, "allDataDeleted");
    }

    form.addEventListener("submit", saveSettings);
    copyCustomizationPromptBtn.addEventListener(
      "click",
      copyCustomizationPrompt,
    );
    doc
      .getElementById("clearCacheBtn")
      .addEventListener("click", clearCachedDigests);
    doc.getElementById("clearNotesBtn").addEventListener("click", clearNotes);
    doc.getElementById("resetBtn").addEventListener("click", resetAllData);
    for (const button of languageButtons) {
      button.addEventListener("click", async () => {
        const language = button.dataset.language;
        applyLanguage(language);
        await persistPreferredLanguage(storage, language);
      });
    }
    for (const button of themeButtons) {
      button.addEventListener("click", async () => {
        const theme = normalizeTheme(button.dataset.theme, root);
        applyThemeChoice(theme);
        try {
          await persistPreferredTheme(storage, theme, root);
        } catch (_error) {
          // Keep visual theme applied for this session if storage fails.
        }
      });
    }

    const ui = getUi(root);
    if (inExtension && ui && typeof ui.watchPreferences === "function") {
      ui.watchPreferences(root.chrome, {
        onThemeChange(nextTheme) {
          if (nextTheme !== currentTheme) {
            applyThemeChoice(nextTheme);
          }
        },
        onLanguageChange(nextLanguage) {
          if (nextLanguage !== currentLanguage) {
            applyLanguage(nextLanguage);
          }
        },
      });
    }

    if (doc.readyState === "loading") {
      doc.addEventListener("DOMContentLoaded", loadOptions, { once: true });
    } else {
      void loadOptions();
    }
  }

  return {
    COPY,
    LANGUAGE_STORAGE_KEY,
    THEME_STORAGE_KEY,
    applyPreferredTheme,
    copyPromptValue,
    createPromptDrafts,
    createStorageAdapter,
    normalizeLanguage,
    normalizeTheme,
    persistPreferredLanguage,
    persistPreferredTheme,
    readPreferredLanguage,
    readPreferredTheme,
    translate,
    updateLanguageButtonState,
    updateLocalizedPrompt,
    updateThemeButtonState,
    switchPromptDraft,
    initialize,
  };
})();

if (typeof module !== "undefined" && module.exports) {
  module.exports = YTD_OPTIONS;
}

if (typeof document !== "undefined") {
  YTD_OPTIONS.initialize();
}
