# Video Digest 无字幕视频转写方案调研

2026 年 12 月 1 日 · 桌面版 Chrome · YouTube 与 Bilibili 点播视频

## 结论与实施顺序

**如果希望用户点一下就能知道一小时视频讲了什么，首版应优先做“按视频链接生成整片逐字稿”。** 标签页录音适合边看边转。它能听到已经播放的内容，却无法把尚未播放的后半段交给模型。这一区别对长课程比模型之间的单价差异更重要。[Chrome 标签页采集](https://developer.chrome.com/docs/extensions/reference/api/tabCapture)

| 用户场景 | 推荐路径 | 用户需要付出什么 |
| --- | --- | --- |
| 平台已有字幕 | 沿用当前字幕、翻译和概览流程 | 打开侧栏即可 |
| 公开 YouTube 点播，无字幕，想先看整片脉络 | 复用已配置的 Supadata。用户确认后提交规范观看链接，取回带时间的原语逐字稿，再走现有 DeepSeek 概览 | 等云端任务，无需播放视频或新增录音权限。[Supadata 接口](https://docs.supadata.ai/get-transcript) |
| 公开 B 站视频，无字幕，想先看完整当前分 P | 首先验证 LinkDigest 的链接转写。它公开说明支持无 CC 字幕及 `?p=N`，可以把当前分 P 单独送转写。通过下文验收后再作为可选服务放出 | 新增一家服务的 Key 和域名授权，视频链接会交给该服务，公开内容可能命中跨用户共享缓存。[B 站接口与分 P 示例](https://linkdigest.dev/zh/bilibili-zhuanwenzi-api) [服务计价与共享缓存](https://linkdigest.dev/pricing) |
| 不想为 B 站多配一个账户，愿意随播放整理 | Chrome 采集当前标签音频，按片调用已有 Key 的 DeepSeek ASR。用户偏好本机处理时，在语言包和设备验证通过后可选 Chrome 本地识别 | 一小时内容在连续 1× 播放时约需一小时采集。可以先看已听部分的脉络，播放完整后再生成全片概览。[Chrome 录音示例](https://developer.chrome.com/docs/extensions/how-to/web-platform/screen-capture) [DeepSeek ASR](https://api-docs.deepseek.com/zh-cn/guides/asr/) |

建议先交付前两条整片链接路径，保留现有的无后端、自带 Key 架构。如果 B 站链接服务在目标网络或分 P 样本上不达标，就优先做“随播放转写”；如用户手上已有获准使用的完整音频，也可单独选文件转写，省去播放等待。首版只需接通选定路径，无需同时维护下表所有厂商。

## 项目已有的可复用部分

- **字幕入口。** YouTube 现在固定调用 Supadata 的 `mode=native&text=false`，优先英文。B 站按 BV 号和分 P 找到对应 `cid`，在该分 P 选择字幕，优先作者字幕并在同类中优先中文。两边最终都产出秒为单位的 `{start, duration, text, language}`，能直接用于侧栏、翻译与笔记。[YouTube 字幕流程](../background.js) [B 站字幕流程](../bilibili-transcript.js)
- **失败原因决定是否展示转写。** B 站已有 `BILIBILI_NO_SUBTITLES`、登录、网络和不可用四类结果。YouTube 已识别 206，但目前把全部 404 折叠成无字幕。建议区分明确的无字幕响应和视频不存在、不可访问、Key 失效、限流等错误。后几项分别给出重试或处理凭证的入口，避免误发付费任务。[现有错误处理](../background.js) [Supadata 无字幕错误说明](https://docs.supadata.ai/errors/transcript-unavailable)
- **概览与缓存。** 侧栏取得逐字稿后会自动以带时间的文本生成章节与引用。缓存键已经区分 B 站分 P，但目前会把任意非空逐字稿视为缓存命中，YouTube 入口还会提前检查两把 Key。接入时应按所选路径检查凭证，并区分平台字幕、整片转写、部分转写，防止“听了五分钟”被当成整片结果。[侧栏入口](../sidepanel.js) [缓存读写](../digest-cache.js) [视频标识](../settings.js)

## Chrome 自身能做到什么

| 能力 | 对本项目的判断 |
| --- | --- |
| 实时字幕 Live Caption | Chrome 可给用户正在播放的内容显示字幕。Chrome 公布的扩展 API 中没有读取这个字幕浮窗文本或导出整片字幕的接口。不要把读浮窗作为数据来源。[Chrome 实时字幕帮助](https://support.google.com/chrome/answer/10538231) [公开扩展 API](https://developer.chrome.com/docs/extensions/reference/api) |
| Web Speech API | Chrome 135 起，`SpeechRecognition.start(audioTrack)` 可接受一条有效的、正在运行的音轨。可将标签页音轨传入，用户无需打开麦克风。Chrome 116–134 不应调用这个重载，旧实现可能忽略参数。端侧模式要显式设 `processLocally=true`，对用户选的 `zh-CN` 或 `en-US` 调 `available()`，需要下载时由可见界面在用户手势下调用 `install()`。分别支持两种语言也不能据此承诺中英混说时自动切换。[Chrome 135 发布说明](https://developer.chrome.com/release-notes/135) [Web Speech 规范](https://webaudio.github.io/web-speech-api/) |
| 端侧版本与时间戳 | Chrome 139 的发布说明提到端侧 Web Speech，兼容数据后来将桌面支持基线订正为 142。Chrome 150 增加 `conversation` 等质量选项。实际使用按功能与语言包探测。本机安装的 Chrome 是 **158.0.8127.38**；该版本源码列有侧栏和 offscreen 的语音权限检查路径，结果起止时间仍是实验特性。因此应只提交最终识别结果、处理识别会话中断，以媒体时钟给出近似锚点。新版本即使返回原生时间，也要验证单位、非零、顺序和会话起点，再映射回视频。[Chrome 139](https://developer.chrome.com/release-notes/139) [兼容数据订正](https://github.com/mdn/browser-compat-data/commit/2d047ffb5f58a5e917fc95072c34804f2c7211e8) [Chrome 150](https://developer.chrome.com/release-notes/150) [158 语音权限代码](https://github.com/chromium/chromium/blob/158.0.8127.38/chrome/browser/speech/chrome_speech_recognition_manager_delegate.cc#L270-L283) [158 特性开关](https://github.com/chromium/chromium/blob/158.0.8127.38/third_party/blink/renderer/platform/runtime_enabled_features.json5#L7749-L7750) |
| Gemini Nano 与浏览器内 Whisper | Chrome 内置 Prompt API 可以接受音频，音频输入要求 GPU，还受模型下载、设备和语种限制。调用本机 Whisper 的另一条路是用 Transformers.js 与 WebGPU/WASM，按需下载多语模型；发布时要把可执行 JS/WASM 随扩展打包。两条路都要测首用下载、内存、长视频速度和中文质量。已有适用语言包时，先试 Web Speech 的接入成本更低。[Chrome 内置模型要求](https://developer.chrome.com/docs/ai/get-started) [Prompt API](https://developer.chrome.com/docs/ai/prompt-api) [浏览器 Whisper 示例](https://huggingface.co/docs/transformers.js/guides/webgpu) [MV3 远程代码规则](https://developer.chrome.com/docs/extensions/develop/migrate/remote-hosted-code) |

**“本机转写”和“本机生成概览”是两项不同的选择。** 当前概览会把逐字稿发给 DeepSeek。如果产品给出“音频留在本机”的选项，界面还要单独说明文本的去向；若选“全部留在本机”，可以直接查看本地转写，由用户另行启动云端概览。[现有数据流](../PRIVACY.md)

估算本地资源时可用两个参照。Chrome 的 Web Speech 端侧识别没有厂商按分钟收取的转写费，但首次安装语言包需要网络和磁盘。自带推理引擎时，whisper.cpp 列出的未量化 tiny/base 权重约 75/142 MiB，参考运行内存约 273/388 MB；实际浏览器实现、量化等级及中文表现要单独测。因此没有必要为了验证无字幕需求，就把模型放进扩展安装包。[端侧识别说明](https://github.com/WebAudio/web-speech-api/blob/main/explainers/on-device-speech-recognition.md) [whisper.cpp 模型与内存表](https://github.com/ggml-org/whisper.cpp#memory-usage)

## Chrome 扩展怎样获取音频

1. **绑定一次明确的采集操作。** 项目最低支持 Chrome 116，正好可使用官方的 MV3 路径。用户选“随播放转写”后，针对当前视频标签取得有效的扩展调用授权，再由 service worker 调 `chrome.tabCapture.getMediaStreamId({targetTabId})`。现有工具栏点击会打开侧栏，网页里的 Digest 按钮也能打开侧栏；打开面板本身不能视作同意录音。用官方工具栏手势做基准，分别验第二入口。备选是从可见扩展页调用 `getDisplayMedia()` 让用户手选标签并勾选音频；它必须请求视频，且用户可能没有共享音轨，故不作为默认录音入口。[Chrome 采集 API](https://developer.chrome.com/docs/extensions/reference/api/tabCapture) [Chrome 扩展示例](https://developer.chrome.com/docs/extensions/how-to/web-platform/screen-capture) [屏幕采集规范](https://www.w3.org/TR/screen-capture/)
2. **让录音独立于侧栏。** 使用 `tabCapture` 和 `offscreen`，由扩展自己的 offscreen 文档以 `USER_MEDIA` 理由取得音频流，只请求音频。采集会改变标签原有声音输出，用 `AudioContext` 将原音回接扬声器一次，再并联一路识别。侧栏展示进度和停止按钮，关闭侧栏允许任务按用户所选继续。Chrome 只允许每个扩展每个配置文件同时打开一个 offscreen 文档，首版适合只采一个标签。结束、撤权或源标签关闭时释放音轨和 AudioContext。[offscreen API](https://developer.chrome.com/docs/extensions/reference/api/offscreen) [tabCapture 音频回放](https://developer.chrome.com/docs/extensions/reference/api/tabCapture)
3. **把声音切成可独立解码的小文件。** DeepSeek 路径建议用 Web Audio 将声道混成单声道，按 16 kHz 采集或重采样为 16 位 PCM，在约 20–30 秒的停顿处分片并给每片写 WAV 头。30 秒约 0.96 MB，既可边录边传也不用引入 FFmpeg。接受 WebM 的厂商可改用 `MediaRecorder`；规范只保证一整次录制的所有 Blob 拼起来可解码，不能把每次 `dataavailable` 都当成独立文件上传。[DeepSeek 文件要求](https://api-docs.deepseek.com/zh-cn/guides/asr/) [MediaStream Recording 规范](https://www.w3.org/TR/mediastream-recording/)
4. **按视频时钟登记覆盖区间。** 绑定 `tabId + videoId/分P + sessionId`，记录每个音频块的播放器起止秒。暂停、拖动、倍速、插播广告和换 P 都会使播放时间与录音时间分离；边界处结束或丢弃当前块，逐段记录有效覆盖，无法确认播放器时钟时标记缺口。首版可只支持 1×，检测到倍速或广告时暂停采集并提示。标签采集可能跨页面导航继续，切换到其他视频或网站时要主动停录，避免将下一页声音归到前一条笔记。页面静音与系统音量也须分别实测。[Chrome 采集生命周期](https://developer.chrome.com/docs/extensions/reference/api/tabCapture) [现有 B 站播放器时钟](../content.js)

B 站开放平台文档面向授权稿件等能力；YouTube Data API 下载字幕要求有编辑该视频的权限。通用 ASR 收的是音频字节或可直接访问的媒体文件，普通视频观看页、浏览器的 `blob:` URL 均不能直接当音频文件提交。针对当前两个平台，录标签能兼容更多播放器实现；当流受保护、音轨为空或识别不到人声时，给出具体原因并保留笔记功能。[B 站开放平台](https://open.bilibili.com/doc/) [YouTube Captions API](https://developers.google.com/youtube/data/reference/rest/v3/captions/download) [DeepSeek 文件接口](https://api-docs.deepseek.com/zh-cn/api/asr/)

另一种取音方式是对标准 `<video>` 调 `captureStream()`，它可单独采集某个元素。但跨源限制、媒体源更换会使轨道静音或变化，本项目已遇到 B 站自定义 `bwp-video` 播放器。跨两站的首版用标签音频更稳妥，代价是同一标签中其他播放器的声音也可能被录入。[DOM 媒体采集规范](https://www.w3.org/TR/mediacapture-fromelement/#html-media-element-media-capture-extensions) [项目播放器适配](../content.js)

## 厂商对比与一小时成本

按一次处理 60 分钟单声道音频估算。金额采用调研日公开价格；人民币和美元保留各自计费币种。摘要的文本模型费用、对象存储、流量和重传另计。两家链接服务的积分不能互换。

| 服务与输入 | 能得到的时间信息 | 60 分钟转写与适用条件 |
| --- | --- | --- |
| **Supadata** · 公开 YouTube 观看链接 | `mode=generate&text=false` 返回 `content[].offset/duration`，单位毫秒；生成时忽略 `lang`，按视频原语输出。支持同步 200 或异步 202。官方平台清单没有 B 站观看页 | **120 Supadata credits**。先查原字幕，206 无字幕查询按现行计费说明可能另计 1 credit；查任务状态免费，美元成本取决于套餐。原有 Key 即可。[接口、计价与支持平台](https://docs.supadata.ai/get-transcript) [套餐](https://supadata.ai/pricing) |
| **LinkDigest** · 公开 B 站当前分 P 链接 | `POST /api/v1/digest` 用 `depth:"script"` 只处理口播。返回 `transcript[].t` 起始秒数与文本。分 P 校验 `parts.current`；需要结束时间时可由下一段推算并标记。支持 202 和任务轮询 | **30 LinkDigest credits**，按 ¥36/250 积分包折合 **¥4.32**。厂商给出的首次读取上限为免费/仅买积分包 60 分钟、Dev/Studio 120 分钟，每个分 P 单独计算。请求设 `partial_ok:false` 和费用上限 `max_credits`；核对 `read_seconds`、`duration_seconds` 和覆盖信息。厂商示例不是本项目实测。[B 站分 P 示例与计价](https://linkdigest.dev/zh/bilibili-zhuanwenzi-api) [REST 字段](https://linkdigest.dev/docs) |
| **DeepSeek ASR** · 上传音频 | 独立接口 `POST /v1/tools/asr`；multipart 的 `file` 接收 16 位 PCM WAV 或 Ogg Opus，每片 ≤120 秒、≤8 MiB。自动识别中、英、粤等，双声道只识别左声道。返回文本、整片时长和请求号，跳转精度取决于扩展的切片长度 | **刊例 ¥0.78，调研日限时 ¥0.39**。复用已有 DeepSeek Key 和域名。适合整体脉络；粗时间区间上显示“约”，逐句摘引须有更精确的证据。Chrome 常用的 WebM/Opus 与 Ogg/Opus 容器不同。[语音接口、格式与价格](https://api-docs.deepseek.com/zh-cn/guides/asr/) |
| **阿里云百炼** · 上传音频或媒体文件 URL | 北京区 `fun-asr-flash-2026-06-15` 接收最多 5 分钟的 Base64 音频 Data URI，可取句/词的毫秒时间。官方说明音频 ≥1 分钟才分次输出，应用 1–5 分钟的多句样本验证 SSE，按句 ID 归并并只落最终句。整段响应的当前句字段不能代表所有句的时间。长文件另选 `paraformer-v2`，让服务读取可访问的文件 URL | **Fun-ASR-Flash 约 ¥0.792**；北京 Paraformer v2 约 **¥0.288**。前者适合需要中文精确定位又不想加对象存储者；需要对应地域的 Workspace ID 和 Key。后者需要完整媒体来源。[输入与模型选择](https://help.aliyun.com/zh/model-studio/non-realtime-speech-recognition-user-guide) [Flash 返回字段](https://help.aliyun.com/zh/model-studio/fun-asr-flash-recorded-speech-recognition-http-api) [价格](https://help.aliyun.com/zh/model-studio/model-pricing) |
| **Groq Whisper** · 上传可独立解码的 WebM/WAV 等 | `whisper-large-v3-turbo` 支持 `verbose_json` 及词级、段级时间戳，直接附件上限 25 MB | **$0.04**，每请求至少计 10 秒。适合已有 Groq 账户、需要精确点击跳转的用户。中文专名、口音和网络可达性仍应测量。[模型、格式、时间粒度与计价](https://console.groq.com/docs/speech-to-text) |
| **OpenAI** · 上传可独立解码的 WebM 等，≤25 MB | 新接入推荐 `gpt-transcribe`，返回文本和识别语种。旧 `whisper-1` 支持词/段时间，`gpt-4o-transcribe-diarize` 支持带起止的说话人段；这两款及普通 4o/mini 转写模型均已公告 2027-02-26 停服 | **约 $0.27**，按 $0.0045/分钟估算。适合已有受支持地区账户、主要需要文本的场景；不将即将停服模型的时间能力作为新集成依赖。[当前接口](https://developers.openai.com/api/docs/guides/speech-to-text) [迁移及停服说明](https://developers.openai.com/api/docs/guides/transcription) [模型价](https://developers.openai.com/api/docs/models/gpt-transcribe) [服务地区](https://developers.openai.com/api/docs/supported-countries) |

**另两个取舍。** BibiGPT 也提供 B 站无字幕时自动转写的服务，`getSubtitle` 返回起止时间和文本。公开接口对指定分 P 的保证、纯转写每分钟扣费还需对照实单，适合作为 B 站链接服务的备选。Google Gemini 视频理解预览可直接处理公开 YouTube 链接，尤其适合“幻灯片画面也决定脉络”的视频；仅靠音频会漏掉无口述的公式和屏幕操作。若已有 GCS，Google Cloud Speech-to-Text V2 可批处理完整媒体，动态批处理约 $0.18/小时，但要管理云项目、存储与异步任务。这些条件都不同于当前插件。[BibiGPT 转写说明](https://growth.bibigpt.co/zh/features/bilibili-video-to-text/) [BibiGPT 字幕 API](https://docs.bibigpt.co/api-reference/open/only-returns-the-video-subtitles-array-in-detail) [Gemini 视频输入](https://ai.google.dev/gemini-api/docs/video-understanding) [Google Cloud 批处理](https://docs.cloud.google.com/speech-to-text/docs/batch-recognize) [Google Cloud 价格](https://cloud.google.com/speech-to-text/pricing)

## 如何接回现有概览

1. **入口与费用。** 展示两个动作“生成完整逐字稿”和“从当前播放位置转写”，只展示当前视频可用的动作。按钮旁显示服务商、提交的是公开链接还是音频、预计计费时长或积分、以及是否要播放。打开面板、切换视频和点“重试原字幕”都不触发付费生成。B 站保留 `?p=N`，剔除分享和跟踪参数，只有用户选择的公开链接进入链接服务；第三方不接收登录信息或签名播放地址。[规范化 URL 的现有函数](../settings.js)
2. **任务能恢复。** 目前 Supadata 查询最多轮询约 60 次；生成接口却可能在首次 HTTP 响应前等约 100 秒，超过 20 分钟的视频走异步，短片也可能返回 202。MV3 worker 在空闲约 30 秒或 `fetch` 等待响应超过 30 秒时可被回收。首个可能长等的请求可由可见扩展页发起，先将提交状态持久化，提醒用户取得回执前保持页面打开；收到 `jobId` 立即保存。其后由面板重新打开或 `chrome.alarms` 唤醒 worker，查询同一任务、处理限流与过期。Supadata 结果在完成后可查询约一小时；丢失首个回执时显示“提交状态待确认”，避免自动重复收费。对录音块同样记录已提交、已确认和未知状态；在途请求的取消不能承诺退款。[现有轮询](../background.js) [Supadata 任务与账单](https://docs.supadata.ai/get-transcript) [MV3 生命周期](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle) [Chrome 闹钟](https://developer.chrome.com/docs/extensions/reference/api/alarms)
3. **一个文本来源，一份可解释的时间轴。** 继续复用 `start/duration/text/language`，另外保存来源、时间精度（句/段实测或切片估算）、覆盖区间、缺口和任务状态。把供应商毫秒换成视频秒，切片的局部时间加原视频偏移。不以最后一句的结束时间判断整片是否完整，片尾可能本来就是静音。只在云端完整处理回执或本地有效播放覆盖成立时，写入整片缓存；旧缓存仍按原生字幕兼容。来源或正文变化时重建关联翻译和概览。再次打开侧栏可以继续任务，不会覆盖已有笔记。[现有缓存](../digest-cache.js) [章节与引用入口](../sidepanel.js)
4. **先证明内容，再生成脉络。** 完整稿按带真实时间锚的段落生成“主题、论点、例子、结论”，章节跳转对齐原始段，加引号的原文必须可在逐字稿中找到。长稿超出当前请求预算时，分段提炼并带回各段的时间与证据，再跨段合并；避免只读开头或让模型猜后半段。部分稿只展示如“已整理 12:00–24:30”，允许补录缺口后再生成整片概览。只有粗定位时允许点击跳到片段开头；不输出看似精确的逐句时间。[现有摘要提示词](../prompts/analysis.md) [现有时间校验](../background.js)
5. **数据与包体。** 沿用个人自带 Key；只让受信扩展上下文向固定服务域名发请求。新增服务按需申请具体 host 权限，Key、音频和签名地址不进入页面脚本或日志。采集页可在同源 IndexedDB 限量暂存尚未确认的独立音频片，避免在 runtime 消息中搬整段音频；收到回执、取消或超期后清除。只缓存文本、时间信息和必要任务元数据。上线前同步更新隐私说明，披露云端数据去向及第三方缓存，区分本地清除和厂商留存。若以后由开发者统一供给付费额度，再引入短期凭证或后端，避免把公用密钥打包。[Chrome 扩展跨域请求](https://developer.chrome.com/docs/extensions/develop/concepts/network-requests) [可选权限](https://developer.chrome.com/docs/extensions/reference/api/permissions) [百炼客户端凭证建议](https://help.aliyun.com/zh/model-studio/api-key-leak-prevention) [项目隐私说明](../PRIVACY.md)

## 上线前的小规模验证

以下是建议的验收条件。本次核对了当前工作区、已安装的 Chrome 版本、浏览器规范、Chromium 源码和厂商文档；未调用收费 API，未下载语言包，也未以实片测量识别精度或延迟。

| 先验证什么 | 怎么判定 |
| --- | --- |
| 整片与分 P | 选各一条确实无字幕的公开 YouTube、B 站长视频，再选同一 BV 下口播明显不同的 P1/P2。人工核对开头、中段、结尾主题及返回的分 P、时长和覆盖；静音结尾正常。缓存命中和首次处理分别记录。返回预览、处理缺段、P 号不符都不能显示“整片完成”。 |
| 转写是否足以理解内容 | 样本至少含普通话、英语、中英夹杂、双人对谈及静音/音乐。从每条抽取三处人工对照，记录中文字错率、英文词错率、术语和数字错例；用预先写好的首中尾主题检查概览。人工确认引用在逐字稿中有出处，纯音乐不产出虚构概览。 |
| 定位与等待 | 分别记录 10 分钟、60 分钟样本的首段与全文耗时、费用、实付请求数。可把有原生段时间戳的供应商“抽检 10 处，至少 9 处跳转误差 ≤3 秒”设为首轮目标；切片粗锚仅承诺落在标出的区间。记录录音峰值内存、临时音频量与扩展包增量。 |
| 权限、恢复和账单 | 在 Chrome 116 与当前桌面版分别验证工具栏/网页按钮、拒绝采集、关闭面板、切站、换 P、暂停/跳播、断网、429、任务过期及 worker 重启。目标是原声可听、停止后不再采集、重复打开不重复付费、部分稿可恢复；无权限和配置错误有独立提示，原字幕与笔记可继续使用。 |

链接转写通过“整片与分 P”即可先解决用户看长视频前的核心问题。若下一轮反馈集中在“边看边记、少配一个账户”，再上 Chrome 采音加 DeepSeek；若集中在“点一句话必须准确跳转”，就用同一批样本比较百炼或 Groq 的原生时间戳，届时再决定是否增加第三个模型入口。
