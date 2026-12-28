import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { pathToFileURL } from 'node:url'
import { setImmediate as nextTurn } from 'node:timers/promises'

// Mount Standard's real delegation tools with inert providers. No calls or LLM.
const install = process.env.DSH_INSTALL_DIR
test('DSH: Standard declarations, effective config, scoped prompts, children, reload and disposal',
  { skip: !install && 'set DSH_INSTALL_DIR to the installed @deepseek-ai/dsh directory', timeout: 15000 }, async t => {
    const packages = dirname(install)
    const load = name => import(pathToFileURL(join(packages, name, 'lib/index.js')))
    const { Context } = await load('cordis')
    const { Group, Loader } = await load('cordis-plugin-loader')
    const { parseEntryYaml } = await load('cordis-plugin-include')
    const { AgentPresetRegistry } = await load('dsh-agent-preset-registry')
    const { createScope, scopeOf } = await load('dsh-scope')
    const { SystemPrompt, renderPrompt } = await load('dsh-system-prompt')
    const { ToolsService } = await load('dsh-tools')
    const bundle = process.env.PERSONAS_TEST_DIR ? pathToFileURL(join(process.env.PERSONAS_TEST_DIR, 'index.js')) : new URL('../index.js', import.meta.url)
    const plugin = parseEntryYaml(readFileSync(new URL('cordis.patch.yml', bundle), 'utf8'))[0].insert[0]
    const stock = parseEntryYaml(readFileSync(join(packages, 'dsh-web-app/presets/standard.patch.yml'), 'utf8'))[0].insert[0]
    const { evaluatePluginCompatibility, getDshRuntimeVersion } = await load('dsh-app-boot')
    const manifest = JSON.parse(readFileSync(new URL('package.json', bundle), 'utf8'))
    assert.equal(evaluatePluginCompatibility(manifest), undefined, 'the host must accept the bundle without exemptions')
    const legacy = JSON.stringify(stock.config.plugins).includes('"@deepseek-ai/dsh-tool-workflow"')
    t.diagnostic(`DSH ${getDshRuntimeVersion()} using ${legacy ? 'workflow' : 'subagents'}`)
    const modules = new Map([
      [plugin.name, await import(bundle)],
      [stock.name, await load('dsh-agent-preset')],
      ['@deepseek-ai/dsh-persona', await load('dsh-persona')],
      ['@deepseek-ai/dsh-tool-subagent', await load('dsh-tool-subagent')],
    ])
    if (legacy) {
      modules.set('@deepseek-ai/dsh-workflow-ptc', await load('dsh-workflow-ptc'))
      modules.set('@deepseek-ai/dsh-tool-workflow', await load('dsh-tool-workflow'))
    }
    const ctx = new Context()
    ctx.provide('agents', {})
    ctx.provide('sessionProjections', { register: async () => ({}) })
    // Only the engine constructor runs; there is no execution backend in this test.
    ctx.provide('ptcRuntime', { language: 'typescript' })
    for (const service of ['sandboxPolicy', 'workingDirectory']) ctx.provide(service, {})
    ctx.provide('subagents', {
      resolveMaxDepth: () => undefined,
      getProvider: name => ({
        name, inheritsParentContext: name === 'fork',
        capabilities: { agentOptions: true, depthLimit: true },
      }),
    })
    const loader = await ctx.plugin(Loader, { baseUrl: pathToFileURL(join(install, 'package.json')).href })
    ctx.loader.builtins.group = Group
    ctx.loader.internal = { import: async name => modules.get(name) ?? { apply() {} } }
    const prompt = await ctx.plugin(SystemPrompt, {})
    ctx.systemPrompt.variable('model', () => 'chosen-model')
    const tools = await ctx.plugin(ToolsService, {})
    const native = await ctx.plugin(await load('dsh-tool-registry-native'), {})
    const registry = await ctx.plugin(AgentPresetRegistry, { default: 'standard' })
    const scopes = []
    t.after(async () => {
      for (const scope of scopes.reverse()) await scope.dispose()
      const fibers = [...ctx.loader.entries()].map(entry => entry.fiber)
      ctx.loader.root.stop()
      await Promise.all(fibers.map(fiber => fiber?.await()))
      await registry.dispose()
      await native.dispose()
      await tools.dispose()
      await prompt.dispose()
      await loader.dispose()
    })
    // A profile extension can alter the effective config without changing raw YAML.
    ctx.on('internal/config', (fiber, next) => {
      const config = next()
      if (fiber.entry?.options.name !== stock.name) return config
      return { ...config, plugins: [...config.plugins, { id: 'extra', name: 'profile-tool', config: { auto: false } }] }
    }, { prepend: true })
    // Load in reverse order, including a gated Standard activation.
    stock.inject = ['testGate']
    await ctx.loader.root.update([plugin, stock])
    ctx.provide('testGate', {})
    await ctx.loader.await()
    await nextTurn()
    await ctx.loader.await()
    const presets = ctx.agentPresets
    const ids = ['standard', 'coding-codex', 'coding-claude', 'coding-codex-ultra', 'coding-claude-ultra']
    await ctx.loader.resolve(plugin.id).fiber.await()
    const states = [...ctx.loader.entries()].map(entry => `${entry.id}: ${entry.fiber?.state}`)
    assert.deepEqual((await presets.list()).map(row => row.id), ids, states.join(', '))
    const baseline = parseEntryYaml((await presets.readDocument('standard')).content)
    assert.ok(baseline.some(row => row.id === 'extra'))
    const inventory = await presets.compositionInventory()
    assert.deepEqual(inventory.filter(row => row.isDefault).map(row => row.id), ['standard'])
    const standardRows = inventory.find(row => row.id === 'standard').rows
    const assemble = scope => ctx.systemPrompt.assemble({ scope: scopeOf(scope.ctx) })
    let standardTools
    for (const id of ids) {
      const row = inventory.find(row => row.id === id)
      assert.equal(row.broken, undefined)
      assert.deepEqual(row.rows, standardRows)
      const actual = parseEntryYaml((await presets.readDocument(id)).content)
      const prefix = actual.find(r => r.id === 'persona').config.prefix
      actual.find(r => r.id === 'persona').config.prefix = baseline.find(r => r.id === 'persona').config.prefix
      assert.deepEqual(actual, baseline)
      const parent = createScope(ctx, {})
      const child = createScope(ctx, {})
      scopes.push(parent, child)
      await presets.mount(parent.ctx, id)
      assert.equal(presets.composeFrom(child.ctx, parent.ctx), id)
      const assembly = await assemble(parent)
      const text = renderPrompt(assembly)
      if (id === 'standard') {
        standardTools = assembly.tools
        const names = standardTools.map(tool => tool.name)
        assert.ok(names.includes('subagent') && names.includes('subagent_fork'))
        assert.equal(names.includes('workflow'), legacy)
      }
      assert.deepEqual(assembly.tools, standardTools)
      const guidance = assembly.sections.filter(section => section.name === 'tool:workflow')
      assert.equal(guidance.length, legacy ? 1 : 0)
      if (legacy) assert.match(guidance[0].text, /explicitly asks for a workflow/)
      assert.equal(text.includes('explicit session request'), id.endsWith('-ultra'))
      assert.equal(prefix.includes('`workflow`'), legacy && id.endsWith('-ultra'))
      if (!legacy && id.endsWith('-ultra')) assert.match(prefix, /parallel subagents/)
      assert.ok(text.includes(prefix.replace('{{model}}', 'chosen-model')))
      assert.ok(text.includes('DeepSeek Harness'))
      assert.equal(renderPrompt(await assemble(child)), text)
      assert.equal(prefix.includes('`subagent_fork`'), id !== 'standard')
    }
    t.diagnostic(`${standardRows.length - 1} Standard rows plus a profile override compared for each preset`)
    const updated = structuredClone(stock.config)
    updated.plugins.push({ id: 'hot', name: 'reloaded-tool' })
    await ctx.loader.resolve(stock.id).update({ config: updated })
    await ctx.loader.await()
    ctx.emit('app-boot/config-reload')
    await ctx.loader.await()
    for (const id of ids) assert.match((await presets.readDocument(id)).content, /reloaded-tool/)
    const owner = ctx.loader.resolve(plugin.id).fiber
    ctx.loader.remove(plugin.id)
    await owner.await()
    assert.deepEqual((await presets.list()).map(row => row.id), ['standard'])
    assert.match(renderPrompt(await assemble(scopes[2])), /Codex style/)
    assert.match(renderPrompt(await assemble(scopes.at(-2))), /explicit session request/)

    // Desktop can import our entry after Standard, while a sibling that was
    // pending on a service is still activating. Settling that sibling does
    // not necessarily notify plugins waiting for loader-wide idleness.
    const started = Promise.withResolvers()
    const release = Promise.withResolvers()
    modules.set('late-service', {
      inject: ['lateGate'],
      async apply() { started.resolve(); await release.promise },
    })
    await ctx.loader.root.create({ id: 'late', name: 'late-service' })
    await nextTurn()
    ctx.provide('lateGate', {})
    await started.promise
    try {
      await ctx.loader.root.create(plugin)
      await nextTurn()
    } finally {
      release.resolve()
    }
    await ctx.loader.await()
    for (const id of ids) {
      const resolved = await presets.resolve(id)
      assert.equal(resolved.id, id)
      assert.equal(resolved.broken, undefined)
    }
  })
