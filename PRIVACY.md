# Privacy

Effective December 1, 2026

Video Digest is a GitHub-only, bring-your-own-key Chrome extension. It has no Video Digest account, developer-operated backend, analytics, advertising, or telemetry.

## Data the extension handles

Depending on the feature you use, Video Digest handles:

- the canonical URL and ID of the active YouTube or Bilibili video, including the part number for Bilibili;
- transcript text and timestamps;
- video metadata such as title, channel, description, and duration;
- text you select in the transcript and nearby transcript context;
- transcript context around a timestamped note, or the caption visible on the player when you save a passage;
- content you ask to translate;
- saved excerpts, personal annotations, note topics, and video frames you attach;
- Supadata and DeepSeek configuration, including API keys; and
- cached transcript, digest, and translation results.

## Where data goes

### Supadata

Video Digest sends the canonical YouTube video URL to `https://api.supadata.ai` with your Supadata API key. Supadata returns the YouTube transcript and timestamps.

### Bilibili

For a Bilibili video, the extension sends its BV ID and part identifier to `api.bilibili.com`. Chrome may include the current profile's Bilibili session when fetching the available subtitle tracks. The extension downloads the selected subtitle file over HTTPS without credentials, then caches the transcript for that part locally. Subtitle requests use Bilibili's services. AI features use the DeepSeek data flow described below.

### DeepSeek

The published version sends AI feature content to DeepSeek V4 Flash at `https://api.deepseek.com`:

- transcript plus relevant title, channel, description, or duration to prepare an overview automatically when the panel loads captions and a cached overview is unavailable;
- selected text plus nearby transcript context for an explanation;
- small semantic transcript batches currently needed for progressive Chinese
  translation, or requested overview or explanation content;
- nearby transcript context and video metadata when polishing a saved note.
- video titles and excerpts for topic classification when local matching is inconclusive and a DeepSeek key is configured. This can include excerpts from previously filed notes to help group similar passages across videos.

The endpoint and `deepseek-v4-flash` model are fixed in the published Settings page. You provide one DeepSeek API key. To use another provider or model, you must adapt your own local source copy and its permissions. The Settings page provides a coding-agent prompt for that purpose and warns you never to include an API key in the prompt or chat.

Requests to Supadata and DeepSeek go directly from the extension to those providers with the keys you supply. Video Digest's developer does not proxy or receive these requests.

Those services process data under their own terms, privacy policies, retention practices, and account settings. Do not send confidential, personal, or regulated content unless their terms and your obligations permit it.

## Local storage and retention

Video Digest uses Chrome's local extension storage, not a Video Digest cloud service.

- The installed Settings page stores API keys in this Chrome profile's local extension storage after Chrome restricts access to trusted extension contexts. The web preview accepts only a language preference and clears settings left by older previews on the same origin.
- The extension sends each key in a request header to its provider's fixed HTTPS endpoint. These requests omit cookies and referrers and reject redirects. Provider error messages shown by the extension use local wording.
- The extension keeps the most recent 100 notes. Deleting a note or replacing the oldest one also removes its attached screenshot.
- Opening a player note captures the current video frame in memory. Selecting **Attach screenshot** and saving adds a JPEG to that note in local extension storage. Screenshots, personal annotations, and manually entered topic names stay on your device. The AI features receive text only.
- A text-only export creates a local Markdown file. An export with screenshots creates a ZIP containing the Markdown and image files. You choose where to keep or sync the exported files.
- Recent transcript, digest, and per-segment translation cache entries are stored
  locally. The cache is limited to 20 videos, and entries older than 30 days are
  removed when the side panel opens.

Chrome extension storage is not a password vault. Anyone with sufficient access to your browser profile or device may be able to recover locally stored keys or content. Use scoped keys where providers support them, set spending limits, and rotate or revoke a key if the device or browser profile is compromised.

To remove data:

- delete individual saved notes in Video Digest;
- use the Options page to clear cached digests, delete all notes, or reset all extension data;
- remove the extension or clear its stored data from Chrome to delete all local settings, keys, notes, and cache entries; and
- revoke keys in the Supadata or DeepSeek dashboard to stop their future use.

Clearing local data does not delete information already processed or retained by Supadata or DeepSeek. Use each service's controls for service-side requests.

## Permissions

Video Digest uses Chrome permissions for these purposes:

- `sidePanel`: display the interface beside YouTube and Bilibili.
- `storage`: store settings, keys, notes, and cached results locally.
- `unlimitedStorage`: let your saved course screenshots exceed Chrome's default local extension storage quota.
- `tabs`: identify the video tab and open timestamped links.
- `scripting`: coordinate the extension's player controls.
- YouTube and Bilibili host access: read the active video's URL, metadata, and playback position, and capture the video frame when you open a player note.
- Bilibili API and subtitle server access: load subtitle tracks for the selected video part.
- Supadata host access: retrieve YouTube transcripts.
- DeepSeek host access: provide AI overviews, explanations, translation, note polishing, and topic classification through DeepSeek V4 Flash.

Video Digest does not use these permissions to monitor general browsing activity.

## No sale or advertising use

Video Digest does not sell personal information, build advertising profiles, or share data with data brokers. It does not include analytics SDKs.

## Changes

Privacy-relevant changes will be documented in this file and in the repository history. Review updates before installing a new version.

## Questions

This repository does not provide a public support or issue channel. Review this policy, the source code, and each provider's documentation before using the extension. For a vulnerability or accidental secret exposure, follow the private process in [SECURITY.md](SECURITY.md).
