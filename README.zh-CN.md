# Video Digest

[English](README.md) | [简体中文](README.zh-CN.md)

用 **Video Digest** 在 Chrome 侧边栏学习 YouTube 和 B 站视频。这是 **Seal-CJH** 独立维护的衍生版，基于 [Zara Zhang 的 YouTube Digest](https://github.com/zarazhangrui/youtube-digest)。

Zara 在原作中实现了 YouTube 时间戳字幕、双语对照、AI 章节概览、选段讲解和时间戳笔记。本版的开发起点是[原作 v1.1.5，对应提交 `d03e1f6`](https://github.com/zarazhangrui/youtube-digest/tree/d03e1f61e017b032159ffd1821cac6e7693ce0c7)。

## Seal-CJH 做了哪些改造

| 特色 | 怎么用 |
| --- | --- |
| B 站分 P 支持 | 在 BV 视频里读取当前分 P 的字幕，点击笔记时间戳能回到对应分 P。遇到没有字幕的视频，也能记笔记、截画面。 |
| 截图批注 | 在 YouTube 或 B 站看到一张讲义、一幅图或一个示范动作时，可以截下这一帧，把自己的观察与带时间戳的摘录保存在一起。 |
| 跨视频主题笔记 | 把不同视频里讲同一件事的片段收进一个主题。可以让扩展自动归类，也可以自己选主题、改名字。 |
| 导出到 Obsidian | 一个主题或整本笔记都能导出为 Markdown。带截图时会下载 ZIP，解压后把 Markdown 和图片文件夹一起放进 Obsidian 仓库即可。 |

[下载 Chrome 版 Video Digest](https://github.com/Seal-CJH/video-digest/releases/latest)

Video Digest 是一个需要自行提供 API Key 的开源项目，通过 GitHub 安装。目前没有上架 Chrome 应用商店，不赠送 API 额度，也没有开发者运营的服务器。

## 从视频里的一张图，到能复习的笔记

看到 **0:42** 的开普勒第二定律示意图时，按 **N**，勾选 **Attach screenshot**，把画面和自己的问题一起存下来。例如，「为什么靠近太阳的这一段，行星走得更快？」

![Video Digest 在 0:42 打开的笔记卡，卡片里有轨道截图、个人批注和“轨道力学”主题。](docs/media/player-note-with-frame.png)

| 回到讲解这一句的位置 | 把同一主题带进 Obsidian |
| --- | --- |
| ![B 站第二分 P 的中文字幕，左侧显示每段字幕的可点击时间戳。](docs/media/bilibili-part-transcript.png) | ![全部笔记按“轨道力学”筛选，两节课的笔记收在一起，右侧可导出 ZIP。](docs/media/cross-video-topic-export.png) |
| 在 **Transcript** 里点击 **0:32**，直接回到这一分 P 讲「靠近太阳时，行星走得更快」的位置。 | 打开 **Notes → All Notes**，选中「轨道力学」，点击 **Export .zip**。解压后把 Markdown 和附图一起放进 Obsidian。 |

以上截图来自已安装的 v1.6.1 扩展，课程画面、字幕和笔记使用本项目自制的演示内容。

## 此分支合入的上游功能

`main` 源码分支还合入了 Zara 的 v1.2.0 更新。可以在 **Transcript** 中搜索词句并跳到每一处匹配。新视频默认显示原文。选好中文或双语后，字幕、概览和笔记沿用同一设置。查看概览或笔记时，扩展会按需分批翻译概览文字与视频摘录，个人批注和主题名保留在本地。[Zara 的双语演示截图](https://github.com/zarazhangrui/youtube-digest/blob/bb2f7b1aedb6b50c261c0cf35b0acc7ed631d833/YouTube%20Digest%20demo%20bilingual.png) · [原作视频教程](https://www.bilibili.com/video/BV1dnuq6dEak/)

在示例课程的第二分 P 里搜索 **太阳**，能找到五处讲解。用箭头可以逐条浏览。想回放某一句时，再点击它的时间戳。

![B 站字幕搜索结果：第 2 个“太阳”出现在 0:12，当前播放位置仍为 0:32。](docs/media/main-transcript-search.png)

可下载的 v1.6.1 安装包发布于本次合并之前。要使用上述更新，请在 [main 源码分支](https://github.com/Seal-CJH/video-digest/tree/main) 选择 **Code → Download ZIP**，解压后按下方步骤在 Chrome 中加载。

## 让你的编程 Agent 帮你安装

你不需要看懂代码，也不需要会使用命令行。把下面这段话发送给你的编程 Agent：

> 请把这个项目下载或克隆到我选择的长期保留文件夹，告诉我准确的完整路径，并让 Chrome“加载已解压的扩展程序”使用同一个文件夹。如果我在第一次安装时需要位置建议，可以推荐 macOS 或 Linux 上的 `~/Documents/video-digest`，或 Windows 上的 `%USERPROFILE%\Documents\video-digest`，但不要假设我一定使用这些路径。请用简单易懂的语言一步一步指导我完成安装和配置。https://github.com/Seal-CJH/video-digest

你的 Agent 应该帮你：

1. 先询问你想把项目长期保存在哪里，再下载或克隆到那里，并告诉你准确的完整路径。如果你需要建议，可以推荐 macOS 或 Linux 上的 `~/Documents/video-digest`，或 Windows 上的 `%USERPROFILE%\Documents\video-digest`。
2. 打开下方 Supadata 和 DeepSeek 官方页面，指导你创建自己的账号。
3. 指导你在 Chrome 中通过“加载已解压的扩展程序”选择你刚才确定的那个准确项目文件夹。
4. 告诉你应该在扩展的“设置”页面哪个位置填写 API Key。
5. 打开一个带字幕的 YouTube 或 B 站视频，确认字幕和翻译功能可以使用。

安装后请让这个文件夹留在原位。如果移动或删除它，Chrome 中加载的本地扩展会失效，需要从新的长期存放位置重新加载。

不要把 API Key 发送到 AI 对话、源代码、截图或公开消息中。请你自己在 Video Digest 的设置页面直接填写。编程 Agent 可以告诉你填写位置，但不需要看到 Key。

## 手动安装

如果你想自己操作：

1. 打开 [github.com/Seal-CJH/video-digest](https://github.com/Seal-CJH/video-digest)。
2. 打开 **Releases**，选择最新版 Video Digest，在 **Assets** 下下载扩展包 `video-digest-v1.6.1.zip`（文件名里的版本号会随更新变化）。
3. 选择一个长期保留的文件夹，并把项目解压到这里。可选建议是 macOS 或 Linux 上的 `~/Documents/video-digest`，或 Windows 上的 `%USERPROFILE%\Documents\video-digest`。你也可以使用其他文件夹。
4. 在 Chrome 地址栏打开 `chrome://extensions`。
5. 打开右上角的“开发者模式”。
6. 点击“加载已解压的扩展程序”。
7. 选择你刚才确定的那个准确项目文件夹，其中必须包含 `manifest.json`。
8. 如果需要，可以在 Chrome 扩展菜单中固定 Video Digest。

更新时，把新版文件覆盖到 Chrome 当前加载的同一个文件夹，在 `chrome://extensions` 中点击 Video Digest 的“重新加载”，再刷新已打开的 B 站或 YouTube 视频页面。这样会保留本地笔记和设置。卸载扩展会清除这些数据。如果移动或删除源代码文件夹，Chrome 中加载的扩展会失效，需要从新的位置重新加载。

## 设置 API Key

B 站逐字稿、时间戳笔记和截图可以直接使用。要在 B 站生成概览、翻译或讲解，只需在设置里保存 DeepSeek Key。YouTube 的完整学习流程使用以下两个 Key。

1. **Supadata API Key**，用于获取 YouTube 字幕。
2. **DeepSeek API Key**，用于生成概览、讲解、翻译、润色摘录，以及在本地无法识别主题时辅助笔记归档。

### 获取 Supadata API Key

1. 打开 Supadata 官方[注册页面](https://dash.supadata.ai/auth/sign-up)。
2. 创建账号并完成简短的新手引导。
3. Supadata 会在新手引导过程中自动生成 API Key。
4. 之后可以随时打开 [Supadata 控制台](https://dash.supadata.ai/)查找或管理 Key。
5. 复制 Key，并粘贴到 Video Digest 设置中的 **Supadata API key**。

如果页面流程发生变化，请查看 [Supadata 官方文档](https://docs.supadata.ai/)。

### 获取 DeepSeek API Key

1. 打开 DeepSeek 官方 [API Keys 页面](https://platform.deepseek.com/api_keys)。
2. 按照提示登录，或创建 DeepSeek 开放平台账号。
3. 点击 **Create new API key**，填写容易识别的名称，例如 `Video Digest`，然后创建 Key。
4. 立即复制 Key。完整 Key 可能只会显示一次。
5. 把 Key 粘贴到 Video Digest 设置中的 **DeepSeek API key**。
6. 如果 DeepSeek 提示余额不足，请在 DeepSeek 开放平台账号中充值后再试。

当前账号和接口说明请查看 [DeepSeek 官方 API 文档](https://api-docs.deepseek.com/)。

在侧边栏中打开 **Settings**。你也可以在 `chrome://extensions` 的 Video Digest 卡片中打开扩展选项。Key 只能粘贴到这些设置输入框中。不要把 Key 发送到 AI 对话、项目文件、截图或公开消息中。

发布版本只支持 DeepSeek V4 Flash：

```text
Base URL: https://api.deepseek.com
Model: deepseek-v4-flash
```

Video Digest 会让所有 DeepSeek 请求使用非思考模式，以获得更快、更稳定的交互。设置中的接口地址和模型固定，只需要填写 DeepSeek API Key。如果想使用其他服务或模型，请在设置中复制安全的自定义 prompt，让编程 Agent 修改你自己的本地副本。不要把任何 API Key 放进 prompt 或对话。

API Key 和设置保存在你设备上的 Chrome 扩展本地存储中。发布包不会包含或使用 `config.js`。

## 使用 Video Digest

1. 打开一个有平台字幕的普通 YouTube 视频或 B 站 BV 视频。B 站按当前分 P 读取字幕，包括平台已有的智能字幕。如果 B 站提示需要登录，在同一 Chrome 个人资料中登录后，回到侧栏重试。
2. 点击 **Digest** 或扩展图标，打开当前标签页的侧边栏。切到其他网页后再回到原视频标签页，可以继续查看之前解析的内容。
3. 阅读带时间戳的字幕，或选择 **Original**、**中文**、**双语**。
4. 配置 DeepSeek API Key 后，字幕就绪时侧边栏会自动生成 **Overview**。你可以先阅读字幕，再打开概览查看章节和重点引用。
5. 在 **Transcript** 里，把鼠标停在一段字幕上，再点浮出的 **Add note** 即可摘录整段。拖选一句时，同一工具条会提供 **Add note** 和 **Explain**。从字幕、概览引文或播放器新建笔记时，扩展会暂停正在播放的视频。保存或关闭笔记后，按播放键继续。点击时间戳可跳到对应片段。
6. 点击播放器上的 **Note** 或按 **N**，即可打开当前播放位置的笔记卡片。摘录保存期间就能在 **Your thoughts** 里写想法，也可以填写 **Topic**。点击 **Save** 或按 **Ctrl/⌘ + Enter** 保存批注。只想收藏字幕时，摘录保存后直接关闭卡片即可。**Overview** 引文旁的 **Note** 也会打开编辑卡片，以后仍可在 **Notes** 中修改。
7. 打开 **Notes → All Notes** 可以按主题查看跨视频笔记。扩展根据视频标题和摘录归类，也会整理旧版留下的空主题笔记。例如，两位教练讲网球切削的摘录可以归入同一个 **Tennis slice**。卡片中的 **Auto-assigned** 表示主题由扩展填写。你可以改名或清空，手工设置会保留。无法判断的摘录归入 **Unfiled**。
8. 选中主题后导出，或选择 **All topics** 按主题导出整个笔记本。纯文字笔记下载为 Markdown。含截图时会下载 ZIP，解压后将 Markdown 和随附的图片文件夹一起放进 Obsidian 仓库，保留两者的相对位置。

### 在 B 站看课程时截一张图

在桌面 Chrome 打开普通 BV 视频。看到值得保留的画面时按 **N** 或点击播放器上的 **Note**，勾选 **Attach screenshot** 预览打开卡片那一刻的画面。在 **Your thoughts** 写下你想记住的细节，点击 **Save**。例如，看单板滑雪课时可以截下换刃示意图，把自己的观察记在图旁。

打开扩展的 **Notes** 可以回看截图，点击时间戳会返回对应的分 P 和播放位置。没有字幕也可以记笔记。如果播放器限制读取画面，卡片会提示原因，仍可保存时间点和批注。YouTube 播放器也支持同样的截图操作。

## 当前支持范围

- Chrome 116 或更高版本。
- 标准的 `youtube.com/watch` 视频页面和 `www.bilibili.com/video/BV…` 视频页面。
- YouTube 字幕来自 Supadata，优先请求英文。B 站字幕来自当前分 P 的播放器，优先使用人工字幕，同类轨道优先中文。
- 原文、简体中文和双语对照字幕。
- AI 概览、选中文本讲解、翻译、润色摘录和笔记主题归档。
- 本地笔记，以及最近字幕、概览和翻译的本地缓存。
- 发布版本的所有 AI 功能都使用 DeepSeek V4 Flash。其他服务需要修改本地代码，不属于发布版本的支持范围。

Shorts、直播、私密视频、受访问限制的视频，以及没有原生字幕的视频可能无法使用。目前没有测试 Firefox、Safari、移动浏览器或其他 Chromium 浏览器。

Video Digest 强制使用 Supadata 的 `mode=native`，不会在没有原生字幕时请求 AI 生成转录，也不会在本地转录音频。

## Supadata 免费额度和请求成本

截至 2026 年 8 月 9 日，[Supadata 价格页面](https://supadata.ai/pricing)显示免费版每月提供 **100 credits**，不需要信用卡，未使用的额度不会结转。价格可能变化，使用前请查看最新页面。

[Supadata 字幕接口文档](https://docs.supadata.ai/get-transcript)说明了不同模式的计费方式：

- 获取一次原生字幕消耗 **1 credit**，与视频时长无关。
- AI 生成字幕每分钟消耗 **2 credits**。Video Digest 不会使用这条路径，因为它强制使用 `mode=native`。
- 如果没有可用原生字幕并返回 HTTP `206`，仍会消耗 **1 credit**。

按照当前只获取原生字幕的方式，如果每次请求都成功，免费版每月大约可以查询 100 个视频。重试和没有字幕的查询也会消耗额度，所以实际成功数量可能更少。

DeepSeek 的额度与 Supadata 分开计算。Video Digest 不收款，也不转售 API 服务。建议为两个账号设置消费上限并定期查看用量。

## DeepSeek V4 Flash 价格

截至 2026 年 8 月 27 日，DeepSeek 官方[价格页面](https://api-docs.deepseek.com/quick_start/pricing/)列出的每 100 万 token 美元价格如下：

| Token 类型 | 非高峰 | 高峰 |
| --- | ---: | ---: |
| 缓存命中输入 | $0.007 | $0.014 |
| 缓存未命中输入 | $0.22 | $0.44 |
| 输出 | $0.66 | $1.32 |

高峰时段为周一至周五 UTC 01:00–04:00 和 06:00–10:00，其他时间使用非高峰价格。

一个实测的 20 分钟英文视频使用约 **32,600 个输入 token**，并在 43 个小批次中产生约 **3,500 到 4,500 个输出 token**。按当时价格，完整翻译该视频的费用约为：

- **非高峰：$0.003 到 $0.010 USD**。
- **高峰：$0.005 到 $0.020 USD**。

低值假设大部分重复输入命中 DeepSeek 缓存，高值假设输入未命中缓存。翻译按需执行并复用缓存，只翻译部分视频时费用会更低。使用前请查看官方页面确认最新价格。

## 用编程 Agent 改造成自己的版本

如果你想继续改造这个版本，可以 fork Seal-CJH 的 Video Digest，在自己的副本里实现。

Video Digest 使用原生 HTML、CSS 和 JavaScript，没有构建步骤，很适合用编程 Agent 做个人项目。你可以尝试：

- 增加更多翻译语言，并让每个人选择自己的学习语言。
- 为课程、访谈、教程、测评或研究视频增加自定义总结模板。
- 增加生词本，保存单词、原句、解释和视频时间戳。
- 把生词导出到 Anki 或 CSV。
- 增加个人主题筛选，只突出与你目标相关的章节。
- 增加本地模型选项，获得不同的隐私和成本方案。
- 改善键盘操作、字体大小和高对比度等无障碍体验。

请让 Agent 保留用户自带 API Key 的模式，不要把秘密写入源代码，并运行下方检查。分享自己的版本前，也要在真实视频上测试。

如果想使用其他 AI 服务或模型，请先在编程 Agent 中打开 Chrome 通过“加载已解压的扩展程序”使用的那个准确的 Video Digest 项目文件夹。然后打开 Video Digest 设置并点击 **Copy customization prompt**。发送前替换 `[PROVIDER]` 和 `[MODEL]`，但不要加入任何 API Key。Agent 完成本地代码修改后，请你自己在它指出的设置位置填写 Key。

## 隐私和数据流向

Video Digest 会直接从扩展向服务商发送请求：

1. YouTube 视频使用 Supadata 获取原生字幕。B 站视频使用 BV 号和当前分 P 查询 B 站播放器，浏览器可以随请求携带已有的 B 站登录会话，再从 B 站指定的字幕服务器读取字幕。
2. 配置 DeepSeek 后，如果本地尚未缓存概览，侧边栏会自动把字幕和相关视频信息发送给 DeepSeek 生成概览。
3. 翻译或讲解等功能只发送当前需要的内容，例如选中的文本和上下文，或按批次提交的字幕、概览文字和视频摘录。
4. 笔记先在本机匹配主题。配置了 DeepSeek 后，扩展可将新旧摘录和对应的视频标题发给 DeepSeek，通过比对片段识别共同主题。手写批注、手填主题和 Markdown 导出均留在本机。

Video Digest 没有账号系统、广告、分析统计或行为追踪。Supadata 和 DeepSeek 仍会按照各自的条款和隐私政策处理数据。详情请查看 [PRIVACY.md](PRIVACY.md)。

## 常见问题

### YouTube 视频页面没有显示 Digest 按钮

- 在 `chrome://extensions` 中找到 Video Digest，点击“重新加载”，然后刷新 YouTube 页面。
- 确认当前页面是标准 `https://www.youtube.com/watch?...` 页面，而不是 Shorts、嵌入页面或直播页面。
- 当前版本会在 YouTube 响应式操作栏变化时自动重新定位按钮。页面加载完成后可以稍等片刻。
- 如果你使用的是较早下载的版本，可以先横向调整一次 YouTube 窗口宽度让按钮出现，然后下载最新版，这样之后不再需要调整窗口。
- 如果按钮仍然没有出现，让你的编程 Agent 在这个具体视频页面检查 content script。

### 侧边栏无法打开

- 确认你打开的是普通 YouTube 观看页或 B 站 BV 视频页。
- 在 `chrome://extensions` 中确认 Video Digest 已启用，并点击“重新加载”。
- 重新加载扩展后，刷新视频页面。
- 如果问题仍然存在，让你的编程 Agent 检查扩展。

### Video Digest 提示需要设置

- 打开 **Settings**，保存 Supadata Key 和 DeepSeek Key。
- 发布版本固定使用 DeepSeek V4 Flash，没有需要填写的 Base URL 或 Model 字段。
- 如果设置提示旧的自定义服务已移除，请重新填写 DeepSeek Key。旧 AI Key 已安全清除，避免被错误用于 DeepSeek。

### 找不到字幕

- 确认视频是公开的，并且有原生字幕。
- 对于 YouTube，检查 Supadata Key、剩余额度、限速和账号状态。对于 B 站，查看当前分 P 的字幕提示。若平台未提供可读取的字幕轨，可以继续保存截图和批注。概览需要逐字稿。
- 没有字幕的查询和手动重试也可能消耗额度。

Video Digest 不会自动改用 AI 生成字幕。

### AI 请求失败

- `401` 或 `403` 通常表示 DeepSeek Key 或账号权限有问题。
- `429` 通常表示达到了 DeepSeek 服务限速或消费上限。
- 确认 Key 来自上方链接的 DeepSeek 开放平台账号，并且账号有可用额度。
- 如果你把本地副本改成了其他模型，请再次使用设置中的自定义 prompt，让编程 Agent 检查本地实现。

不要在对话、截图或日志中分享 API Key、私密字幕或个人笔记。

## 给编程 Agent 的检查命令

修改项目后，让你的编程 Agent 运行：

```bash
npm test
npm run check
npm run package
```

Agent 还应该在 Chrome 中重新加载扩展，分别打开 YouTube 和 B 站视频，确认真实的服务请求和播放器交互正常。

## 开源许可

原作版权归 Zara Zhang（© 2026）所有。Seal-CJH 对 Video Digest 的改动也采用 [MIT 许可证](LICENSE)。
