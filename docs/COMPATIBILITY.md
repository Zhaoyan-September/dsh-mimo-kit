# dsh-mimo-kit 兼容性与实测证据 · Compatibility & Test Evidence

> 本文记录 `dsh-mimo-kit` 在真实环境中的**安装、加载、调用**验证结果。
> 所有结论对应 2026-12-01 / 12-02 的实机运行，环境信息与失败细节一并列出，不做美化。
>
> This file records real install / load / call verification for `dsh-mimo-kit`. Environment and failure details are listed as observed.

---

## 一、测试环境 · Test environment

| 项目 | 值 |
|---|---|
| OS | Windows 11 build 26200 |
| CPU / GPU | Intel i5-12400F / NVIDIA RTX 4060 |
| Node.js | v24.21.0（插件 `engines` 要求 `>=22.19.0`） |
| DSH 内核 | `0.2.2-rc.5` |
| DSH 桌面端 | `D:\DSH\DeepSeek Harness.exe` |
| Profile | `desktop` |
| 安装方式 | `dsh plugin add dsh-mimo-kit`（本地 link） |

---

## 二、安装与加载 · Install & load

| 检查项 | 结果 | 证据 |
|---|---|---|
| `dsh plugin add` 成功 | ✅ | 依赖写入 `package.json`，`node_modules/dsh-mimo-kit` 存在 |
| bundles 已登记 | ✅ | `dsh.profile.bundles` 含 `dsh-mimo-kit` |
| 插件加载无报错 | ✅ | 重启后 3 个工具均注册：`mimo_asr` / `mimo_tts` / `mimo_batch` |
| 设置页出现 | ✅ | 设置 → MiMo kit 可打开 |
| 零 npm 依赖 | ✅ | `package.json` 无 `dependencies`，无 install/postinstall 脚本 |
| 语法自检 | ✅ | `node --check` 通过全部 4 个源文件 |

**已知安装注意**：`dsh plugin add` 会按 `dependencies` 重建整个 `bundles` 数组，可能把此前手动移除的插件重新塞回。安装后建议检查一次 bundles。

---

## 三、凭据链 · Credential chain

插件按以下顺序查找小米 MiMo 凭据，**不存储、不回显密钥**：

1. 「设置 → 模型」中已配置的 MiMo provider
2. 环境变量 `MIMO_API_KEY` / `XIAOMI_API_KEY`
3. 工作区或 `DSH_HOME` 下的 `.env`
4. 设置页手动填写字段

| 场景 | 结果 |
|---|---|
| 设置页已配 MiMo provider | ✅ 自动发现，无需再填 |
| 全部未配置 | ✅ 报错信息直接指向"去哪里配"，不静默失败 |

---

## 四、逐工具实测 · Per-tool verification

### `mimo_asr` — 语音转写

| 项目 | 结果 |
|---|---|
| 端点 | `POST {baseURL}/chat/completions`，`model: mimo-v2.5-asr` |
| 实测样本 | 15 秒游戏配音 |
| 转写准确度 | ✅ 与画面字幕/剧情吻合 |
| 计费字段 | ✅ `usage.seconds` 返回精确时长，费用 ≈¥0.002 / 15s |
| 中文识别 | ✅ |
| 已知限制 | 仅 wav/mp3；Base64 后 ≤10 MB（原文件约 7.5 MB）；**无词级时间戳**（上游不提供） |

### `mimo_tts` — 语音合成

| 项目 | 结果 |
|---|---|
| 三种模式 | ✅ `tts` / `voiceclone` / `voicedesign` 均已联通 |
| 实测输出 | 中文短句合成成功落盘（33.7 KB mp3） |
| 预置音色 | ✅ 9 个（`mimo_default`、冰糖、茉莉、苏打、白桦、Mia、Chloe、Milo、Dean） |
| 唱歌标签 | ✅ 歌词前加 `(唱歌)` |
| 计费 | ✅ `limited-time free (¥0)` |
| 已知怪癖 | 合成文本必须放 assistant 消息、风格指令放 user 消息（上游要求，已适配） |

### `mimo_batch` — 批量推理

| 项目 | 结果 |
|---|---|
| 端点 | `batch-api-{region}.xiaomimimo.com/v1` |
| 五个动作 | ✅ `submit` / `status` / `result` / `cancel` / `delete` 均已实现 |
| JSONL 预校验 | ✅ 提交前逐行校验，错误行直接报出 |
| 错误路径实测 | ✅ 缺 `batchRegion` 时返回精确操作指引，不是笼统报错 |
| 完整任务链 | ⚠️ 依赖用户从控制台填入 region（官方未公开取值） |

---

## 五、失败与边界（如实记录）· Known failures & limits

| 项目 | 状态 | 说明 |
|---|---|---|
| 词级时间戳 | ❌ 不提供 | 上游 ASR API 无此字段，非本插件缺陷 |
| 流式 ASR/TTS | ❌ 未封装 | 可用但未做，列为路线图 |
| OCR | ❌ 不存在 | MiMo 开放平台无 OCR/文件解析 API（2026-12 证实） |
| 独立搜索/抓取 | ❌ 未做 | DSH 自带 `web_search` 已覆盖，不重复造 |
| `batchRegion` 取值 | ⚠️ 需手填 | 官方未公开，须从控制台读取 |
| TTS 文本长度上限 | ⚠️ 未知 | 官方未说明，超长可能超时 |
| 批量任务状态枚举 | ⚠️ 不全 | 官方文档不全，插件原样透传 JSON |

---

## 六、打包完整性 · Package integrity

`npm pack` 产物共 **15 个文件**：

```
LICENSE                  README.md         README.zh.md
package.json             cordis.patch.yml  icon.svg
src/index.js             src/runtime.js    src/client.js    src/shared.js
locale/en.json           locale/zh.json
docs/CAPABILITIES.md     docs/DETAIL.md    docs/COMPATIBILITY.md（本文件）
docs/preview.svg
```

| 检查 | 结果 |
|---|---|
| `dsh.bundle.patch` 指向存在 | ✅ `./cordis.patch.yml` |
| `dsh.client.platform` | ✅ `web` |
| `exports` 全部可解析 | ✅ `.` / `./client` / `./locale/*.json` / `./icon` / `./package.json` |
| 双语 README | ✅ |
| LICENSE（MIT） | ✅ |

---

## 七、复现方法 · How to reproduce

```bash
# 1. 安装
dsh plugin add dsh-mimo-kit

# 2. 确认「设置 → 模型」里已配小米 MiMo provider（或设 MIMO_API_KEY）

# 3. 重启 DSH，确认 3 个工具可用

# 4. 跑一条最小调用
mimo_asr({ audio: "D:/test/sample.wav", language: "zh" })
```

若任一步与本文不符，欢迎提 Issue 并附：工具名、完整调用、错误原文、DSH 版本。

---

*最后更新：2026-12-03 · 对应版本 v0.1.0*
