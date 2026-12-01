/**
 * Shared implementation of the `dsh-mimo-kit` DSH plugin bundle.
 *
 * The bundle links this file into the profile from the workspace, outside any
 * `node_modules` tree, so it cannot import Harness packages by name. The thin
 * entry point resolves the Host's `@deepseek-ai/dsh-tools` and
 * `@deepseek-ai/schemastery` from the DSH installation and hands them here
 * through {@link bind}, which also builds the exported {@link Config}.
 *
 * API shapes follow the official MiMo open-platform documentation as surveyed
 * on 2026-12-01:
 * - ASR: `POST /v1/chat/completions`, model `mimo-v2.5-asr`, input_audio base64
 *   (wav/mp3 only, encoded string <= 10 MB), `asr_options.language`;
 *   transcript in `choices[0].message.content`, billable seconds in
 *   `usage.seconds`. Billed ¥0.5 / hour of audio.
 * - TTS: same endpoint, models `mimo-v2.5-tts` / `-voiceclone` / `-voicedesign`.
 *   Quirk: the text to speak goes in the ASSISTANT message; the user message
 *   carries the style instruction (or the voice-design description). `audio.voice`
 *   is a preset voice id, or a `data:` URL of a reference clip for voiceclone
 *   (mp3/wav, base64 <= 10 MB). Audio returns base64 in
 *   `choices[0].message.audio.data`. All three models are limited-time free.
 * - Batch: `https://batch-api-${region}.xiaomimimo.com/v1`, JSONL upload ->
 *   create -> poll -> download output/errors. 50% of realtime rates, success
 *   only, mimo-v2.6-pro/flash only.
 * @module dsh-mimo-kit
 */

import { readFile, stat, writeFile, mkdir } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { isAbsolute, resolve, dirname, basename, extname } from 'node:path'

import { loadShared } from './shared.js'

/** ASR model id (the V2.5 ASR model remains in service). */
const ASR_MODEL = 'mimo-v2.5-asr'

/** TTS model ids by mode. All three are limited-time free per the price page. */
const TTS_MODELS = {
  tts: 'mimo-v2.5-tts',
  voiceclone: 'mimo-v2.5-tts-voiceclone',
  voicedesign: 'mimo-v2.5-tts-voicedesign',
}

/** Audio MIME types accepted by ASR and voiceclone (docs: wav and mp3 only). */
const AUDIO_MIME = {
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
}

/** MiMo rejects a base64 data URL whose encoded string exceeds 10 MB (audio APIs). */
const MIMO_MAX_BASE64_BYTES = 10 * 1000 * 1000

/** Largest original audio file whose base64 encoding still fits the cap. */
const MIMO_MAX_EMBEDDED_BYTES = Math.floor(MIMO_MAX_BASE64_BYTES / 4) * 3

/** Batch endpoint host template; `region` comes from the batch console page. */
const BATCH_HOST = 'https://batch-api-${region}.xiaomimimo.com/v1'

/** Largest JSONL upload MiMo Batch accepts. */
const BATCH_MAX_FILE_BYTES = 128 * 1000 * 1000

/** Pricing used for the cost estimate appended to every tool result. */
const PRICE = {
  asrPerHourCny: 0.5,
  ttsNote: 'limited-time free (¥0)',
  batchNote: '50% of realtime rates (flash in ≈¥0.5/M in, ¥1/M out; pro ≈¥1.5/M in, ¥3/M out)',
}

/**
 * Endpoint presets for chat-completions traffic (ASR/TTS/understanding).
 * A `tp-` Token Plan key only works against its regional token-plan host.
 */
const BASE_URL_PRESETS = {
  'pay-as-you-go': 'https://api.xiaomimimo.com/v1',
  'token-plan-cn': 'https://token-plan-cn.xiaomimimo.com/v1',
  'token-plan-sgp': 'https://token-plan-sgp.xiaomimimo.com/v1',
  'token-plan-ams': 'https://token-plan-ams.xiaomimimo.com/v1',
}

/** Tool-definition helper supplied by the Host. */
let defineToolForHost

/**
 * Hand the Host's `defineTool` to this module.
 * @param toolKit - the `@deepseek-ai/dsh-tools` module namespace.
 */
export function bind(toolKit) {
  defineToolForHost = toolKit?.defineTool
}

/** The toolkit's failure vocabulary, surfaced to the model through `error.code`. */
export class MimoKitError extends Error {
  /**
   * @param message - actionable text describing what failed and what to do next.
   * @param code - stable failure code.
   */
  constructor(message, code) {
    super(message)
    this.name = 'MimoKitError'
    this.code = code
  }
}

/** Reasonable upper bound for `timeoutSeconds`: one hour. */
const MAX_TIMEOUT_SECONDS = 3_600

/** Schema factory from the DSH installation; see `./shared.js`. */
const schemaModule = await loadShared('@deepseek-ai/schemastery')
const z = schemaModule.default ?? schemaModule

/**
 * The plugin's configuration, validated by the Loader at activation.
 *
 * Built at module scope on purpose: the Loader captures `plugin.Config` once,
 * when it loads this module, so a schema assigned later is never seen and the
 * Settings page cannot find this plugin.
 *
 * Every field defaults to "automatic": with `provider` and `apiKeyEnv` empty
 * the credential discovery chain runs untouched (Settings > Models provider,
 * then environment, then `.env`). The API key is never a config field: it is a
 * credential reference resolved through DSH credentials and the environment.
 */
export const Config = z.object({
  provider: z.string()
    .description('A provider from Settings > Models to reuse, such as `xiaomi`. Its credential and endpoint'
      + ' are taken from there, so the key never has to be entered twice. Empty = automatic discovery.')
    .default('')
    .volatile(),
  apiKeyEnv: z.string()
    .role('credential-ref')
    .description('Credential reference to force (e.g. MIMO_API_KEY). Empty = automatic: the Models provider,'
      + ' then MIMO_API_KEY / XIAOMI_API_KEY in the environment, then `.env` files.')
    .default('')
    .volatile(),
  baseURL: z.string()
    .description('Endpoint base URL for chat-completions traffic (ASR/TTS); `/chat/completions` is appended.')
    .default(BASE_URL_PRESETS['pay-as-you-go'])
    .volatile(),
  batchRegion: z.string()
    .description('Region segment of the Batch API host (`batch-api-<region>.xiaomimimo.com`), taken from'
      + ' https://platform.xiaomimimo.com/console/batch. Empty = batch tools report where to find it.')
    .default('')
    .volatile(),
  timeoutSeconds: z.natural()
    .min(1)
    .max(MAX_TIMEOUT_SECONDS)
    .description('Per-request timeout in seconds. This is the toolkit\'s own budget, not a MiMo limit.')
    .default(600)
    .volatile(),
})

/**
 * Read the live configuration into plain values.
 * @param config - the validated plugin configuration.
 * @returns detached scalar configuration.
 */
function resolveConfig(config) {
  return {
    provider: config.provider.get() ?? '',
    apiKeyEnv: config.apiKeyEnv.get() ?? '',
    baseURL: config.baseURL.get() || BASE_URL_PRESETS['pay-as-you-go'],
    batchRegion: config.batchRegion.get() ?? '',
    timeoutMs: config.timeoutSeconds.get() * 1_000,
  }
}

/**
 * Read one provider from the Settings > Models directory.
 *
 * The Models page owns each provider's credential reference and endpoint; the
 * directory exposes both, so a provider configured once there is reused here
 * instead of typing the key again into the plugin.
 * @param ctx - plugin context carrying the optional `llm` service.
 * @param name - provider route id, such as `xiaomi`.
 * @returns the credential reference and endpoint, or `undefined`.
 */
function providerRoute(ctx, name) {
  const llm = ctx.get('llm')
  if (llm === undefined || typeof llm.listConfigurableProviders !== 'function') return undefined
  let entries
  try {
    entries = llm.listConfigurableProviders()
  } catch {
    return undefined
  }
  const entry = entries.find((candidate) => candidate?.provider === name)
  if (entry === undefined) return undefined
  const settings = ctx.get('settings')
  let profile
  if (settings !== undefined && typeof settings.describe === 'function') {
    try {
      const namespace = settings.describe().find((row) => row.ns === entry.settingsNs)
      profile = entry.settingsPath.reduce((node, key) => (node == null ? node : node[key]), namespace?.value)
    } catch {
      profile = undefined
    }
  }
  const apiKeyEnv = typeof profile?.apiKeyEnv === 'string' && profile.apiKeyEnv !== ''
    ? profile.apiKeyEnv
    : undefined
  const baseURL = typeof profile?.baseURL === 'string' && profile.baseURL !== ''
    ? profile.baseURL
    : entry.defaultBaseURL
  return { apiKeyEnv, baseURL, displayName: entry.displayName ?? name }
}

/**
 * Find a MiMo provider on Settings > Models without being told its name.
 * Matches provider ids containing `xiaomi`/`mimo`, preferring one whose
 * endpoint is the pay-as-you-go host.
 * @param ctx - plugin context.
 * @returns the route facts and provider name, or `undefined`.
 */
function discoverProvider(ctx) {
  const llm = ctx.get('llm')
  if (llm === undefined || typeof llm.listConfigurableProviders !== 'function') return undefined
  let entries
  try {
    entries = llm.listConfigurableProviders()
  } catch {
    return undefined
  }
  const names = entries
    .map((entry) => String(entry?.provider ?? ''))
    .filter((name) => /xiaomi|mimo/iu.test(name))
  if (names.length === 0) return undefined
  const ordered = [...names.filter((name) => name === 'xiaomi'), ...names.filter((name) => name !== 'xiaomi')]
  for (const name of ordered) {
    const route = providerRoute(ctx, name)
    if (route !== undefined) return { ...route, provider: name }
  }
  return undefined
}

/**
 * Resolve the endpoint and credential reference for this call.
 *
 * Precedence: explicit Settings provider > automatic Models discovery > the
 * flat `apiKeyEnv`/`baseURL` pair from Settings.
 * @param ctx - plugin context.
 * @param config - the resolved configuration.
 * @returns `{ apiKeyEnv, baseURL, source, provider }` facts for the request.
 */
function resolveRoute(ctx, config) {
  if (config.provider !== '') {
    const route = providerRoute(ctx, config.provider)
    if (route === undefined) {
      throw new MimoKitError(
        `provider "${config.provider}" is not configured on Settings > Models; pick one there, or clear`
          + ' the provider field for automatic discovery',
        'MIMO_KIT_UNKNOWN_PROVIDER',
      )
    }
    return { ...route, provider: config.provider, source: `provider "${config.provider}" on Settings > Models` }
  }
  const discovered = discoverProvider(ctx)
  if (discovered !== undefined) {
    return { ...discovered, source: `provider "${discovered.provider}" on Settings > Models (auto-discovered)` }
  }
  const ref = config.apiKeyEnv !== '' ? config.apiKeyEnv : undefined
  return {
    apiKeyEnv: ref,
    baseURL: config.baseURL,
    provider: '',
    source: ref === undefined
      ? 'the automatic credential chain (no Settings > Models provider found)'
      : `the ${ref} credential`,
  }
}

/**
 * Read one `.env` file without depending on a parser package.
 * @param path - absolute file path; a missing or unreadable file yields no entries.
 * @returns key/value pairs declared in the file.
 */
function readEnvFile(path) {
  const values = {}
  let text
  try {
    text = readFileSync(path, 'utf8')
  } catch {
    return values
  }
  for (const line of text.split(/\r?\n/u)) {
    const trimmed = line.trim()
    if (trimmed === '' || trimmed.startsWith('#')) continue
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/u.exec(trimmed)
    if (match === null) continue
    let value = match[2].trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    values[match[1]] = value
  }
  return values
}

/**
 * Credential references tried after the configured one.
 *
 * `MIMO_API_KEY` is what Xiaomi's own documentation uses; the rest are the
 * references the DSH Models page derives from a MiMo provider id, so a key
 * configured there is found without pointing the plugin at it by hand.
 */
const FALLBACK_KEY_REFS = [
  'MIMO_API_KEY',
  'XIAOMI_API_KEY',
  'XIAOMI_TOKEN_PLAN_CN_API_KEY',
  'XIAOMI_TOKEN_PLAN_SGP_API_KEY',
  'XIAOMI_TOKEN_PLAN_AMS_API_KEY',
]

/**
 * Resolve the MiMo API key through the Harness's own credential precedence:
 * DSH credentials, then the launch environment, then `.env` files.
 * @param ctx - plugin context providing the optional credential service.
 * @param ref - configured credential reference; `undefined` runs the full chain.
 * @param cwd - session working directory, searched for `.env` after the launch environment.
 * @returns the key and the reference that supplied it, or `undefined`.
 */
async function resolveApiKey(ctx, ref, cwd) {
  const credentials = ctx.get('credentials')
  const candidates = typeof ref === 'string' && ref !== '' ? [ref, ...FALLBACK_KEY_REFS] : FALLBACK_KEY_REFS
  const refs = [...new Set(candidates)]
  const envFiles = []
  if (typeof cwd === 'string' && cwd !== '') envFiles.push(resolve(cwd, '.env'))
  const home = process.env.DSH_HOME
  if (typeof home === 'string' && home !== '') envFiles.push(resolve(home, '.env'))

  for (const name of refs) {
    if (credentials !== undefined) {
      try {
        const record = await credentials.readRecord(name)
        const payload = record?.payload
        if (typeof payload === 'string' && payload.trim() !== '') return { key: payload.trim(), ref: name }
        if (payload !== null && typeof payload === 'object'
          && typeof payload.key === 'string' && payload.key.trim() !== '') {
          return { key: payload.key.trim(), ref: name }
        }
      } catch {
        // A missing or unreadable record falls through to the reference lookups.
      }
      try {
        const hit = await credentials.resolve(name)
        if (typeof hit?.value === 'string' && hit.value.trim() !== '') {
          return { key: hit.value.trim(), ref: name }
        }
      } catch {
        // An unresolvable reference falls through to the environment.
      }
    }
    const fromLaunch = process.env[name]
    if (typeof fromLaunch === 'string' && fromLaunch.trim() !== '') return { key: fromLaunch.trim(), ref: name }
    for (const file of envFiles) {
      const value = readEnvFile(file)[name]
      if (typeof value === 'string' && value.trim() !== '') return { key: value.trim(), ref: name }
    }
  }
  return undefined
}

/**
 * The "no key" failure, phrased as the shortest path to a fix.
 * @param route - the resolved route facts.
 * @returns a MimoKitError telling the user exactly where to configure the key.
 */
function missingKeyError(route) {
  return new MimoKitError(
    'no MiMo API key found. Fix: open Settings > Models, configure a MiMo provider (any id containing'
      + ' "xiaomi"/"mimo", e.g. `xiaomi`) with your API key — this toolkit reuses it automatically and'
      + ' never stores the key itself. Alternatives: set MIMO_API_KEY in the environment, or add it to a'
      + ` .env file in the workspace or DSH_HOME. (Tried: ${route.source}.)`,
    'MIMO_KIT_MISSING_CREDENTIAL',
  )
}

/**
 * Read a local audio file into a MiMo `data:` URL, validating the hard limits.
 * ASR and voiceclone accept wav/mp3 only, base64-encoded strings <= 10 MB.
 * @param reference - absolute local path, or relative to cwd.
 * @param cwd - session working directory.
 * @param what - human label used in error text ("audio", "voice reference").
 * @returns the data URL, MIME type and resolved source path.
 */
async function toAudioDataUrl(reference, cwd, what) {
  const path = isAbsolute(reference)
    ? reference
    : resolve(typeof cwd === 'string' && cwd !== '' ? cwd : process.cwd(), reference)
  let info
  try {
    info = await stat(path)
  } catch {
    throw new MimoKitError(
      `cannot read ${what} "${reference}": not found; pass an existing local .wav or .mp3 file path`
        + ' (the MiMo audio APIs take base64, not URLs)',
      'MIMO_KIT_NOT_FOUND',
    )
  }
  if (!info.isFile()) {
    throw new MimoKitError(`cannot read "${reference}": not a regular file`, 'MIMO_KIT_NOT_FILE')
  }
  const mib = (value) => `${Math.round((value / 1000 / 1000) * 10) / 10} MB`
  if (info.size > MIMO_MAX_EMBEDDED_BYTES) {
    throw new MimoKitError(
      `${what} "${reference}" is ${mib(info.size)}, above the ${mib(MIMO_MAX_EMBEDDED_BYTES)} limit`
        + ' (base64 grows it by 4/3 and MiMo caps the encoded string at 10 MB). Fix: compress it, e.g.'
        + ` ffmpeg -i "${basename(reference)}" -ac 1 -b:a 64k "${basename(reference, extname(reference))}.mp3"`,
      'MIMO_KIT_TOO_LARGE',
    )
  }
  const ext = extname(path).toLowerCase()
  const mime = AUDIO_MIME[ext]
  if (mime === undefined) {
    throw new MimoKitError(
      `unsupported ${what} format "${ext || '(none)'}"; the MiMo audio APIs accept .wav and .mp3 only.`
        + ` Fix: ffmpeg -i "${basename(reference)}" -ac 1 -b:a 64k out.mp3`,
      'MIMO_KIT_UNSUPPORTED_FORMAT',
    )
  }
  const encoded = (await readFile(path)).toString('base64')
  if (encoded.length > MIMO_MAX_BASE64_BYTES) {
    throw new MimoKitError(
      `${what} "${reference}" encodes to ${Math.round(encoded.length / 1e6)} MB of base64, above MiMo's`
        + ' 10 MB limit; compress it first (ffmpeg -ac 1 -b:a 64k)',
      'MIMO_KIT_TOO_LARGE',
    )
  }
  return { data: `data:${mime};base64,${encoded}`, mimeType: mime, source: path }
}

/**
 * Read the provider's error text out of a failed response body.
 * @param text - raw response body.
 * @returns a short message, falling back to the raw text.
 */
function readProviderError(text) {
  try {
    const body = JSON.parse(text)
    const message = body?.error?.message ?? body?.message
    if (typeof message === 'string' && message.trim() !== '') return message.trim()
  } catch {
    // Not JSON: report the truncated body instead.
  }
  const trimmed = text.trim()
  return trimmed === '' ? '(empty body)' : trimmed.slice(0, 500)
}

/**
 * Whether a provider error text indicates content-moderation rejection.
 * @param detail - the provider error message.
 * @returns true when the text looks like a risk/moderation rejection.
 */
function isRiskRejection(detail) {
  return /high risk|content.*(risk|policy|moderat)|风控|审核|敏感/i.test(String(detail ?? ''))
}

/**
 * Turn a failed MiMo response into an actionable MimoKitError.
 * @param response - the fetch Response.
 * @param detail - the parsed provider error text.
 * @param source - which credential/endpoint supplied the request.
 * @returns the error to throw.
 */
function providerError(response, detail, source) {
  const riskRejected = isRiskRejection(detail)
  const hint = riskRejected
    ? 'MiMo content moderation rejected this input (no detail is given). Retry, or rephrase/trim the input.'
    : response.status === 401 || response.status === 403
    ? `check that the key behind ${source} is a valid MiMo key and matches the configured endpoint`
    : response.status === 429
    ? `${source} is rate-limited or out of quota (MiMo: 100 RPM / 10M TPM per model)`
    : response.status === 413
    ? 'the payload is too large; compress the audio or split the JSONL'
    : 'retry, or check the model id in the request'
  return new MimoKitError(`MiMo returned HTTP ${response.status}: ${detail}; ${hint}`, 'MIMO_KIT_PROVIDER_ERROR')
}

/**
 * POST one chat-completions body to the MiMo endpoint.
 * @param opts - `{ body, baseURL, key, timeoutMs, signal, source }`.
 * @returns the parsed JSON response body.
 * @throws MimoKitError on transport or provider failure.
 */
async function postChat({ body, baseURL, key, timeoutMs, signal, source }) {
  const url = `${String(baseURL).replace(/\/+$/u, '')}/chat/completions`
  let response
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${key}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
    })
  } catch (error) {
    if (signal?.aborted === true) throw error
    throw new MimoKitError(
      `network error reaching MiMo (${error?.message ?? error}); this is usually transient — retry the call`,
      'MIMO_KIT_NETWORK',
    )
  }
  if (!response.ok) {
    const text = await response.text().catch(() => '')
    throw providerError(response, readProviderError(text), source)
  }
  return response.json()
}

/** The session working directory, when the Host exposes it. */
function sessionCwd(ctx, exec) {
  const workingDirectory = ctx.get('workingDirectory')
  return exec.agent !== undefined && workingDirectory !== undefined
    ? workingDirectory.get(exec.agent.session)
    : undefined
}

/** Format the ASR cost estimate for the appended billing line. */
function asrCost(seconds) {
  const cny = (Number(seconds) / 3600) * PRICE.asrPerHourCny
  return `≈¥${cny.toFixed(4)} (ASR ¥${PRICE.asrPerHourCny}/hour × ${Number(seconds)}s)`
}

/** Model-facing description of `mimo_asr`. */
function mimoAsrDescription() {
  return 'Transcribe a local audio file (wav or mp3) with Xiaomi MiMo ASR and get the exact transcript text. '
    + 'Billed by audio duration (¥0.5/hour, counted per second), far cheaper than re-asking a multimodal'
    + ' model; use this whenever you need the words verbatim. '
    + 'Limits: wav/mp3 only (convert others first, e.g. ffmpeg -i in.flac -ac 1 -b:a 64k out.mp3); the'
    + ' base64 payload must stay under 10 MB, so the file must be under ~7.5 MB — long recordings need'
    + ' compression (64 kbps mono ≈ 0.5 MB/minute) or splitting. '
    + '`language` is auto (default), zh, or en. The result includes the transcript plus usage and a CNY'
    + ' cost estimate. Timestamps are NOT part of the ASR response; for time-aligned extraction ask the'
    + ' video/audio understanding tool instead. Calls are synchronous and may take a while on long files.'
}

/** Model-facing description of `mimo_tts`. */
function mimoTtsDescription() {
  return 'Synthesize speech from text with Xiaomi MiMo TTS and save the audio to a local file. All three'
    + ' voices modes are limited-time free. '
    + 'Modes: `tts` (preset voices: mimo_default, 冰糖, 茉莉, 苏打, 白桦, Mia, Chloe, Milo, Dean; `voice` ='
    + ' voice id), `voiceclone` (clone a voice from a reference clip: `voice` = local wav/mp3 path, under'
    + ' ~7.5 MB), `voicedesign` (invent a voice from a text description in `style`). '
    + '`text` is what will be spoken; `style` is an optional style instruction (tone/pace/emotion, or the'
    + ' voice description in voicedesign mode). `format`: wav, mp3 (default), or pcm16 (raw 24 kHz PCM;'
    + ' needs a WAV header to play). The audio file path is returned. For singing, use mode `tts` and put'
    + ' a (唱歌) tag before the lyrics.'
}

/** Model-facing description of `mimo_batch`. */
function mimoBatchDescription() {
  return 'Manage Xiaomi MiMo Batch inference jobs — the same chat-completions requests at 50% of realtime'
    + ' price, executed in off-peak windows. Actions: `submit` (upload a JSONL file of requests, create'
    + ' the job), `status` (poll one job), `result` (download output/error files and summarize),'
    + ' `cancel`, `delete`. '
    + 'JSONL format: one request per line: {"custom_id": "...", "method": "POST", "url":'
    + ' "/v1/chat/completions", "body": {...}}; max 128 MB per file; results return with custom_id'
    + ' matching. Only mimo-v2.6-pro and mimo-v2.6-flash are supported. Completion window is 24h;'
    + ' files are kept 30 days. Failed requests are not billed. Requires the batch region from'
    + ' https://platform.xiaomimimo.com/console/batch (Settings > MiMo kit > batchRegion).'
}

/**
 * Register `mimo_asr`, `mimo_tts` and `mimo_batch`.
 * @param ctx - plugin context.
 * @param config - the validated configuration produced by {@link Config}.
 */
export function apply(ctx, config) {
  const defineTool = defineToolForHost
  if (typeof defineTool !== 'function') {
    throw new Error('dsh-mimo-kit: the Host did not provide @deepseek-ai/dsh-tools defineTool')
  }
  // Every field is live: Settings-page changes apply to the next call.
  const settings = () => resolveConfig(config)

  /**
   * Shared prologue for the chat-based tools: validate args, resolve the
   * credential route, and return everything the request needs.
   * @param exec - the tool execution context.
   */
  async function chatRoute(exec) {
    const resolved = settings()
    const route = resolveRoute(ctx, resolved)
    const cwd = sessionCwd(ctx, exec)
    const credential = await resolveApiKey(ctx, route.apiKeyEnv, cwd)
    if (credential === undefined) throw missingKeyError(route)
    return { resolved, route, cwd, credential }
  }

  // ------------------------------------------------------------------ ASR --

  const asr = defineTool({
    name: 'mimo_asr',
    description: mimoAsrDescription(),
    isConcurrencySafe: () => true,
    parameters: {
      audio: {
        type: 'string',
        required: true,
        description: 'Local .wav or .mp3 file path (absolute, or relative to the session workspace). Under ~7.5 MB.',
      },
      language: {
        type: 'string',
        enum: ['auto', 'zh', 'en'],
        description: 'Spoken language hint (default auto). auto also handles dialects reasonably.',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          transcript: { type: 'string', required: true },
          model: { type: 'string', required: true },
          source: { type: 'string', required: true },
          seconds: { type: 'number' },
          usage: { type: 'object', additionalProperties: true },
          cost: { type: 'string', required: true },
        },
      },
      render: (_args, value) => [{ type: 'text', text: value.transcript }],
      presentationMeta: (_args, value) => ({ model: value.model, source: value.source }),
    },
    async execute(rawArgs, exec) {
      const args = rawArgs ?? {}
      const audio = typeof args.audio === 'string' ? args.audio.trim() : ''
      if (audio === '') throw new MimoKitError('audio must be a non-empty file path', 'MIMO_KIT_INVALID_ARGS')
      const language = args.language ?? 'auto'
      if (!['auto', 'zh', 'en'].includes(language)) {
        throw new MimoKitError(`language must be auto, zh or en, got ${JSON.stringify(language)}`, 'MIMO_KIT_INVALID_ARGS')
      }
      const { resolved, route, cwd, credential } = await chatRoute(exec)
      const payload = await toAudioDataUrl(audio, cwd, 'audio')
      exec.signal.throwIfAborted()

      const body = await postChat({
        body: {
          model: ASR_MODEL,
          messages: [{ role: 'user', content: [{ type: 'input_audio', input_audio: { data: payload.data } }] }],
          asr_options: { language },
          stream: false,
        },
        baseURL: route.baseURL,
        key: credential.key,
        timeoutMs: resolved.timeoutMs,
        signal: exec.signal,
        source: route.source,
      })
      const transcript = body?.choices?.[0]?.message?.content
      if (typeof transcript !== 'string' || transcript.trim() === '') {
        throw new MimoKitError(
          'MiMo returned no transcript; check that the audio actually contains speech, then retry',
          'MIMO_KIT_EMPTY_RESPONSE',
        )
      }
      const seconds = typeof body?.usage?.seconds === 'number' ? body.usage.seconds : 0
      return {
        transcript: transcript.trim(),
        model: ASR_MODEL,
        source: payload.source,
        seconds,
        usage: body?.usage ?? {},
        cost: asrCost(seconds),
      }
    },
  })

  // ------------------------------------------------------------------ TTS --

  const tts = defineTool({
    name: 'mimo_tts',
    description: mimoTtsDescription(),
    isConcurrencySafe: () => true,
    parameters: {
      text: {
        type: 'string',
        required: true,
        description: 'The text to speak. For singing (mode tts), prefix lyrics with a (唱歌) tag.',
      },
      mode: {
        type: 'string',
        enum: ['tts', 'voiceclone', 'voicedesign'],
        description: 'tts = preset voice (default), voiceclone = clone from a reference clip, voicedesign = invent a voice from `style`.',
      },
      voice: {
        type: 'string',
        description: 'tts: voice id (default mimo_default; e.g. 冰糖, 茉莉, 苏打, 白桦, Mia, Chloe, Milo, Dean). voiceclone: local wav/mp3 path of the reference clip (required, under ~7.5 MB). Ignored in voicedesign.',
      },
      style: {
        type: 'string',
        description: 'Style instruction as natural language (tone, pace, emotion). In voicedesign mode this is the voice description (1-4 sentences) and is required.',
      },
      format: {
        type: 'string',
        enum: ['wav', 'mp3', 'pcm16'],
        description: 'Output audio format (default mp3). pcm16 is raw 24 kHz mono PCM that needs a WAV header to play.',
      },
      output: {
        type: 'string',
        description: 'Output file path (absolute or relative to the session workspace). Default: ./mimo_tts_<timestamp>.<ext> in the workspace.',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          file: { type: 'string', required: true },
          format: { type: 'string', required: true },
          mode: { type: 'string', required: true },
          voice: { type: 'string' },
          model: { type: 'string', required: true },
          bytes: { type: 'integer', required: true },
          usage: { type: 'object', additionalProperties: true },
          cost: { type: 'string', required: true },
        },
      },
      render: (_args, value) => [{ type: 'text', text: `audio saved: ${value.file} (${value.bytes} bytes, ${value.format})` }],
      presentationMeta: (_args, value) => ({ model: value.model, source: value.file }),
    },
    async execute(rawArgs, exec) {
      const args = rawArgs ?? {}
      const text = typeof args.text === 'string' ? args.text.trim() : ''
      if (text === '') throw new MimoKitError('text must be a non-empty string', 'MIMO_KIT_INVALID_ARGS')
      const mode = args.mode ?? 'tts'
      if (!Object.hasOwn(TTS_MODELS, mode)) {
        throw new MimoKitError(`mode must be tts, voiceclone or voicedesign, got ${JSON.stringify(mode)}`, 'MIMO_KIT_INVALID_ARGS')
      }
      const format = args.format ?? 'mp3'
      if (!['wav', 'mp3', 'pcm16'].includes(format)) {
        throw new MimoKitError(`format must be wav, mp3 or pcm16, got ${JSON.stringify(format)}`, 'MIMO_KIT_INVALID_ARGS')
      }
      const style = typeof args.style === 'string' ? args.style.trim() : ''
      if (mode === 'voicedesign' && style === '') {
        throw new MimoKitError(
          'voicedesign mode needs `style`: a 1-4 sentence description of the voice to invent',
          'MIMO_KIT_INVALID_ARGS',
        )
      }
      const voiceArg = typeof args.voice === 'string' ? args.voice.trim() : ''
      if (mode === 'voiceclone' && voiceArg === '') {
        throw new MimoKitError(
          'voiceclone mode needs `voice`: the local wav/mp3 path of the reference clip',
          'MIMO_KIT_INVALID_ARGS',
        )
      }
      const { resolved, route, cwd, credential } = await chatRoute(exec)

      // voiceclone: the reference clip travels inline as a data URL in audio.voice.
      let voiceField
      let voiceLabel
      if (mode === 'voiceclone') {
        const reference = await toAudioDataUrl(voiceArg, cwd, 'voice reference')
        voiceField = reference.data
        voiceLabel = reference.source
      } else if (mode === 'tts') {
        voiceField = voiceArg === '' ? 'mimo_default' : voiceArg
        voiceLabel = voiceField
      } else {
        voiceLabel = undefined // voicedesign takes no voice field.
      }

      // Quirk from the official docs: the spoken text goes in the ASSISTANT
      // message; the user message carries the style instruction or, for
      // voicedesign, the voice description.
      const messages = [
        { role: 'user', content: mode === 'voicedesign' ? style : style },
        { role: 'assistant', content: text },
      ]
      const audio = { format: format === 'pcm16' ? 'pcm16' : format }
      if (voiceField !== undefined) audio.voice = voiceField

      exec.signal.throwIfAborted()
      const body = await postChat({
        body: { model: TTS_MODELS[mode], messages, audio, stream: false },
        baseURL: route.baseURL,
        key: credential.key,
        timeoutMs: resolved.timeoutMs,
        signal: exec.signal,
        source: route.source,
      })
      const data = body?.choices?.[0]?.message?.audio?.data
      if (typeof data !== 'string' || data === '') {
        throw new MimoKitError(
          'MiMo returned no audio; retry, or check the text/voice parameters',
          'MIMO_KIT_EMPTY_RESPONSE',
        )
      }
      const bytes = Buffer.from(data, 'base64')
      const ext = format === 'pcm16' ? 'pcm' : format
      const target = typeof args.output === 'string' && args.output.trim() !== ''
        ? (isAbsolute(args.output) ? args.output : resolve(typeof cwd === 'string' && cwd !== '' ? cwd : process.cwd(), args.output))
        : resolve(typeof cwd === 'string' && cwd !== '' ? cwd : process.cwd(), `mimo_tts_${Date.now()}.${ext}`)
      await mkdir(dirname(target), { recursive: true })
      await writeFile(target, bytes)
      return {
        file: target,
        format,
        mode,
        ...voiceLabel === undefined ? {} : { voice: voiceLabel },
        model: TTS_MODELS[mode],
        bytes: bytes.length,
        usage: body?.usage ?? {},
        cost: PRICE.ttsNote,
      }
    },
  })

  // ---------------------------------------------------------------- BATCH --

  const batch = defineTool({
    name: 'mimo_batch',
    description: mimoBatchDescription(),
    // Uploads and downloads touch shared remote state; keep calls sequential.
    isConcurrencySafe: () => false,
    parameters: {
      action: {
        type: 'string',
        enum: ['submit', 'status', 'result', 'cancel', 'delete'],
        required: true,
        description: 'submit | status | result | cancel | delete',
      },
      input: {
        type: 'string',
        description: 'submit: local JSONL file path (one request per line, ≤128 MB).',
      },
      batch_id: {
        type: 'string',
        description: 'status/result/cancel/delete: the batch id (batch_...).',
      },
      endpoint: {
        type: 'string',
        description: 'submit: the API endpoint for the batch (default /v1/chat/completions).',
      },
      name: {
        type: 'string',
        description: 'submit: optional job name shown in the batch console.',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          action: { type: 'string', required: true },
          result: { type: 'object', additionalProperties: true },
          savedFiles: { type: 'array', items: { type: 'string' } },
          cost: { type: 'string', required: true },
        },
      },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value.result, null, 2) }],
      presentationMeta: (_args, value) => ({ action: value.action }),
    },
    async execute(rawArgs, exec) {
      const args = rawArgs ?? {}
      const action = args.action
      const resolved = settings()
      if (resolved.batchRegion === '') {
        throw new MimoKitError(
          'batchRegion is not configured. Fix: open https://platform.xiaomimimo.com/console/batch, read'
            + ' the region segment of its API host (batch-api-<region>.xiaomimimo.com), then enter it in'
            + ' Settings > MiMo kit > batchRegion. (The docs do not publish the region values.)',
          'MIMO_KIT_NO_BATCH_REGION',
        )
      }
      const route = resolveRoute(ctx, resolved)
      const cwd = sessionCwd(ctx, exec)
      const credential = await resolveApiKey(ctx, route.apiKeyEnv, cwd)
      if (credential === undefined) throw missingKeyError(route)
      const base = BATCH_HOST.replace('${region}', resolved.batchRegion)
      const headers = { authorization: `Bearer ${credential.key}` }
      const timeout = AbortSignal.any([exec.signal, AbortSignal.timeout(resolved.timeoutMs)])

      /**
       * One Batch-API request with shared error handling.
       * @param path - the URL path under the batch base.
       * @param init - fetch init overrides.
       * @returns `{ response, text }` for the caller to parse.
       */
      async function call(path, init = {}) {
        let response
        try {
          response = await fetch(`${base}${path}`, { ...init, headers: { ...headers, ...init.headers }, signal: timeout })
        } catch (error) {
          if (exec.signal.aborted) throw error
          throw new MimoKitError(
            `network error reaching MiMo Batch (${error?.message ?? error}); retry the call`,
            'MIMO_KIT_NETWORK',
          )
        }
        const text = await response.text().catch(() => '')
        if (!response.ok) throw providerError(response, readProviderError(text), route.source)
        return { response, text }
      }

      if (action === 'submit') {
        const input = typeof args.input === 'string' ? args.input.trim() : ''
        if (input === '') throw new MimoKitError('submit needs `input`: a local JSONL file path', 'MIMO_KIT_INVALID_ARGS')
        const path = isAbsolute(input) ? input : resolve(typeof cwd === 'string' && cwd !== '' ? cwd : process.cwd(), input)
        let info
        try {
          info = await stat(path)
        } catch {
          throw new MimoKitError(`cannot read "${input}": not found`, 'MIMO_KIT_NOT_FOUND')
        }
        if (info.size > BATCH_MAX_FILE_BYTES) {
          throw new MimoKitError(
            `"${input}" is ${Math.round(info.size / 1e6)} MB, above the 128 MB batch file limit; split the JSONL`,
            'MIMO_KIT_TOO_LARGE',
          )
        }
        const content = await readFile(path)
        // Cheap validation: every non-empty line must parse as JSON.
        const lines = content.toString('utf8').split(/\r?\n/u).filter((line) => line.trim() !== '')
        for (let i = 0; i < lines.length; i += 1) {
          try {
            JSON.parse(lines[i])
          } catch {
            throw new MimoKitError(`line ${i + 1} of the JSONL is not valid JSON; fix it and resubmit`, 'MIMO_KIT_INVALID_ARGS')
          }
        }
        exec.signal.throwIfAborted()
        const form = new FormData()
        form.append('purpose', 'batch')
        form.append('file', new Blob([content], { type: 'application/jsonl' }), basename(path))
        const uploaded = await call('/files', { method: 'POST', body: form })
        const fileId = JSON.parse(uploaded.text)?.id
        if (typeof fileId !== 'string') {
          throw new MimoKitError(`batch upload returned no file id: ${uploaded.text.slice(0, 200)}`, 'MIMO_KIT_PROVIDER_ERROR')
        }
        const created = await call('/batches', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            input_file_id: fileId,
            endpoint: typeof args.endpoint === 'string' && args.endpoint.trim() !== '' ? args.endpoint.trim() : '/v1/chat/completions',
            completion_window: '24h',
            ...(typeof args.name === 'string' && args.name.trim() !== '' ? { name: args.name.trim() } : {}),
          }),
        })
        return {
          action,
          result: JSON.parse(created.text),
          cost: PRICE.batchNote,
        }
      }

      const batchId = typeof args.batch_id === 'string' ? args.batch_id.trim() : ''
      if (batchId === '') {
        throw new MimoKitError(`${action} needs \`batch_id\` (batch_...)`, 'MIMO_KIT_INVALID_ARGS')
      }

      if (action === 'status') {
        const got = await call(`/batches/${encodeURIComponent(batchId)}`)
        return { action, result: JSON.parse(got.text), cost: PRICE.batchNote }
      }

      if (action === 'cancel') {
        const cancelled = await call(`/batches/${encodeURIComponent(batchId)}/cancel`, { method: 'POST' })
        return { action, result: JSON.parse(cancelled.text), cost: PRICE.batchNote }
      }

      if (action === 'delete') {
        await call(`/batches/${encodeURIComponent(batchId)}`, { method: 'DELETE' })
        return { action, result: { deleted: batchId }, cost: PRICE.batchNote }
      }

      // action === 'result'
      const got = await call(`/batches/${encodeURIComponent(batchId)}`)
      const job = JSON.parse(got.text)
      const savedFiles = []
      /**
       * Download one result file next to the session workspace.
       * @param fileId - the remote file id.
       * @param label - output or errors, used in the local filename.
       */
      const download = async (fileId, label) => {
        const file = await call(`/files/${encodeURIComponent(fileId)}/content`)
        const target = resolve(typeof cwd === 'string' && cwd !== '' ? cwd : process.cwd(), `${batchId}_${label}.jsonl`)
        await writeFile(target, file.text)
        savedFiles.push(target)
      }
      if (typeof job.output_file_id === 'string') await download(job.output_file_id, 'output')
      if (typeof job.error_file_id === 'string') await download(job.error_file_id, 'errors')
      return {
        action,
        result: job,
        ...savedFiles.length === 0 ? {} : { savedFiles },
        cost: PRICE.batchNote,
      }
    },
  })

  const disposeAsr = ctx.tools.register(asr)
  const disposeTts = ctx.tools.register(tts)
  const disposeBatch = ctx.tools.register(batch)

  // The Web client ships its own page for this entry id, so the generated
  // schema form stays off. Optional: a composition without Settings keeps the
  // tools working and simply has no page.
  ctx.inject(['settings'], (child) => {
    child.effect(() => child.settings.configure({ auto: false }, ctx.fiber))
  })

  return () => {
    disposeAsr()
    disposeTts()
    disposeBatch()
  }
}

/**
 * Internals exposed for the test suite only: pure helpers with no Host
 * dependency, so tests can exercise the size, format and credential rules
 * without booting a Harness.
 */
export const internals = {
  ASR_MODEL,
  TTS_MODELS,
  AUDIO_MIME,
  MIMO_MAX_BASE64_BYTES,
  MIMO_MAX_EMBEDDED_BYTES,
  BASE_URL_PRESETS,
  BATCH_HOST,
  FALLBACK_KEY_REFS,
  resolveConfig,
  resolveRoute,
  discoverProvider,
  resolveApiKey,
  readEnvFile,
  readProviderError,
  isRiskRejection,
  toAudioDataUrl,
  asrCost,
  mimoAsrDescription,
  mimoTtsDescription,
  mimoBatchDescription,
}
