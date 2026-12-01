/**
 * Entry point for the `dsh-mimo-kit` DSH plugin bundle: the Xiaomi MiMo
 * single-key toolkit (`mimo_asr`, `mimo_tts`, `mimo_batch`).
 *
 * The Loader resolves this module through the profile's package scope. That
 * scope can reach the profile's own packages but not the Host's shared
 * `@deepseek-ai/dsh-tools`, so the tool kit is resolved from the DSH
 * installation instead — the same anchor the CLI itself boots from.
 * @module dsh-mimo-kit
 */

/** Locates the Host's shared packages; see that module for the anchors. */
import { loadShared } from './shared.js'
/** Shared implementation: the tools, their schemas, and the runtime binding. */
import { bind, apply, Config } from './runtime.js'

const toolKit = await loadShared('@deepseek-ai/dsh-tools')

/**
 * `runtime.js` must stay a STATIC import.
 *
 * HMR builds its reload graph from Node's static link table (`job.linked`), so
 * a dynamic `import()` of this file would hide the edge from HMR. The schema is
 * finished during runtime.js's own evaluation, so it is ready for the Loader to
 * capture right here.
 */
bind(toolKit)

export { apply, Config }
export const name = 'mimo-kit'
/** The tool registry this plugin needs; credential and workspace services are optional. */
export const inject = ['tools']
