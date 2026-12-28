import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { apply } from '../index.js'

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8')
const persona = { id: 'persona', name: '@deepseek-ai/dsh-persona', config: {
  prefix: 'original', suffix: 'preserve me', complete: false, includeRuntimeContext: true,
} }

function fixture() {
  const standard = { id: 'standard', plugins: [
    structuredClone(persona),
    { id: 'shell', name: 'shell', disabled: { __jsExpr: "process.platform !== 'win32'" } },
    { id: 'delegation', name: 'cordis:group', group: true, isolate: { workflowEngine: true },
      config: [{ name: 'agent', config: { toolName: 'subagent_fork' } }] },
    { name: 'custom', inject: ['thirdParty'], config: { auto: false } },
  ] }
  const entry = {
    options: { name: '@deepseek-ai/dsh-agent-preset', config: { id: 'standard', plugins: [] } },
    ctx: { baseUrl: 'file:///host/' }, fiber: { state: 2, effectiveConfig: standard, async await() { return this } },
  }
  const active = new Map()
  const disposers = []
  async function stop() { while (disposers.length) await disposers.pop()() }
  const registry = {
    inspectCompositions: () => [...active.values()],
    async register(def) {
      if (active.has(def.id)) throw new Error('duplicate ' + def.id)
      active.set(def.id, def)
      return async () => { active.delete(def.id) }
    },
  }
  const ctx = {
    loader: { entries: () => [entry] },
    extend({ baseUrl }) { assert.equal(baseUrl, entry.ctx.baseUrl); return { agentPresets: registry } },
    async effect(start) {
      try { for await (const dispose of start()) disposers.push(dispose) }
      catch (error) { await stop(); throw error }
    },
    on(event, fn) { assert.equal(event, 'app-boot/config-reload'); ctx.reload = fn },
    fiber: { async restart() { ctx.restarted = true } },
  }
  return { ctx, standard, entry, active, stop, registry }
}

test('a delayed Standard import wakes the plugin only when Standard becomes active', async () => {
  const { ctx, entry, active, stop } = fixture()
  const fiber = entry.fiber
  entry.fiber = undefined
  let status
  const listen = ctx.on
  ctx.on = (event, fn) => {
    if (event === 'internal/status') status = fn
    else listen(event, fn)
  }
  await apply(ctx)
  status({ entry: {}, state: 2 })
  status({ entry, state: 1 })
  assert.equal(ctx.restarted, undefined)
  assert.equal(active.size, 0)
  entry.fiber = fiber
  status({ entry, state: 2 })
  assert.equal(ctx.restarted, true)
  await apply(ctx)
  assert.equal(active.size, 4)
  await stop()
})

test('only persona.prefix differs, expressions, extra tools and suffix are intact', async () => {
  const { ctx, standard, active, stop } = fixture()
  const before = structuredClone(standard)
  await apply(ctx)
  assert.deepEqual([...active.keys()], ['coding-codex', 'coding-claude', 'coding-codex-ultra', 'coding-claude-ultra'])
  for (const role of ['codex', 'claude']) {
    const base = active.get('coding-' + role)
    const ultra = active.get('coding-' + role + '-ultra')
    const expected = structuredClone(before.plugins)
    expected[0].config.prefix = read(`prompts/${role}.md`).trim()
    assert.deepEqual(base.plugins, expected)
    expected[0].config.prefix += '\n\n' + read('prompts/ultra-subagents.md').trim()
    assert.deepEqual(ultra.plugins, expected)
    assert.notEqual(ultra.plugins[2].config, base.plugins[2].config)
    assert.notEqual(base.plugins[2].config, standard.plugins[2].config)
    assert.equal('ultra' in ultra, false)
  }
  active.get('coding-codex').plugins[2].config.length = 0
  assert.equal(active.get('coding-claude').plugins[2].config.length, 1)
  assert.deepEqual(standard, before)
  await stop()
  assert.equal(active.size, 0)
})

test('the Ultra request is explicit, scoped to the root and never adds tools to Standard', async () => {
  const { ctx, active } = fixture() // This Standard has no workflow tool.
  await apply(ctx)
  assert.deepEqual([...active.values()].map(({ name, order }) => [name, order]), [
    ['Codex · 6.3', 7], ['Claude · Code', 8], ['Codex · Ultra', 9], ['Claude · Ultracode', 10],
  ])
  for (const { id, description, plugins } of active.values()) {
    const text = plugins[0].config.prefix
    assert.doesNotMatch(text, /`workflow`|`pipeline`|workflowEngine/)
    assert.deepEqual(text.match(/\{\{.*?\}\}/g), ['{{model}}'])
    if (!id.endsWith('-ultra')) continue
    assert.match(description, /子智能体/)
    assert.match(description, /用量/)
    assert.match(text, /explicit session request/)
    assert.match(text, /root agent only/)
    assert.match(text, /opt-out/)
    assert.match(text, /parallel subagents/)
    assert.match(text, /unavailable/)
    assert.doesNotMatch(text, /export const meta|\/effort|\bTaskTool\b/)
  }
})

test('Ultra keeps script guidance only for a declared, enabled legacy workflow tool', async () => {
  for (const disabled of [false, true]) {
    const { ctx, standard, active } = fixture()
    standard.plugins[2].config.push({ name: '@deepseek-ai/dsh-tool-workflow', disabled })
    await apply(ctx)
    for (const { id, plugins } of active.values()) {
      const prefix = plugins[0].config.prefix
      assert.equal(prefix.includes('`workflow`'), !disabled && id.endsWith('-ultra'))
      assert.equal(prefix.includes('parallel subagents'), disabled && id.endsWith('-ultra'))
    }
  }
})

test('prompt templates keep the real model and distinguish delegation strategies', () => {
  for (const role of ['codex', 'claude']) {
    const text = read(`prompts/${role}.md`)
    assert.deepEqual(text.match(/\{\{.*?\}\}/g), ['{{model}}'])
    assert.match(text, /`subagent`/)
    assert.match(text, /`subagent_fork`/)
    assert.match(text, role === 'codex' ? /critical path/ : /fresh investigation/)
    assert.doesNotMatch(text, /[A-Z]:\\|\.codex\/|spawn_agent|\bTaskTool\b/)
  }
})

test('a nested persona can be replaced without flattening its group', async () => {
  const { ctx, standard, active } = fixture()
  standard.plugins[0] = { group: true, name: 'cordis:group', config: [standard.plugins[0]] }
  await apply(ctx)
  assert.match(active.get('coding-codex').plugins[0].config[0].config.prefix, /Codex/)
  assert.equal(standard.plugins[0].config[0].config.prefix, 'original')
})

for (const [reason, change] of [
  ['disposed', ({ entry }) => { entry.fiber.state = 4 }],
  ['disabled', ({ entry }) => { entry.disabled = true }],
  ['absent', ({ standard }) => { standard.id = 'chat' }],
  ['missing persona', ({ standard }) => standard.plugins.shift()],
  ['disabled persona', ({ standard }) => { standard.plugins[0].disabled = true }],
  ['ambiguous persona', ({ standard }) => standard.plugins.push(persona)],
]) {
  test('rejects invalid Standard without registering partial presets: ' + reason, async () => {
    const f = fixture()
    change(f)
    await assert.rejects(apply(f.ctx), /Standard/)
    assert.equal(f.active.size, 0)
  })
}

test('collision on the second ID rolls back only our first ID', async () => {
  const { ctx, active } = fixture()
  active.set('coding-claude', 'other plugin')
  await assert.rejects(apply(ctx), /duplicate/)
  assert.deepEqual([...active], [['coding-claude', 'other plugin']])
})

test('a collision on the last Ultra ID leaves the existing preset untouched', async () => {
  const { ctx, active } = fixture()
  active.set('coding-claude-ultra', 'other plugin')
  await assert.rejects(apply(ctx), /duplicate/)
  assert.deepEqual([...active], [['coding-claude-ultra', 'other plugin']])
})

test('a broken mount that returns a disposer rolls all registrations back', async () => {
  const { ctx, active, registry } = fixture()
  registry.inspectCompositions = () => [...active.values()].slice(0, -1)
  await assert.rejects(apply(ctx), /could not mount preset: coding-claude-ultra/)
  assert.equal(active.size, 0)
})

test('unrelated reloads keep all cards, a new Standard revision triggers refresh', async () => {
  const { ctx, entry, standard } = fixture()
  await apply(ctx)
  ctx.reload()
  assert.equal(ctx.restarted, undefined)
  entry.fiber.effectiveConfig = structuredClone(standard)
  ctx.reload()
  assert.equal(ctx.restarted, true)
})

test('bundle has no install hooks, dependencies, client or unrelated patch rows', () => {
  const pkg = JSON.parse(read('package.json'))
  assert.deepEqual(Object.keys(pkg.scripts).sort(), ['build', 'test'])
  assert.equal(pkg.dependencies, undefined)
  assert.deepEqual(Object.keys(pkg.dsh), ['bundle'])
  assert.equal(read(pkg.dsh.bundle.patch).trim(), `- insert:\n    - id: coding-personas\n      name: ${pkg.name}`)
  for (const lang of ['en', 'zh']) {
    const { meta } = JSON.parse(read(pkg.exports['./locale/*.json'].replace('*', lang)))
    assert.ok(meta.title && meta.description.includes('Codex') && meta.description.includes('Claude'))
    assert.match(meta.description, /Codex · Ultra/)
    assert.match(meta.description, /Claude · Ultracode/)
  }
  const icon = read(pkg.exports['./icon'])
  assert.match(icon, /viewBox="0 0 36 36"/)
  assert.doesNotMatch(icon, /<(script|foreignObject|image|text)|onload=|href=/i)
})
