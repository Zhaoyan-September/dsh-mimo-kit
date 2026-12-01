/**
 * Locate and import a shared package from the DSH installation.
 *
 * A bundle installed from a workspace link sits outside any `node_modules`
 * tree, so the Host's shared packages (`@deepseek-ai/dsh-tools`,
 * `@deepseek-ai/schemastery`) do not resolve from here by name. They are
 * instead resolved relative to the DSH installation itself, which owns them
 * under its own `node_modules`.
 *
 * Anchors are tried most authoritative first:
 *
 * 1. `DSH_INSTALL_DIR`, exported by the CLI to every shell and plugin;
 * 2. the installation reached from the resolved `@deepseek-ai/dsh` package;
 * 3. a sibling `node_modules` beside either of those anchors;
 * 4. the global-node_modules layout of the running `node` executable.
 * @module dsh-mimo-kit
 */

/**
 * Candidate package.json paths for the DSH installation.
 * @returns anchors in resolution order.
 */
function installAnchors() {
  const { createRequire } = process.getBuiltinModule('node:module')
  const { dirname, join, resolve } = process.getBuiltinModule('node:path')
  const anchors = []

  const fromEnv = process.env.DSH_INSTALL_DIR
  if (typeof fromEnv === 'string' && fromEnv !== '') {
    anchors.push(join(fromEnv, 'package.json'))
  }

  try {
    anchors.push(createRequire(import.meta.url).resolve('@deepseek-ai/dsh/package.json'))
  } catch {
    // Not reachable from the profile scope; the remaining anchors cover it.
  }

  // Layouts where the CLI package is linked rather than nested.
  for (const anchor of [...anchors]) {
    anchors.push(resolve(dirname(anchor), '..', 'node_modules', '@deepseek-ai', 'dsh', 'package.json'))
  }

  anchors.push(resolve(dirname(process.execPath), '..', 'lib', 'node_modules', '@deepseek-ai', 'dsh', 'package.json'))
  return anchors
}

/**
 * Import one shared package from the DSH installation.
 *
 * `createRequire` only *locates* the file: the shared packages are ES modules,
 * and calling `require()` on one during plugin initialisation trips Node's
 * `ERR_REQUIRE_ESM_RACE_CONDITION`. The file is therefore loaded with a
 * dynamic `import()`.
 * @param name - the shared package to import.
 * @returns the module namespace.
 * @throws when no installation anchor can reach the package.
 */
export async function loadShared(name) {
  const { createRequire } = process.getBuiltinModule('node:module')
  const { pathToFileURL } = process.getBuiltinModule('node:url')
  const tried = []
  for (const anchor of installAnchors()) {
    try {
      const file = createRequire(anchor).resolve(name)
      return await import(pathToFileURL(file).href)
    } catch (error) {
      tried.push(`${anchor}: ${String(error?.code ?? error)}`)
    }
  }
  throw new Error(`dsh-mimo-kit: cannot resolve ${name} from the DSH installation; tried ${tried.join('; ')}`)
}
