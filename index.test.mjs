import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseDefer, isDeferred, toolsFromIDs, describeServer, pendingNames } from './index.js'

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
