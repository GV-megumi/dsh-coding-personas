import { readFileSync } from 'node:fs'

export const name = 'coding-personas'
// Wait for the Standard declaration and its profile-specific dependencies.
// Calling loader.await() during this plugin's activation would wait on itself.
export const inject = { agentPresets: null, loader: { await: true } }

const cards = [
  {
    id: 'coding-codex', name: 'Codex · 6.3', order: 7,
    description: '主动推进实现和验证，把独立工作并行分给子智能体。沿用标准工具和当前模型。',
    prompt: 'codex',
  },
  {
    id: 'coding-claude', name: 'Claude · Code', order: 8,
    description: '先读代码、追根因，按需委派调查和独立复核。沿用标准工具和当前模型。',
    prompt: 'claude',
  },
]

// FiberState is a compile-time const enum in Cordis 4.2.
const PENDING = 0, LOADING = 1, ACTIVE = 2

function standardEntry(ctx) {
  return [...ctx.loader.entries()].find(entry =>
    entry.options.name === '@deepseek-ai/dsh-agent-preset' &&
    entry.options.config?.id === 'standard' && !entry.disabled)
}

function derive(standard, { prompt, ...meta }) {
  // Loader assigns row IDs in place. Do not share nested groups between presets.
  const plugins = structuredClone(standard.plugins)
  const personas = []
  function visit(rows) {
    for (const row of rows) {
      if (row.group === true) visit(row.config)
      else if (row.name === '@deepseek-ai/dsh-persona') personas.push(row)
    }
  }
  visit(plugins)
  if (personas.length !== 1 || personas[0].disabled === true || !personas[0].config) {
    throw new Error('Coding personas requires one enabled persona in Standard mode.')
  }
  const prefix = readFileSync(new URL(`./prompts/${prompt}.md`, import.meta.url), 'utf8').trim()
  if (!prefix) throw new Error(`Missing persona text: ${prompt}`)
  personas[0].config.prefix = prefix
  return { ...meta, plugins }
}

export async function apply(ctx) {
  const source = standardEntry(ctx)
  const restart = () => { void ctx.fiber.restart().catch(error => ctx.logger.error(error)) }
  // A service gate can become ready just after Loader settles. Wait only for
  // Standard's own activation, never block Host startup on a missing service.
  const fiber = source?.fiber
  if (fiber?.state === LOADING) await fiber.await()
  if (fiber?.state === PENDING) {
    ctx.on('internal/status', current => {
      if (current.entry === source && current.state === ACTIVE) restart()
    })
    return
  }
  const standard = fiber?.effectiveConfig
  if (fiber?.state !== ACTIVE || standard?.id !== 'standard' || !Array.isArray(standard.plugins)) {
    throw new Error(`Coding personas requires the active DSH Standard agent preset. State: ${fiber?.state}, ID: ${standard?.id}, source: ${source?.id}`)
  }
  const definitions = cards.map(card => derive(standard, card))
  const registry = ctx.extend({ baseUrl: source.ctx.baseUrl }).agentPresets
  // Each yield hands Cordis its disposer, including if the second registration fails.
  await ctx.effect(async function* () {
    for (const definition of definitions) yield await registry.register(definition)
    // register() can also return a disposer for a broken definition. Inspect
    // mounted revisions synchronously: list()/resolve() can wait on Loader.
    const mounted = registry.inspectCompositions()
    for (const { id } of definitions) {
      if (!mounted.some(row => row.id === id)) throw new Error(`DSH could not mount preset: ${id}`)
    }
  }, 'coding-personas.presets')

  ctx.on('app-boot/config-reload', () => {
    if (standardEntry(ctx)?.fiber?.effectiveConfig !== standard) restart()
  })
}
