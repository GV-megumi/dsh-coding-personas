import { readFileSync } from 'node:fs'

export const name = 'coding-personas'
// Desktop loads independent entries concurrently. A late service activation
// can settle without notifying plugins gated on the entire Loader being idle.
// Only Standard needs to be ready before we copy its effective configuration.
export const inject = ['agentPresets', 'loader']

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
  {
    id: 'coding-codex-ultra', name: 'Codex · Ultra', order: 9,
    description: '复杂任务由子智能体分模块并行实现，主智能体集成验证。简单任务直接做，可能增加用量。',
    prompt: 'codex', ultra: true,
  },
  {
    id: 'coding-claude-ultra', name: 'Claude · Ultracode', order: 10,
    description: '复杂任务由子智能体并行调查、独立交叉验证，主智能体汇总。简单任务直接做，可能增加用量。',
    prompt: 'claude', ultra: true,
  },
]

// FiberState is a compile-time const enum in Cordis.
const PENDING = 0, LOADING = 1, ACTIVE = 2

function standardEntry(ctx) {
  return [...ctx.loader.entries()].find(entry =>
    entry.options.name === '@deepseek-ai/dsh-agent-preset' &&
    entry.options.config?.id === 'standard' && !entry.disabled)
}

function readPrompt(prompt) {
  const text = readFileSync(new URL(`./prompts/${prompt}.md`, import.meta.url), 'utf8').trim()
  if (!text) throw new Error(`Missing persona text: ${prompt}`)
  return text
}

function derive(standard, { prompt, ultra, ...meta }) {
  // Loader assigns row IDs in place. Do not share nested groups between presets.
  const plugins = structuredClone(standard.plugins)
  const personas = []
  // DSH removed the workflow engine in 0.3.0-rc.3. Follow the actual
  // Standard tree so a customized preset also gets the right guidance.
  let hasWorkflow = false
  function visit(rows) {
    for (const row of rows) {
      if (row.disabled === true) continue
      if (row.group === true) visit(row.config)
      else if (row.name === '@deepseek-ai/dsh-persona') personas.push(row)
      else if (row.name === '@deepseek-ai/dsh-tool-workflow') hasWorkflow = true
    }
  }
  visit(plugins)
  if (personas.length !== 1 || !personas[0].config) {
    throw new Error('Coding personas requires one enabled persona in Standard mode.')
  }
  const base = readPrompt(prompt)
  const guidance = hasWorkflow ? 'ultra' : 'ultra-subagents'
  personas[0].config.prefix = ultra ? `${base}\n\n${readPrompt(guidance)}` : base
  return { ...meta, plugins }
}

export async function apply(ctx) {
  const source = standardEntry(ctx)
  const restart = () => { void ctx.fiber.restart().catch(error => ctx.logger.error(error)) }
  // A service gate can become ready just after Loader settles. Wait only for
  // Standard's own activation, never block Host startup on a missing service.
  const fiber = source?.fiber
  if (fiber?.state === LOADING) await fiber.await()
  if (source && (!fiber || fiber.state === PENDING)) {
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
  // Hand each disposer to Cordis before attempting the next registration.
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
