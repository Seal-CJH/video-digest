# Video Digest 普通话口播试听与选型

2026 年 12 月 1 日 · 中文教程短视频

**同稿试听后，创作者选择了本地千问 Qwen3-TTS 的 Serena，希望保留聊天感，语速再快一点。** 首次试听为 9.84 秒。剪辑用的新版重新连读同样两句，轻读虚词、收短两处空白，成品 8.95 秒，语速约快 10%。后续口播以这版为参考，每支视频先听两句纯人声，通过后再剪画面。

## 两句话怎么听

> 以前看教程，我总记不住那张图在哪儿。现在看到有用的图，我就顺手存进笔记，回头点一下，就能接着看了。

第一句听“那张图在哪儿”，像不像想起自己遇到过的麻烦。第二句听“回头点一下”，动作应该轻巧。最后一个“了”能不能自然收住，比字字清晰更能看出这条声音适不适合当频道口播。两句来自扩展实际支持的截图笔记与时间戳回看。[项目功能说明](../README.zh-CN.md)

| 本次同稿试听 | 实际设置 | 成品 |
| --- | --- | --- |
| **千问 Serena** | Mac mini M4 本地运行 1.7B CustomVoice 的 MLX 8-bit 版本，随机种子 21。两句连续生成，指令要求“像坐在桌边跟一个朋友随口分享亲身经历”。 | 9.84 秒。第一句和第二句之间约留了 0.30 秒，“回头点一下”之前约留了 0.33 秒。 |
| **Kokoro 旧音色对照** | 使用上一版双平台演示的 Kokoro v1.1 int8、音色编号 3，以正常语速重读这两句。 | 11.01 秒。可与千问对照同一句的重音和收尾。 |

两份试听都是无配乐的单声道人声，MP3 成品平均响度相差约 0.3 LUFS。已从交付文件重新识别中文，核对了两句台词。千问的 24 kHz 原始 WAV 也已保留，声音通过后可以直接按这条录音剪画面。

## 可以直接试听的产品

| 方案 | 适合的用法 | 价格与局限 |
| --- | --- | --- |
| **MiniMax Audio / Speech 2.8 HD** | 网页可贴稿。官方中文闲聊样例展示了犹豫、换气和语速变化，适合作为“跟朋友说话”的参照。API 可以固定预置音色，再针对个别词调整语气。 | 国际网页 Starter 为 US$5/月，含 10 万积分。国内 API 的 HD 为 ¥3.50/万计费字符，Turbo 为 ¥2.00/万。国内网页的商用授权随具体套餐，选购时看商用许可标识。给这段短稿加太多语气标签容易演过头。[中文试听](https://www.minimax.cn/news/minimax-speech-28) · [国内 API 价格](https://platform.minimax.cn/docs/pricing/overview) · [国际网页价格](https://www.minimax.io/audio/doc/paid-service-terms.html) · [国内网页条款](https://code.minimax.cn/doc/zh/payment-policy.html) |
| **火山引擎豆包 Seed-TTS 3.0** | 在音色表里先听云舟、小天或团子。模型可根据上下文处理情绪和语调，也能单独指定哪个短语放轻，适合反复打磨某一句。 | 国内 API 后付费 ¥1.50/万计费字符。固定音色批量出片要开通云服务、配好凭证，适合有持续产量的频道。[音色试听](https://docs.volcengine.com/docs/doubao-voice/voice-list-3-0-1?lang=zh) · [模型能力](https://docs.volcengine.com/docs/doubao-voice/product-overview-13?lang=zh) · [计价](https://docs.volcengine.com/docs/doubao-voice/billing-instructions?lang=zh) |
| **ElevenLabs / Eleven v4** | 中文网页能直接粘贴稿子。Anna Su 的定位是轻松、明亮，Adam Li 偏沉稳。想找频道长期音色时，同稿试听比随机挑一个默认声音更有参考价值。 | 网页免费每月 1 万积分，含商用许可的 Starter 常规月付 US$6，含 3 万积分。v4 API 按量价 US$0.08/千字符。共享音色的 API 权限视套餐而定。[中文试听](https://elevenlabs.io/text-to-speech/chinese) · [网页套餐](https://elevenlabs.io/pricing) · [API 计价与权限](https://elevenlabs.io/pricing/api) |
| **真人读底稿 + ElevenLabs Voice Changer** | 如果愿意用手机随口讲一遍，可以先听原声。想换音色时，Voice Changer 能保留说话人的停顿、笑意和重音。官网提供同一次表演的原声和变声对照。 | 已有设备直接录音没有模型调用费。换音色的 API 为 US$0.12/分钟，每次改词都得重新录对应台词。这种方式最适合已经知道“这句话想怎么说”的人。[原声与变声](https://elevenlabs.io/voice-changer) · [API 价格](https://elevenlabs.io/pricing/api) |

本稿共 43 个汉字、6 个标点。按预置音色、原样输入、合成成功一次估算，MiniMax 和豆包 3.0 都计 92 字符。MiniMax HD 约 **¥0.0322**，Turbo 约 **¥0.0184**，豆包 3.0 约 **¥0.0138**。网页月费、充值门槛与单次调用成本是不同口径，重生成按调用累加。[MiniMax 字符规则](https://platform.minimax.cn/docs/pricing/overview) · [豆包字符规则](https://docs.volcengine.com/docs/doubao-voice/billing-instructions?lang=zh)

## 让 Codex 做配音，听感差在哪

| 做法 | Codex 可以做什么 | 实际取舍 |
| --- | --- | --- |
| **本地 Kokoro，旧版对照** | 上一版双平台演示用 Kokoro v1.1 固定音色逐段调速。本轮用相同音色、正常语速重读新稿。 | 自有机器上无按字费用，适合快速走稿。项目旧流程的控制主要靠标点和速度，较难指定“这里带一点无奈，下一句轻快起来”。[Kokoro 中文模型](https://huggingface.co/hexgrad/Kokoro-82M-v1.1-zh) |
| **本地 Qwen3-TTS 1.7B CustomVoice** | 在 Apple Silicon 上用 MLX 调用固定中文音色，把两句作为一次表演，另给语气指令。选定版本后可以保留声音、指令和音频原件。 | 没有按字费用。首次要下载模型和依赖，改词还需重新合成试听。官方提供多种中文声线和在线试用，模型采用 Apache 2.0 许可。[原模型](https://github.com/QwenLM/Qwen3-TTS) · [Mac 实现](https://github.com/Neywa-Labs/mlx-audio/blob/main/mlx_audio/tts/models/qwen3_tts/README.md) · [官方试读](https://huggingface.co/spaces/Qwen/Qwen3-TTS) |
| **Codex 调 MiniMax、豆包或 ElevenLabs API** | 把网页选中的声线、模型版本、台词和表达参数固定下来，批量生成并检查漏读。 | 声音取决于具体模型、音色和表达设置。Codex 适合重复执行已通过的设置。部分网页音色在 API 有权限或版本差异，接入时要用自己的稿子复核一次。[MiniMax](https://platform.minimax.cn/docs/pricing/overview) · [豆包接口](https://docs.volcengine.com/docs/doubao-voice/seed-tts-3-0-http-streaming?lang=zh) · [ElevenLabs](https://elevenlabs.io/pricing/api) |
| **Codex 调 OpenAI Realtime** | 可以用文字描述语速、情绪和说话对象。若已有 OpenAI 语音应用，可复用其接入方式。 | 官方建议新流程采用 `gpt-realtime-2.1-mini`。音频输出约 US$0.024/分钟，另计输入等用量。需要核对是否逐字读稿，接入也比一次性文本转音频多一步。旧的 `gpt-4o-mini-tts` 和 `tts-1` 系列公告于 2027 年 1 月 6 日下线。[语音接口迁移](https://developers.openai.com/api/docs/guides/text-to-speech) · [模型费率](https://developers.openai.com/api/docs/models/gpt-realtime-2.1-mini) · [时长换算](https://developers.openai.com/api/docs/guides/voice-latency-cost) |

商业服务的表现说明来自其功能文档和官方试听，本项目的同稿比较覆盖本地生成的声音。后续制作以你通过的纯人声为准，再按说话节奏剪画面和上字幕。
