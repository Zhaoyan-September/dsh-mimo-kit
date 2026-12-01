/**
 * Browser half of the `dsh-mimo-kit` bundle: the Settings page.
 *
 * The page only adjusts call parameters (credential reference, endpoint,
 * batch region, timeout). Credentials themselves are never stored or displayed
 * here: with every field empty the toolkit discovers the MiMo provider already
 * configured on Settings > Models automatically. These fields exist purely as
 * the manual fallback for advanced setups.
 */

window.__ModuleLoader__.load({
  id: 'dsh-mimo-kit',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useCallback, useEffect, useState, useSyncExternalStore } = React;

    const ENTRY_IDS = ['include:mimo-kit', 'mimo-kit'];

    const COPY = {
      zh: {
        nav: 'MiMo 扩展包',
        title: 'dsh-mimo-kit · 单 key 工具箱',
        intro: '`mimo_asr`（语音转写）、`mimo_tts`（语音合成，含音色克隆/设计）、`mimo_batch`（批量推理 5 折）。所有字段留空 = 自动发现「设置 → 模型」里的 MiMo 提供商并复用其密钥，无需手动填写。以下均为高级兜底项。',
        fields: '高级兜底参数',
        apiKeyEnv: '凭据引用（环境变量名）',
        apiKeyEnvHelp: '强制指定密钥引用，例如 MIMO_API_KEY。留空 = 自动：设置 → 模型的提供商 → 环境变量 → .env 文件。',
        baseURL: '对话接口 Base URL',
        baseURLHelp: 'ASR/TTS 走的端点，默认 https://api.xiaomimimo.com/v1。Token Plan 密钥请填对应区域的 token-plan 域名。',
        batchRegion: '批量推理 region',
        batchRegionHelp: '批量接口主机名中的 region 段（batch-api-<region>.xiaomimimo.com）。到 platform.xiaomimimo.com/console/batch 页面查看后填入。留空时批量工具会提示此处。',
        timeoutSeconds: '请求超时（秒）',
        timeoutSecondsHelp: '单次调用的超时上限，这是本工具包自己的预算，不是 MiMo 的规定。',
        saving: '保存中…',
        saved: '已保存',
        failed: '保存失败',
        loading: '正在读取配置…',
        unavailable: '当前环境没有可编辑的配置。',
        readOnly: '只读：当前配置文档不接受写入。',
      },
      en: {
        nav: 'MiMo kit',
        title: 'dsh-mimo-kit · single-key toolkit',
        intro: '`mimo_asr` (transcription), `mimo_tts` (speech synthesis incl. voice clone/design), `mimo_batch` (batch inference at 50%). Leave every field empty for automatic discovery: the kit reuses the MiMo provider already configured on Settings > Models, no key typing. The fields below are the manual fallback for advanced setups.',
        fields: 'Advanced fallback parameters',
        apiKeyEnv: 'Credential reference (env var name)',
        apiKeyEnvHelp: 'Force a specific credential reference, e.g. MIMO_API_KEY. Empty = automatic: Settings > Models provider, then environment, then .env files.',
        baseURL: 'Chat endpoint base URL',
        baseURLHelp: 'Endpoint used by ASR/TTS, default https://api.xiaomimimo.com/v1. Token Plan keys need their regional token-plan host.',
        batchRegion: 'Batch API region',
        batchRegionHelp: 'The region segment of the batch host (batch-api-<region>.xiaomimimo.com). Read it from platform.xiaomimimo.com/console/batch. While empty, the batch tool points you back here.',
        timeoutSeconds: 'Request timeout (s)',
        timeoutSecondsHelp: 'Upper bound for one call. This is the toolkit\'s own budget, not a MiMo limit.',
        saving: 'Saving…',
        saved: 'Saved',
        failed: 'Save failed',
        loading: 'Reading configuration…',
        unavailable: 'This deployment has no editable configuration.',
        readOnly: 'Read-only: this configuration document does not accept writes.',
      },
    };

    function copyFor(active) {
      return active === 'zh' ? COPY.zh : COPY.en;
    }

    /** Field descriptors rendered on the page; `number` fields validate on commit. */
    const FIELDS = [
      { key: 'apiKeyEnv', kind: 'text' },
      { key: 'baseURL', kind: 'text' },
      { key: 'batchRegion', kind: 'text' },
      { key: 'timeoutSeconds', kind: 'number' },
    ];

    const styles = {
      page: { display: 'flex', flexDirection: 'column', gap: 12, padding: '4px 0', maxWidth: 640 },
      title: { margin: 0, fontSize: 16 },
      muted: { margin: 0, opacity: 0.75, lineHeight: 1.6, fontSize: 13 },
      card: { display: 'flex', flexDirection: 'column', gap: 8, padding: 12, borderRadius: 8, border: '1px solid rgba(128,128,128,0.25)' },
      labelRow: { fontWeight: 600, fontSize: 13 },
      row: { display: 'flex', flexDirection: 'column', gap: 4 },
      input: { padding: '6px 8px', borderRadius: 6, border: '1px solid rgba(128,128,128,0.35)', fontSize: 13, width: '100%', boxSizing: 'border-box' },
      help: { opacity: 0.65, fontSize: 12, lineHeight: 1.5 },
      actions: { display: 'flex', gap: 8, alignItems: 'center', minHeight: 20 },
      status: { opacity: 0.7, fontSize: 12 },
    };

    function pickForm(ctx) {
      if (ctx.configForms === undefined) return undefined;
      const forms = ENTRY_IDS.map((id) => ctx.configForms.get(id));
      return forms.find((form) => form !== undefined);
    }

    /** One labelled input row with its help text. */
    function FieldRow({ field, copy, value, disabled, onChange }) {
      return h('div', { key: field.key, style: styles.row }, [
        h('div', { key: 'label' }, copy[field.key]),
        h('input', {
          key: 'input',
          style: styles.input,
          value: value === undefined || value === null ? '' : String(value),
          disabled,
          onChange: (event) => { onChange(event.target.value); },
        }),
        h('div', { key: 'help', style: styles.help }, copy[`${field.key}Help`]),
      ]);
    }

    function MimoKitSettings(props) {
      const form = props.form;
      const copy = props.copy ?? COPY.en;

      const snapshot = useSyncExternalStore(
        useCallback((listener) => (form === undefined ? () => {} : form.subscribe(listener)), [form]),
        useCallback(() => (form === undefined ? undefined : form.getSnapshot()), [form]),
      );

      const [draft, setDraft] = useState({});
      const [status, setStatus] = useState('idle');

      useEffect(() => { setDraft({}); }, [snapshot?.value]);

      const commit = useCallback(async (key, raw) => {
        if (form === undefined) return;
        const field = FIELDS.find((candidate) => candidate.key === key);
        let next = raw;
        if (field?.kind === 'number') {
          next = raw === '' ? undefined : Number(raw);
          if (next === undefined || !Number.isFinite(next)) { setStatus('idle'); return; }
        }
        setDraft((current) => ({ ...current, [key]: raw }));
        setStatus('saving');
        try {
          const accepted = next === '' || next === undefined
            ? await form.unset(key)
            : await form.set(key, next);
          setStatus(accepted ? 'saved' : 'failed');
        } catch {
          setStatus('failed');
        }
      }, [form]);

      if (snapshot === undefined || snapshot.status === 'loading') {
        return h('div', { style: styles.page }, h('p', { style: styles.muted }, copy.loading));
      }
      if (snapshot.status === 'unavailable') {
        return h('div', { style: styles.page }, h('p', { style: styles.muted }, copy.unavailable));
      }

      const value = snapshot.value ?? {};
      const disabled = snapshot.writable === false;

      return h('div', { style: styles.page }, [
        h('div', { key: 'head' }, [
          h('h2', { key: 'title', style: styles.title }, copy.title),
          h('p', { key: 'intro', style: styles.muted }, copy.intro),
        ]),
        h('div', { key: 'form', style: styles.card }, [
          h('div', { key: 'label', style: styles.labelRow }, copy.fields),
          ...FIELDS.map((field) => h(FieldRow, {
            key: field.key,
            field,
            copy,
            value: draft[field.key] !== undefined ? draft[field.key] : value[field.key],
            disabled,
            onChange: (next) => { void commit(field.key, next); },
          })),
        ]),
        h('div', { key: 'footer', style: styles.actions }, [
          h('span', { key: 'status', style: styles.status }, status === 'saving'
            ? copy.saving : status === 'saved' ? copy.saved : status === 'failed' ? copy.failed : ''),
          disabled ? h('span', { key: 'ro', style: styles.status }, copy.readOnly) : null,
        ]),
      ]);
    }

    return {
      inject: ['slots', 'locale', 'configForms'],
      apply(ctx) {
        ctx.effect(
          () => ctx.locale.register('dsh-mimo-kit', { zh: COPY.zh, en: COPY.en }),
          'mimo-kit: settings copy',
        );
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'mimo-kit',
          order: 61,
          label: () => copyFor(ctx.locale.getSnapshot().active).nav,
          inject: () => ({
            form: pickForm(ctx),
            copy: copyFor(ctx.locale.getSnapshot().active),
          }),
        }, MimoKitSettings));
      },
    };
  },
});
