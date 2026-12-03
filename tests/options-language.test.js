const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const options = require("../options.js");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

function createLocalStorage() {
  const values = new Map();
  return {
    get length() {
      return values.size;
    },
    key(index) {
      return [...values.keys()][index] ?? null;
    },
    getItem(key) {
      return values.has(key) ? values.get(key) : null;
    },
    setItem(key, value) {
      values.set(key, String(value));
    },
    removeItem(key) {
      values.delete(key);
    },
  };
}

test("Settings copy covers English and Simplified Chinese for Vistill", () => {
  assert.equal(options.translate("en", "pageTitle"), "Vistill Settings");
  assert.equal(options.translate("zh-CN", "pageTitle"), "Vistill 设置");
  assert.equal(options.translate("en", "saveSettings"), "Save settings");
  assert.equal(options.translate("zh-CN", "saveSettings"), "保存设置");
  assert.equal(
    options.translate("en", "supadataScopeNote"),
    "YouTube only. Bilibili works automatically without a key.",
  );
  assert.equal(
    options.translate("zh-CN", "supadataScopeNote"),
    "仅 YouTube 字幕需要，B站自动提取无需配置 Key。",
  );
  assert.equal(options.translate("en", "appearanceTitle"), "Appearance");
  assert.equal(options.translate("zh-CN", "appearanceTitle"), "外观主题");
  assert.equal(
    options.translate("zh-CN", "clearedDigests", { count: 2 }),
    "已清除 2 条缓存摘要。",
  );

  assert.deepEqual(
    Object.keys(options.COPY.en).sort(),
    Object.keys(options.COPY["zh-CN"]).sort(),
  );

  const html = read("options.html");
  const js = read("options.js");
  const referencedKeys = [
    ...html.matchAll(/data-i18n(?:-html|-aria-label|-placeholder)?="([^"]+)"/g),
  ].map((match) => match[1]);
  for (const key of referencedKeys) {
    assert.ok(options.COPY.en[key], `Missing English copy for ${key}`);
    assert.ok(options.COPY["zh-CN"][key], `Missing Chinese copy for ${key}`);
  }
  assert.doesNotMatch(JSON.stringify(options.COPY), /—/);
  assert.doesNotMatch(html, /—/);
  assert.doesNotMatch(js, /—/);
  assert.doesNotMatch(html, /\p{Extended_Pictographic}|[✓✕⧉▶]/u);
  assert.doesNotMatch(js, /\p{Extended_Pictographic}|[✓✕⧉▶]/u);
  assert.doesNotMatch(html, /<select\b/i);
  assert.match(html, /https:\/\/github\.com\/zarazhangrui\/youtube-digest/);
  assert.match(html, /Zara Zhang/);
});

test("options page loads shared tokens and i18n without hardcoded colors or light lock", () => {
  const html = read("options.html");
  const css = read("options.css");

  const tokensIndex = html.indexOf('<link rel="stylesheet" href="tokens.css"');
  const optionsCssIndex = html.indexOf('<link rel="stylesheet" href="options.css"');
  assert.ok(tokensIndex >= 0, "Expected tokens.css stylesheet link");
  assert.ok(optionsCssIndex > tokensIndex, "Expected tokens.css before options.css");

  const i18nIndex = html.indexOf('<script src="i18n.js"></script>');
  const optionsJsIndex = html.indexOf('<script src="options.js"></script>');
  assert.ok(i18nIndex >= 0, "Expected i18n.js script tag");
  assert.ok(optionsJsIndex > i18nIndex, "Expected i18n.js before options.js");

  assert.doesNotMatch(css, /color-scheme\s*:\s*light/i);
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b/);
  assert.match(css, /\.data-card\s*\{[^}]*margin-top:\s*36px;/);
  assert.match(css, /\.customization-summary:hover\s*\{/);
  assert.match(css, /\.customization-summary:focus-visible\s*\{/);
});

test("AI provider card precedes YouTube captions card with Bilibili scope note", () => {
  const html = read("options.html");
  const formMatch = html.match(/<form id="settingsForm">([\s\S]*?)<\/form>/);
  assert.ok(formMatch, "Expected settingsForm");
  const formHtml = formMatch[1];

  const aiIndex = formHtml.indexOf('id="aiApiKey"');
  const supadataIndex = formHtml.indexOf('id="supadataApiKey"');
  assert.ok(aiIndex >= 0, "Expected DeepSeek API key input");
  assert.ok(supadataIndex >= 0, "Expected Supadata API key input");
  assert.ok(
    aiIndex < supadataIndex,
    "Expected AI provider (DeepSeek) card to be Card 1 before YouTube captions (Supadata) Card 2",
  );
  assert.match(
    formHtml,
    /id="youtubeCaptionsCard"[\s\S]*class="scope-note"[\s\S]*YouTube only\. Bilibili works automatically without a key\./,
  );
});

test("language preference persists through extension-compatible storage", async () => {
  const storedValues = {};
  const chromeApi = {
    storage: {
      local: {
        async get(key) {
          return Object.hasOwn(storedValues, key)
            ? { [key]: storedValues[key] }
            : {};
        },
        async set(items) {
          Object.assign(storedValues, items);
        },
        async remove() {},
        async clear() {},
      },
    },
  };
  const storage = options.createStorageAdapter(chromeApi);

  await options.persistPreferredLanguage(storage, "zh-CN");

  assert.equal(storedValues[options.LANGUAGE_STORAGE_KEY], "zh-CN");
  assert.equal(await options.readPreferredLanguage(storage), "zh-CN");
});

test("theme preference persists under ytd_theme in extension and preview storage", async () => {
  const storedValues = {};
  const chromeApi = {
    storage: {
      local: {
        async get(key) {
          return Object.hasOwn(storedValues, key)
            ? { [key]: storedValues[key] }
            : {};
        },
        async set(items) {
          Object.assign(storedValues, items);
        },
        async remove() {},
        async clear() {},
      },
    },
  };
  const extensionStorage = options.createStorageAdapter(chromeApi);
  assert.equal(options.THEME_STORAGE_KEY, "ytd_theme");
  assert.equal(await options.readPreferredTheme(extensionStorage), "auto");

  await options.persistPreferredTheme(extensionStorage, "dark");
  assert.equal(storedValues.ytd_theme, "dark");
  assert.equal(await options.readPreferredTheme(extensionStorage), "dark");

  await options.persistPreferredTheme(extensionStorage, "invalid-theme");
  assert.equal(storedValues.ytd_theme, "auto");
  assert.equal(options.normalizeTheme("invalid-theme"), "auto");

  const localStorage = createLocalStorage();
  const previewSession = options.createStorageAdapter(null, localStorage);
  await options.persistPreferredTheme(previewSession, "light");

  const reopenedPreview = options.createStorageAdapter(null, localStorage);
  assert.equal(await options.readPreferredTheme(reopenedPreview), "light");
});

test("non-extension preview safely persists language in localStorage", async () => {
  const localStorage = createLocalStorage();
  const firstSession = options.createStorageAdapter(null, localStorage);

  await options.persistPreferredLanguage(firstSession, "zh-CN");

  const reopenedSession = options.createStorageAdapter(null, localStorage);
  assert.equal(await options.readPreferredLanguage(reopenedSession), "zh-CN");
  assert.equal(options.normalizeLanguage("unsupported"), "en");
});

test("preview clears legacy credentials and only persists UI preferences", async () => {
  const local = createLocalStorage();
  const legacy = "youtubeDigestPreview:ytd_settings";
  local.setItem(legacy, JSON.stringify({ aiApiKey: "fixture" }));
  local.setItem("other-app", "unchanged");
  const preview = options.createStorageAdapter(null, local);
  assert.equal(local.getItem(legacy), null);
  await assert.rejects(
    preview.set({ ytd_settings: { aiApiKey: "fixture" } }),
    /installed extension/,
  );
  assert.deepEqual(await preview.get("ytd_settings"), {});
  assert.equal(local.getItem(legacy), null);
  assert.equal(local.getItem("other-app"), "unchanged");
});

test("Delete all notes removes screenshot data together and leaves settings and digests in place", async () => {
  const handlers = new Map();
  const nodes = new Map();
  const keys = [
    "digest_lesson",
    "ytd_settings",
    "ytd_notes",
    "ytd_screenshot_note_a",
    "ytd_screenshot_note_b",
  ];
  const removals = [];
  const context = {
    chrome: {
      storage: {
        local: {
          async getKeys() {
            return keys;
          },
          async remove(selected) {
            removals.push(Array.from(selected));
          },
          async get() {
            throw new Error("Bulk deletion should not read the image data");
          },
        },
      },
    },
    document: {
      readyState: "loading",
      addEventListener() {},
      querySelectorAll() {
        return [];
      },
      getElementById(id) {
        if (!nodes.has(id)) {
          nodes.set(id, {
            addEventListener(type, fn) {
              handlers.set(id + "/" + type, fn);
            },
          });
        }
        return nodes.get(id);
      },
    },
    location: { protocol: "chrome-extension:" },
    YTD_SETTINGS: {},
  };
  vm.createContext(context);
  vm.runInContext(read("digest-cache.js"), context);
  vm.runInContext(read("options.js"), context);
  await handlers.get("clearNotesBtn/click")();
  assert.deepEqual(removals, [
    ["ytd_notes", "ytd_screenshot_note_a", "ytd_screenshot_note_b"],
  ]);
});

test("language controls expose a labelled group and one pressed button", () => {
  const html = read("options.html");
  assert.match(
    html,
    /class="language-switch"[\s\S]*role="group"[\s\S]*aria-label="Interface language"/,
  );
  assert.match(
    html,
    /data-language="en"[\s\S]*aria-pressed="true"[\s\S]*English/,
  );
  assert.match(
    html,
    /data-language="zh-CN"[\s\S]*aria-pressed="false"[\s\S]*中文/,
  );

  const buttons = ["en", "zh-CN"].map((language) => ({
    dataset: { language },
    attributes: {},
    setAttribute(name, value) {
      this.attributes[name] = value;
    },
  }));
  options.updateLanguageButtonState(buttons, "zh-CN");

  assert.equal(buttons[0].attributes["aria-pressed"], "false");
  assert.equal(buttons[1].attributes["aria-pressed"], "true");
});

test("appearance theme controls use an accessible button group and sync with VISTILL_UI", async () => {
  const html = read("options.html");
  assert.match(
    html,
    /class="theme-switch"[\s\S]*role="group"[\s\S]*aria-label="Color theme"/,
  );
  assert.match(
    html,
    /data-theme="auto"[\s\S]*aria-pressed="true"[\s\S]*Auto/,
  );
  assert.match(
    html,
    /data-theme="light"[\s\S]*aria-pressed="false"[\s\S]*Light/,
  );
  assert.match(
    html,
    /data-theme="dark"[\s\S]*aria-pressed="false"[\s\S]*Dark/,
  );

  const buttons = ["auto", "light", "dark"].map((theme) => ({
    dataset: { theme },
    attributes: {},
    setAttribute(name, value) {
      this.attributes[name] = value;
    },
  }));
  options.updateThemeButtonState(buttons, "dark");
  assert.equal(buttons[0].attributes["aria-pressed"], "false");
  assert.equal(buttons[1].attributes["aria-pressed"], "false");
  assert.equal(buttons[2].attributes["aria-pressed"], "true");

  const docAttrs = new Map();
  const mockDoc = {
    documentElement: {
      setAttribute(name, value) {
        docAttrs.set(name, value);
      },
      removeAttribute(name) {
        docAttrs.delete(name);
      },
    },
  };
  options.applyPreferredTheme(mockDoc, "dark");
  assert.equal(docAttrs.get("data-theme"), "dark");
  options.applyPreferredTheme(mockDoc, "light");
  assert.equal(docAttrs.get("data-theme"), "light");
  options.applyPreferredTheme(mockDoc, "auto");
  assert.equal(docAttrs.has("data-theme"), false);

  // Full VM check with i18n.js (VISTILL_UI) loaded before options.js
  const storedValues = { ytd_theme: "light" };
  const vmDocAttrs = new Map();
  const nodes = new Map();
  const vmThemeButtons = ["auto", "light", "dark"].map((theme) => {
    const listeners = {};
    return {
      dataset: { theme },
      attributes: {},
      setAttribute(name, value) {
        this.attributes[name] = value;
      },
      addEventListener(type, fn) {
        listeners[type] = fn;
      },
      click() {
        return listeners.click?.();
      },
    };
  });
  let domLoadedHandler;
  const context = {
    chrome: {
      storage: {
        local: {
          async setAccessLevel() {},
          async get(key) {
            return Object.hasOwn(storedValues, key)
              ? { [key]: storedValues[key] }
              : {};
          },
          async set(items) {
            Object.assign(storedValues, items);
          },
          async remove() {},
          async clear() {},
        },
      },
    },
    document: {
      readyState: "loading",
      documentElement: {
        lang: "en",
        setAttribute(name, value) {
          vmDocAttrs.set(name, value);
        },
        removeAttribute(name) {
          vmDocAttrs.delete(name);
        },
      },
      addEventListener(type, fn) {
        if (type === "DOMContentLoaded") domLoadedHandler = fn;
      },
      querySelectorAll(selector) {
        if (selector === "button[data-theme]") return vmThemeButtons;
        return [];
      },
      getElementById(id) {
        if (!nodes.has(id)) {
          nodes.set(id, {
            value: "",
            disabled: false,
            textContent: "",
            addEventListener() {},
          });
        }
        return nodes.get(id);
      },
    },
    location: { protocol: "chrome-extension:" },
    YTD_SETTINGS: {
      STORAGE_KEY: "ytd_settings",
      migrateLegacyCustom() {
        return {
          migrated: false,
          settings: { aiApiKey: "", supadataApiKey: "" },
        };
      },
    },
  };
  vm.createContext(context);
  vm.runInContext(read("i18n.js"), context);
  vm.runInContext(read("digest-cache.js"), context);
  vm.runInContext(read("options.js"), context);
  await domLoadedHandler();

  assert.equal(vmDocAttrs.get("data-theme"), "light");
  assert.equal(vmThemeButtons[1].attributes["aria-pressed"], "true");

  await vmThemeButtons[2].click();
  assert.equal(storedValues.ytd_theme, "dark");
  assert.equal(vmDocAttrs.get("data-theme"), "dark");
  assert.equal(vmThemeButtons[2].attributes["aria-pressed"], "true");

  await vmThemeButtons[0].click();
  assert.equal(storedValues.ytd_theme, "auto");
  assert.equal(vmDocAttrs.has("data-theme"), false);
  assert.equal(vmThemeButtons[0].attributes["aria-pressed"], "true");
});

test("customization guidance is concise and has a visible placeholder reminder", () => {
  const html = read("options.html");
  const steps = html.match(
    /<ol class="customization-steps">([\s\S]*?)<\/ol>/,
  );

  assert.ok(steps, "Expected a numbered customization guide");
  assert.equal((steps[1].match(/<li\b/g) || []).length, 3);
  assert.match(html, /class="prompt-reminder"/);
  assert.match(html, /role="note"/);
  assert.equal(
    options.translate("zh-CN", "customizationReminder"),
    "复制前，请先把 [PROVIDER] 和 [MODEL] 替换成你想使用的服务和模型。",
  );
  assert.equal(
    options.translate("en", "customizationStepFolder"),
    "Open the extracted Vistill project folder in your coding agent.",
  );
  assert.equal(
    options.translate("zh-CN", "customizationStepFolder"),
    "在编程 Agent 中打开 Vistill 解压后的项目文件夹。",
  );
  assert.doesNotMatch(html, /~\/Documents\/video-digest/);
  assert.doesNotMatch(html, /%USERPROFILE%\\Documents\\video-digest/);
});

test("customization prompt switches languages and preserves technical values", () => {
  const html = read("options.html");
  const englishPrompt = options.translate("en", "customizationPrompt");
  const chinesePrompt = options.translate("zh-CN", "customizationPrompt");

  assert.match(html, /placeholder="Paste your Supadata key"/);
  assert.match(html, /placeholder="Paste your DeepSeek key"/);
  assert.match(html, /https:\/\/dash\.supadata\.ai\/auth\/sign-up/);
  assert.match(html, /https:\/\/platform\.deepseek\.com\/api_keys/);
  assert.ok(html.includes(`>${englishPrompt}</textarea>`));
  assert.match(
    englishPrompt,
    /verify that it contains manifest\.json and that the manifest name is Vistill\./,
  );
  assert.match(chinesePrompt, /^请把当前本地 Vistill 工作区改为使用/);
  assert.match(
    chinesePrompt,
    /确认其中包含 manifest\.json，且 manifest 中的 name 是 Vistill。/,
  );
  assert.notEqual(chinesePrompt, englishPrompt);
  assert.match(
    englishPrompt,
    /Keep DeepSeek-only request fields and retry behavior isolated to DeepSeek\. Handle provider-specific rules separately so one provider does not affect another\./,
  );
  assert.match(
    chinesePrompt,
    /DeepSeek 专用的请求参数和重试逻辑继续只用于 DeepSeek。新服务的专属规则请单独处理，避免相互影响。/,
  );

  for (const prompt of [englishPrompt, chinesePrompt]) {
    assert.match(prompt, /\[PROVIDER\]/);
    assert.match(prompt, /\[MODEL\]/);
    assert.match(prompt, /manifest\.json/);
    assert.match(prompt, /Vistill/);
    assert.match(prompt, /README\.md/);
    assert.match(prompt, /README\.zh-CN\.md/);
    assert.match(prompt, /PRIVACY\.md/);
    assert.match(prompt, /SECURITY\.md/);
    assert.match(prompt, /npm test/);
    assert.match(prompt, /npm run check/);
    assert.match(prompt, /npm run package/);
    assert.doesNotMatch(prompt, /—/);
  }
  const textareaTag = html.match(/<textarea id="customizationPrompt"[^>]*>/);
  assert.ok(textareaTag, "Expected the customization prompt textarea");
  assert.doesNotMatch(textareaTag[0], /\sreadonly(?:\s|=|>)/);
  assert.match(
    textareaTag[0],
    /aria-describedby="customizationPromptReminder"/,
  );
  assert.doesNotMatch(html, /<textarea id="customizationPrompt"[^>]*data-i18n/);
});

test("language switching preserves edited prompt drafts for the page session", () => {
  const drafts = options.createPromptDrafts();
  const chineseDefault = drafts["zh-CN"];

  const chinese = options.switchPromptDraft(
    drafts,
    "en",
    "zh-CN",
    "Edited English [PROVIDER] [MODEL]",
  );
  assert.equal(chinese.prompt, chineseDefault);

  const english = options.switchPromptDraft(
    drafts,
    "zh-CN",
    "en",
    "已编辑中文 [PROVIDER] [MODEL]",
  );
  assert.equal(english.prompt, "Edited English [PROVIDER] [MODEL]");

  const restoredChinese = options.switchPromptDraft(
    drafts,
    "en",
    "zh-CN",
    english.prompt,
  );
  assert.equal(restoredChinese.prompt, "已编辑中文 [PROVIDER] [MODEL]");
});

test("copy helper writes the current edited textarea value", async () => {
  const writes = [];
  const clipboard = {
    async writeText(value) {
      writes.push(value);
    },
  };

  await options.copyPromptValue(
    clipboard,
    "My edited prompt for [PROVIDER] and [MODEL]",
  );

  assert.deepEqual(writes, ["My edited prompt for [PROVIDER] and [MODEL]"]);
});

test("localized prompt updates preserve the textarea selection and scroll", () => {
  const textarea = {
    value: options.translate("en", "customizationPrompt"),
    selectionStart: 12,
    selectionEnd: 48,
    selectionDirection: "forward",
    scrollTop: 90,
    scrollLeft: 7,
    setSelectionRange(start, end, direction) {
      this.selectionStart = start;
      this.selectionEnd = end;
      this.selectionDirection = direction;
    },
  };
  const chinesePrompt = options.translate("zh-CN", "customizationPrompt");

  options.updateLocalizedPrompt(textarea, chinesePrompt);

  assert.equal(textarea.value, chinesePrompt);
  assert.equal(textarea.selectionStart, 12);
  assert.equal(textarea.selectionEnd, 48);
  assert.equal(textarea.selectionDirection, "forward");
  assert.equal(textarea.scrollTop, 90);
  assert.equal(textarea.scrollLeft, 7);
});
