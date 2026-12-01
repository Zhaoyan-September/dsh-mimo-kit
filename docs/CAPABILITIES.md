# dsh-mimo-kit 能力白皮书 · Capability White Paper

> 本文档是 `dsh-mimo-kit` 的能力边界说明书：**已实现什么、优点是什么、缺点是什么、还没做什么**。
> 所有数字来自 2026-12-01 的真实调用实测与官方文档调研，未做任何夸大。凡文档未写明的官方行为，本文明确标注"官方未说明"。
>
> This document states honestly what the kit does, what it does not, and what is planned. All numbers come from real calls and official-doc research on 2026-12-01. See the [English summary](#english-summary) at the end.

---

## 一、已实现能力（Implemented）

### 1. `mimo_asr` — 逐字语音转写 · Verbatim transcription

- **接入**：`POST {baseURL}/chat/completions`，`model: mimo-v2.5-asr`，音频以 Base64 Data URL 内联（`input_audio`）。
- **实测**：15 秒游戏配音样本 → 转写 *"我们来了！啊？人呢？在，我们在的。这是死海。"* —— 与画面字幕和剧情吻合；`usage.seconds` 返回精确计费时长；实测费用标注 **≈¥0.002 / 15s**。
- **参数**：`audio`（本地 .wav/.mp3 路径）、`language`（`auto` 默认 / `zh` / `en`）。
- **输出**：转写文本 + `model` + `seconds` + `usage` 原文 + 人民币 `cost` 估算。

### 2. `mimo_tts` — 语音合成（限时免费）· Speech synthesis

- **接入**：同一 `chat/completions` 端点，三模型分流：
  - `mode: tts`（默认）→ `mimo-v2.5-tts`，9 个预置音色：`mimo_default`、冰糖、茉莉、苏打、白桦、Mia、Chloe、Milo、Dean。**支持唱歌**：歌词前加 `(唱歌)` 标签。
  - `mode: voiceclone` → `mimo-v2.5-tts-voiceclone`，本地 wav/mp3 参考音频直接内联传入，**无需注册音色 ID**。
  - `mode: voicedesign` → `mimo-v2.5-tts-voicedesign`，用 1–4 句自然语言描述发明一个音色（`style` 必填）。
- **实测**：中文短句合成成功落盘（33.7 KB mp3），费用标注 `limited-time free (¥0)`。
- **参数**：`text`（必填）、`mode`、`voice`、`style`（风格指令 / voicedesign 的音色描述）、`format`（`mp3` 默认 / `wav` / `pcm16`）、`output`（默认工作区自动命名）。
- **官方怪癖已适配**：合成文本按官方要求放在 assistant 消息、风格指令放 user 消息（反直觉但必须如此）；`pcm16` 为 24 kHz 单声道裸 PCM，播放需自行加 WAV 头。

### 3. `mimo_batch` — 批量推理（实时价 5 折）· Batch inference

- **接入**：独立端点 `batch-api-{region}.xiaomimimo.com/v1`（OpenAI 兼容），五个动作：
  - `submit`：上传 JSONL（≤128 MB，逐行 JSON 预校验）→ 创建任务（`completion_window: 24h`）；
  - `status`：轮询任务状态（原始 JSON 透传）；
  - `result`：下载 output/errors JSONL 到工作区并返回路径；
  - `cancel` / `delete`：取消（异步）/ 删除（仅终态）。
- **实测**：错误路径已实测——`batchRegion` 缺失时返回精确操作指引（"去控制台查 region 填到设置页"）。完整任务链依赖用户自填 region，首次使用按指引配置即可。
- **规则**（官方）：批量价 = 实时价 × 50%；夜间闲时调度；**只计成功请求**；数据保留 30 天；仅 `mimo-v2.6-pro` / `mimo-v2.6-flash`（小写）；不支持流式。

---

## 二、优点（Strengths）

1. **单 key 零配置**：四级凭据自动发现链——①「设置 → 模型」的 MiMo 提供商（复用其凭据引用与端点）→ ② 环境变量 `MIMO_API_KEY` / `XIAOMI_API_KEY` → ③ 工作区或 `DSH_HOME` 的 `.env` → ④ 设置页手动字段（默认留空）。**实测全程未手动填 key 即跑通**。
2. **费用透明**：每次调用返回 `usage` 原文 + 人民币 `cost` 估算（ASR 按秒折算、TTS 标注限时免费、Batch 标注 5 折价），可对照控制台日账单逐笔核对。
3. **零 npm 依赖、无安装脚本**：纯 Node 内置模块，供应链攻击面为零；安装包通过锁文件供应链策略校验。
4. **错误即指引**：缺 key、缺 batchRegion、文件超限等错误信息全部是"去哪一步解决"的操作指引，无裸错误码。
5. **全部官方端点**：网络请求仅发往 `api.xiaomimimo.com` 与 `batch-api-{region}.xiaomimimo.com`，无第三方中转；密钥只以"凭据引用名"存在配置中，明文仅进请求头，不落盘、不回显。
6. **与 DSH 生态无缝**：工具直接出现在 agent 工具箱里，配合 DSH 的技能、子代理、任务系统使用。

---

## 三、缺点与边界（Limitations，如实）

| 项 | 现状 | 说明 |
|---|---|---|
| ASR 音频格式 | 仅 `wav` / `mp3` | 官方限制；flac/m4a 等需先转码（`ffmpeg -i in.flac -ac 1 -b:a 64k out.mp3`） |
| ASR 文件大小 | Base64 后 ≤10 MB（原文件 ≈7.5 MB） | 官方硬限；长录音需自行压缩/切分（约 64kbps 单声道 ≈0.5 MB/分钟） |
| ASR 时间戳 | **无词级/句级时间戳** | 官方 API 不返回；时间对齐请用 `mimo_video` 的音频理解或外部工具 |
| ASR 流式 | 未封装 | 官方支持 `stream: true`，本工具暂只做非流式 |
| TTS 文本长度 | **官方未说明上限** | 本工具不设本地限制，超长文本可能超时 |
| TTS 流式 | 未封装 | 官方支持（`pcm16` 分片），voicedesign/voiceclone 的低延迟流式官方也未上线 |
| TTS 音色列表 | 内置 9 音色硬编码 | 官方无动态获取接口；新音色需升级插件 |
| Batch region | **官方文档未公开取值** | 需用户到 [batch 控制台](https://platform.xiaomimimo.com/console/batch) 页面读取后填入设置页 |
| Batch 任务规模 | 单任务请求数/并发**官方未说明** | 本工具不设本地限制，透传服务端错误 |
| Batch 状态枚举 | 官方文档不全（9 种仅集中列出 6 种） | `status` 动作透传原始 JSON，不做强校验 |
| OCR | **无此功能** | MiMo 开放平台没有 OCR/文件解析 API（全站文档检索 0 命中、端点探测 404，已证实）；看图识字请用图片理解能力，大批量 OCR 需其他平台 key，不在本插件范围 |
| 独立搜索/抓取 | **无此功能** | MiMo 无独立 Search/Fetch API（"网页解析"含在联网服务插件按次费内，¥16/千次）；DSH 自带 `web_search` 已覆盖搜索需求 |

---

## 四、待优化 / 路线图（Roadmap）

| 优先级 | 项 | 说明 |
|---|---|---|
| 高 | 长音频自动分段/转码辅助 | 现在超限靠用户手动 ffmpeg；计划内置压缩/切分建议管道 |
| 高 | Batch 结果解析辅助 | 把 output JSONL 解析成可读表格/摘要，而非只给文件路径 |
| 中 | TTS 流式输出 | 边合成边播放的体验升级 |
| 中 | 音色列表可配置 | 设置页自定义音色别名，兼容官方未来新增音色 |
| 中 | `mimo_search`（可选） | web_search 服务端工具封装（¥16/千次）——因与 DSH 自带搜索重叠暂缓，按需求排期 |
| 低 | 上游 `dsh-mimo-video` 补丁合并 | 已向 [vainhappy/dsh-mimo-video](https://github.com/vainhappy/dsh-mimo-video) 反馈 `max_completion_tokens` 缺陷（issue 文稿见仓库 `references/`），上游修复后移除本地补丁 |
| 低 | ASR 流式封装 | 官方支持，按需求排期 |

---

## English Summary

**dsh-mimo-kit** exposes three tools in DeepSeek Harness — `mimo_asr` (verbatim speech-to-text, ¥0.5/hour of audio, billed per second; measured ≈¥0.002 for a 15 s clip), `mimo_tts` (text-to-speech with 9 preset voices, voice cloning and voice design; **limited-time free**), and `mimo_batch` (batch inference at 50% of realtime rates, JSONL in / JSONL out) — all powered by **one Xiaomi MiMo API key with zero manual configuration** (auto-discovery: Settings → Models provider → env vars → `.env` → Settings fallback).

**Strengths**: zero npm dependencies; per-call `usage` + CNY cost estimate; actionable error messages; official endpoints only; the key is referenced, never stored or displayed.

**Known limits**: ASR accepts wav/mp3 only, ≤10 MB after base64 (~7.5 MB files), no word-level timestamps; TTS text-length cap is undocumented upstream; batch region values are not published and must be read from the console; there is **no OCR** (the MiMo platform has no OCR API — verified) and **no standalone search/fetch tool** (DSH's built-in `web_search` covers searching).

**Roadmap**: long-audio auto-splitting, batch result summarisation, TTS streaming, configurable voice aliases, optional `mimo_search`.

All figures above are from real calls and official-doc research on 2026-12-01; undocumented upstream behaviours are labelled "not documented" rather than guessed.
