# Video Digest

[English](README.md) | [简体中文](README.zh-CN.md)

Study YouTube and Bilibili videos in one Chrome side panel. **Video Digest** is an independent fork maintained by **Seal-CJH**, based on [YouTube Digest by Zara Zhang](https://github.com/zarazhangrui/youtube-digest).

Zara built the YouTube learning workflow, including timestamped transcripts, bilingual translation, AI chapter overviews, explanations, and timestamped notes. This fork builds on [upstream v1.1.5 at `d03e1f6`](https://github.com/zarazhangrui/youtube-digest/tree/d03e1f61e017b032159ffd1821cac6e7693ce0c7).

## What Seal-CJH added

| Feature | How it works in Video Digest |
| --- | --- |
| Bilibili support | Read the current part's subtitles on a BV video. A saved timestamp reopens the right part. You can save notes and screenshots even when captions are unavailable. |
| Screenshot notes | On either platform, capture a slide or demonstration and write your own annotation alongside the timestamped excerpt. |
| A notebook across videos | Group excerpts from different videos under one topic. Let the extension suggest a topic, or choose and edit it yourself. |
| Obsidian export | Export one topic or the whole notebook as Markdown. Notes with screenshots download as a ZIP containing the Markdown and its images. |

[Download Video Digest for Chrome](https://github.com/Seal-CJH/video-digest/releases/latest)

Video Digest is a bring-your-own-key project installed locally from GitHub. It is not available through the Chrome Web Store, does not include API credits, and does not run a developer-operated server.

## From a video frame to a study note

At **0:42** in a lesson on Kepler's second law, the diagram shows two equal areas at opposite ends of an orbit. Press **N**, select **Attach screenshot**, then write the question you want to answer when you revisit the frame.

![The Video Digest note editor at 0:42, with the orbital diagram attached, a personal annotation, and a topic.](docs/media/player-note-with-frame.png)

| Find the passage | Bring notes into Obsidian |
| --- | --- |
| ![Bilibili part two with its own Chinese subtitle track and clickable timestamps.](docs/media/bilibili-part-transcript.png) | ![All Notes showing timestamped excerpts from two lessons under one topic, with Export .zip available.](docs/media/cross-video-topic-export.png) |
| In **Transcript**, click **0:32** to return to the passage that explains why the planet moves faster near the Sun. | In **Notes → All Notes**, select a topic and click **Export .zip**. The archive contains the Markdown and the attached image. |

These screenshots show the v1.6.1 extension using an original sample lesson and example notes.

## Upstream features included in this branch

The `main` source branch also incorporates Zara's v1.2.0 update. Search for a word or phrase in **Transcript** and move between matches. The language setting applies across **Transcript**, **Overview**, and **Notes**. It starts in **Original** for each new video. Choosing Chinese or bilingual translates overview text and saved video excerpts in batches as you use those tabs. Personal annotations and topic names stay local. [Zara's original demo](https://github.com/zarazhangrui/youtube-digest/blob/bb2f7b1aedb6b50c261c0cf35b0acc7ed631d833/YouTube%20Digest%20demo.png)

In part two of the sample lesson, searching for **太阳** (“Sun”) finds five matches. The arrows move the highlight to the next passage. To play that passage, click its timestamp.

![The second of five matches is highlighted at 0:12 while the current playback position remains at 0:32.](docs/media/main-transcript-search.png)

The downloadable v1.6.1 ZIP predates this merge. To use these updates, choose **Code → Download ZIP** on the [main source branch](https://github.com/Seal-CJH/video-digest/tree/main), then follow the **Load unpacked** steps below.

## Install with your coding agent

You do not need to understand the code or use the command line. Send this message to your coding agent:

> Download or clone this project into a permanent folder I choose, tell me its exact full path, and use that same folder for Chrome's Load unpacked step. If I need a suggestion during this first installation, offer `~/Documents/video-digest` on macOS or Linux, or `%USERPROFILE%\Documents\video-digest` on Windows, but do not assume either path. Walk me through installation and setup in simple terms. https://github.com/Seal-CJH/video-digest

Your agent should:

1. Ask where you want to keep the project, download or clone it there, and tell you the exact full path. If you want a suggestion, it can offer `~/Documents/video-digest` on macOS or Linux, or `%USERPROFILE%\Documents\video-digest` on Windows.
2. Open the official Supadata and DeepSeek pages below and help you create your own accounts.
3. Walk you through selecting the exact project folder you chose in Chrome with **Load unpacked**.
4. Show you where to enter your API keys in the extension's **Settings** page.
5. Open a captioned YouTube or Bilibili video and confirm the transcript and translation work.

Keep this folder in the same place after installation. If you move or delete it, Chrome's unpacked extension stops working until you load the extension again from its new permanent folder.

Never paste an API key into an AI chat, source file, screenshot, or public message. Enter keys yourself, directly in the Video Digest Settings page. Your coding agent can point to the correct field without seeing the key.

## Install manually

If you prefer to do it yourself:

1. Open [github.com/Seal-CJH/video-digest](https://github.com/Seal-CJH/video-digest).
2. Open **Releases**, choose the latest Video Digest release, and download `video-digest-v1.6.1.zip` under **Assets** (the version number changes with each release).
3. Choose a permanent folder and unzip the project there. Optional suggestions are `~/Documents/video-digest` on macOS or Linux, or `%USERPROFILE%\Documents\video-digest` on Windows. You may use a different folder.
4. In Chrome, open `chrome://extensions`.
5. Turn on **Developer mode**.
6. Click **Load unpacked**.
7. Select the exact project folder you chose, which must contain `manifest.json`.
8. Pin Video Digest from Chrome's Extensions menu if you want quick access.

To update, replace the files in the same folder Chrome already loads, click **Reload** on the Video Digest card at `chrome://extensions`, then refresh open YouTube or Bilibili video tabs. This keeps your local notes and settings. Uninstalling the extension clears that data. Moving or deleting the source folder breaks the unpacked extension until you load it again from the new location.

## Set up your API keys

Bilibili transcripts, notes, and screenshots work without API keys. To generate Bilibili overviews, translations, or explanations, save a DeepSeek key in Settings. The full YouTube workflow uses both keys below.

1. A **Supadata API key** to retrieve YouTube transcripts.
2. A **DeepSeek API key** for overviews, explanations, translation, note polishing, and classifying excerpts that local matching could not file.

### Get a Supadata API key

1. Open the official [Supadata sign-up page](https://dash.supadata.ai/auth/sign-up).
2. Create an account and complete the short onboarding flow.
3. Supadata generates an API key automatically during onboarding.
4. Open the [Supadata dashboard](https://dash.supadata.ai/) whenever you need to find or manage the key.
5. Copy the key and paste it into **Supadata API key** in Video Digest Settings.

See the [official Supadata documentation](https://docs.supadata.ai/) if the dashboard flow changes.

### Get a DeepSeek API key

1. Open the official [DeepSeek API Keys page](https://platform.deepseek.com/api_keys).
2. Sign in or create a DeepSeek Platform account when prompted.
3. Choose **Create new API key**, give it a recognizable name such as `Video Digest`, and create it.
4. Copy the key immediately. The full key may only be shown once.
5. Paste it into **DeepSeek API key** in Video Digest Settings.
6. If DeepSeek reports insufficient balance, add credit in your DeepSeek Platform account and try again.

See the [official DeepSeek API documentation](https://api-docs.deepseek.com/) for current account and API details.

Open **Settings** from the side panel. You can also open the Video Digest **Options** page from its card at `chrome://extensions` or by right-clicking its toolbar icon. Paste keys only into these Settings fields. Never paste a key into an AI chat, repository file, screenshot, or public message.

The published version supports DeepSeek V4 Flash as its only AI provider:

```text
Base URL: https://api.deepseek.com
Model: deepseek-v4-flash
```

Video Digest sends every DeepSeek request in non-thinking mode for responsive, predictable interactions. The endpoint and model are fixed in Settings, so the only AI credential you enter is your DeepSeek API key. To use another provider or model, copy the safe customization prompt in Settings and give it to a coding agent for your local copy. Never add an API key to that prompt or chat.

Keys and settings are stored in Chrome's local extension storage on your device. Release builds do not include or use `config.js`.

## Use Video Digest

1. Open a standard YouTube or Bilibili BV video with captions. On Bilibili the extension reads the current part's subtitle track, including existing platform-generated captions. If Bilibili requires sign-in, sign in using the same Chrome profile and retry in the panel.
2. Click **Digest** or the extension icon to open the side panel for that tab. Switch away and return to pick up the same video with its cached results.
3. Read the timestamped transcript, or choose **Original**, **中文**, or **双语**.
4. With a DeepSeek key configured, the panel starts preparing **Overview** as soon as the transcript is ready. Read the transcript while the chapters and key quotes are being generated.
5. In **Transcript**, hover over a passage and choose **Add note** to capture it. Select a phrase to see **Add note** and **Explain** for that selection. Starting a note from the transcript, an overview quote, or the player pauses playback. Press play when you are ready to continue. Click a timestamp to jump to that passage.
6. Click **Note** on the player or press **N** to open a note card at the current moment. You can type in **Your thoughts** while the excerpt is being saved, optionally assign a **Topic**, and click **Save** or press **Ctrl/⌘ + Enter**. For an excerpt alone, close the card after capture. The **Note** button beside an **Overview** quote also opens an editor. You can edit saved notes later under **Notes**.
7. Open **Notes → All Notes** to see notes from different videos grouped by topic. The extension uses video titles and excerpts to file new notes and older notes with an empty topic. For example, two coaches' lessons on slice can share the topic **Tennis slice**. An **Auto-assigned** label identifies a topic the extension chose. You can rename or clear it. Notes without a clear match stay in **Unfiled**.
8. Select a topic to export, or select **All topics** to export your notebook grouped by topic. Text-only notes download as Markdown. An export with screenshots downloads as a ZIP. Extract it and move the Markdown file and its image folder into your Obsidian vault together.

### Take a screenshot during a Bilibili lesson

Open a regular BV video in desktop Chrome. When a diagram or demonstration appears, press **N** or click **Note** on the player. Select **Attach screenshot** to preview the frame from the moment you opened the card. Add your observation under **Your thoughts** and click **Save**.

Open **Notes** to review the screenshot. The timestamp takes you back to the same part and playback position. Notes work even when the video has no captions. If the player restricts frame capture, the card explains the issue and you can still save your thoughts and timestamp. The same screenshot control is available on YouTube.

## What works today

- Google Chrome 116 or newer, using the Side Panel API.
- Standard `youtube.com/watch` and `www.bilibili.com/video/BV…` video pages.
- YouTube subtitles from Supadata, with English preferred when available. On Bilibili the extension uses the current part's captions. Creator tracks have priority and Chinese is preferred within each track type.
- Original, Simplified Chinese, and aligned bilingual transcript views.
- AI overviews, selected-text explanations, translation, note polishing, and automatic topic filing.
- Local notes and a local cache for recent transcript and digest results.
- DeepSeek V4 Flash for all published AI features. Other providers require a local code adaptation and are not supported by this published version.

Shorts, live streams, private or access-restricted videos, and videos without an available native transcript may not work. Firefox, Safari, mobile browsers, and other Chromium browsers are not currently tested or supported.

Video Digest forces Supadata's `mode=native`. It does not request AI-generated transcripts or perform local audio transcription when native captions are unavailable.

## Supadata free tier and request costs

Current as of August 9, 2026, the [Supadata pricing page](https://supadata.ai/pricing) lists a free tier with **100 credits per month**, no credit card required. Unused credits do not roll over. Supadata pricing can change, so check the current page before relying on these numbers.

The [Supadata transcript documentation](https://docs.supadata.ai/get-transcript) describes the transcript request modes and credit behavior:

- A native transcript request uses **1 credit**, regardless of video duration.
- A generated transcript costs **2 credits per video minute**. Video Digest does not use this path because it forces `mode=native`.
- An unavailable native lookup returned as HTTP `206` still uses **1 credit**.

With the current native-only behavior, the free tier can cover roughly 100 transcript lookups per month when each request succeeds once. Retries and unavailable-caption lookups also consume credits, so actual successful-video coverage can be lower.

DeepSeek usage is separate from Supadata. Video Digest does not collect payments or resell access. Set spending limits and monitor both accounts.

## DeepSeek V4 Flash pricing

As of August 27, 2026, DeepSeek lists these USD prices per 1 million tokens on its official [pricing page](https://api-docs.deepseek.com/quick_start/pricing/):

| Token type | Off-peak | Peak |
| --- | ---: | ---: |
| Cache-hit input | $0.007 | $0.014 |
| Cache-miss input | $0.22 | $0.44 |
| Output | $0.66 | $1.32 |

Peak hours are 01:00–04:00 and 06:00–10:00 UTC, Monday through Friday. All other hours use off-peak rates.

A measured 20-minute English talk used about **32,600 input tokens** and an estimated **3,500 to 4,500 output tokens** across 43 small translation batches. At the August 2026 rates, translating the full video costs approximately:

- **Off-peak: $0.003 to $0.010 USD**.
- **Peak: $0.005 to $0.020 USD**.

The lower end assumes most repeated input hits DeepSeek's cache. The upper end assumes cache misses. Translation is lazy and cached, so translating only part of a video costs less. Check the official page before relying on these prices.

## Remix it with your coding agent

To customize this edition, fork Seal-CJH's Video Digest and make your changes in your own copy.

Video Digest uses plain HTML, CSS, and JavaScript with no build step, so it is a friendly starting point for agent-assisted projects. Ideas to try:

- Add more translation languages and let each person choose a learning language.
- Create customized summary templates for lectures, interviews, tutorials, reviews, or research talks.
- Build a vocabulary notebook that saves a word, its sentence, meaning, and video timestamp.
- Export vocabulary to Anki or CSV.
- Add personal topic filters that highlight the chapters most relevant to a goal.
- Add optional local-model support for a different privacy and cost tradeoff.
- Improve accessibility with keyboard navigation, font controls, and higher-contrast themes.

Ask your agent to preserve the bring-your-own-key model, keep secrets out of source files, run the checks below, and test the remix on real videos.

If you want another AI provider or model, first open the exact Video Digest project folder that Chrome loaded through **Load unpacked** in your coding agent. Then open Video Digest Settings and use **Copy customization prompt**. Replace the `[PROVIDER]` and `[MODEL]` placeholders before sending it. Do not include any API key in the prompt or chat. After the agent updates your local copy, enter the key yourself in the Settings field it identifies.

## Privacy and data flow

Video Digest makes provider requests directly from the extension:

1. YouTube transcripts come from Supadata. For Bilibili the extension queries Bilibili's player with the video ID and the current part. Chrome can include your existing Bilibili session. The extension retrieves the subtitle file from Bilibili's subtitle server.
2. If you have configured DeepSeek and the overview is missing from the cache, the panel automatically sends the transcript and relevant video metadata to DeepSeek to prepare it.
3. Focused features send only the content they need, such as selected text with context or small batches of subtitles, overview text, or saved video excerpts for translation.
4. The extension first matches note topics on your device. With a DeepSeek key configured, it may send video titles and excerpts from new or older notes to DeepSeek to compare passages and identify a shared topic. Personal annotations, manually entered topics, and Markdown exports stay on your device.

There is no Video Digest account system, advertising, analytics, or telemetry. Supadata and DeepSeek still receive data under their own terms and privacy policies. See [PRIVACY.md](PRIVACY.md) for details.

## Troubleshooting

### The Digest button is missing on a YouTube video

- At `chrome://extensions`, find Video Digest and click **Reload**, then refresh the YouTube tab.
- Confirm that you are on a standard `https://www.youtube.com/watch?...` page, not a Short, embed, or live page.
- The current version automatically follows YouTube when its responsive action bar changes. Wait a moment after the page finishes loading.
- If you have an older downloaded copy, resizing the YouTube window horizontally once may reveal the button. Then download the latest version so resizing is no longer required.
- If it is still missing, ask your coding agent to inspect the content script on that exact video page.

### The side panel does not open

- Confirm that you are on a standard YouTube watch page or a Bilibili BV video page.
- At `chrome://extensions`, confirm Video Digest is enabled and click **Reload**.
- Refresh the video tab after reloading the extension.
- Ask your coding agent to inspect the extension if the problem continues.

### Video Digest asks for setup

- Open **Settings** and save both a Supadata key and a DeepSeek key.
- This published version uses the fixed DeepSeek V4 Flash endpoint and model. There are no Base URL or Model fields to configure.
- If Settings says a legacy custom provider was removed, enter a DeepSeek key. The old AI key was cleared so it could not be reused with the wrong service.

### No transcript is found

- Confirm the video is public and has native captions.
- For YouTube, check your Supadata key, credits, rate limit, and account status. For Bilibili, check the subtitle notice for the current part. You can still save screenshots and thoughts when the platform supplies no readable track. Overview requires a transcript.
- Remember that unavailable native lookups and manual retries may still consume credits.

Video Digest will not fall back to generated transcription.

### AI requests fail

- A `401` or `403` usually means the DeepSeek key or account access is invalid.
- A `429` usually means a DeepSeek rate or spending limit was reached.
- Confirm the key was created in the DeepSeek Platform account linked above and that the account has available credit.
- If you adapted a local copy for another model, use the Settings customization prompt again and ask your coding agent to inspect that local implementation.

Never share API keys, private transcripts, or personal notes in chats, screenshots, or logs.

## Checks for coding agents

Ask your coding agent to run these commands after changing the project:

```bash
npm test
npm run check
npm run package
```

The agent should also reload the unpacked extension in Chrome and test both YouTube and Bilibili videos to verify live provider requests and player interactions.

## License

The original code is copyright © 2026 Zara Zhang. Seal-CJH publishes the Video Digest changes under the same [MIT license](LICENSE).
