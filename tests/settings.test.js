const test = require("node:test");
const assert = require("node:assert/strict");

const settings = require("../settings.js");

test("DeepSeek defaults use V4 Flash", () => {
  const normalized = settings.normalize({
    provider: "unexpected",
    aiApiKey: "  example-key  ",
    aiBaseUrl: "https://api.example.com/v1",
    aiModel: "example-model",
    supadataApiKey: "  example-supadata  ",
  });

  assert.equal(normalized.provider, "deepseek");
  assert.equal(normalized.aiBaseUrl, "https://api.deepseek.com");
  assert.equal(normalized.aiModel, "deepseek-v4-flash");
  assert.equal(normalized.aiApiKey, "example-key");
  assert.equal(normalized.supadataApiKey, "example-supadata");
  assert.equal(
    settings.chatCompletionsUrl(),
    "https://api.deepseek.com/chat/completions",
  );
});

test("legacy custom migration clears only the AI key and is idempotent", () => {
  const legacy = {
    provider: "custom",
    aiApiKey: "custom-secret",
    aiBaseUrl: "https://api.example.com/v1",
    aiModel: "example-model",
    supadataApiKey: " supadata-secret ",
  };
  const first = settings.migrateLegacyCustom(legacy);

  assert.equal(first.migrated, true);
  assert.equal(first.settings.provider, "deepseek");
  assert.equal(first.settings.aiBaseUrl, settings.DEFAULTS.aiBaseUrl);
  assert.equal(first.settings.aiModel, settings.DEFAULTS.aiModel);
  assert.equal(first.settings.aiApiKey, "");
  assert.equal(first.settings.supadataApiKey, "supadata-secret");

  const second = settings.migrateLegacyCustom(first.settings);
  assert.equal(second.migrated, false);
  assert.deepEqual(second.settings, first.settings);

  const configuredDeepSeek = settings.normalize({
    ...first.settings,
    aiApiKey: "new-deepseek-key",
  });
  assert.equal(configuredDeepSeek.aiApiKey, "new-deepseek-key");
});

test("Supadata receives a canonical YouTube URL", () => {
  assert.equal(
    settings.canonicalYouTubeUrl("ydTeb_I0b94"),
    "https://www.youtube.com/watch?v=ydTeb_I0b94",
  );
  assert.throws(
    () => settings.canonicalYouTubeUrl('"><script>'),
    /Invalid YouTube video ID/,
  );
});

test("Bilibili note IDs and timestamp links round-trip the exact video part", () => {
  const base = "https://www.bilibili.com/video/BV1GJ411x7h7/";
  assert.equal(settings.getWatchVideoId(base), "bili:BV1GJ411x7h7:p1");
  const id = settings.getWatchVideoId(base + "?spm_id_from=test&p=12&t=12");
  assert.equal(id, "bili:BV1GJ411x7h7:p12");
  assert.ok(settings.isBilibiliVideoId(id));
  assert.equal(settings.canonicalVideoUrl(id), base + "?p=12");
  assert.equal(settings.timestampedVideoUrl(id, 48.4), base + "?p=12&t=48");
  assert.equal(settings.getWatchVideoId(settings.timestampedVideoUrl(id, 48)), id);
  assert.equal(settings.timestampedVideoUrl("ydTeb_I0b94", 48), "https://www.youtube.com/watch?v=ydTeb_I0b94&t=48s");
  for (const url of [base + "?p=0", base + "?p=-2", base + "?p=12x", base + "comments", base.replace(".com", ".com.evil.invalid")]) {
    assert.equal(settings.getWatchVideoId(url), null);
  }
  assert.throws(() => settings.canonicalYouTubeUrl(id));
  assert.throws(() => settings.timestampedVideoUrl(id + "#injection", 48));
});
