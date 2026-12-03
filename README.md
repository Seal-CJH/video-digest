# Vistill

[English](README.md) | [简体中文](README.zh-CN.md)

**Study YouTube and Bilibili videos in one Chrome side panel.** Transcripts, bilingual translation, AI chapter overviews, video-frame screenshot notes, cross-video topics, and one-click Obsidian export, in Light and Dark themes.

An independent fork maintained by **Seal-CJH** (formerly published as Video Digest), based on [YouTube Digest by Zara Zhang](https://github.com/zarazhangrui/youtube-digest) (built from [v1.1.5 `d03e1f6`](https://github.com/zarazhangrui/youtube-digest/tree/d03e1f61e017b032159ffd1821cac6e7693ce0c7) and synced with v1.2.0 transcript search and universal language switching). Open source, bring-your-own-key, 100% local in Chrome, with no developer server or analytics.

[Quick Install](#quick-install) · [YouTube Demo](#youtube-bilingual-transcript-ai-overview-and-notes) · [Bilibili Demo](#bilibili-native-subtitles-and-screenshot-notes) · [Obsidian Export](#bilingual-reading-and-obsidian-export) · [API Keys](#set-up-api-keys)

---

## Quick Install

Vistill is installed locally from GitHub (not on the Chrome Web Store). Choose the fastest option for you:

### Option 1: One-command install (recommended)

**macOS / Linux:**

```bash
curl -fsSL https://raw.githubusercontent.com/Seal-CJH/video-digest/main/scripts/install.sh | bash
```

**Windows (PowerShell):**

```powershell
irm https://raw.githubusercontent.com/Seal-CJH/video-digest/main/scripts/install.ps1 | iex
```

The script downloads the latest release, extracts it to a permanent folder (`~/Documents/vistill` or `%USERPROFILE%\Documents\vistill` for fresh installs), copies the path, and highlights the folder in Finder / Explorer. If you already installed an earlier **Video Digest** copy in `~/Documents/video-digest` or `%USERPROFILE%\Documents\video-digest`, the installer updates that folder in place so Chrome preserves your extension ID, saved notes, screenshots, and API keys.

Then load it into Chrome in 10 seconds:
1. Open `chrome://extensions` and turn on **Developer mode**.
2. Drag the highlighted `vistill` folder onto the page (or click **Load unpacked** and select that folder, which contains `manifest.json`).
3. Keep the folder in place. Run the same command again anytime to update, then click **Reload** in `chrome://extensions` (your notes and settings stay intact).

*Want the latest unreleased `main` branch? Run `VISTILL_REF=main curl -fsSL https://raw.githubusercontent.com/Seal-CJH/video-digest/main/scripts/install.sh | bash` (macOS/Linux) or `$env:VISTILL_REF="main"; irm https://raw.githubusercontent.com/Seal-CJH/video-digest/main/scripts/install.ps1 | iex` (Windows). Legacy `VIDEO_DIGEST_*` environment variables remain supported.*

### Option 2: Install with your coding agent

Send this message to your coding agent (no CLI knowledge required):

> Download or clone this project into a permanent folder I choose, tell me its exact full path, and use that same folder for Chrome's Load unpacked step. If I need a suggestion during this first installation, offer `~/Documents/vistill` on macOS or Linux, or `%USERPROFILE%\Documents\vistill` on Windows, but do not assume either path. Walk me through installation and setup in simple terms. https://github.com/Seal-CJH/video-digest

Your agent should guide you through selecting the exact project folder you chose in Chrome with **Load unpacked**, opening Settings, and testing on a captioned YouTube or Bilibili video. Never paste an API key into an AI chat, source file, screenshot, or public message.

<details>
<summary><strong>Option 3: Manual ZIP download</strong></summary>

1. Download the latest `vistill-v*.zip` from [Releases](https://github.com/Seal-CJH/video-digest/releases/latest) (or choose **Code → Download ZIP** on [main](https://github.com/Seal-CJH/video-digest/tree/main) for the latest source updates).
2. Unzip it into a permanent folder (for example `~/Documents/vistill` on macOS/Linux or `%USERPROFILE%\Documents\vistill` on Windows; if upgrading an existing unpacked Video Digest folder, overwrite that same folder in place so Chrome keeps your saved notes and API keys).
3. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and select the exact project folder you chose, which must contain `manifest.json`.
4. To update, overwrite the same folder and click **Reload** at `chrome://extensions`. Moving or deleting the source folder breaks the unpacked extension until you load it again from the new location.

</details>

---

## See It in Action

### YouTube: Bilingual Transcript, AI Overview, and Notes

Click **Vistill** beside any YouTube video to read timestamped transcripts, toggle **Original / 中文 / 双语**, browse AI **Chapters & Key Quotes**, search captions, or press **N** to pause and save a slide screenshot with your thoughts.

![YouTube live workflow demo on All Code Is Slop (Except Mine): Transcript, bilingual translation, AI Overview, and pressing N to attach a slide screenshot.](docs/media/youtube-demo.gif)

*Demo video: [All Code Is Slop (Except Mine) - Lauren Tan, SpaceXSI](https://www.youtube.com/watch?v=O_zcc6Xl12g)*

### Bilibili: Native Subtitles and Screenshot Notes

Read the current part's subtitles directly from Bilibili (no Supadata key needed). Press **N** or click **Note** on the player at any key diagram, check **Attach screenshot**, and save your annotation. Clicking the timestamp jumps back to the exact part and second.

![Bilibili live workflow demo on BV1LwHv6LEYz: native Chinese transcript, player Note button, pressing N to capture a Git branch diagram screenshot, and cross-video Export .zip.](docs/media/bilibili-demo.gif)

*Demo video: [一个视频学会 Git + GitHub - 马克的技术工作坊](https://www.bilibili.com/video/BV1LwHv6LEYz/)*

### Bilingual Reading and Obsidian Export

| Aligned Bilingual Side Panel | Cross-Video Topics & Obsidian `.zip` Export |
| --- | --- |
| ![YouTube video alongside aligned English and Simplified Chinese bilingual transcript in the Vistill side panel.](docs/media/youtube-bilingual.png) | ![Notes -> All Notes grouping saved notes from both Bilibili and YouTube under AI Coding Workflow, with expanded screenshot preview and Export .zip button.](docs/media/cross-video-obsidian.png) |
| Toggle **Original**, **中文**, or **双语** across **Transcript**, **Overview**, and **Notes**, or search keywords directly in the transcript. | Group notes from YouTube and Bilibili under one **Topic** (auto-filed or manual). Click **Export .md** or **Export .zip** to download `Vistill Notes` Markdown (tagged `vistill`) + images ready to drop into Obsidian. |

---

## What Seal-CJH Added on Top of Upstream

Built on Zara Zhang's YouTube learning workflow (timestamped transcripts, bilingual translation, AI overview, selected-text **Explain**, transcript search, and timestamped notes):

| Upgrade | What you get |
| --- | --- |
| **Bilibili multi-part support** | Reads the current part's native/AI subtitles without a Supadata key; saved timestamps return to the exact BV part; notes and screenshots still work when captions are unavailable. |
| **Press `N` screenshot notes** | Auto-pauses playback on YouTube or Bilibili, opens a floating note card, and lets you check **Attach screenshot** to save the live video frame with your thoughts. |
| **Cross-video topic notebook** | Aggregates notes across YouTube and Bilibili under shared topics in **Notes → All Notes**, with local + optional AI auto-filing (`Auto-assigned`) and inline editing. |
| **Obsidian Markdown / ZIP export** | Exports this video, one topic, or the full `Vistill Notes` notebook as clean Markdown with `vistill` frontmatter tags and timestamp links; notes with screenshots download as a `.zip` bundling `.md` and `assets/` images together. |
| **Theme, security & UX polish** | Warm Paper Light and Espresso Dark themes (`Auto / Light / Dark`), shared English / 中文 UI chrome, scoped credential storage, strict provider endpoints, tab-scoped caching (20 recent videos), and responsive YouTube & Bilibili button integration. |

---

## Set Up API Keys

> **Bilibili transcripts, screenshot notes, and Obsidian export work with zero API keys.** Add keys in extension **Settings** (click the settings icon in the side panel or open extension Options at `chrome://extensions`) only for the features you need:

| Key | Used for | Where to get it |
| --- | --- | --- |
| **DeepSeek API key** | AI Overview, **中文 / 双语** translation, **Explain**, note polishing, auto topic filing | [Create key at DeepSeek Platform](https://platform.deepseek.com/api_keys) · [API Docs](https://api-docs.deepseek.com/) |
| **Supadata API key** | YouTube native transcripts only (free tier: 100 credits/mo) | [Sign up at Supadata](https://dash.supadata.ai/auth/sign-up) · [Dashboard](https://dash.supadata.ai/) · [Docs](https://docs.supadata.ai/) |

The published version supports DeepSeek V4 Flash as its only AI provider (`https://api.deepseek.com` / `deepseek-v4-flash`, non-thinking mode), so you only paste your key. Keys stay in Chrome's local extension storage on your device. Never paste keys into AI chats, source files, or screenshots.

---

## Details, Pricing & Troubleshooting

<details>
<summary><strong>API Pricing & Cost Estimate (Supadata Free Tier + DeepSeek V4 Flash)</strong></summary>

### Supadata free tier and request costs

As of August 9, 2026, the [Supadata pricing page](https://supadata.ai/pricing) lists a free tier with **100 credits per month** (no credit card required; unused credits do not roll over). Per the [Supadata transcript docs](https://docs.supadata.ai/get-transcript):

- A native transcript request uses **1 credit**, regardless of video duration.
- A generated transcript costs **2 credits per video minute**. Vistill forces `mode=native` and never requests generated transcripts.
- An unavailable native lookup returned as HTTP `206` still uses **1 credit**.

This covers roughly 100 transcript lookups per month on the free tier (retries and unavailable lookups also count).

### DeepSeek V4 Flash pricing

As of August 27, 2026, DeepSeek lists these USD prices per 1 million tokens on its official [pricing page](https://api-docs.deepseek.com/quick_start/pricing/):

| Token type | Off-peak | Peak |
| --- | ---: | ---: |
| Cache-hit input | $0.007 | $0.014 |
| Cache-miss input | $0.22 | $0.44 |
| Output | $0.66 | $1.32 |

Peak hours are 01:00–04:00 and 06:00–10:00 UTC, Monday through Friday. All other hours use off-peak rates.

A measured 20-minute English talk used about **32,600 input tokens** and an estimated **3,500 to 4,500 output tokens** across 43 small batches. Translating the full video costs roughly:

- **Off-peak: $0.003 to $0.010 USD**
- **Peak: $0.005 to $0.020 USD**

Translation is lazy and cached, so partial reads cost even less. Check both providers' live pricing pages and set spending limits.

</details>

<details>
<summary><strong>Troubleshooting & Supported Scope</strong></summary>

**Supported today:** Desktop Google Chrome 116+ on standard `youtube.com/watch` and `www.bilibili.com/video/BV...` pages. Shorts, live streams, private videos, and non-Chrome browsers are not currently supported.

### The Vistill button is missing on a video page

- Open `chrome://extensions`, click **Reload** on Vistill, then refresh the YouTube or Bilibili tab.
- Confirm you are on a standard `https://www.youtube.com/watch?...` or `https://www.bilibili.com/video/BV...` page (not a Short, embed, or live stream).
- Wait a moment for the page's responsive toolbar to settle; Vistill tracks layout changes automatically.

### The side panel does not open / asks for setup

- Confirm Vistill is enabled at `chrome://extensions`, reload it, and refresh the video tab.
- For YouTube, save both a Supadata key and a DeepSeek key in **Settings** (DeepSeek V4 Flash endpoint and model are built-in).

### No transcript is found

- Confirm the video is public with native captions. Vistill forces `mode=native` and will not fall back to generated audio transcription.
- On Bilibili, if the panel indicates sign-in is needed for captions, sign in to Bilibili in the same Chrome profile and click retry. You can still take screenshot notes without captions.

### AI requests fail (`401` / `403` / `429`)

- `401` / `403`: verify your DeepSeek key and account status.
- `429`: rate limit or spending cap reached; check your DeepSeek Platform balance and limits.

</details>

<details>
<summary><strong>Remix it with your coding agent</strong></summary>

Vistill is plain HTML, CSS, and JavaScript with zero build step. Fork this repo and customize it with your coding agent:

- Add more translation languages or custom summary templates for lectures, interviews, and research talks.
- Build a vocabulary notebook and export to Anki or CSV.
- Add personal topic filters or optional local-model support.

To switch AI providers or models locally, first open the exact Vistill project folder that Chrome loaded through **Load unpacked** in your coding agent, then open **Settings** and click **Copy edited prompt** (replace `[PROVIDER]` and `[MODEL]`, never include API keys).

After editing, run:

```bash
npm test
npm run check
npm run package
```

</details>

---

## Privacy, Security & License

- **Local-first & BYOK**: Requests go directly from Chrome to Supadata, Bilibili, and DeepSeek. Personal annotations, screenshots, manual topics, theme/language preferences, and Obsidian exports stay on your device. No account, no analytics, no developer server.
- Read [PRIVACY.md](PRIVACY.md), [SECURITY.md](SECURITY.md), and the [Security Review (简体中文)](docs/security-review-2026-12-01.zh-CN.md).
- Original code copyright © 2026 Zara Zhang ([YouTube Digest](https://github.com/zarazhangrui/youtube-digest)). Fork changes by Seal-CJH are published under the same [MIT License](LICENSE).
