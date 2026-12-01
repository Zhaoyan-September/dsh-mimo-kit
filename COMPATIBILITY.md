# Compatibility & Test Evidence

Real installation and test records for `dsh-mimo-kit` v0.1.0. Every row below is
from an actual run, not planned behavior. Claims we could not verify are marked
"unverified".

## Test environment

| Item | Value |
|---|---|
| DSH | DeepSeek Harness desktop profile, kernel `0.2.2-rc.5` (Windows x64) |
| Node | v22.x (bundled DSH runtime) |
| Install method | `plugin_manager install_bundle` with `file:` source (local dir) |
| Account | MiMo open-platform pay-as-you-go key (single key for all tools) |
| Date | 2026-12-01 |

## Tool results

| Tool | Case | Result |
|---|---|---|
| `mimo_asr` | 15 s speech clip (mp3, 64 kbps mono), `language: zh` | ✅ Transcript returned, matched on-screen story events; `usage.seconds` reported; cost label `≈¥0.002` |
| `mimo_tts` | 1 sentence, `format: mp3`, default voice | ✅ 33,696-byte mp3 written to requested path |
| `mimo_batch` | `action: status` with `batchRegion` unset | ✅ Expected guidance error (`MIMO_KIT_NO_BATCH_REGION`) pointing to the console page — error-path test only |
| Credential chain | No key configured anywhere in the plugin | ✅ Auto-discovered via Settings > Models provider; zero manual key entry |

`mimo_batch` end-to-end submission (upload → 24 h window → result download) is
**unverified** in this environment: batch jobs execute in off-peak windows
(night), so a live submission was not part of the install smoke test. The
request construction follows the official Batch API docs (FormData
`purpose=batch`, JSONL line pre-validation, `completion_window: 24h`).

## Source audit (v0.1.0)

| Check | Result |
|---|---|
| Network destinations | Only `api.xiaomimimo.com` and `batch-api-<region>.xiaomimimo.com` (official) |
| Credential handling | Stored as reference names only; resolved through DSH credentials at call time; never logged or echoed |
| npm dependencies | Zero runtime dependencies, no install scripts |
| `node --check` | 4/4 JS files pass |

## Known limits (verified against official docs, 2026-12-01)

- `mimo_asr`: wav/mp3 only; base64 payload ≤ 10 MB (≈7.5 MB file); no word-level timestamps (API does not provide them).
- `mimo_tts`: text length cap not documented upstream; `voicedesign`/`voiceclone` low-latency streaming not available upstream.
- `mimo_batch`: `batchRegion` values are not published in docs (read from the console); per-task request cap undocumented; supported models `mimo-v2.6-pro` / `mimo-v2.6-flash` only.
