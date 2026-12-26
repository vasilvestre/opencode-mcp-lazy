import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import plugin, {
  parseDefer,
  isDeferred,
  toolsFromIDs,
  describeServer,
  pendingNames,
  resolveLogTarget,
} from './index.js'

test('no defer option defers nothing', () => {
  assert.deepEqual(parseDefer(undefined), { all: false, names: [] })
  assert.deepEqual(parseDefer([]), { all: false, names: [] })
})

test('a defer list names the servers to keep disabled', () => {
  assert.deepEqual(parseDefer(['ha-mcp', 'tower']), { all: false, names: ['ha-mcp', 'tower'] })
})

test('"all" defers every server, in both spellings', () => {
  assert.deepEqual(parseDefer('all'), { all: true, names: [] })
  assert.deepEqual(parseDefer(['all']), { all: true, names: [] })
})

test('a deferred server is disabled until it is activated', () => {
  const config = parseDefer(['ha-mcp'])
  const active = new Set()
  assert.equal(isDeferred('ha-mcp', config, active), true)
  active.add('ha-mcp')
  assert.equal(isDeferred('ha-mcp', config, active), false)
})

test('a server outside the defer list is never touched', () => {
  assert.equal(isDeferred('sentry', parseDefer(['ha-mcp']), new Set()), false)
})

test('"all" defers a server that is not named anywhere', () => {
  assert.equal(isDeferred('sentry', parseDefer('all'), new Set()), true)
})

test('only the tools of the named server are kept', () => {
  const ids = ['tower_nodes', 'tower_status', 'ha-mcp_call_service', 'read']
  assert.deepEqual(toolsFromIDs(ids, 'tower'), ['nodes', 'status'])
})

test('the server name is normalized the way OpenCode normalizes it', () => {
  assert.deepEqual(toolsFromIDs(['context_7_resolve_library_id'], 'context 7'), ['resolve_library_id'])
})

test('a server without a remembered hint keeps its bare name', () => {
  assert.equal(describeServer('tower', undefined), 'tower')
  assert.equal(describeServer('tower', { tools: [] }), 'tower')
})

test('a remembered hint lists at most four tools', () => {
  const hint = { tools: ['a', 'b', 'c', 'd', 'e'] }
  assert.equal(describeServer('tower', hint), 'tower (tools: a, b, c, d)')
})

test('a server the config disables is never offered', () => {
  const config = parseDefer('all')
  assert.deepEqual(pendingNames(config, ['tower', 'sentry'], new Set(), new Set(['sentry'])), ['tower'])
})

test('a named server the config disables is dropped from the defer list', () => {
  const config = parseDefer(['tower', 'sentry'])
  assert.deepEqual(pendingNames(config, [], new Set(), new Set(['sentry'])), ['tower'])
})

test('a second enable of a connected server says so and captures a missing hint', async () => {
  const added = []
  const saved = new Map()
  const ctx = {
    options: { defer: 'all' },
    storage: {
      scan: async () => ({ entries: [] }),
      set: async (key, value) => { saved.set(key, value) },
    },
    mcp: {
      transform: async (run) => run({ list: () => [['tower', { disabled: false }]], update: () => {} }),
      reload: async () => {},
    },
    tool: {
      transform: async (run) => { registerTools = run },
      list: async () => [{ id: 'tower_nodes' }],
      reload: async () => {},
    },
  }
  let registerTools
  const build = async () => {
    await registerTools({ add: (next) => added.push(next) })
    return added.pop()
  }
  await plugin.setup(ctx)
  const tool = await build()
  assert.equal(tool.name, 'enable')
  assert.equal(tool.options.namespace, 'mcp')
  assert.deepEqual(tool.input.properties.name.enum, ['tower'])

  const first = await tool.execute({ name: 'tower' })
  assert.match(first.content, /^tower is connected\./)

  const again = await build()
  assert.deepEqual(again.input.properties.name.enum, ['tower'])
  const second = await again.execute({ name: 'tower' })
  assert.match(second.content, /^tower is already connected\./)

  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.deepEqual(saved.get('hint/tower'), { tools: ['nodes'] })
})

function logFile() {
  return path.join(mkdtempSync(path.join(tmpdir(), 'mcp-lazy-')), 'nested', 'metrics.jsonl')
}

function readEvents(file) {
  return readFileSync(file, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
}

function harness({ log, reload, disabled = false } = {}) {
  const added = []
  let registerTools
  const options = { defer: 'all' }
  if (log !== undefined) options.log = log
  const ctx = {
    options,
    storage: {
      scan: async () => ({ entries: [] }),
      set: async () => {},
    },
    mcp: {
      transform: async (run) =>
        run({
          list: () => [
            ['tower', { disabled: false }],
            ['sentry', { disabled }],
          ],
          update: () => {},
        }),
      reload: reload ?? (async () => {}),
    },
    tool: {
      transform: async (run) => {
        registerTools = run
      },
      list: async () => [{ id: 'tower_nodes' }],
      reload: async () => {},
    },
  }
  const build = async () => {
    await registerTools({ add: (next) => added.push(next) })
    return added.pop()
  }
  return { ctx, build }
}

test('resolves the log target from the option value', () => {
  assert.equal(resolveLogTarget(undefined), null)
  assert.equal(resolveLogTarget(''), null)
  assert.equal(resolveLogTarget(false), null)
  assert.equal(resolveLogTarget('/tmp/x.jsonl'), '/tmp/x.jsonl')
  assert.match(resolveLogTarget(true), /plugin-metrics\.jsonl$/)
  assert.equal(resolveLogTarget('1'), resolveLogTarget(true))
})

test('logs every enable outcome and the hint capture', async () => {
  const file = logFile()
  const { ctx, build } = harness({ log: file, disabled: true })
  await plugin.setup(ctx)

  const tool = await build()
  await tool.execute({ name: 'sentry' })
  await tool.execute({ name: 'ghost' })
  await tool.execute({ name: 'tower' })
  await new Promise((resolve) => setTimeout(resolve, 20))

  const again = await build()
  await again.execute({ name: 'tower' })
  await new Promise((resolve) => setTimeout(resolve, 20))

  const events = readEvents(file)
  assert.deepEqual(
    events.map((e) => [e.plugin, e.event, e.server, e.result ?? e.tools]),
    [
      ['opencode-mcp-lazy', 'enable', 'sentry', 'disabled'],
      ['opencode-mcp-lazy', 'enable', 'ghost', 'not_deferred'],
      ['opencode-mcp-lazy', 'enable', 'tower', 'connected'],
      ['opencode-mcp-lazy', 'hint_captured', 'tower', 1],
      ['opencode-mcp-lazy', 'enable', 'tower', 'already_connected'],
    ],
  )
  for (const event of events) assert.match(event.ts, /^\d{4}-\d{2}-\d{2}T/)
})

test('logs an error outcome and keeps throwing when reload fails', async () => {
  const file = logFile()
  const { ctx, build } = harness({
    log: file,
    reload: async () => {
      throw new Error('nope')
    },
  })
  await plugin.setup(ctx)
  const tool = await build()
  await assert.rejects(tool.execute({ name: 'tower' }), /nope/)
  assert.deepEqual(readEvents(file).map((e) => e.result), ['error'])
})

test('a log path that cannot be opened never breaks the tool', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'mcp-lazy-'))
  const blocker = path.join(dir, 'file')
  writeFileSync(blocker, 'x')
  const { ctx, build } = harness({ log: path.join(blocker, 'metrics.jsonl') })
  await plugin.setup(ctx)
  const tool = await build()
  const answer = await tool.execute({ name: 'tower' })
  assert.match(answer.content, /^tower is connected\./)
})
