const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("manifest uses minimized install-time permissions", () => {
  const manifest = JSON.parse(read("manifest.json"));
  const packageJson = JSON.parse(read("package.json"));

  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.minimum_chrome_version, "116");
  assert.equal(packageJson.version, manifest.version);
  assert.equal(manifest.version, "2.0.0");
  assert.equal(Object.hasOwn(manifest, "key"), false);
  assert.equal(manifest.options_ui.page, "options.html");
  assert.equal(manifest.action.default_title, "Open Vistill");
  assert.equal(manifest.action.default_icon["32"], "icons/icon32.png");
  assert.equal(manifest.icons["32"], "icons/icon32.png");
  assert.deepEqual(manifest.content_scripts[0].js, ["settings.js", "i18n.js", "content.js"]);
  assert.ok(!manifest.permissions.includes("activeTab"));
  assert.ok(manifest.host_permissions.includes("https://api.deepseek.com/*"));
  assert.equal(Object.hasOwn(manifest, "optional_host_permissions"), false);
  assert.ok(manifest.host_permissions.includes("https://www.bilibili.com/*"));
  assert.ok(manifest.permissions.includes("unlimitedStorage"));
  assert.ok(!manifest.permissions.includes("tabCapture"));
  for (const host of ["api.bilibili.com", "aisubtitle.hdslb.com", "subtitle.bilibili.com"]) {
    assert.ok(manifest.host_permissions.includes("https://" + host + "/*"));
  }
  assert.ok(manifest.host_permissions.includes("https://i0.hdslb.com/bfs/subtitle/*"));

  const checkScript = read("scripts/check-release.sh");
  for (const file of ["icons/icon32.png", "tokens.css", "i18n.js"]) {
    assert.ok(fs.existsSync(path.join(root, file)), `Missing required asset: ${file}`);
    assert.match(checkScript, new RegExp(`"${file.replace(".", "\\.")}"`));
  }
});

test("shared design tokens and i18n are loaded across all extension HTML surfaces", () => {
  const surfaces = [
    { html: "sidepanel.html", css: "sidepanel.css", js: "sidepanel.js" },
    { html: "options.html", css: "options.css", js: "options.js" },
    { html: "note-card.html", css: "note-card.css", js: "note-card.js" },
  ];

  for (const surface of surfaces) {
    const markup = read(surface.html);
    const tokensIdx = markup.indexOf('href="tokens.css"');
    const surfaceCssIdx = markup.indexOf(`href="${surface.css}"`);
    const i18nIdx = markup.indexOf('src="i18n.js"');
    const surfaceJsIdx = markup.indexOf(`src="${surface.js}"`);

    assert.ok(tokensIdx !== -1, `${surface.html} must load tokens.css`);
    assert.ok(surfaceCssIdx > tokensIdx, `${surface.html} must load tokens.css before ${surface.css}`);
    assert.ok(i18nIdx !== -1, `${surface.html} must load i18n.js`);
    assert.ok(surfaceJsIdx > i18nIdx, `${surface.html} must load i18n.js before ${surface.js}`);
  }
});

test("release copy documents current scope without em dashes", () => {
  const readme = read("README.md");
  const chineseReadme = read("README.zh-CN.md");
  const privacyDoc = read("PRIVACY.md");
  const securityDoc = read("SECURITY.md");
  const manifest = JSON.parse(read("manifest.json"));
  const packageJson = JSON.parse(read("package.json"));

  assert.doesNotMatch(readme, /—/);
  assert.doesNotMatch(chineseReadme, /—/);
  assert.doesNotMatch(privacyDoc, /—/);
  assert.doesNotMatch(securityDoc, /—/);
  assert.doesNotMatch(manifest.description, /—/);
  assert.doesNotMatch(packageJson.description, /—/);

  assert.equal(manifest.name, "Vistill");
  assert.equal(manifest.homepage_url, "https://github.com/Seal-CJH/vistill");
  assert.equal(packageJson.name, "vistill");
  assert.match(read("scripts/package-extension.sh"), /vistill-v\$version\.zip/);
  assert.match(read(".github/workflows/ci.yml"), /dist\/vistill-v\*\.zip/);
  for (const doc of [readme, chineseReadme]) {
    assert.match(doc, /\[[^\]\n]*YouTube Digest[^\]\n]*\]\(https:\/\/github\.com\/zarazhangrui\/youtube-digest\)/);
    assert.match(doc, /Zara Zhang/);
    assert.match(doc, /Seal-CJH/);
    const installPrompt = doc.split("\n").find((line) => line.startsWith("> "));
    assert.ok(installPrompt?.includes("https://github.com/Seal-CJH/vistill"));
    assert.match(doc, /https:\/\/github\.com\/Seal-CJH\/vistill\/releases\/latest/);
    assert.match(doc, /https:\/\/github\.com\/Seal-CJH\/vistill\/tree\/main/);
    assert.doesNotMatch(doc, /Seal-CJH\/video-digest/);
  }
  assert.match(read("LICENSE"), /Copyright \(c\) 2026 Zara Zhang/);
  assert.match(readme, /^# Vistill$/m);
  assert.match(
    readme,
    /Study YouTube and Bilibili videos in one Chrome side panel\./,
  );
  assert.doesNotMatch(readme, /before deciding how much of it to watch/i);
  assert.match(readme, /raw\.githubusercontent\.com\/Seal-CJH\/vistill\/main\/scripts\/install\.sh/);
  assert.match(readme, /raw\.githubusercontent\.com\/Seal-CJH\/vistill\/main\/scripts\/install\.ps1/);
  assert.match(readme, /^### Option 2: Install with your coding agent$/m);
  assert.match(
    readme,
    /permanent folder I choose[\s\S]*tell me its exact full path[\s\S]*If I need a suggestion during this first installation[\s\S]*`~\/Documents\/vistill`[\s\S]*`%USERPROFILE%\\Documents\\vistill`[\s\S]*do not assume either path/,
  );
  assert.match(
    readme,
    /Moving or deleting the source folder breaks the unpacked extension until you load it again from the new location\./,
  );
  assert.match(
    readme,
    /selecting the exact project folder you chose in Chrome with \*\*Load unpacked\*\*/,
  );
  assert.match(
    readme,
    /select the exact project folder you chose, which must contain `manifest\.json`/i,
  );
  assert.doesNotMatch(readme, /^## Contributing$/m);
  assert.match(chineseReadme, /^# Vistill \(视澄\)$/m);
  assert.match(chineseReadme, /在 Chrome 侧边栏[\s\S]*学习 YouTube 和 B 站视频/);
  assert.match(chineseReadme, /raw\.githubusercontent\.com\/Seal-CJH\/vistill\/main\/scripts\/install\.sh/);
  assert.match(chineseReadme, /raw\.githubusercontent\.com\/Seal-CJH\/vistill\/main\/scripts\/install\.ps1/);
  assert.match(chineseReadme, /^### 方式 2：让你的编程 Agent 帮你安装$/m);
  assert.match(
    chineseReadme,
    /我选择的长期保留文件夹[\s\S]*告诉我准确的完整路径[\s\S]*第一次安装时需要位置建议[\s\S]*`~\/Documents\/vistill`[\s\S]*`%USERPROFILE%\\Documents\\vistill`[\s\S]*不要假设我一定使用这些路径/,
  );
  assert.match(
    chineseReadme,
    /如果移动或删除源代码文件夹，Chrome 中加载的扩展会失效，需要从新的位置重新加载。/,
  );
  assert.match(
    chineseReadme,
    /“加载已解压的扩展程序”选择你刚才确定的那个准确项目文件夹/,
  );
  assert.match(
    chineseReadme,
    /选择你刚才确定的那个准确项目文件夹，其中必须包含 `manifest\.json`/,
  );
  assert.match(chineseReadme, /增加更多翻译语言/);
  for (const doc of [readme, chineseReadme]) {
    assert.match(doc, /docs\/media\/youtube-demo\.gif/);
    assert.match(doc, /docs\/media\/bilibili-demo\.gif/);
    assert.match(doc, /docs\/media\/youtube-bilingual\.png/);
    assert.match(doc, /docs\/media\/cross-video-obsidian\.png/);
  }

  assert.match(readme, /100 credits per month/i);
  assert.match(readme, /native transcript request uses \*\*1 credit\*\*/i);
  assert.match(readme, /generated transcript costs \*\*2 credits per video minute\*\*/i);
  assert.match(readme, /HTTP `206` still uses \*\*1 credit\*\*/i);
  assert.match(readme, /forces `mode=native`/i);
  assert.match(readme, /roughly 100 transcript lookups per month/i);
  assert.match(readme, /supadata\.ai\/pricing/i);
  assert.match(readme, /docs\.supadata\.ai\/get-transcript/i);
  assert.match(readme, /dash\.supadata\.ai\/auth\/sign-up/i);
  assert.match(readme, /platform\.deepseek\.com\/api_keys/i);
  assert.match(readme, /api-docs\.deepseek\.com/i);
  assert.match(readme, /api-docs\.deepseek\.com\/quick_start\/pricing/i);
  assert.match(readme, /\$0\.007[\s\S]*\$0\.014/);
  assert.match(readme, /\$0\.22[\s\S]*\$0\.44/);
  assert.match(readme, /\$0\.66[\s\S]*\$1\.32/);
  assert.match(readme, /01:00–04:00[\s\S]*06:00–10:00 UTC/);
  assert.match(readme, /20-minute English talk/i);
  assert.match(readme, /32,600 input tokens/i);
  assert.match(readme, /\$0\.003[^\n]*\$0\.010 USD/i);
  assert.match(readme, /\$0\.005[^\n]*\$0\.020 USD/i);
  assert.match(chineseReadme, /api-docs\.deepseek\.com\/quick_start\/pricing/i);
  assert.match(chineseReadme, /\$0\.007[\s\S]*\$0\.014/);
  assert.match(chineseReadme, /\$0\.22[\s\S]*\$0\.44/);
  assert.match(chineseReadme, /\$0\.66[\s\S]*\$1\.32/);
  assert.match(chineseReadme, /UTC 01:00–04:00[\s\S]*06:00–10:00/);
  assert.match(chineseReadme, /20 \u5206\u949f\u82f1\u6587\u89c6\u9891/);
  assert.match(chineseReadme, /32,600 \u4e2a\u8f93\u5165 token/);
  assert.match(chineseReadme, /\$0\.003[^\n]*\$0\.010 USD/);
  assert.match(chineseReadme, /\$0\.005[^\n]*\$0\.020 USD/);
  assert.match(chineseReadme, /dash\.supadata\.ai\/auth\/sign-up/i);
  assert.match(chineseReadme, /platform\.deepseek\.com\/api_keys/i);
  assert.match(readme, /^### The Vistill button is missing on a video page$/m);
  assert.match(
    chineseReadme,
    /^### 视频页面没有显示 Vistill 按钮$/m,
  );

  const optionsPage = read("options.html");
  const optionsStyles = read("options.css");
  const optionsScript = read("options.js");
  assert.match(optionsPage, /https:\/\/github\.com\/Seal-CJH\/vistill/);
  assert.match(optionsPage, /dash\.supadata\.ai\/auth\/sign-up/i);
  assert.match(optionsPage, /platform\.deepseek\.com\/api_keys/i);
  assert.doesNotMatch(optionsPage, /<select\b/i);
  assert.doesNotMatch(optionsPage, /id="(?:provider|aiBaseUrl|aiModel)"/);
  const detailsTag = optionsPage.match(
    /<details\b[^>]*class="card customization-card"[^>]*>/,
  );
  assert.ok(detailsTag, "Expected a native Local remix details disclosure");
  assert.doesNotMatch(detailsTag[0], /\sopen(?:\s|=|>)/i);
  assert.match(
    optionsPage,
    /<summary class="customization-summary">[\s\S]*Want to use another AI model\?[\s\S]*Edit and copy a safe prompt for your coding agent[\s\S]*<\/summary>/,
  );
  assert.match(
    optionsPage,
    /class="customization-steps"[\s\S]*Open the extracted Vistill project folder in your coding agent\.[\s\S]*Replace \[PROVIDER\] and \[MODEL\][\s\S]*Never include API keys[\s\S]*<\/ol>/,
  );
  assert.match(
    optionsPage,
    /class="prompt-reminder"[\s\S]*Before copying, replace \[PROVIDER\] and \[MODEL\]/,
  );
  assert.doesNotMatch(optionsPage, /~\/Documents\/(?:video-digest|vistill)/);
  assert.doesNotMatch(optionsPage, /%USERPROFILE%\\Documents\\(?:video-digest|vistill)/);
  assert.match(optionsPage, /id="copyCustomizationPromptBtn"/);
  assert.match(optionsStyles, /\.customization-summary:hover\s*\{/);
  assert.match(optionsStyles, /\.customization-summary:focus-visible\s*\{/);
  assert.match(optionsStyles, /\.data-card\s*\{[^}]*margin-top:\s*36px;/);
  assert.match(optionsScript, /clipboard\.writeText/);
  assert.match(optionsScript, /Edited prompt copied\./);
  assert.match(optionsScript, /migration\.migrated[\s\S]*storage\.set/);

  const customizationPrompt = `Customize this local Vistill workspace to use [PROVIDER] with [MODEL]. Work only in the current workspace. Before editing, verify that it contains manifest.json and that the manifest name is Vistill. If verification fails, stop and ask me to open the extracted Vistill project folder in my coding agent. Do not search other folders, edit a guessed copy, assume an installation path, or claim Chrome can reveal the absolute OS source path. Update the provider's API endpoint, request format, and minimum Chrome host permissions. Preserve bring-your-own-key and local Chrome storage. Never put API keys in source code, commits, logs, screenshots, this prompt, or chat; after the code is ready, tell me where to enter the key myself. Keep DeepSeek-only request fields and retry behavior isolated to DeepSeek. Handle provider-specific rules separately so one provider does not affect another. Update README.md, README.zh-CN.md, PRIVACY.md, SECURITY.md, and tests. Run npm test, npm run check, and npm run package. Then explain how to reload the unpacked extension and test it on YouTube and Bilibili videos.`;
  assert.ok(optionsPage.includes(`>${customizationPrompt}</textarea>`));
  assert.doesNotMatch(customizationPrompt, /Documents|USERPROFILE/);

  assert.match(readme, /Remix it with your coding agent/);
  assert.match(readme, /more translation languages/i);
  assert.match(readme, /custom(?:ized)? summary templates/i);
  assert.match(readme, /vocabulary notebook/i);
  assert.match(
    readme,
    /first open the exact Vistill project folder that Chrome loaded through \*\*Load unpacked\*\* in your coding agent/,
  );
  assert.match(
    chineseReadme,
    /先在编程 Agent 中打开 Chrome 通过“加载已解压的扩展程序”使用的那个准确的 Vistill 项目文件夹/,
  );

  const publishedDocs = [
    readme,
    chineseReadme,
    privacyDoc,
    securityDoc,
  ].join("\n");
  assert.doesNotMatch(publishedDocs, /custom OpenAI-compatible/i);
  assert.doesNotMatch(publishedDocs, /optional custom-origin/i);
  assert.doesNotMatch(publishedDocs, /chosen AI provider/i);
  assert.doesNotMatch(publishedDocs, /configure a different OpenAI-compatible/i);
  assert.match(readme, /published version supports DeepSeek V4 Flash as its only AI provider/i);
  assert.match(chineseReadme, /发布版本只支持 DeepSeek V4 Flash/);
});

test("product UI contains no emoji or emoji-like pictographs", () => {
  const productUi = [
    read("sidepanel.html"),
    read("sidepanel.js"),
    read("content.js"),
    read("options.html"),
    read("options.js"),
    read("note-card.html"),
    read("note-card.js"),
    read("i18n.js"),
  ].join("\n");

  assert.doesNotMatch(
    productUi,
    /\p{Extended_Pictographic}|[✓✕⧉▶]/u,
  );
  assert.doesNotMatch(productUi, /&#(?:9655|9888);/);
});

test("selection actions use two equal edge-to-edge hover areas", () => {
  const css = read("sidepanel.css");

  const layout = css.match(/\.explain-tooltip\[data-mode="selection"\]\s*\{([^}]*)\}/)?.[1];
  assert.match(layout, /padding:\s*0;/);
  assert.match(layout, /gap:\s*0;/);
  assert.match(css, /\.explain-tooltip\[data-mode="selection"\] button\s*\{[^}]*flex:\s*1;[^}]*border-radius:\s*0;/);
  assert.match(css, /\.explain-tooltip\[data-mode="selection"\] button:focus-visible\s*\{[^}]*outline:/);
});

test("note delete is an accessible SVG action at the end of the action row", () => {
  const js = read("sidepanel.js");
  const css = read("sidepanel.css");

  assert.match(
    js,
    /<div class="note-actions">[\s\S]*class="[^"]*note-copy-link[^"]*"[\s\S]*class="note-delete"[\s\S]*aria-label="Delete note"[\s\S]*<svg viewBox="0 0 24 24" aria-hidden="true">/,
  );
  assert.doesNotMatch(js, /class="note-delete"[^>]*>Delete<\/button>/);
  assert.match(
    css,
    /\.note-delete\s*\{[^}]*place-items:\s*center;[^}]*margin-left:\s*auto;/,
  );
  assert.match(css, /\.note-delete:focus-visible\s*\{[^}]*outline:/);
});

test("notes filters preserve selected contrast and expose pressed state", () => {
  const html = read("sidepanel.html");
  const css = read("sidepanel.css");
  const js = read("sidepanel.js");

  assert.match(
    html,
    /id="notesFilterThis"[\s\S]*?aria-pressed="true"[\s\S]*?>[\s\S]*?This Video/,
  );
  assert.match(
    html,
    /id="notesFilterAll"[\s\S]*?aria-pressed="false"[\s\S]*?>[\s\S]*?All Notes/,
  );
  assert.match(
    css,
    /\.notes-filter \.enhance-btn\.active:hover:not\(:disabled\)\s*\{[^}]*background:\s*var\(--accent-fill-hover\);[^}]*color:\s*var\(--on-accent\);/,
  );
  assert.match(
    css,
    /\.notes-filter \.enhance-btn:hover:not\(:disabled\)\s*\{[^}]*background:\s*transparent;[^}]*color:\s*var\(--text-secondary\);/,
  );
  assert.match(css, /\.notes-filter \.enhance-btn:focus-visible\s*\{[^}]*outline:/);
  assert.match(js, /setNotesFilter\(false\)/);
  assert.match(js, /setNotesFilter\(true\)/);
  assert.match(js, /setAttribute\("aria-pressed", String\(!showAll\)\)/);
  assert.match(js, /setAttribute\("aria-pressed", String\(showAll\)\)/);
});

test("runtime has no source-file credential dependency or retired model", () => {
  const runtime = [
    "background.js",
    "content.js",
    "sidepanel.js",
    "options.js",
    "settings.js",
    "i18n.js",
  ]
    .map(read)
    .join("\n");

  assert.doesNotMatch(runtime, /\bCONFIG\./);
  assert.doesNotMatch(runtime, /importScripts\(["']config\.js/);
  assert.doesNotMatch(runtime, /\bdeepseek-chat\b/);
  assert.match(runtime, /deepseek-v4-flash/);
});

test("retired Remix, reader, and legacy upstream demo files are absent", () => {
  for (const file of [
    "reader.html",
    "reader.js",
    "remix-prompts.js",
    "config.example.js",
    "YouTube Digest demo.png",
    "YouTube Digest demo bilingual.png",
  ]) {
    assert.equal(fs.existsSync(path.join(root, file)), false, file);
  }
});

test("published prompt files contain runtime sections", () => {
  const expectedSections = {
    "prompts/analysis.md": ["System prompt", "User prompt"],
    "prompts/explain.md": ["System prompt", "User prompt"],
    "prompts/note-cleanup.md": ["System prompt", "User prompt"],
    "prompts/translation.md": [
      "Shared base rules",
      "Chinese rules",
      "Transcript batch translation",
      "Interface content translation",
    ],
  };

  for (const [file, sections] of Object.entries(expectedSections)) {
    const markdown = read(file);
    for (const section of sections) {
      assert.match(markdown, new RegExp(`^## ${section}$`, "m"));
    }
  }
});
