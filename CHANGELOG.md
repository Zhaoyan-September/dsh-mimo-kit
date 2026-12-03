# Changelog

All notable changes to `dsh-mimo-kit` are documented here. Versions follow [Semantic Versioning](https://semver.org/).

## [0.1.1] — 2026-12-03

### Added · 新增

- `docs/COMPATIBILITY.md` —— 安装 / 加载 / 调用三层的实测证据：环境表、逐工具验证、失败与边界、打包完整性、复现方法。此前 PR 描述引用了这个文件，但仓库里并不存在，现补上。
- `docs/COMPATIBILITY.md` — real install / load / call evidence: environment table, per-tool verification, known failures and limits, package integrity, and reproduction steps. The PR description referenced this file before it existed; now added.

### Changed · 变更

- READMEs (en/zh): install section now lists the npm route first — `dsh plugin add --profile desktop dsh-mimo-kit` — plus the GUI path (**Plugins → Add plugin**), matching how the package is actually distributed since 2026-12-02.

### Added · 新增

- Published to npm as [`dsh-mimo-kit`](https://www.npmjs.com/package/dsh-mimo-kit) (0.1.0, 2026-12-02): prebuilt install, no `allowBuilds` prompt. Verified end-to-end (`npm install` in a clean directory → 10 files, `dsh.bundle.patch`, locale and exports intact).
- Storefront screenshots declared in `screenshots.json` (`assets/screenshot-1.png`, rendered from `docs/preview.svg`) — market detail pages pick it up on the next nightly build, no PR needed.

## [0.1.0] — 2026-12-01

First release. 首发版本。

### Background · 开发背景

`dsh-mimo-kit` was born from a simple question: *a DSH user already has one Xiaomi MiMo API key — why should any tool ask for another?* The kit grew out of a hands-on evaluation of the MiMo open platform (three parallel documentation investigations covering speech, document, and network/batch APIs) and ships only what that single key can actually reach. Features that would have required a second provider's key — and features that turned out not to exist on the MiMo platform at all — were deliberately cut rather than faked.

### Added · 新增

- `mimo_asr` — verbatim transcription via `mimo-v2.5-asr` (wav/mp3 input, `auto`/`zh`/`en`, per-second billing estimate). Verified: 15 s clip transcribed accurately (≈¥0.002).
- `mimo_tts` — speech synthesis via `mimo-v2.5-tts` / `-voiceclone` / `-voicedesign`: 9 preset voices, inline voice cloning (no registration), voice design from a text description, `(唱歌)` singing tag, `wav`/`mp3`/`pcm16` output. Verified: synthesis produces playable audio; currently limited-time free.
- `mimo_batch` — batch inference via `batch-api-{region}.xiaomimimo.com`: `submit` / `status` / `result` / `cancel` / `delete`, JSONL validation before upload, output/errors downloaded next to the workspace. Half of realtime rates; only successful requests billed upstream.
- Zero-config credential chain: Settings > Models provider → env vars → `.env` → Settings fallback. Verified end-to-end with no manual key entry.
- Per-call billing transparency: every result includes `usage` plus a CNY `cost` estimate.
- Actionable errors for every known failure mode (missing key, missing batch region, oversized or wrong-format files).
- Settings page (bilingual) with four optional override fields, all empty by default.
- Docs: capability white paper ([docs/CAPABILITIES.md](docs/CAPABILITIES.md)), marketplace detail page ([docs/DETAIL.md](docs/DETAIL.md)), bilingual READMEs, this changelog.

### Notes · 说明

- **Not included on purpose**: OCR and standalone search/fetch tools. Investigation (2026-12-01) confirmed the MiMo platform has no OCR/document-parsing API and no standalone Search/Fetch endpoint; the transcription/reading of images is served by MiMo's image understanding instead, and DSH ships a built-in `web_search`.
- Some upstream behaviours are undocumented (batch region values, per-job request caps, full batch status enum, TTS text-length cap). The kit passes these through instead of guessing; each is tracked in [docs/CAPABILITIES.md](docs/CAPABILITIES.md).
- Zero npm dependencies and no install scripts, at every version unless a changelog entry says otherwise.
