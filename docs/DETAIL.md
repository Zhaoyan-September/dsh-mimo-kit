# dsh-mimo-kit · MiMo single-key toolkit

One Xiaomi MiMo API key unlocks three tools in DeepSeek Harness — speech-to-text, speech synthesis, and batch inference. The key is **never typed into this plugin**: it reuses whatever MiMo credential DSH already has.

> 完整能力边界与路线图见 [能力白皮书](CAPABILITIES.md) · Full capability boundary & roadmap: [CAPABILITIES.md](CAPABILITIES.md)

## Quick start · 快速开始

```bash
dsh plugin add github:Zhaoyan-September/dsh-mimo-kit   # owner: TODO before publishing
# or from a local checkout:
dsh plugin add file:D:/path/to/dsh-mimo-kit
```

Restart DSH, then just call the tools — no key setup needed:

```
mimo_asr({ audio: "D:/rec/meeting.wav", language: "zh" })
mimo_tts({ text: "欢迎使用 dsh-mimo-kit。", voice: "冰糖" })
mimo_batch({ action: "submit", input: "jobs.jsonl" })
```

## Tools at a glance · 能力速览

| Tool | What it does | 实测验证 |
|---|---|---|
| `mimo_asr` | Verbatim transcription of local wav/mp3. Returns transcript + `usage.seconds` + CNY cost. | ✅ 15 s clip transcribed correctly, ≈¥0.002 |
| `mimo_tts` | Text → audio file. Preset voices / voice clone (inline reference clip) / voice design (describe a voice). Singing via `(唱歌)` tag. | ✅ 33.7 KB mp3 produced, ¥0 (free) |
| `mimo_batch` | Batch jobs: submit (JSONL ≤128 MB) / status / result (downloads JSONL) / cancel / delete. | ✅ guidance errors verified; full job needs console region |

## Pricing · 定价

| 项目 Item | 价格 Price | 计费方式 Billing |
|---|---|---|
| ASR 转写 | **¥0.5 / 小时** | 按音频时长精确到秒折算 |
| TTS 合成（三模式全部） | **限时免费 ¥0** | 官方标注"限时免费"，截止时间官方未说明 |
| Batch 批量推理 | **实时价 × 50%** | 按 token；只计成功请求 |

批量 5 折价目（元 / 百万 tokens）：

| 模型 Model | 输入·缓存命中 | 输入·未命中 | 输出 |
|---|---|---|---|
| `mimo-v2.6-flash` | ¥0.01 | ¥0.50 | ¥1.00 |
| `mimo-v2.6-pro` | ¥0.0125 | ¥1.50 | ¥3.00 |

每次调用的结果尾部都附 `usage` 原文与人民币 `cost` 估算，可对照控制台日账单核对。

## Zero-config credentials · 零配置凭据

1. MiMo provider on **Settings > Models** (auto-discovered) — reuses its credential reference and endpoint;
2. `MIMO_API_KEY` / `XIAOMI_API_KEY` in the environment;
3. `.env` in the workspace or `DSH_HOME`;
4. manual fields on **Settings > MiMo kit** (fallback, empty by default).

The key itself is never stored in plugin config and never displayed. Missing-key errors tell exactly where to configure one.

## What this kit does NOT do · 明确不做的事

- **No OCR** — the MiMo platform has no OCR/document-parsing API (verified 2026-12); use image understanding for reading text in pictures.
- **No standalone search/fetch tool** — DSH's built-in `web_search` covers it.
- **No word-level ASR timestamps** — the upstream API does not return them.

Honest limits table: [CAPABILITIES.md](CAPABILITIES.md#三缺点与边界limitations如实).
