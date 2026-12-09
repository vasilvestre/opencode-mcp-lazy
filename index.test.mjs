import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isDeferred } from './index.js'

const deferred = ['ha-mcp', 'tower']

test('a deferred server is disabled until it is activated', () => {
  const active = new Set()
  assert.equal(isDeferred('ha-mcp', deferred, active), true)
  active.add('ha-mcp')
  assert.equal(isDeferred('ha-mcp', deferred, active), false)
})

test('a server outside the defer list is never touched', () => {
  assert.equal(isDeferred('sentry', deferred, new Set()), false)
})
