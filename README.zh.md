# dsh-mimo-kit

> **定位**：为在 DSH 中使用小米 MiMo API 的用户开发、维护并持续新增的扩展插件——让你在 DSH 插件生态里直接用起来，同时把 MiMo 本身出色的模型能力补齐到位：凡是一个 API Key 能解锁的，这里都覆盖。


**MiMo 单 key 工具箱（DeepSeek Harness 插件）。** 三个工具 —— `mimo_asr`、`mimo_tts`、`mimo_batch` —— 全部只用你已有的那一个小米 MiMo API Key。不加别的 key，也不用手动填 key。

[English](README.md) · [能力白皮书](docs/CAPABILITIES.md) · [市场详情页](docs/DETAIL.md) · [更新日志](CHANGELOG.md)

## 安装

```bash
# 从 npm 安装（推荐——预构建，免 allowBuilds 授权弹窗）：
dsh plugin add --profile desktop dsh-mimo-kit

# 或从 GitHub：
dsh plugin add --profile desktop github:Zhaoyan-September/dsh-mimo-kit

# 或本地目录安装：
dsh plugin add --profile desktop file:D:/path/to/dsh-mimo-kit
```

也可以在 DSH 图形界面操作：**插件 → 添加插件**，粘贴 `dsh-mimo-kit`。

安装后重启 DSH，直接用即可——工具箱会自动发现「设置 → 模型」里的 MiMo 提供商。

## 工具一览

| 工具 | 功能 | 计费 |
|---|---|---|
| `mimo_asr` | 本地 wav/mp3 逐字转写 | ¥0.5 / 小时音频 |
| `mimo_tts` | 文本 → 语音文件（预置音色 / 音色克隆 / 音色设计） | **限时免费** |
| `mimo_batch` | 批量推理任务（提交 / 查询 / 收结果 / 取消 / 删除） | **实时价 5 折** |

### `mimo_asr`

```
mimo_asr({ audio: "D:/recordings/meeting.wav", language: "zh" })
→ { transcript, seconds, usage, cost: "≈¥0.004 (ASR ¥0.5/hour × 28.7s)" }
```

限制：wav/mp3、约 7.5 MB 以内（base64 上限）。长录音先压缩：`ffmpeg -i in.flac -ac 1 -b:a 64k out.mp3`。

### `mimo_tts`

```
mimo_tts({ text: "欢迎使用 dsh-mimo-kit。", voice: "冰糖", format: "mp3" })
→ { file: ".../mimo_tts_1764....mp3", bytes, cost: "limited-time free (¥0)" }

mimo_tts({ text: "Hello!", mode: "voiceclone", voice: "D:/ref/my_voice.mp3" })
mimo_tts({ text: "今日新闻播报。", mode: "voicedesign", style: "沉稳的中年男声，新闻主播风格" })
```

预置音色：`mimo_default`、冰糖、茉莉、苏打、白桦、Mia、Chloe、Milo、Dean。唱歌：歌词前加 `(唱歌)` 标签（`tts` 模式）。

### `mimo_batch`

```
mimo_batch({ action: "submit", input: "jobs.jsonl", name: "nightly" })
mimo_batch({ action: "status", batch_id: "batch_c089f12d..." })
mimo_batch({ action: "result", batch_id: "batch_c089f12d..." })
```

JSONL 每行：`{"custom_id": "request-1", "method": "POST", "url": "/v1/chat/completions", "body": {"model": "mimo-v2.6-flash", "messages": [...]}}`

需要先在 <https://platform.xiaomimimo.com/console/batch> 查到 region 填入「设置 → MiMo kit」。

## 零配置凭据链

查找顺序：「设置 → 模型」的 MiMo 提供商 → 环境变量 `MIMO_API_KEY`/`XIAOMI_API_KEY` → `.env`（工作区或 `DSH_HOME`）→ 设置页手动字段。插件自身**不存储、不回显**密钥；缺密钥时报错会直接告诉你去哪里配。

## 限制说明（如实）

- **ASR**：仅 wav/mp3、Base64 后 ≤10MB（原文件约 7.5MB）、**无词级时间戳**（上游 API 不提供）、暂未封装流式。
- **TTS**：官方未说明文本长度上限——超长文本可能超时；音色为内置 9 个（官方无动态列表接口）；暂未封装流式。
- **Batch**：region 取值**官方未公开**，需到控制台页面读取；单任务请求数官方未说明；状态枚举官方文档不全（原始 JSON 透传）。
- **无 OCR**：MiMo 开放平台没有 OCR/文件解析 API（2026-12 已证实）。图中识字请用图片理解能力；大批量 OCR 需其他平台 key，不在本插件范围。
- **无独立搜索/抓取工具**：DSH 自带 `web_search` 已覆盖。

完整边界表与路线图：[docs/CAPABILITIES.md](docs/CAPABILITIES.md)。

## 其他说明

- 每次调用结果尾部都附 `usage` 与人民币 `cost` 估算。
- ASR/TTS 走 `POST /v1/chat/completions`；批量走 `batch-api-<region>.xiaomimimo.com`。
- 零 npm 依赖、无安装脚本，Node ≥ 22。

## 贡献 · 反馈

欢迎在 `github:Zhaoyan-September/dsh-mimo-kit`提 Issue / PR。报 bug 请附：工具名、完整调用、错误原文、DSH 版本。上游未写明的行为都记录在[能力白皮书](docs/CAPABILITIES.md)里——如果 MiMo 官方变更了这些行为，欢迎提 Issue 更新那张表。

## 许可

MIT
