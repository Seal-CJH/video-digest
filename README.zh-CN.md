# Vistill (视澄)

[English](README.md) | [简体中文](README.zh-CN.md)

**在 Chrome 侧边栏高效学习 YouTube 和 B 站视频。** 时间戳逐字稿、中英双语对照、AI 章节概览、按 `N` 截图批注、跨视频主题归类、一键导出 Obsidian，原生支持浅色纸感与深色护眼主题。

本项目是由 **Seal-CJH** 独立维护的衍生版（原名 Video Digest），基于 [Zara Zhang 的 YouTube Digest](https://github.com/zarazhangrui/youtube-digest)（起点为 [v1.1.5 `d03e1f6`](https://github.com/zarazhangrui/youtube-digest/tree/d03e1f61e017b032159ffd1821cac6e7693ce0c7)，并已合入 v1.2.0 字幕搜索与全局语言切换）。完全开源、自带 Key、数据纯本地存储，无自建后端与任何埋点。

[一键安装](#一键安装) · [YouTube 实录演示](#youtube双语逐字稿ai-概览与截图笔记) · [B 站实录演示](#b-站原生字幕免-key-与按-n-截图批注) · [Obsidian 导出](#高清效果对比与-obsidian-导出) · [配置 API Key](#配置-api-key)

---

## 一键安装

Vistill (视澄) 通过 GitHub 本地安装（未上架 Chrome 应用商店）。任选最顺手的一种方式，30 秒上手：

### 方式 1：一行命令自动安装（推荐）

**macOS / Linux：**

```bash
curl -fsSL https://raw.githubusercontent.com/Seal-CJH/video-digest/main/scripts/install.sh | bash
```

**Windows（PowerShell）：**

```powershell
irm https://raw.githubusercontent.com/Seal-CJH/video-digest/main/scripts/install.ps1 | iex
```

脚本会自动拉取最新 Release 包、校验并解压到固定目录（全新安装默认为 `~/Documents/vistill` 或 `%USERPROFILE%\Documents\vistill`）、复制路径，并在访达 / 文件资源管理器中高亮弹出文件夹。如果你此前已经在 `~/Documents/video-digest` 或 `%USERPROFILE%\Documents\video-digest` 安装过旧版 **Video Digest**，脚本会自动原地更新该目录，确保 Chrome 保留原有的扩展 ID、本地笔记、截图和 API Key。

接下来只需 10 秒加载进 Chrome：
1. 在 Chrome 地址栏打开 `chrome://extensions`，打开右上角 **开发者模式**。
2. 直接把刚弹出的 `vistill` 文件夹**拖进页面**即可完成安装（或点击 **加载已解压的扩展程序** 选择该目录，内含 `manifest.json`）。
3. 请勿移动或删除该目录。后续更新只需再跑一遍同一条命令，然后在 `chrome://extensions` 点击 **重新加载**（本地笔记与 Key 全部保留）。

*如需体验尚未打 Tag 的最新 `main` 分支，可执行 `VISTILL_REF=main curl -fsSL https://raw.githubusercontent.com/Seal-CJH/video-digest/main/scripts/install.sh | bash`（macOS/Linux）或 `$env:VISTILL_REF="main"; irm https://raw.githubusercontent.com/Seal-CJH/video-digest/main/scripts/install.ps1 | iex`（Windows）。旧版 `VIDEO_DIGEST_*` 环境变量继续兼容。*

### 方式 2：让你的编程 Agent 帮你安装

不会用命令行？直接把这段话发给你的编程 Agent：

> 请把这个项目下载或克隆到我选择的长期保留文件夹，告诉我准确的完整路径，并让 Chrome“加载已解压的扩展程序”使用同一个文件夹。如果我在第一次安装时需要位置建议，可以推荐 macOS 或 Linux 上的 `~/Documents/vistill`，或 Windows 上的 `%USERPROFILE%\Documents\vistill`，但不要假设我一定使用这些路径。请用简单易懂的语言一步一步指导我完成安装和配置。https://github.com/Seal-CJH/video-digest

Agent 会指导你在 Chrome 中通过“加载已解压的扩展程序”选择你刚才确定的那个准确项目文件夹，并指引你打开设置页。**切勿把 API Key 发到 AI 对话、代码或截图中**，请自己在设置页面粘贴。

<details>
<summary><strong>方式 3：手动下载 ZIP 安装</strong></summary>

1. 在 [Releases](https://github.com/Seal-CJH/video-digest/releases/latest) 下载最新版 `vistill-v*.zip`（或直接在 [main 分支](https://github.com/Seal-CJH/video-digest/tree/main) 点击 **Code → Download ZIP** 获取最新源码）。
2. 解压到长期保留的文件夹（如 `~/Documents/vistill` 或 `%USERPROFILE%\Documents\vistill`；如从旧版 Video Digest 升级，直接覆盖原有目录即可保留本地笔记与 API Key）。
3. 打开 `chrome://extensions`，开启 **开发者模式**，点击 **加载已解压的扩展程序**，选择你刚才确定的那个准确项目文件夹，其中必须包含 `manifest.json`。
4. 更新时将新版覆盖到同一目录并在 `chrome://extensions` 点击 **重新加载**。如果移动或删除源代码文件夹，Chrome 中加载的扩展会失效，需要从新的位置重新加载。

</details>

---

## 真实浏览器演示

### YouTube：双语逐字稿、AI 概览与截图笔记

打开任意带字幕的 YouTube 视频点击 **Vistill**，侧边栏即时展示可点击时间戳的逐字稿，一键切换 **Original / 中文 / 双语**，自动生成 **AI 章节与金句**；看到干货幻灯片随手按 **`N`**，自动暂停视频并截取画面写批注。

![YouTube 实机演示（All Code Is Slop）：原文逐字稿、一键切换双语对照、AI 章节概览、按 N 截图批注并在侧边栏回看。](docs/media/youtube-demo.gif)

*演示视频：[All Code Is Slop (Except Mine) - Lauren Tan, SpaceXSI](https://www.youtube.com/watch?v=O_zcc6Xl12g)*

### B 站：原生字幕（免 Key）与按 `N` 截图批注

原生读取 B 站当前分 P 字幕，**无需 Supadata Key 开箱即用**。刷课看到动画图解或板书时按 **`N`**（或点播放器右上角 **Note**），自动暂停并勾选 **Attach screenshot** 截取当前帧写下笔记；点击时间戳直接跳回对应分 P 与秒数。

![B 站实机演示（BV1LwHv6LEYz）：原生读取中文字幕、按 N 自动暂停截取 Git 分支动画图解、保存笔记并跨视频导出 Obsidian ZIP。](docs/media/bilibili-demo.gif)

*演示视频：[一个视频学会 Git + GitHub：AI 编程必不可少的两个工具 - 马克的技术工作坊](https://www.bilibili.com/video/BV1LwHv6LEYz/)*

### 高清效果对比与 Obsidian 导出

| 沉浸式双语对照侧边栏 | 跨平台主题笔记本 & 一键导出 Obsidian |
| --- | --- |
| ![YouTube 信任倒金字塔幻灯片与右侧 Vistill 中英双语逐字稿同屏高清截图。](docs/media/youtube-bilingual.png) | ![Notes -> All Notes 按 AI Coding Workflow 聚合了 B 站与 YouTube 两门课的笔记，展开高清截图并显示 Export .zip 按钮。](docs/media/cross-video-obsidian.png) |
| **Transcript / Overview / Notes** 全局共享语言切换，同时支持在逐字稿内搜索关键词与划词 **Explain**。 | 自动或手动将 YouTube 与 B 站的同类笔记归入同一 **Topic**，点击 **Export .md** 或 **Export .zip** 一键导出 `Vistill Notes`（含 `vistill` 标签）与截图目录，解压直拖 Obsidian 仓库。 |

---

## 相比原作做了哪些改造与优化

在 Zara Zhang 原作（YouTube 逐字稿、双语对照、AI 概览、划词讲解、字幕搜索、时间戳笔记）的基础上，本版重点增强了以下体验：

| 亮点改造 | 实际体验 |
| --- | --- |
| **B 站多 P 深度支持** | 原生读取当前分 P 的人工/智能字幕（免 Supadata Key）；笔记时间戳精准回跳对应分 P；无字幕视频也能照常截图记笔记。 |
| **按 `N` 截图批注** | 在 YouTube 或 B 站随时按 `N` 自动暂停视频，弹出悬浮笔记卡勾选 **Attach screenshot**，把讲义图解、代码画面和个人想法存成一条笔记。 |
| **跨视频主题笔记本** | 在 **Notes → All Notes** 中把不同视频、甚至跨平台的笔记按主题聚合；支持本地匹配 + 可选 AI 自动归类（`Auto-assigned`），随时改名编辑。 |
| **一键导出到 Obsidian** | 支持单视频、单主题或全库 `Vistill Notes` 导出标准 Markdown（含 `vistill` 标签与精准回跳链接）；包含截图时自动打包为 `.zip`，解压后连同 `assets/` 图片目录放进 Obsidian 即可渲染。 |
| **双主题、安全与交互打磨** | 暖纸浅色与深咖暗黑双主题（跟随系统 / 浅色 / 深色）、中英界面联动、严格隔离本地密钥存储与固定接口域名、最近 20 个视频本地缓存复用、YouTube 与 B 站工具栏自适应挂载。 |

---

## 配置 API Key

> **B 站字幕读取、双平台截图笔记与 Obsidian 导出完全免 Key，装完即可使用。** 如需解锁 AI 功能和 YouTube 字幕，在侧边栏点击设置图标（或在 `chrome://extensions` 打开扩展选项）填入即可：

| Key | 用途 | 官方获取入口 |
| --- | --- | --- |
| **DeepSeek API Key** | 生成 AI 概览、**中文 / 双语**翻译、划词 **Explain**、润色笔记与辅助归类 | [创建 DeepSeek API Key](https://platform.deepseek.com/api_keys) · [API 文档](https://api-docs.deepseek.com/) |
| **Supadata API Key** | 仅用于获取 YouTube 原生字幕（免费版每月 100 credits） | [注册 Supadata](https://dash.supadata.ai/auth/sign-up) · [控制台](https://dash.supadata.ai/) · [文档](https://docs.supadata.ai/) |

发布版本只支持 DeepSeek V4 Flash（固定接口 `https://api.deepseek.com` / 模型 `deepseek-v4-flash`，非思考模式），只需填 Key 无需配模型参数。Key 仅保存在你本机 Chrome 扩展本地存储中，切勿泄露到对话、代码或截图里。

---

## 费用测算、排查与二次开发

<details>
<summary><strong>费用明细估算（Supadata 免费额度 + DeepSeek V4 Flash 价格）</strong></summary>

### Supadata 免费额度与请求成本

截至 2026 年 8 月 9 日，[Supadata 价格页面](https://supadata.ai/pricing)显示免费版每月提供 **100 credits**（无需信用卡，未用额度不结转）。根据 [Supadata 字幕接口文档](https://docs.supadata.ai/get-transcript)：

- 获取一次原生字幕消耗 **1 credit**，与视频时长无关。
- AI 生成字幕每分钟消耗 **2 credits**；Vistill 强制使用 `mode=native`，不会触发生成式转录。
- 没有可用原生字幕返回 HTTP `206` 仍消耗 **1 credit**。

免费额度每月大约可查询 100 个 YouTube 视频（重试与无字幕查询同样计次）。

### DeepSeek V4 Flash 价格

截至 2026 年 8 月 27 日，DeepSeek 官方[价格页面](https://api-docs.deepseek.com/quick_start/pricing/)每 100 万 token 美元价格如下：

| Token 类型 | 非高峰 | 高峰 |
| --- | ---: | ---: |
| 缓存命中输入 | $0.007 | $0.014 |
| 缓存未命中输入 | $0.22 | $0.44 |
| 输出 | $0.66 | $1.32 |

高峰时段为周一至周五 UTC 01:00–04:00 和 06:00–10:00，其他时间使用非高峰价格。

一个实测的 20 分钟英文视频使用约 **32,600 个输入 token**，在 43 个小批次中产生约 **3,500 到 4,500 个输出 token**。按当时价格，完整翻译整段视频约需：

- **非高峰：$0.003 到 $0.010 USD**
- **高峰：$0.005 到 $0.020 USD**

翻译按需加载并复用缓存，只看部分片段费用更低。使用前请以服务商最新价格页为准，并建议设置消费上限。

</details>

<details>
<summary><strong>常见问题排查与当前支持范围</strong></summary>

**支持范围：** 桌面版 Chrome 116+，支持标准 `youtube.com/watch` 与 `www.bilibili.com/video/BV...` 页面。暂不支持 Shorts、直播、私密视频及其他浏览器。

### 视频页面没有显示 Vistill 按钮

- 打开 `chrome://extensions` 点击 Vistill 的 **重新加载**，再刷新 YouTube 或 B 站标签页。
- 确认当前是标准 `https://www.youtube.com/watch?...` 或 `https://www.bilibili.com/video/BV...` 页面，而非 Shorts、嵌入页或直播。
- 稍等页面渲染稳定，当前版本会自动跟随响应式操作栏重新挂载按钮。

### 侧边栏无法打开 / 提示需要设置

- 确认在 `chrome://extensions` 中已启用 Vistill 并重新加载，然后刷新视频页面。
- YouTube 完整流程需在 **Settings** 保存 Supadata Key 与 DeepSeek Key（固定使用 DeepSeek V4 Flash，无需填写 Base URL 或 Model）。

### 找不到字幕

- 确认视频公开且有平台原生字幕。Vistill 强制 `mode=native`，不会自动转音频。
- B 站部分智能字幕需在当前 Chrome 登录 B 站账号后点击重试；即使没有字幕，仍可正常按 `N` 截图记笔记。

### AI 请求失败（`401` / `403` / `429`）

- `401` / `403`：请核对 DeepSeek Key 是否正确有效。
- `429`：触发限速或额度上限，请检查 DeepSeek 开放平台余额与限额。

</details>

<details>
<summary><strong>用编程 Agent 改造成自己的版本</strong></summary>

Vistill 采用纯原生 HTML / CSS / JavaScript，无构建步骤，非常适合 fork 后用编程 Agent 定制：

- 增加更多翻译语言，或针对课程、访谈、论文讲解定制总结模板；
- 增加生词本并导出到 Anki / CSV；
- 增加个人主题筛选或本地模型支持。

如需在本地副本切换其他 AI 模型，请先在编程 Agent 中打开 Chrome 通过“加载已解压的扩展程序”使用的那个准确的 Vistill 项目文件夹，再打开 **Settings** 点击 **Copy edited prompt**（替换 `[PROVIDER]` 和 `[MODEL]`，不要加入任何 API Key）。

修改后请运行验证命令：

```bash
npm test
npm run check
npm run package
```

</details>

---

## 隐私、安全与开源许可

- **纯本地 + 自带 Key**：扩展仅直接请求 Supadata、B 站与 DeepSeek；个人批注、视频截图、手动主题、外观/语言偏好与 Obsidian 导出全留本机，无账号系统、无广告、无数据追踪。
- 详见 [PRIVACY.md](PRIVACY.md)、[SECURITY.md](SECURITY.md) 与 [安全审查报告](docs/security-review-2026-12-01.zh-CN.md)。
- 原作版权归 Zara Zhang（© 2026，[YouTube Digest](https://github.com/zarazhangrui/youtube-digest)）所有，Seal-CJH 的改动沿用同一 [MIT 许可证](LICENSE)。
